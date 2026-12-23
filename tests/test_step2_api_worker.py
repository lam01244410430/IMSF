"""Step 2 tests: API (§5, except confirm) + worker (§6, minus 2% check).

Runs against a disposable ``imsf_test`` database (same pattern as
test_db_constraints) so the dev DB is never touched. The worker is
exercised two ways: ``process_job`` called directly (with the Qwen
parse monkeypatched to a canned §6.3 dict — the real model is verified
by the live curl gates, not by pytest), and once as a real subprocess
to prove a bad job fails the receipt without killing the worker.
"""

import io
import json
import os
import subprocess
import sys
import time
import uuid
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlparse, urlunparse
from zoneinfo import ZoneInfo

import jwt
import pytest
import sqlalchemy as sa
from sqlalchemy import text

REPO_ROOT = Path(__file__).resolve().parent.parent
FIXTURES = REPO_ROOT / "tests" / "fixtures"

# --- env for the app under test (must be set before importing app) -------
os.environ.setdefault("IMSF_SERVICE_TOKEN", "test-service-token")
os.environ.setdefault("JWT_SECRET", "test-jwt-secret-0123456789abcdef")

BASE_URL = os.environ.get(
    "DATABASE_URL",
    "postgresql+psycopg://imsf:imsf@127.0.0.1:55434/imsf",
)
TEST_DB = "imsf_test"


def _test_url() -> str:
    url = urlparse(BASE_URL)
    return urlunparse(url._replace(path=f"/{TEST_DB}"))


os.environ["DATABASE_URL"] = _test_url()

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

client = TestClient(app)
# The token the app actually checks is read from the env at request time;
# keep the header in sync if the env already had a real token.
SERVICE_HEADERS = {
    "Authorization": f"Bearer {os.environ['IMSF_SERVICE_TOKEN']}"
}

CANNED_PARSED = {
    "store_name": "永辉超市",
    "purchased_at": "2026-11-20T09:12:00+08:00",
    "total_amount": 56.10,
    "currency": "CNY",
    "lines": [
        {"raw_name": "农夫山泉 550ml", "quantity": 2, "unit": "瓶",
         "price": 4.00, "canonical_name": "Nước suối", "is_stock_item": True},
        {"raw_name": "鸡蛋", "quantity": 1, "unit": "盒",
         "price": 12.80, "canonical_name": "Trứng gà", "is_stock_item": True},
        {"raw_name": "大米 5kg", "quantity": 1, "unit": "袋",
         "price": 32.50, "canonical_name": "Gạo", "is_stock_item": True},
        {"raw_name": "青菜", "quantity": 1, "unit": "斤",
         "price": 6.80, "canonical_name": "Rau cải", "is_stock_item": True},
    ],
}


@pytest.fixture(scope="module", autouse=True)
def test_db():
    from alembic import command
    from alembic.config import Config

    admin = sa.create_engine(BASE_URL, isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        exists = conn.execute(
            text("SELECT 1 FROM pg_database WHERE datname = :name"),
            {"name": TEST_DB},
        ).first()
        if not exists:
            conn.execute(text(f"CREATE DATABASE {TEST_DB}"))
    admin.dispose()
    cfg = Config(str(REPO_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(REPO_ROOT / "alembic"))
    cfg.set_main_option("sqlalchemy.url", _test_url())
    command.upgrade(cfg, "head")
    engine = sa.create_engine(_test_url())
    with engine.begin() as conn:
        conn.execute(text(
            "TRUNCATE inventory_items, receipt_lines, receipts,"
            " household_members, households, users RESTART IDENTITY CASCADE"))
    yield engine
    engine.dispose()


@pytest.fixture
def db_engine(test_db):
    yield test_db
    with test_db.begin() as conn:
        conn.execute(text(
            "TRUNCATE inventory_items, receipt_lines, receipts,"
            " household_members, households, users RESTART IDENTITY CASCADE"))


def mk_household(name="Test Home"):
    r = client.post("/api/v2/households", json={"name": name},
                    headers=SERVICE_HEADERS)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def upload_fixture(household_id, idem_key=None):
    headers = dict(SERVICE_HEADERS)
    if idem_key:
        headers["Idempotency-Key"] = idem_key
    with open(FIXTURES / "synthetic_receipt.png", "rb") as fh:
        r = client.post(
            "/api/v2/receipts",
            data={"household_id": household_id},
            files={"image": ("synthetic_receipt.png", fh, "image/png")},
            headers=headers)
    return r


# --- API + worker happy path (mock OCR, stubbed Qwen parse) ---------------

def test_upload_mock_completed(db_engine, monkeypatch):
    import worker.main as worker_main

    monkeypatch.setenv("OCR_PROVIDER", "mock")
    monkeypatch.setattr(worker_main, "parse_receipt_text",
                        lambda *a, **k: json.loads(json.dumps(CANNED_PARSED)))
    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    assert r.json()["status"] == "pending"
    rid = r.json()["id"]

    # The API pushed a job; process it synchronously like the worker would.
    # Retry the pop briefly: a live worker must not be running during
    # pytest (it would steal the job) — see the re-run procedure in the
    # night-shift log — but tolerate scheduling jitter.
    from app.db import get_redis
    job = None
    for _ in range(30):
        raw = get_redis().lpop("imsf:receipt-jobs")
        if raw:
            job = json.loads(raw)
            break
        time.sleep(0.5)
    assert job is not None, "no job on imsf:receipt-jobs after upload"
    assert job["receipt_id"] == rid
    assert worker_main.process_job(job) == "completed"

    detail = client.get(f"/api/v2/receipts/{rid}", headers=SERVICE_HEADERS)
    assert detail.status_code == 200, detail.text
    d = detail.json()
    assert d["status"] == "completed"
    assert d["store_name"] == "永辉超市"
    assert d["total_amount"] == 56.10
    assert d["processed_at"] is not None
    assert len(d["lines"]) == 4
    assert d["inventory_created"] == 4
    names = [ln["raw_name"] for ln in d["lines"]]
    assert names == ["农夫山泉 550ml", "鸡蛋", "大米 5kg", "青菜"]
    assert d["lines"][0]["canonical_name"] == "Nước suối"
    assert all(ln["is_stock_item"] for ln in d["lines"])

    # Expiry: seed shelf lives (Nước suối 365, Trứng gà 21, Gạo 180,
    # Rau cải 4) from the added date (Asia/Shanghai today).
    today = __import__("datetime").datetime.now(
        ZoneInfo("Asia/Shanghai")).date()
    with db_engine.connect() as conn:
        rows = conn.execute(
            text("SELECT raw_name, auto_expiry_date, storage_zone"
                 " FROM inventory_items WHERE receipt_id=:rid"
                 " ORDER BY created_at"),
            {"rid": uuid.UUID(rid)},
        ).all()
    assert len(rows) == 4
    expected = {"农夫山泉 550ml": 365, "鸡蛋": 21, "大米 5kg": 180, "青菜": 4}
    for raw, expiry, zone in rows:
        assert expiry == today + timedelta(days=expected[raw]), (raw, expiry)
    assert {z for _, _, z in rows} == {"fridge", "pantry"}

    # List + status filter.
    lst = client.get("/api/v2/receipts",
                     params={"household_id": hid, "status": "completed"},
                     headers=SERVICE_HEADERS)
    assert lst.status_code == 200
    assert [x["id"] for x in lst.json()] == [rid]
    lst2 = client.get("/api/v2/receipts",
                      params={"household_id": hid, "status": "failed"},
                      headers=SERVICE_HEADERS)
    assert lst2.json() == []


def test_idempotency(db_engine):
    hid = mk_household()
    key = f"test-{uuid.uuid4()}"
    r1 = upload_fixture(hid, idem_key=key)
    r2 = upload_fixture(hid, idem_key=key)
    assert r1.status_code == 202 and r2.status_code == 202
    assert r1.json()["id"] == r2.json()["id"]
    with db_engine.connect() as conn:
        n = conn.execute(
            text("SELECT count(*) FROM receipts WHERE household_id=:h"),
            {"h": uuid.UUID(hid)},
        ).scalar_one()
    assert n == 1


def test_idempotency_falls_back_to_database_when_redis_mapping_is_lost(
        db_engine):
    from app.db import IDEMPOTENCY_PREFIX, get_redis

    hid = mk_household()
    key = f"test-{uuid.uuid4()}"
    r1 = upload_fixture(hid, idem_key=key)
    assert r1.status_code == 202, r1.text
    rid = r1.json()["id"]
    get_redis().delete(f"{IDEMPOTENCY_PREFIX}{hid}:{key}")

    r2 = upload_fixture(hid, idem_key=key)
    assert r2.status_code == 202, r2.text
    assert r2.json()["id"] == rid
    with db_engine.connect() as conn:
        n = conn.execute(
            text("SELECT count(*) FROM receipts WHERE household_id=:h"),
            {"h": uuid.UUID(hid)},
        ).scalar_one()
    assert n == 1


def test_idempotency_retry_requeues_pending_receipt_when_initial_job_is_lost(
        db_engine):
    hid = mk_household()
    key = f"test-{uuid.uuid4()}"
    r1 = upload_fixture(hid, idem_key=key)
    assert r1.status_code == 202, r1.text
    rid = r1.json()["id"]
    original = _pop_receipt_job(rid)
    assert original["receipt_id"] == rid

    r2 = upload_fixture(hid, idem_key=key)
    assert r2.status_code == 202, r2.text
    assert r2.json()["id"] == rid
    assert r2.json()["status"] == "pending"
    replacement = _pop_receipt_job(rid)
    assert replacement["receipt_id"] == rid
    assert replacement["household_id"] == hid
    assert replacement["attempts"] == 0
    assert replacement["recovery"] is True
    assert "image_path" in replacement or "image_object_key" in replacement
    with db_engine.connect() as conn:
        marked = conn.execute(
            text("SELECT recovery_enqueued_at IS NOT NULL"
                 " FROM receipts WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        ).scalar_one()
    assert marked is True

    # A repeated retry inside the stale window must not keep adding copies to
    # Redis. Once the marker is older than the recovery window, another retry
    # may replace a copy that was lost again.
    r3 = upload_fixture(hid, idem_key=key)
    assert r3.status_code == 202, r3.text
    assert r3.json()["id"] == rid
    from app.db import QUEUE_KEY, get_redis
    queued = [json.loads(raw) for raw in get_redis().lrange(QUEUE_KEY, 0, -1)]
    assert [job for job in queued if job.get("receipt_id") == rid] == []

    with db_engine.begin() as conn:
        conn.execute(
            text("UPDATE receipts SET recovery_enqueued_at="
                 " now() - interval '20 minutes' WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        )
    r4 = upload_fixture(hid, idem_key=key)
    assert r4.status_code == 202, r4.text
    replacement_after_expiry = _pop_receipt_job(rid)
    assert replacement_after_expiry["receipt_id"] == rid
    assert replacement_after_expiry["recovery"] is True


def test_idempotency_database_fallback_works_when_redis_is_unavailable(
        db_engine, monkeypatch):
    import redis.exceptions
    import app.api.receipts as receipts_api

    class UnavailableRedis:
        def get(self, *args, **kwargs):
            raise redis.exceptions.ConnectionError("redis unavailable")

        def set(self, *args, **kwargs):
            raise redis.exceptions.ConnectionError("redis unavailable")

        def rpush(self, *args, **kwargs):
            raise redis.exceptions.ConnectionError("redis unavailable")

    hid = mk_household()
    key = f"test-{uuid.uuid4()}"
    r1 = upload_fixture(hid, idem_key=key)
    assert r1.status_code == 202, r1.text
    rid = r1.json()["id"]
    _pop_receipt_job(rid)
    monkeypatch.setattr(receipts_api, "get_redis", lambda: UnavailableRedis())

    r2 = upload_fixture(hid, idem_key=key)
    assert r2.status_code == 202, r2.text
    assert r2.json()["id"] == rid


def test_idempotency_key_can_be_reused_after_24_hours(db_engine):
    from app.db import IDEMPOTENCY_PREFIX, get_redis

    hid = mk_household()
    key = f"test-{uuid.uuid4()}"
    r1 = upload_fixture(hid, idem_key=key)
    assert r1.status_code == 202, r1.text
    rid1 = r1.json()["id"]
    with db_engine.begin() as conn:
        conn.execute(
            text("UPDATE receipts SET created_at=now() - interval '25 hours'"
                 " WHERE id=:rid"),
            {"rid": uuid.UUID(rid1)},
        )
    get_redis().delete(f"{IDEMPOTENCY_PREFIX}{hid}:{key}")

    r2 = upload_fixture(hid, idem_key=key)
    assert r2.status_code == 202, r2.text
    rid2 = r2.json()["id"]
    assert rid2 != rid1
    with db_engine.connect() as conn:
        rows = conn.execute(
            text("SELECT id, idempotency_key_hash FROM receipts"
                 " WHERE household_id=:h ORDER BY created_at"),
            {"h": uuid.UUID(hid)},
        ).all()
    assert len(rows) == 2
    assert rows[0][0] == uuid.UUID(rid1)
    assert rows[0][1] is None
    assert rows[1][0] == uuid.UUID(rid2)
    assert rows[1][1] is not None


def test_migration_0017_imports_legacy_redis_idempotency_key(db_engine):
    import hashlib

    from alembic import command
    from alembic.config import Config

    from app.api.receipts import _idempotency_key_hash
    from app.db import IDEMPOTENCY_PREFIX, get_redis

    hid = mk_household()
    key = f"legacy-{uuid.uuid4()}"
    r = upload_fixture(hid, idem_key=key)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    redis_key = f"{IDEMPOTENCY_PREFIX}{hid}:{key}"
    get_redis().set(redis_key, rid, ex=3600)
    with db_engine.begin() as conn:
        conn.execute(
            text("UPDATE receipts SET idempotency_key_hash=NULL"
                 " WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        )

    cfg = Config(str(REPO_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(REPO_ROOT / "alembic"))
    cfg.set_main_option("sqlalchemy.url", _test_url())
    try:
        command.downgrade(cfg, "0016")
        command.upgrade(cfg, "head")
    finally:
        get_redis().delete(redis_key)

    with db_engine.connect() as conn:
        copied = conn.execute(
            text("SELECT idempotency_key_hash FROM receipts WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        ).scalar_one()
    assert copied == hashlib.sha256(key.encode("utf-8")).hexdigest()
    assert copied == _idempotency_key_hash(key)


def test_receipt_idempotency_hash_is_unique(db_engine):
    from sqlalchemy.exc import IntegrityError

    hid = mk_household()
    key = f"test-{uuid.uuid4()}"
    r = upload_fixture(hid, idem_key=key)
    assert r.status_code == 202, r.text
    with db_engine.connect() as conn:
        key_hash = conn.execute(
            text("SELECT idempotency_key_hash FROM receipts"
                 " WHERE household_id=:h"),
            {"h": uuid.UUID(hid)},
        ).scalar_one()
    assert key_hash

    with pytest.raises(IntegrityError) as errinfo:
        with db_engine.begin() as conn:
            conn.execute(
                text("INSERT INTO receipts (id, household_id, image_url,"
                     " image_object_key, idempotency_key_hash, total_amount,"
                     " currency, status)"
                     " VALUES (:id, :h, '/api/v2/receipts/x/image', NULL,"
                     " :hash, 0, 'CNY', 'pending')"),
                {"id": uuid.uuid4(), "h": uuid.UUID(hid), "hash": key_hash},
            )
    assert errinfo.value.orig.diag.constraint_name == (
        "ux_receipts_household_idempotency")


def test_upload_queue_failure_stays_pending_for_recovery(db_engine, monkeypatch):
    import app.api.receipts as receipts_api
    import worker.main as worker_main
    from app.receipt_errors import OCR_QUEUE_DELAYED_MESSAGE

    class FailingRedis:
        def set(self, *args, **kwargs):
            return True

        def rpush(self, *args, **kwargs):
            raise ConnectionError("redis unavailable")

    monkeypatch.setattr(receipts_api, "get_redis", lambda: FailingRedis())
    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    assert r.json()["status"] == "pending"
    rid = r.json()["id"]

    detail = client.get(f"/api/v2/receipts/{rid}", headers=SERVICE_HEADERS)
    assert detail.status_code == 200, detail.text
    body = detail.json()
    assert body["status"] == "pending"
    assert body["error_message"] == OCR_QUEUE_DELAYED_MESSAGE
    assert body["processed_at"] is None
    image_path = receipts_api._storage_dir() / hid / f"{rid}.png"
    assert image_path.exists(), "queue failure must not delete the receipt image"

    # The row remains pending rather than terminal-failed, so the bounded
    # recovery scan can enqueue it automatically once Redis is healthy again.
    with db_engine.begin() as conn:
        conn.execute(
            text("UPDATE receipts SET processing_started_at="
                 " now() - interval '20 minutes' WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        )
    capture = RecoveryCaptureRedis()
    assert worker_main.recover_stale_receipts(
        stale_seconds=900, redis_client=capture) == 1
    assert len(capture.jobs) == 1
    job = capture.jobs[0][1]
    assert job["receipt_id"] == rid
    assert job["recovery"] is True
    assert job["stale_recovery"] is True


def test_lost_redis_reply_does_not_overwrite_worker_progress(db_engine, monkeypatch):
    import app.api.receipts as receipts_api

    class LostReplyRedis:
        def set(self, *args, **kwargs):
            return True

        def rpush(self, _key, payload):
            job = json.loads(payload)
            with db_engine.begin() as conn:
                conn.execute(
                    text("UPDATE receipts SET status='completed'"
                         " WHERE id=:rid"),
                    {"rid": uuid.UUID(job["receipt_id"])},
                )
            raise ConnectionError("reply lost after Redis accepted the job")

    monkeypatch.setattr(receipts_api, "get_redis", lambda: LostReplyRedis())
    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    assert r.json()["status"] == "completed"
    rid = r.json()["id"]
    detail = client.get(f"/api/v2/receipts/{rid}", headers=SERVICE_HEADERS).json()
    assert detail["status"] == "completed"
    assert detail["error_message"] is None


def test_accepted_job_with_lost_redis_reply_still_processes_pending_upload(
        db_engine, monkeypatch):
    import app.api.receipts as receipts_api
    import worker.main as worker_main

    class AcceptedLostReplyRedis:
        def __init__(self):
            self.jobs = []

        def set(self, *args, **kwargs):
            return True

        def rpush(self, key, payload):
            self.jobs.append((key, json.loads(payload)))
            raise ConnectionError("reply lost after Redis accepted the job")

    redis_client = AcceptedLostReplyRedis()
    monkeypatch.setattr(receipts_api, "get_redis", lambda: redis_client)
    monkeypatch.setenv("OCR_PROVIDER", "mock")
    monkeypatch.setattr(worker_main, "parse_receipt_text",
                        lambda *a, **k: json.loads(json.dumps(CANNED_PARSED)))

    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    assert r.json()["status"] == "pending"
    rid = r.json()["id"]
    assert len(redis_client.jobs) == 1

    # The upload fallback kept the receipt pending because it could not know
    # Redis had accepted the job. The queued job must still be allowed to
    # recover that receipt; otherwise the accepted job is silently discarded.
    job = redis_client.jobs[0][1]
    assert worker_main.process_job(job) == "completed"
    detail = client.get(f"/api/v2/receipts/{rid}", headers=SERVICE_HEADERS).json()
    assert detail["status"] == "completed"
    assert detail["error_message"] is None
    assert len(detail["lines"]) == 4
    assert detail["inventory_created"] == 4


def test_image_403_other_household(db_engine):
    hid = mk_household()
    r = upload_fixture(hid)
    rid = r.json()["id"]
    # A different user (JWT) with no membership in this household.
    other_user = uuid.uuid4()
    with db_engine.begin() as conn:
        conn.execute(
            text("INSERT INTO users (id, phone, name) VALUES (:id, :p, 'Other')"),
            {"id": other_user, "p": "13800009999"},
        )
    token = jwt.encode(
        {"sub": str(other_user), "typ": "access"},
        os.environ["JWT_SECRET"], algorithm="HS256")
    headers = {"Authorization": f"Bearer {token}"}
    assert client.get(f"/api/v2/receipts/{rid}/image",
                      headers=headers).status_code == 403
    assert client.get(f"/api/v2/receipts/{rid}",
                      headers=headers).status_code == 403
    # Same household can view the image.
    img = client.get(f"/api/v2/receipts/{rid}/image", headers=SERVICE_HEADERS)
    assert img.status_code == 200
    assert img.headers["content-type"] == "image/png"
    # Missing receipt -> 404.
    assert client.get(f"/api/v2/receipts/{uuid.uuid4()}",
                      headers=SERVICE_HEADERS).status_code == 404


def test_empty_receipt_worker_enabled_is_unset_locally(monkeypatch):
    from app.api.receipts import _receipt_worker_enabled

    monkeypatch.delenv("ALTARE", raising=False)
    monkeypatch.setenv("RECEIPT_WORKER_ENABLED", "")
    assert _receipt_worker_enabled() is True


def test_upload_disabled_on_altare_until_worker_is_configured(
        db_engine, monkeypatch):
    monkeypatch.setenv("ALTARE", "1")
    monkeypatch.delenv("RECEIPT_WORKER_ENABLED", raising=False)
    hid = mk_household("Altare no worker")
    r = upload_fixture(hid)
    assert r.status_code == 503, r.text
    assert r.json()["detail"] == (
        "票据识别服务尚未在此部署环境启用，请稍后再试。")
    with db_engine.connect() as conn:
        count = conn.execute(
            text("SELECT count(*) FROM receipts WHERE household_id=:h"),
            {"h": hid},
        ).scalar_one()
    assert count == 0


def test_upload_worker_and_image_use_object_storage(db_engine, monkeypatch):
    import worker.main as worker_main
    from tests.fake_s3 import FakeS3Client

    fake_s3 = FakeS3Client()
    monkeypatch.setenv("ALTARE", "1")
    monkeypatch.setenv("RECEIPT_WORKER_ENABLED", "1")
    monkeypatch.setenv("S3_BUCKET", "imsf-test-receipts")
    monkeypatch.setenv("S3_ENDPOINT", "https://s3.example.test")
    monkeypatch.setenv("S3_REGION", "eu")
    monkeypatch.setattr("app.receipt_image_store._s3_client", lambda: fake_s3)
    monkeypatch.setenv("OCR_PROVIDER", "mock")
    monkeypatch.setattr(worker_main, "parse_receipt_text",
                        lambda *a, **k: json.loads(json.dumps(CANNED_PARSED)))
    hid = mk_household("Object storage")
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]

    job = _pop_receipt_job(rid)
    key = job.get("image_object_key")
    assert key == f"receipts/{hid}/{rid}.png"
    assert "image_path" not in job
    assert len(fake_s3.objects) == 1
    assert worker_main.process_job(job) == "completed"

    with db_engine.connect() as conn:
        stored_key = conn.execute(
            text("SELECT image_object_key FROM receipts WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        ).scalar_one()
    assert stored_key == key
    local = Path(os.environ["RECEIPT_STORAGE_DIR"]) / hid / f"{rid}.png"
    assert not local.exists()

    image = client.get(f"/api/v2/receipts/{rid}/image",
                       headers=SERVICE_HEADERS)
    assert image.status_code == 200, image.text
    assert image.headers["content-type"].startswith("image/png")
    assert image.content == (FIXTURES / "synthetic_receipt.png").read_bytes()


def test_idempotency_unique_race_cleans_losing_object(db_engine, monkeypatch):
    import app.receipt_image_store as image_store
    from app.api.receipts import _idempotency_key_hash
    from tests.fake_s3 import FakeS3Client

    fake_s3 = FakeS3Client()
    monkeypatch.setenv("ALTARE", "1")
    monkeypatch.setenv("RECEIPT_WORKER_ENABLED", "1")
    monkeypatch.setenv("S3_BUCKET", "imsf-test-receipts")
    monkeypatch.setattr("app.receipt_image_store._s3_client", lambda: fake_s3)
    hid = mk_household("Object storage idempotency race")
    idem_key = "object-storage-race"
    winner_id = uuid.uuid4()
    original_put = image_store.put_object_image

    def racing_put(key, content, content_type):
        original_put(key, content, content_type)
        with db_engine.begin() as conn:
            conn.execute(
                text("INSERT INTO receipts (id, household_id,"
                     " uploaded_by_user_id, image_url, image_object_key,"
                     " idempotency_key_hash, store_name, purchased_at,"
                     " total_amount, currency, status, processing_started_at)"
                     " VALUES (:id, :h, NULL, :url, NULL, :idem_hash,"
                     " NULL, NULL, 0, 'CNY', 'pending', now())"),
                {"id": winner_id, "h": uuid.UUID(hid),
                 "url": f"/api/v2/receipts/{winner_id}/image",
                 "idem_hash": _idempotency_key_hash(idem_key)},
            )

    monkeypatch.setattr("app.api.receipts.put_object_image", racing_put)
    r = upload_fixture(hid, idem_key=idem_key)
    assert r.status_code == 202, r.text
    assert r.json()["id"] == str(winner_id)
    assert fake_s3.objects == {}
    with db_engine.connect() as conn:
        count = conn.execute(
            text("SELECT COUNT(*) FROM receipts")).scalar_one()
    assert count == 1


def test_backfill_script_imports_when_run_by_path():
    env = dict(os.environ)
    env.pop("S3_BUCKET", None)
    result = subprocess.run(
        [sys.executable,
         "scripts/migrate_receipt_images_to_object_storage.py"],
        cwd=REPO_ROOT,
        env=env,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert result.returncode == 2, result.stderr
    assert "S3_BUCKET is not configured" in result.stdout


def test_backfill_copies_legacy_local_image_without_deleting_it(
        db_engine, monkeypatch):
    from scripts.migrate_receipt_images_to_object_storage import main
    from tests.fake_s3 import FakeS3Client

    hid = mk_household("Backfill object storage")
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    _pop_receipt_job(rid)  # discard the queue entry; this test only backfills
    local = Path(os.environ["RECEIPT_STORAGE_DIR"]) / hid / f"{rid}.png"
    assert local.exists()

    fake_s3 = FakeS3Client()
    monkeypatch.setenv("S3_BUCKET", "imsf-test-receipts")
    monkeypatch.setattr("app.receipt_image_store._s3_client", lambda: fake_s3)
    assert main() == 0

    key = f"receipts/{hid}/{rid}.png"
    assert fake_s3.objects[("imsf-test-receipts", key)][0] == local.read_bytes()
    assert local.exists()
    with db_engine.connect() as conn:
        stored_key = conn.execute(
            text("SELECT image_object_key FROM receipts WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        ).scalar_one()
    assert stored_key == key


def test_upload_validation(db_engine):
    hid = mk_household()
    # No token -> 401.
    with open(FIXTURES / "synthetic_receipt.png", "rb") as fh:
        r = client.post("/api/v2/receipts", data={"household_id": hid},
                        files={"image": ("x.png", fh, "image/png")})
    assert r.status_code == 401
    # Wrong extension -> 400.
    r = client.post("/api/v2/receipts", data={"household_id": hid},
                    files={"image": ("x.txt", b"hello", "text/plain")},
                    headers=SERVICE_HEADERS)
    assert r.status_code == 400
    # Valid-looking extension but non-image/corrupt content -> 400 before
    # storage, database or queue side effects.
    with db_engine.connect() as conn:
        before = conn.execute(text("SELECT count(*) FROM receipts")).scalar_one()
    r = client.post("/api/v2/receipts", data={"household_id": hid},
                    files={"image": ("x.png", b"not an image", "image/png")},
                    headers=SERVICE_HEADERS)
    assert r.status_code == 400
    with db_engine.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM receipts")).scalar_one() == before
    # Store names are bounded by the database column; reject overlong input as
    # a client error before storage/database side effects instead of a 500.
    long_store_name = "x" * 201
    with open(FIXTURES / "synthetic_receipt.png", "rb") as fh:
        r = client.post("/api/v2/receipts",
                        data={"household_id": hid, "store_name": long_store_name},
                        files={"image": ("x.png", fh, "image/png")},
                        headers=SERVICE_HEADERS)
    assert r.status_code == 400
    assert "store_name" in r.json()["detail"]
    with db_engine.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM receipts")).scalar_one() == before

    bounded_store_name = "  " + "店" * 200 + "  "
    with open(FIXTURES / "synthetic_receipt.png", "rb") as fh:
        r = client.post("/api/v2/receipts",
                        data={"household_id": hid, "store_name": bounded_store_name},
                        files={"image": ("x.png", fh, "image/png")},
                        headers=SERVICE_HEADERS)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    _pop_receipt_job(rid)
    with db_engine.connect() as conn:
        stored_name = conn.execute(
            text("SELECT store_name FROM receipts WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        ).scalar_one()
    assert stored_name == "店" * 200
    # Oversize content is rejected; the API reads at most MAX_IMAGE_BYTES + 1
    # rather than copying an unbounded upload into memory first.
    oversized = b"x" * (10 * 1024 * 1024 + 1)
    r = client.post("/api/v2/receipts", data={"household_id": hid},
                    files={"image": ("x.png", oversized, "image/png")},
                    headers=SERVICE_HEADERS)
    assert r.status_code == 400
    assert "exceeds 10MB" in r.json()["detail"]
    # A real PNG renamed .jpg is also rejected: content must match extension.
    with open(FIXTURES / "synthetic_receipt.png", "rb") as fh:
        r = client.post("/api/v2/receipts", data={"household_id": hid},
                        files={"image": ("x.jpg", fh, "image/jpeg")},
                        headers=SERVICE_HEADERS)
    assert r.status_code == 400
    # Household that is not the caller's -> 400.
    with open(FIXTURES / "synthetic_receipt.png", "rb") as fh:
        r = client.post("/api/v2/receipts",
                        data={"household_id": str(uuid.uuid4())},
                        files={"image": ("x.png", fh, "image/png")},
                        headers=SERVICE_HEADERS)
    assert r.status_code == 400


def test_receipt_image_format_validation_accepts_real_jpeg_and_webp():
    from PIL import Image
    from app.api.receipts import validate_receipt_image

    for image_format, ext in (("JPEG", ".jpg"), ("WEBP", ".webp")):
        output = io.BytesIO()
        Image.new("RGB", (2, 2), "white").save(output, image_format)
        assert validate_receipt_image(output.getvalue(), ext) is True


def test_receipt_image_validation_rejects_decompression_bomb_dimensions(monkeypatch):
    from PIL import Image
    from app.api import receipts as receipts_api

    warning_range = io.BytesIO()
    Image.new("RGB", (3, 3), "white").save(warning_range, "PNG")
    monkeypatch.setattr(receipts_api.Image, "MAX_IMAGE_PIXELS", 8)
    with pytest.warns(Image.DecompressionBombWarning):
        assert receipts_api.validate_receipt_image(
            warning_range.getvalue(), ".png") is False

    error_range = io.BytesIO()
    Image.new("RGB", (5, 5), "white").save(error_range, "PNG")
    assert receipts_api.validate_receipt_image(
        error_range.getvalue(), ".png") is False


def test_auth_wechat_503_and_refresh(db_engine, monkeypatch):
    monkeypatch.delenv("WECHAT_APPID", raising=False)
    monkeypatch.delenv("WECHAT_SECRET", raising=False)
    r = client.post("/api/v2/auth/wechat", json={"code": "x"})
    assert r.status_code == 503
    assert "not configured" in r.json()["detail"]
    from app.auth import mint_refresh_token
    good = mint_refresh_token(uuid.uuid4())
    r = client.post("/api/v2/auth/refresh", json={"refresh_token": good})
    assert r.status_code == 200
    assert r.json()["access_token"]
    r = client.post("/api/v2/auth/refresh",
                    json={"refresh_token": "bogus"})
    assert r.status_code == 401


# --- Baidu client ----------------------------------------------------------

def test_baidu_not_configured():
    from app.ocr_baidu import BaiduNotConfiguredError, BaiduOCRClient
    with pytest.raises(BaiduNotConfiguredError, match="not configured"):
        BaiduOCRClient(api_key="", secret_key="").recognize(b"fake-bytes")


def test_baidu_mocked_http():
    import httpx
    from app.ocr_baidu import BaiduOCRClient

    seen_urls = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_urls.append(str(request.url))
        if "oauth/2.0/token" in str(request.url):
            return httpx.Response(200, json={
                "access_token": "tok123", "expires_in": 2592000})
        assert "ocr/v1/receipt" in str(request.url)
        return httpx.Response(200, json={
            "words_result": [{"words": "永辉超市"},
                             {"words": "农夫山泉 550ml 2瓶 4.00"},
                             {"words": "合计 56.10"}],
            "words_result_num": 3})

    client_ = BaiduOCRClient(api_key="k", secret_key="s",
                             transport=httpx.MockTransport(handler))
    out = client_.recognize(b"fake-bytes")
    assert out["raw_text"] == "永辉超市\n农夫山泉 550ml 2瓶 4.00\n合计 56.10"
    client_.recognize(b"fake-bytes")
    token_requests = [u for u in seen_urls if "oauth/2.0/token" in u]
    assert len(token_requests) == 1


def test_run_ocr_reuses_baidu_client(monkeypatch):
    import app.ocr as ocr

    created = []

    class FakeBaiduOCRClient:
        def __init__(self):
            self.calls = 0
            created.append(self)

        def recognize(self, image_bytes):
            self.calls += 1
            return {"raw_text": "ok", "fields": {}}

    monkeypatch.setattr(ocr, "BaiduOCRClient", FakeBaiduOCRClient)
    monkeypatch.setattr(ocr, "_baidu_client", None)

    assert ocr.run_ocr(b"one", provider="baidu")["raw_text"] == "ok"
    assert ocr.run_ocr(b"two", provider="baidu")["raw_text"] == "ok"
    assert len(created) == 1
    assert created[0].calls == 2


def test_baidu_rejected_token_refreshes_next_attempt():
    import httpx
    from app.ocr_baidu import BaiduOCRClient

    token_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal token_count
        if "oauth/2.0/token" in str(request.url):
            token_count += 1
            return httpx.Response(200, json={
                "access_token": f"tok{token_count}",
                "expires_in": 2592000,
            })
        if request.url.params["access_token"] == "tok1":
            return httpx.Response(200, json={
                "error_code": 110,
                "error_msg": "Access token invalid or no longer valid",
            })
        return httpx.Response(200, json={
            "words_result": [{"words": "永辉超市"}],
            "words_result_num": 1,
        })

    client_ = BaiduOCRClient(api_key="k", secret_key="s",
                             transport=httpx.MockTransport(handler))
    with pytest.raises(RuntimeError, match="error 110"):
        client_.recognize(b"fake-bytes")
    assert client_.recognize(b"fake-bytes")["raw_text"] == "永辉超市"
    assert token_count == 2


# --- Qwen-VL (only if the model pull succeeded) ----------------------------

def test_qwen_vl_if_available():
    import httpx
    from app.ocr import qwen_vl_transcribe

    base = os.environ.get("OLLAMA_BASE_URL", "http://127.0.0.1:11434")
    try:
        tags = httpx.get(f"{base}/api/tags", timeout=10).json()
    except Exception as exc:
        pytest.skip(f"Ollama not reachable: {exc}")
    models = [m.get("name", "") for m in tags.get("models", [])]
    if not any(n.startswith("qwen2.5vl") for n in models):
        pytest.skip("qwen2.5vl model not pulled (pull failed or pending)")
    image = (FIXTURES / "synthetic_receipt.png").read_bytes()
    out = qwen_vl_transcribe(image, timeout=300)
    assert out["raw_text"].strip(), "Qwen-VL returned empty transcription"


# --- OCR failure fallback: bounded retry + recoverable failure ------------

def _pop_receipt_job(expected_receipt_id: str):
    from app.db import get_redis
    for _ in range(30):
        raw = get_redis().lpop("imsf:receipt-jobs")
        if raw:
            job = json.loads(raw)
            if job.get("receipt_id") == expected_receipt_id:
                return job
            # Earlier API tests intentionally leave unprocessed jobs behind;
            # discard those here so each worker test uses its own receipt.
            continue
        time.sleep(0.1)
    raise AssertionError("no matching job on imsf:receipt-jobs after upload")


class RecoveryCaptureRedis:
    def __init__(self):
        self.jobs = []

    def rpush(self, key, payload):
        self.jobs.append((key, json.loads(payload)))
        return 1


def test_stale_recovery_scan_requeues_lost_pending_job_once(db_engine):
    import worker.main as worker_main

    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    _pop_receipt_job(rid)  # simulate Redis losing the initial queued job
    with db_engine.begin() as conn:
        conn.execute(
            text("UPDATE receipts SET processing_started_at="
                 " now() - interval '11 minutes' WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        )

    capture = RecoveryCaptureRedis()
    assert worker_main.recover_stale_receipts(
        stale_seconds=600, limit=10, redis_client=capture) == 1
    assert len(capture.jobs) == 1
    key, job = capture.jobs[0]
    assert key == "imsf:receipt-jobs"
    assert job["receipt_id"] == rid
    assert job["household_id"] == hid
    assert job["attempts"] == 0
    assert job["recovery"] is True
    assert job["stale_recovery"] is True
    assert Path(job["image_path"]).exists()

    # recovery_enqueued_at is the scan marker: a repeated scan must not
    # flood Redis with copies of the same possibly-queued job.
    assert worker_main.recover_stale_receipts(
        stale_seconds=600, limit=10, redis_client=capture) == 0
    assert len(capture.jobs) == 1
    with db_engine.connect() as conn:
        assert conn.execute(
            text("SELECT recovery_enqueued_at IS NOT NULL"
                 " FROM receipts WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        ).scalar_one() is True


class RecoveryFailingRedis:
    def rpush(self, key, payload):
        raise ConnectionError("redis unavailable")


def test_stale_recovery_scan_does_not_mark_unenqueued_job(db_engine):
    import worker.main as worker_main

    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    _pop_receipt_job(rid)
    with db_engine.begin() as conn:
        conn.execute(
            text("UPDATE receipts SET processing_started_at="
                 " now() - interval '11 minutes' WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        )

    assert worker_main.recover_stale_receipts(
        stale_seconds=600, limit=10,
        redis_client=RecoveryFailingRedis()) == 0
    with db_engine.connect() as conn:
        assert conn.execute(
            text("SELECT recovery_enqueued_at FROM receipts WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        ).scalar_one() is None

    capture = RecoveryCaptureRedis()
    assert worker_main.recover_stale_receipts(
        stale_seconds=600, limit=10, redis_client=capture) == 1
    assert len(capture.jobs) == 1
    with db_engine.connect() as conn:
        assert conn.execute(
            text("SELECT recovery_enqueued_at IS NOT NULL"
                 " FROM receipts WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        ).scalar_one() is True


def test_stale_recovery_scan_ignores_fresh_and_terminal_receipts(db_engine):
    import worker.main as worker_main

    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    _pop_receipt_job(rid)
    capture = RecoveryCaptureRedis()
    assert worker_main.recover_stale_receipts(
        stale_seconds=600, limit=10, redis_client=capture) == 0

    with db_engine.begin() as conn:
        conn.execute(
            text("UPDATE receipts SET status='failed',"
                 " processing_started_at=now() - interval '1 hour'"
                 " WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        )
    assert worker_main.recover_stale_receipts(
        stale_seconds=600, limit=10, redis_client=capture) == 0
    assert capture.jobs == []


def test_stale_recovery_scan_uses_durable_object_key(db_engine):
    import worker.main as worker_main

    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    _pop_receipt_job(rid)
    object_key = f"receipts/{hid}/{rid}.png"
    with db_engine.begin() as conn:
        conn.execute(
            text("UPDATE receipts SET image_object_key=:key,"
                 " processing_started_at=now() - interval '16 minutes'"
                 " WHERE id=:rid"),
            {"key": object_key, "rid": uuid.UUID(rid)},
        )

    capture = RecoveryCaptureRedis()
    assert worker_main.recover_stale_receipts(
        stale_seconds=900, limit=10, redis_client=capture) == 1
    job = capture.jobs[0][1]
    assert job["image_object_key"] == object_key
    assert "image_path" not in job
    assert job["stale_recovery"] is True


def test_stale_recovery_job_can_claim_stuck_processing_receipt(
        db_engine, monkeypatch):
    import worker.main as worker_main

    monkeypatch.setenv("OCR_PROVIDER", "mock")
    monkeypatch.setattr(worker_main, "parse_receipt_text",
                        lambda *a, **k: json.loads(json.dumps(CANNED_PARSED)))
    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    _pop_receipt_job(rid)
    with db_engine.begin() as conn:
        conn.execute(
            text("UPDATE receipts SET status='processing',"
                 " processing_started_at=now() - interval '11 minutes'"
                 " WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        )

    capture = RecoveryCaptureRedis()
    assert worker_main.recover_stale_receipts(
        stale_seconds=600, limit=10, redis_client=capture) == 1
    job = capture.jobs[0][1]
    assert job["stale_recovery"] is True
    assert worker_main.process_job(job) == "completed"
    detail = client.get(f"/api/v2/receipts/{rid}", headers=SERVICE_HEADERS)
    assert detail.status_code == 200, detail.text
    assert detail.json()["status"] == "completed"
    assert detail.json()["inventory_created"] == 4
    with db_engine.connect() as conn:
        assert conn.execute(
            text("SELECT recovery_enqueued_at FROM receipts WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        ).scalar_one() is None


def test_upload_recovery_job_still_does_not_claim_processing_receipt(
        db_engine, monkeypatch):
    import worker.main as worker_main

    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    job = _pop_receipt_job(rid)
    job["recovery"] = True  # idempotent-upload recovery, not stale recovery
    with db_engine.begin() as conn:
        conn.execute(
            text("UPDATE receipts SET status='processing' WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        )

    def forbidden_ocr(_image_bytes):
        raise AssertionError(
            "upload recovery must not duplicate active processing")

    monkeypatch.setattr(worker_main, "run_ocr", forbidden_ocr)
    assert worker_main.process_job(job) == "processing"


def test_transient_ocr_failure_retries_bounded_and_preserves_receipt(db_engine, monkeypatch):
    import worker.main as worker_main
    from app.receipt_errors import OCR_UNAVAILABLE_MESSAGE

    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    job = _pop_receipt_job(rid)

    calls = []
    sleeps = []

    def failing_ocr(_image_bytes):
        calls.append(1)
        raise ConnectionError("ocr provider unavailable")

    class CaptureRedis:
        def __init__(self):
            self.jobs = []

        def rpush(self, key, payload):
            self.jobs.append((key, json.loads(payload)))
            return 1

    capture = CaptureRedis()

    def fake_sleep(seconds):
        # The retry must already be safe in Redis before backoff begins.
        assert len(capture.jobs) == len(sleeps) + 1
        sleeps.append(seconds)

    monkeypatch.setattr(worker_main, "run_ocr", failing_ocr)
    monkeypatch.setattr(worker_main.time, "sleep", fake_sleep)
    monkeypatch.setattr(worker_main, "get_redis", lambda: capture)

    assert worker_main.process_job(job) == "requeued"
    assert len(capture.jobs) == 1
    assert capture.jobs[0][1]["attempts"] == 1
    assert worker_main.process_job(capture.jobs[0][1]) == "requeued"
    assert len(capture.jobs) == 2
    assert capture.jobs[1][1]["attempts"] == 2
    assert worker_main.process_job(capture.jobs[1][1]) == "failed"

    assert len(calls) == 3, "expected initial attempt plus two bounded retries"
    assert sleeps == [5, 30]
    detail = client.get(f"/api/v2/receipts/{rid}", headers=SERVICE_HEADERS).json()
    assert detail["status"] == "failed"
    assert detail["error_message"] == OCR_UNAVAILABLE_MESSAGE
    assert "ConnectionError" not in detail["error_message"]
    assert detail["processed_at"] is not None
    assert detail["ocr_raw_text"] is None
    assert detail["lines"] == []


def test_recovery_job_does_not_restart_terminal_failed_receipt(
        db_engine, monkeypatch):
    import worker.main as worker_main

    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    job = _pop_receipt_job(rid)
    job["recovery"] = True
    with db_engine.begin() as conn:
        conn.execute(
            text("UPDATE receipts SET status='failed' WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        )

    calls = []

    def forbidden_ocr(_image_bytes):
        calls.append(1)
        raise AssertionError("recovery job must skip terminal failed receipt")

    monkeypatch.setattr(worker_main, "run_ocr", forbidden_ocr)
    assert worker_main.process_job(job) == "failed"
    assert calls == []


def test_recovery_job_skips_completed_receipt_before_reading_image(
        db_engine):
    import worker.main as worker_main

    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    job = _pop_receipt_job(rid)
    job["recovery"] = True
    job["image_path"] = "/tmp/imsf-receipts/definitely-missing.png"
    job.pop("image_object_key", None)
    with db_engine.begin() as conn:
        conn.execute(
            text("UPDATE receipts SET status='completed' WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        )

    assert worker_main.process_job(job) == "completed"
    with db_engine.connect() as conn:
        status, error = conn.execute(
            text("SELECT status, error_message FROM receipts WHERE id=:rid"),
            {"rid": uuid.UUID(rid)},
        ).first()
    assert status == "completed"
    assert error is None


def test_malformed_ocr_response_is_retried_as_provider_failure(db_engine, monkeypatch):
    import worker.main as worker_main

    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    job = _pop_receipt_job(rid)

    def malformed_ocr(_image_bytes):
        raise json.JSONDecodeError("Expecting value", "<html>", 0)

    class CaptureRedis:
        def __init__(self):
            self.jobs = []

        def rpush(self, key, payload):
            self.jobs.append((key, json.loads(payload)))
            return 1

    capture = CaptureRedis()
    monkeypatch.setattr(worker_main, "run_ocr", malformed_ocr)
    monkeypatch.setattr(worker_main.time, "sleep", lambda _seconds: None)
    monkeypatch.setattr(worker_main, "get_redis", lambda: capture)

    assert worker_main.process_job(job) == "requeued"
    assert len(capture.jobs) == 1
    assert capture.jobs[0][1]["attempts"] == 1
    detail = client.get(f"/api/v2/receipts/{rid}", headers=SERVICE_HEADERS).json()
    assert detail["status"] == "processing"
    assert detail["error_message"] is None


def test_retry_enqueue_failure_marks_failed_instead_of_stranding(db_engine, monkeypatch):
    import worker.main as worker_main
    from app.receipt_errors import OCR_QUEUE_UNAVAILABLE_MESSAGE

    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    job = _pop_receipt_job(rid)

    def failing_ocr(_image_bytes):
        raise ConnectionError("ocr provider unavailable")

    class FailingRedis:
        def rpush(self, *args, **kwargs):
            raise ConnectionError("redis unavailable")

    monkeypatch.setattr(worker_main, "run_ocr", failing_ocr)
    monkeypatch.setattr(worker_main.time, "sleep", lambda _seconds: None)
    monkeypatch.setattr(worker_main, "get_redis", lambda: FailingRedis())

    assert worker_main.process_job(job) == "failed"
    detail = client.get(f"/api/v2/receipts/{rid}", headers=SERVICE_HEADERS).json()
    assert detail["status"] == "failed"
    assert detail["error_message"] == OCR_QUEUE_UNAVAILABLE_MESSAGE
    assert detail["processed_at"] is not None


def test_empty_ocr_text_gets_clear_failure_after_bounded_retries(db_engine, monkeypatch):
    import worker.main as worker_main
    from app.receipt_errors import OCR_EMPTY_TEXT_MESSAGE

    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    job = _pop_receipt_job(rid)
    job["attempts"] = 2  # final attempt: assert terminal copy without retrying

    monkeypatch.setattr(
        worker_main, "run_ocr",
        lambda _image_bytes: {"raw_text": " \n", "fields": {}},
    )
    assert worker_main.process_job(job) == "failed"
    detail = client.get(f"/api/v2/receipts/{rid}", headers=SERVICE_HEADERS).json()
    assert detail["status"] == "failed"
    assert detail["error_message"] == OCR_EMPTY_TEXT_MESSAGE


def test_rapidocr_missing_package_is_configuration_failure_without_retry(
        db_engine, monkeypatch):
    import worker.main as worker_main
    from app.ocr_rapidocr import RapidOCRNotConfiguredError
    from app.receipt_errors import OCR_NOT_CONFIGURED_MESSAGE

    def missing_rapidocr(_image_bytes):
        raise RapidOCRNotConfiguredError("synthetic missing package")

    class CaptureRedis:
        def __init__(self):
            self.jobs = []

        def rpush(self, key, payload):
            self.jobs.append((key, json.loads(payload)))
            return 1

    capture = CaptureRedis()
    monkeypatch.setattr(worker_main, "run_ocr", missing_rapidocr)
    monkeypatch.setattr(worker_main, "get_redis", lambda: capture)

    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    job = _pop_receipt_job(rid)

    assert worker_main.process_job(job) == "failed"
    assert capture.jobs == []
    detail = client.get(f"/api/v2/receipts/{rid}", headers=SERVICE_HEADERS).json()
    assert detail["status"] == "failed"
    assert detail["error_message"] == OCR_NOT_CONFIGURED_MESSAGE


def test_structuring_failure_needs_review_preserves_raw_text_without_retry(
        db_engine, monkeypatch):
    import worker.main as worker_main
    from app.ocr import MOCK_OCR_TEXT
    from app.receipt_errors import STRUCTURING_PARSE_FAILURE_MESSAGE
    from app.receipt_structuring import ReceiptStructuringError

    monkeypatch.setenv("OCR_PROVIDER", "mock")

    def failing_parse(*args, **kwargs):
        raise ReceiptStructuringError("synthetic parse failure")

    class CaptureRedis:
        def __init__(self):
            self.jobs = []

        def rpush(self, key, payload):
            self.jobs.append((key, json.loads(payload)))
            return 1

    capture = CaptureRedis()
    monkeypatch.setattr(worker_main, "parse_receipt_text", failing_parse)
    monkeypatch.setattr(worker_main, "get_redis", lambda: capture)

    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    job = _pop_receipt_job(rid)

    assert worker_main.process_job(job) == "needs_review"
    assert capture.jobs == [], "structuring failure must not requeue the job"

    detail = client.get(f"/api/v2/receipts/{rid}", headers=SERVICE_HEADERS).json()
    assert detail["status"] == "needs_review"
    assert detail["error_message"] == STRUCTURING_PARSE_FAILURE_MESSAGE
    assert detail["ocr_raw_text"] == MOCK_OCR_TEXT
    assert detail["processed_at"] is not None
    assert detail["lines"] == []

    receipt_uuid = uuid.UUID(rid)
    with db_engine.connect() as conn:
        inventory_count = conn.execute(
            text("SELECT count(*) FROM inventory_items WHERE receipt_id=:rid"),
            {"rid": receipt_uuid},
        ).scalar_one()
        transaction_count = conn.execute(
            text("SELECT count(*) FROM transactions WHERE receipt_id=:rid"),
            {"rid": receipt_uuid},
        ).scalar_one()
    assert inventory_count == 0
    assert transaction_count == 0

    # The zero upload-time total is not a dead end: once the user supplies
    # the full corrected line set, confirm treats its sum as the human-approved
    # total and creates the same inventory/ledger side effects as a normal
    # review confirmation.
    confirm = client.post(
        f"/api/v2/receipts/{rid}/confirm",
        json={"lines": [{
            "line_id": None,
            "raw_name": "鸡蛋",
            "quantity": 1,
            "unit": "盒",
            "price": 12.80,
            "is_stock_item": True,
        }]},
        headers=SERVICE_HEADERS)
    assert confirm.status_code == 200, confirm.text
    confirmed = confirm.json()
    assert confirmed["status"] == "completed"
    assert confirmed["total_amount"] == 12.80
    with db_engine.connect() as conn:
        ledger_amount = conn.execute(
            text("SELECT amount FROM transactions WHERE receipt_id=:rid"),
            {"rid": receipt_uuid},
        ).scalar_one()
    assert float(ledger_amount) == 12.80


def test_worker_heuristic_provider_completes_mock_receipt_without_qwen(
        db_engine, monkeypatch):
    import worker.main as worker_main

    monkeypatch.setenv("OCR_PROVIDER", "mock")
    monkeypatch.setenv("STRUCTURING_PROVIDER", "heuristic")
    hid = mk_household()
    r = upload_fixture(hid)
    assert r.status_code == 202, r.text
    rid = r.json()["id"]
    job = _pop_receipt_job(rid)

    assert worker_main.process_job(job) == "completed"
    detail = client.get(f"/api/v2/receipts/{rid}", headers=SERVICE_HEADERS).json()
    assert detail["store_name"] == "永辉超市"
    assert detail["total_amount"] == 56.10
    assert detail["ocr_raw_text"]
    assert len(detail["lines"]) == 4
    assert detail["inventory_created"] == 4
    assert all(line["is_stock_item"] for line in detail["lines"])


# --- worker heartbeat --------------------------------------------------------

def test_write_worker_heartbeat_sets_short_lived_redis_key():
    import worker.main as worker_main
    from app.db import RECEIPT_WORKER_HEARTBEAT_KEY, get_redis

    redis_client = get_redis()
    redis_client.delete(RECEIPT_WORKER_HEARTBEAT_KEY)
    try:
        at = worker_main.write_worker_heartbeat(redis_client)
        assert redis_client.get(RECEIPT_WORKER_HEARTBEAT_KEY) == at
        ttl = redis_client.ttl(RECEIPT_WORKER_HEARTBEAT_KEY)
        assert 0 < ttl <= 30
    finally:
        redis_client.delete(RECEIPT_WORKER_HEARTBEAT_KEY)


# --- OCR failure path: worker stays alive ----------------------------------

def test_ocr_failure_worker_stays_alive(db_engine):
    from app.db import get_redis
    redis_client = get_redis()
    redis_client.delete("imsf:receipt-jobs")

    env = dict(os.environ)
    env["DATABASE_URL"] = _test_url()
    env["OCR_PROVIDER"] = "baidu"
    env.pop("BAIDU_API_KEY", None)
    env.pop("BAIDU_SECRET_KEY", None)
    env["IMSF_SERVICE_TOKEN"] = os.environ["IMSF_SERVICE_TOKEN"]
    env["PYTHONPATH"] = str(REPO_ROOT)

    proc = subprocess.Popen(
        [sys.executable, "-m", "worker.main"],
        cwd=str(REPO_ROOT), env=env,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        time.sleep(3)  # let the worker connect to Redis
        assert proc.poll() is None, "worker died on startup"
        from app.db import RECEIPT_WORKER_HEARTBEAT_KEY
        assert redis_client.get(RECEIPT_WORKER_HEARTBEAT_KEY)
        assert redis_client.ttl(RECEIPT_WORKER_HEARTBEAT_KEY) > 0
        hid = mk_household()
        r = upload_fixture(hid)
        assert r.status_code == 202, r.text
        rid = r.json()["id"]
        deadline = time.time() + 90
        status, error = None, None
        while time.time() < deadline:
            d = client.get(f"/api/v2/receipts/{rid}", headers=SERVICE_HEADERS)
            status, error = d.json()["status"], d.json().get("error_message")
            if status == "failed":
                break
            time.sleep(2)
        assert status == "failed", f"receipt never failed (last={status})"
        from app.receipt_errors import OCR_NOT_CONFIGURED_MESSAGE
        assert error == OCR_NOT_CONFIGURED_MESSAGE, error
        assert proc.poll() is None, "worker died after the bad job"
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
