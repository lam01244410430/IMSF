"""Receipt endpoints (design §5.1, including POST .../confirm — Step 3).

- POST /api/v2/receipts: multipart validated image bytes (real jpg/png/webp
  matching the extension, buffered with a hard 10MB in-memory cap),
  household_id, optional store_name / purchased_at. Saves the image to
  durable object storage when configured, otherwise to
  /var/lib/imsf/receipts/{household_id}/{receipt_id}.{ext} (dirs
  0755), pushes a job to Redis, returns 202 {id, status: "pending"}.
  Supports Idempotency-Key for 24h; Redis is the fast path while the
  receipt row's hashed key and partial unique index atomically prevent
  concurrent duplicates when Redis is unavailable or evicted. total_amount is NOT taken
  from the client (§5.2) — the row is inserted with 0.00 and the worker
  fills the real total from OCR+Qwen. If the initial queue enqueue fails,
  the receipt and image are kept pending with a user-facing delayed-copy
  message so the worker recovery scan can enqueue the missing job after
  Valkey/Redis recovers; a concurrently accepted job is never overwritten.
- GET /api/v2/receipts: list, household-scoped, status filter, limit/offset.
- GET /api/v2/receipts/{id}: detail + lines + inventory_created.
- GET /api/v2/receipts/{id}/image: same-household only (else 403).
- POST /api/v2/receipts/{id}/reprocess: failed/needs_review only (else
  409). Does not clear the existing OCR text or line set when resetting the
  receipt to pending; the line set stays as the last known-good review data
  until the worker atomically replaces it after OCR and structuring succeed,
  while a fresh OCR sample replaces the text as soon as OCR succeeds.
  Completed receipts are never
  reprocessed because inventory + ledger already exist.
- POST /api/v2/receipts/{id}/confirm (§5.1, §5.4): only when status =
  needs_review, else 409. Body {lines: [{line_id, quantity, unit,
  price, is_stock_item, raw_name?, canonical_name?}]}. The submitted
  lines are the receipt's full corrected line set: existing IDs are
  updated, omitted existing lines are deleted, and line_id=null inserts
  a user-added line (raw_name required). canonical_name optionally maps
  a line to an existing master ingredient; explicitly sending it null
  clears/re-resolves the mapping, while omitting it preserves the stored
  mapping for older clients. Optional base_line_ids are an
  optimistic-concurrency guard against overwriting a line set changed by
  another review session (mismatch → 409). Applies the corrections,
  re-runs the §6.4 reconciliation on the corrected lines; if it passes,
  creates inventory_items for is_stock_item lines (same expiry logic as
  the worker) and marks completed; if it still fails, stays needs_review
  with the updated error_message and the corrected lines saved. The
  whole confirm (lines update + inventory creation + status change)
  runs in ONE database transaction.
"""

import hashlib
import io
import json
import logging
import os
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field
from PIL import Image, UnidentifiedImageError
from redis.exceptions import RedisError
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from starlette.concurrency import run_in_threadpool

from app.auth import Identity, require_auth, require_household_member, require_receipt_household
from app.db import (IDEMPOTENCY_PREFIX, IDEMPOTENCY_TTL_SECONDS, QUEUE_KEY,
                    get_engine, get_redis)
from app.ledger import insert_receipt_transaction
from app.numeric_validation import fits_numeric_10_2
from app.rag import shelf_life_days_for
from app.receipt_errors import OCR_QUEUE_DELAYED_MESSAGE
from app.receipt_image_store import (ReceiptImageNotFoundError,
                                     ReceiptImageStoreError,
                                     delete_object_image, object_image_exists,
                                     object_storage_enabled,
                                     put_object_image, read_object_image,
                                     receipt_object_key)
from app.reconcile import (check_reconciliation, insert_inventory_item,
                           normalize_name, resolve_canonical)

log = logging.getLogger("imsf-api-receipts")

router = APIRouter(prefix="/api/v2/receipts", tags=["receipts"])

MAX_IMAGE_BYTES = 10 * 1024 * 1024
ALLOWED_EXT = {".jpg": "image/jpeg", ".jpeg": "image/jpeg",
               ".png": "image/png", ".webp": "image/webp"}
EXPECTED_IMAGE_FORMAT = {".jpg": "JPEG", ".jpeg": "JPEG",
                         ".png": "PNG", ".webp": "WEBP"}


def validate_receipt_image(content: bytes, ext: str) -> bool:
    """Return whether bytes are a bounded image matching the claimed extension."""
    try:
        with Image.open(io.BytesIO(content)) as probe:
            detected = probe.format
            width, height = probe.size
            if width < 1 or height < 1:
                return False
            max_pixels = Image.MAX_IMAGE_PIXELS or 0
            if max_pixels and width * height > max_pixels:
                return False
            probe.verify()
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError,
            Image.DecompressionBombError):
        return False
    return detected == EXPECTED_IMAGE_FORMAT.get(ext)


def _receipt_worker_enabled() -> bool:
    configured = os.environ.get("RECEIPT_WORKER_ENABLED")
    if configured is not None and not configured.strip():
        configured = None
    explicitly_enabled = configured is not None and \
        configured.strip().lower() in ("1", "true", "yes", "on")
    if configured is not None and not explicitly_enabled:
        return False
    if os.environ.get("ALTARE") == "1":
        # Altare filesystems are ephemeral and separate per process. Do not
        # accept receipt work there until both the worker rollout and durable
        # object storage are deliberately configured.
        return explicitly_enabled and object_storage_enabled()
    # Legacy single-host deployments keep the historical enabled default;
    # explicit RECEIPT_WORKER_ENABLED=0 above still disables them.
    return True


def _require_receipt_worker() -> None:
    if not _receipt_worker_enabled():
        raise HTTPException(
            status_code=503,
            detail="票据识别服务尚未在此部署环境启用，请稍后再试。")


def _storage_dir() -> Path:
    return Path(os.environ.get("RECEIPT_STORAGE_DIR", "/var/lib/imsf/receipts"))


def _idempotency_key_hash(client_key: str) -> str:
    return hashlib.sha256(client_key.encode("utf-8")).hexdigest()


def _receipt_row(row) -> dict:
    return {
        "id": str(row[0]), "household_id": str(row[1]),
        "uploaded_by_user_id": str(row[2]) if row[2] else None,
        "image_url": row[3], "store_name": row[4],
        "purchased_at": row[5].isoformat() if row[5] else None,
        "total_amount": float(row[6]), "currency": row[7],
        "status": row[8], "ocr_raw_text": row[9],
        "error_message": row[10],
        "processed_at": row[11].isoformat() if row[11] else None,
        "created_at": row[12].isoformat() if row[12] else None,
        "updated_at": row[13].isoformat() if row[13] else None,
        "processing_started_at": row[14].isoformat() if row[14] else None,
    }


_RECEIPT_COLS = ("id, household_id, uploaded_by_user_id, image_url,"
                 " store_name, purchased_at, total_amount, currency,"
                 " status, ocr_raw_text, error_message, processed_at,"
                 " created_at, updated_at, processing_started_at")
_RECEIPT_IDEMPOTENCY_COLS = (_RECEIPT_COLS + ", image_object_key,"
                             " recovery_enqueued_at")


def _receipt_image_reference(household_id, receipt_id, object_key):
    if object_key:
        return {"image_object_key": object_key}
    candidates = sorted((_storage_dir() / str(household_id)).glob(
        f"{receipt_id}.*"))
    if not candidates:
        return None
    return {"image_path": str(candidates[0])}


def _recovery_stale_seconds() -> int:
    try:
        value = int(os.environ.get("RECEIPT_RECOVERY_STALE_SECONDS", "900"))
    except ValueError:
        return 900
    return value if value > 0 else 900


def _recovery_copy_due(recovery_enqueued_at) -> bool:
    if recovery_enqueued_at is None:
        return True
    if recovery_enqueued_at.tzinfo is None:
        recovery_enqueued_at = recovery_enqueued_at.replace(tzinfo=timezone.utc)
    cutoff = datetime.now(timezone.utc) - timedelta(
        seconds=_recovery_stale_seconds())
    return recovery_enqueued_at < cutoff


async def _cleanup_unreferenced_image(object_key: str | None,
                                      image_path: str | None) -> None:
    """Best-effort cleanup for an image whose receipt insert rolled back."""
    try:
        if object_key:
            await run_in_threadpool(delete_object_image, object_key)
        elif image_path:
            Path(image_path).unlink(missing_ok=True)
    except Exception as exc:  # noqa: BLE001 — cleanup must not fail the retry
        log.warning("unreferenced receipt image cleanup failed: %s", exc)


def _existing_receipt_response(row, redis_client) -> dict:
    """Return an idempotent retry, recovering a receipt whose job was lost.

    A retry cannot distinguish a lost initial ``rpush`` from a job that is
    merely waiting. Recovery copies are safe to duplicate because the worker
    claims them only while the receipt is still pending; they skip once the
    original starts or reaches a terminal state. The durable recovery marker
    rate-limits those copies so repeated client retries cannot fill the queue.
    """
    if row[8] == "pending" and _recovery_copy_due(row[16]):
        image_ref = _receipt_image_reference(row[1], row[0], row[15])
        if image_ref is None:
            log.warning("receipt=%s idempotent retry cannot find image",
                        row[0])
        else:
            try:
                redis_client.rpush(QUEUE_KEY, json.dumps({
                    "receipt_id": str(row[0]),
                    "household_id": str(row[1]),
                    "attempts": 0,
                    "recovery": True,
                    **image_ref,
                }))
            except Exception as exc:  # noqa: BLE001 — best-effort recovery
                log.warning("receipt=%s idempotent retry requeue failed: %s",
                            row[0], exc)
            else:
                try:
                    with get_engine().begin() as conn:
                        conn.execute(
                            text("UPDATE receipts SET recovery_enqueued_at=now()"
                                 " WHERE id=:rid AND status='pending'"),
                            {"rid": row[0]},
                        )
                except Exception as exc:  # noqa: BLE001 — duplicate is safe
                    log.warning("receipt=%s retry recovery marker failed: %s",
                                row[0], exc)
    return {"id": str(row[0]), "status": row[8]}


class ConfirmLine(BaseModel):
    line_id: uuid.UUID | None = None
    quantity: Decimal
    unit: str
    price: Decimal
    is_stock_item: bool
    raw_name: str | None = None
    canonical_name: str | None = None


class ConfirmBody(BaseModel):
    lines: list[ConfirmLine] = Field(min_length=1)
    # Optional optimistic-concurrency guard: ids of the server-side line set
    # the client's draft was built from. First-party clients send it; older
    # clients may omit it for backwards compatibility.
    base_line_ids: list[uuid.UUID] | None = None


def _load_master_map(conn) -> dict[str, dict]:
    rows = conn.execute(
        text("SELECT id, canonical_name, default_storage_zone,"
             " default_shelf_life_days FROM master_ingredients")
    ).all()
    return {
        normalize_name(r[1]): {"id": r[0], "name": r[1], "zone": r[2],
                               "shelf_life": r[3]}
        for r in rows
    }


def _load_alias_map(conn, master_map: dict[str, dict]) -> dict[str, dict]:
    by_id = {entry["id"]: entry for entry in master_map.values()}
    rows = conn.execute(
        text("SELECT alias, master_ingredient_id"
             " FROM master_ingredient_aliases")
    ).all()
    alias_map: dict[str, dict] = {}
    for alias, ingredient_id in rows:
        entry = by_id.get(ingredient_id)
        if entry is not None:
            alias_map[normalize_name(alias)] = entry
    return alias_map


@router.post("", status_code=202)
async def upload_receipt(
    request: Request,
    household_id: uuid.UUID = Form(...),
    image: UploadFile = File(...),
    store_name: str | None = Form(None),
    purchased_at: str | None = Form(None),
    ident: Identity = Depends(require_auth),
):
    require_household_member(household_id, ident)
    _require_receipt_worker()
    filename = (image.filename or "").lower()
    ext = Path(filename).suffix
    if ext not in ALLOWED_EXT:
        raise HTTPException(
            status_code=400,
            detail="Image must be jpg, png or webp")
    if store_name is not None:
        store_name = store_name.strip()
        if not store_name:
            store_name = None
        elif len(store_name) > 200:
            raise HTTPException(
                status_code=400,
                detail="store_name must be at most 200 characters")
    content = await image.read(MAX_IMAGE_BYTES + 1)
    if len(content) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=400,
                            detail="Image exceeds 10MB")
    if not content:
        raise HTTPException(status_code=400, detail="Empty image")
    if not validate_receipt_image(content, ext):
        raise HTTPException(
            status_code=400,
            detail="Image must be a valid jpg, png or webp file matching"
                   " its extension")

    # Idempotency: same key + household within 24h -> same receipt. Redis is
    # the fast path; the database hash + unique index is the atomic authority
    # when concurrent retries pass the Redis check together.
    idem_key = request.headers.get("Idempotency-Key")
    redis_client = get_redis()
    idem_redis_key = None
    idem_hash = None
    engine = get_engine()
    if idem_key:
        idem_redis_key = f"{IDEMPOTENCY_PREFIX}{household_id}:{idem_key}"
        idem_hash = _idempotency_key_hash(idem_key)
        try:
            existing = redis_client.get(idem_redis_key)
        except RedisError as exc:
            # The database copy below is authoritative enough to serve the
            # retry; Redis being down must not turn it into a 500.
            log.warning("receipt idempotency redis lookup failed: %s", exc)
            existing = None
        if existing:
            with engine.connect() as conn:
                row = conn.execute(
                    text(f"SELECT {_RECEIPT_IDEMPOTENCY_COLS} FROM receipts"
                         " WHERE id=:rid"
                         " AND created_at > now() - interval '24 hours'"),
                    {"rid": uuid.UUID(existing)},
                ).first()
            if row:
                return _existing_receipt_response(row, redis_client)
        with engine.connect() as conn:
            row = conn.execute(
                text(f"SELECT {_RECEIPT_IDEMPOTENCY_COLS} FROM receipts"
                     " WHERE household_id=:h"
                     " AND idempotency_key_hash=:hash"
                     " AND created_at > now() - interval '24 hours'"),
                {"h": household_id, "hash": idem_hash},
            ).first()
        if row:
            return _existing_receipt_response(row, redis_client)
        # Expire old metadata before writing the new image so normal reuse
        # after 24h does not depend on the unique-violation recovery path.
        with engine.begin() as conn:
            conn.execute(
                text("UPDATE receipts SET idempotency_key_hash=NULL"
                     " WHERE household_id=:h"
                     " AND idempotency_key_hash=:hash"
                     " AND created_at <= now() - interval '24 hours'"),
                {"h": household_id, "hash": idem_hash},
            )

    with engine.connect() as conn:
        currency = conn.execute(
            text("SELECT default_currency FROM households WHERE id=:h"),
            {"h": household_id},
        ).scalar_one()
    purchased_dt = None
    if purchased_at:
        try:
            purchased_dt = datetime.fromisoformat(purchased_at)
        except ValueError:
            raise HTTPException(status_code=400,
                                detail="purchased_at must be ISO 8601")

    receipt_id = uuid.uuid4()
    object_key = None
    image_path = None
    if object_storage_enabled():
        object_key = receipt_object_key(household_id, receipt_id, ext)
        try:
            await run_in_threadpool(
                put_object_image, object_key, content, ALLOWED_EXT[ext])
        except ReceiptImageStoreError as exc:
            raise HTTPException(
                status_code=503,
                detail="收据图片存储服务暂时不可用，请稍后再试。") from exc
    else:
        dest_dir = _storage_dir() / str(household_id)
        try:
            dest_dir.mkdir(mode=0o755, parents=True, exist_ok=True)
            dest = dest_dir / f"{receipt_id}{ext}"
            dest.write_bytes(content)
            os.chmod(dest, 0o644)
        except OSError as exc:
            raise HTTPException(
                status_code=503,
                detail="收据图片存储服务暂时不可用，请稍后再试。") from exc
        image_path = str(dest)

    insert_params = {
        "id": receipt_id, "h": household_id, "u": ident.user_id,
        "url": f"/api/v2/receipts/{receipt_id}/image",
        "object_key": object_key, "idem_hash": idem_hash,
        "store": store_name, "purchased": purchased_dt,
        "cur": currency,
    }
    for attempt in range(2):
        try:
            with engine.begin() as conn:
                conn.execute(
                    text("INSERT INTO receipts (id, household_id,"
                         " uploaded_by_user_id, image_url, image_object_key,"
                         " idempotency_key_hash, store_name, purchased_at,"
                         " total_amount, currency, status,"
                         " processing_started_at)"
                         " VALUES (:id, :h, :u, :url, :object_key, :idem_hash,"
                         " :store, :purchased, 0, :cur, 'pending', now())"),
                    insert_params,
                )
            break
        except IntegrityError as exc:
            diag = getattr(exc.orig, "diag", None)
            constraint = getattr(diag, "constraint_name", None)
            if (constraint != "ux_receipts_household_idempotency"
                    or not idem_hash):
                # An IntegrityError means this request's insert rolled back;
                # its random receipt id can never become referenced later.
                await _cleanup_unreferenced_image(object_key, image_path)
                raise
            # A concurrent request won the unique insert race. Return the
            # same fresh receipt instead of creating a duplicate row or
            # queueing a second OCR job. Storage has no transaction joining
            # it to the database insert, so the losing request cleans up its
            # own unreferenced image on a best-effort basis.
            with engine.connect() as conn:
                row = conn.execute(
                    text(f"SELECT {_RECEIPT_IDEMPOTENCY_COLS} FROM receipts"
                         " WHERE household_id=:h"
                         " AND idempotency_key_hash=:hash"
                         " AND created_at > now() - interval '24 hours'"),
                    {"h": household_id, "hash": idem_hash},
                ).first()
            if row:
                # This request's insert rolled back, so the object/file it
                # wrote under its own unused receipt id can never be
                # referenced.
                await _cleanup_unreferenced_image(object_key, image_path)
                return _existing_receipt_response(row, redis_client)
            if attempt == 1:
                await _cleanup_unreferenced_image(object_key, image_path)
                raise
            # Lazy expiry: the hash remains on the old receipt until the key
            # is genuinely reused. Clearing only the expired metadata keeps
            # the receipt itself intact and lets the new insert retry once.
            with engine.begin() as conn:
                conn.execute(
                    text("UPDATE receipts SET idempotency_key_hash=NULL"
                         " WHERE household_id=:h"
                         " AND idempotency_key_hash=:hash"
                         " AND created_at <= now() - interval '24 hours'"),
                    {"h": household_id, "hash": idem_hash},
                )
    if idem_redis_key:
        try:
            redis_client.set(idem_redis_key, str(receipt_id),
                             ex=IDEMPOTENCY_TTL_SECONDS)
        except Exception as exc:  # noqa: BLE001 — idempotency is best-effort
            log.warning("receipt=%s idempotency key store failed: %s",
                        receipt_id, exc)
    try:
        job = {
            "receipt_id": str(receipt_id),
            "household_id": str(household_id),
            "attempts": 0,
        }
        if object_key:
            job["image_object_key"] = object_key
        else:
            job["image_path"] = image_path
        redis_client.rpush(QUEUE_KEY, json.dumps(job))
    except Exception as exc:  # noqa: BLE001 — keep the receipt recoverable
        log.error("receipt=%s initial queue enqueue failed: %s",
                  receipt_id, exc)
        with engine.begin() as conn:
            updated = conn.execute(
                text("UPDATE receipts SET error_message=:msg,"
                     " updated_at=now() WHERE id=:rid AND status='pending'"),
                {"msg": OCR_QUEUE_DELAYED_MESSAGE, "rid": receipt_id},
            ).rowcount
            current_status = "pending"
            if not updated:
                # Redis can lose the reply after accepting the job. If the
                # worker already moved the receipt beyond pending, keep that
                # newer state instead of overwriting it with delayed-copy
                # metadata for an enqueue that may actually have succeeded.
                current_status = conn.execute(
                    text("SELECT status FROM receipts WHERE id=:rid"),
                    {"rid": receipt_id},
                ).scalar_one()
        return {"id": str(receipt_id), "status": current_status}
    return {"id": str(receipt_id), "status": "pending"}


@router.get("")
def list_receipts(household_id: uuid.UUID = Query(...),
                  status: str | None = Query(None),
                  limit: int = Query(20, ge=1, le=100),
                  offset: int = Query(0, ge=0),
                  ident: Identity = Depends(require_auth)):
    require_household_member(household_id, ident)
    if status and status not in ("pending", "processing", "completed",
                                 "failed", "needs_review"):
        raise HTTPException(status_code=400, detail="Invalid status filter")
    engine = get_engine()
    with engine.connect() as conn:
        if status:
            rows = conn.execute(
                text(f"SELECT {_RECEIPT_COLS} FROM receipts"
                     " WHERE household_id=:h AND status=:s"
                     " ORDER BY created_at DESC LIMIT :lim OFFSET :off"),
                {"h": household_id, "s": status, "lim": limit, "off": offset},
            ).all()
        else:
            rows = conn.execute(
                text(f"SELECT {_RECEIPT_COLS} FROM receipts"
                     " WHERE household_id=:h"
                     " ORDER BY created_at DESC LIMIT :lim OFFSET :off"),
                {"h": household_id, "lim": limit, "off": offset},
            ).all()
    return [_receipt_row(r) for r in rows]


@router.get("/{receipt_id}")
def get_receipt(receipt_id: uuid.UUID,
                ident: Identity = Depends(require_auth)):
    engine = get_engine()
    with engine.connect() as conn:
        row = conn.execute(
            text(f"SELECT {_RECEIPT_COLS}, total_amount_present"
                 " FROM receipts WHERE id=:rid"),
            {"rid": receipt_id},
        ).first()
        if not row:
            raise HTTPException(status_code=404, detail="Receipt not found")
        require_receipt_household(uuid.UUID(str(row[1])), ident)
        lines = conn.execute(
            text("SELECT l.id, l.line_no, l.raw_name, l.quantity, l.unit,"
                 " l.price, l.currency, l.canonical_ingredient_id,"
                 " m.canonical_name, l.is_stock_item"
                 " FROM receipt_lines l"
                 " LEFT JOIN master_ingredients m"
                 "   ON m.id = l.canonical_ingredient_id"
                 " WHERE l.receipt_id=:rid ORDER BY l.line_no"),
            {"rid": receipt_id},
        ).all()
        inventory_created = conn.execute(
            text("SELECT count(*) FROM inventory_items"
                 " WHERE receipt_id=:rid"),
            {"rid": receipt_id},
        ).scalar_one()
    out = _receipt_row(row)
    out["total_amount_present"] = bool(row[15])
    out["lines"] = [{
        "id": str(ln[0]), "line_no": ln[1], "raw_name": ln[2],
        "quantity": float(ln[3]), "unit": ln[4], "price": float(ln[5]),
        "currency": ln[6],
        "canonical_ingredient_id": str(ln[7]) if ln[7] else None,
        "canonical_name": ln[8], "is_stock_item": ln[9],
    } for ln in lines]
    out["inventory_created"] = inventory_created
    return out


@router.post("/{receipt_id}/reprocess", status_code=202)
def reprocess_receipt(receipt_id: uuid.UUID,
                      ident: Identity = Depends(require_auth)):
    """Queue the same image for a fresh OCR/Qwen pass.

    Only failed and needs_review receipts are eligible. The existing line
    set remains in place as the last known-good review data until the worker
    successfully parses the fresh pass; it is then replaced atomically inside
    the worker's write transaction. OCR text is not cleared at enqueue time:
    an OCR failure leaves the prior sample intact, while a successful fresh
    OCR pass replaces it before structuring. Completed receipts are rejected:
    their inventory and ledger row are user-visible side effects, not retry
    state.
    """
    _require_receipt_worker()
    engine = get_engine()
    with engine.begin() as conn:
        row = conn.execute(
            text("SELECT household_id, status, ocr_raw_text, error_message,"
                 " processed_at, processing_started_at, image_object_key,"
                 " recovery_enqueued_at"
                 " FROM receipts WHERE id=:rid FOR UPDATE"),
            {"rid": receipt_id},
        ).first()
        if not row:
            raise HTTPException(status_code=404, detail="Receipt not found")
        require_receipt_household(uuid.UUID(str(row[0])), ident)
        if row[1] not in ("failed", "needs_review"):
            raise HTTPException(
                status_code=409,
                detail=f"Cannot reprocess a receipt with status"
                       f" '{row[1]}' (must be 'failed' or"
                       " 'needs_review')")
        side_effects = conn.execute(
            text("SELECT"
                 " (SELECT count(*) FROM inventory_items"
                 "  WHERE receipt_id=:rid),"
                 " (SELECT count(*) FROM transactions"
                 "  WHERE receipt_id=:rid)"),
            {"rid": receipt_id},
        ).first()
        if side_effects and (side_effects[0] or side_effects[1]):
            # Should be unreachable for a consistent receipt state, but do
            # not delete lines under existing inventory/ledger side effects.
            raise HTTPException(
                status_code=409,
                detail="Cannot reprocess a receipt that already created"
                       " inventory or ledger entries")
        object_key = row[6]
        image_ref = {}
        if object_key:
            try:
                exists = object_image_exists(object_key)
            except ReceiptImageStoreError as exc:
                raise HTTPException(
                    status_code=503,
                    detail="收据图片存储服务暂时不可用，请稍后再试。") from exc
            if not exists:
                raise HTTPException(
                    status_code=409,
                    detail="Receipt image file is missing; upload the receipt"
                           " again")
            image_ref = {"image_object_key": object_key}
        else:
            candidates = sorted((_storage_dir() / str(row[0])).glob(
                f"{receipt_id}.*"))
            if not candidates:
                # Raising inside this transaction rolls the reset back too: a
                # missing image must not destroy the reviewable line set.
                raise HTTPException(
                    status_code=409,
                    detail="Receipt image file is missing; upload the receipt"
                           " again")
            image_ref = {"image_path": str(candidates[0])}
        conn.execute(
            text("UPDATE receipts SET status='pending',"
                 " error_message=NULL,"
                 " processed_at=NULL, processing_started_at=now(),"
                 " recovery_enqueued_at=NULL, updated_at=now()"
                 " WHERE id=:rid"),
            {"rid": receipt_id},
        )
        household_id = row[0]
    try:
        job = {
            "receipt_id": str(receipt_id),
            "household_id": str(household_id),
            "attempts": 0,
            **image_ref,
        }
        get_redis().rpush(QUEUE_KEY, json.dumps(job))
    except Exception as exc:
        # Redis is outside the DB transaction, so compensate explicitly by
        # restoring the review state before returning an error. The line set
        # itself was never deleted, so there is nothing further to rebuild.
        with engine.begin() as conn:
            conn.execute(
                text("UPDATE receipts SET status=:status,"
                     " ocr_raw_text=:ocr, error_message=:error,"
                     " processed_at=:processed,"
                     " processing_started_at=:started,"
                     " recovery_enqueued_at=:recovery_enqueued,"
                     " updated_at=now()"
                     " WHERE id=:rid AND status='pending'"),
                {"status": row[1], "ocr": row[2], "error": row[3],
                 "processed": row[4], "started": row[5],
                 "recovery_enqueued": row[7], "rid": receipt_id},
            )
        raise HTTPException(
            status_code=503,
            detail="Could not queue receipt reprocessing") from exc
    return {"id": str(receipt_id), "status": "pending"}


@router.post("/{receipt_id}/confirm")
def confirm_receipt(receipt_id: uuid.UUID,
                    body: ConfirmBody,
                    ident: Identity = Depends(require_auth)):
    """§5.1 confirm: only when status = needs_review, else 409 (§5.4).

    Applies the corrected lines, re-runs the §6.4 reconciliation on
    ALL lines of the receipt (corrected + untouched), and either
    creates inventory + completes, or stays needs_review with the
    updated error_message. One transaction for the whole confirm.
    """
    engine = get_engine()
    with engine.begin() as conn:
        row = conn.execute(
            text(f"SELECT {_RECEIPT_COLS}, total_amount_present"
                 " FROM receipts WHERE id=:rid FOR UPDATE"),
            {"rid": receipt_id},
        ).first()
        if not row:
            raise HTTPException(status_code=404, detail="Receipt not found")
        require_receipt_household(uuid.UUID(str(row[1])), ident)
        if row[8] != "needs_review":
            raise HTTPException(
                status_code=409,
                detail=f"Cannot confirm a receipt with status"
                       f" '{row[8]}' (must be 'needs_review')")
        existing = conn.execute(
            text("SELECT id, line_no, raw_name, quantity, unit, price,"
                 " currency, canonical_ingredient_id, is_stock_item"
                 " FROM receipt_lines WHERE receipt_id=:rid"
                 " ORDER BY line_no"),
            {"rid": receipt_id},
        ).all()
        by_id = {str(r[0]): r for r in existing}
        if body.base_line_ids is not None:
            existing_ids = {r[0] for r in existing}
            if (set(body.base_line_ids) != existing_ids
                    or len(body.base_line_ids) != len(existing_ids)):
                raise HTTPException(
                    status_code=409,
                    detail="receipt lines changed since this review draft"
                           " was opened; refresh and retry")
        master_map = _load_master_map(conn)
        alias_map = _load_alias_map(conn, master_map)
        master_by_id = {entry["id"]: entry for entry in master_map.values()}

        # Validate every submitted line before writing anything. The body
        # is the full corrected line set: existing ids update, ids omitted
        # by the client are deleted below, and line_id=null inserts a new
        # user-added line.
        prepared = []
        seen_line_ids = set()
        for index, cl in enumerate(body.lines):
            key = str(cl.line_id) if cl.line_id else f"new line {index + 1}"
            existing_row = None
            if cl.line_id is not None:
                if cl.line_id in seen_line_ids:
                    raise HTTPException(
                        status_code=422,
                        detail=f"line_id {key} is duplicated")
                seen_line_ids.add(cl.line_id)
                existing_row = by_id.get(key)
                if existing_row is None:
                    raise HTTPException(
                        status_code=422,
                        detail=f"line_id {key} is not part of this receipt")
            raw_input = (cl.raw_name.strip()
                         if cl.raw_name is not None else None)
            if cl.raw_name is not None and not raw_input:
                raise HTTPException(
                    status_code=422,
                    detail=f"line {key}: raw_name must not be empty")
            if existing_row is None and raw_input is None:
                raise HTTPException(
                    status_code=422,
                    detail=f"line {key}: raw_name is required when"
                           " line_id is null")
            effective_raw = raw_input or existing_row[2]
            if not fits_numeric_10_2(cl.quantity) or cl.quantity <= 0:
                raise HTTPException(
                    status_code=422,
                    detail=f"line {key}: quantity must be finite, > 0,"
                           " have at most 2 decimal places and fit"
                           " Numeric(10, 2)")
            unit = (cl.unit or "").strip()
            if not unit:
                raise HTTPException(
                    status_code=422,
                    detail=f"line {key}: unit must not be empty")
            if len(unit) > 20:
                raise HTTPException(
                    status_code=422,
                    detail=f"line {key}: unit must be at most 20 characters")
            if not fits_numeric_10_2(cl.price):
                raise HTTPException(
                    status_code=422,
                    detail=f"line {key}: price must be finite, have at most"
                           " 2 decimal places and fit Numeric(10, 2)")
            if cl.price < 0 and cl.is_stock_item:
                raise HTTPException(
                    status_code=422,
                    detail=f"line {key}: negative price is only allowed"
                           " on a non-stock (discount/fee) line")

            canonical_input = (cl.canonical_name or "").strip()
            if canonical_input:
                canon = master_map.get(normalize_name(canonical_input))
                if canon is None:
                    raise HTTPException(
                        status_code=422,
                        detail=f"line {key}: canonical_name"
                               f" '{canonical_input}' is not a known"
                               " master ingredient")
                canonical_id = canon["id"]
            elif ("canonical_name" in cl.model_fields_set
                    or existing_row is None or (
                        raw_input is not None
                        and normalize_name(raw_input) != normalize_name(existing_row[2]))):
                # Explicit null/empty canonical_name means the user cleared the
                # mapping: re-resolve from the current raw_name rather than
                # silently preserving the old canonical id. Older clients that
                # omit the field keep the compatibility behaviour below.
                resolved = resolve_canonical(
                    effective_raw, None, master_map, alias_map=alias_map)
                canonical_id = resolved["id"] if resolved else None
            else:
                canonical_id = existing_row[7]
            prepared.append({
                "line": cl,
                "existing": existing_row,
                "raw_name": effective_raw,
                "unit": unit,
                "canonical_id": canonical_id,
            })

        # A missing machine total is approved from the sum of the corrected
        # lines. Convert through integer cents: every line was already
        # validated to exactly the receipt scale, while repeated Decimal
        # addition uses the finite-precision active decimal context.
        corrected_total_cents = sum(
            int(item["line"].price * 100) for item in prepared)
        corrected_total = Decimal(corrected_total_cents) / Decimal(100)
        if (row[6] <= 0 and corrected_total > 0 and not row[15]
                and not fits_numeric_10_2(corrected_total)):
            raise HTTPException(
                status_code=422,
                detail="corrected line prices must sum to a value fitting"
                       " Numeric(10, 2) when the machine total is missing")

        # Omitted existing lines are user-deleted lines: the client submits
        # the full corrected set after its 删除此行/undo editing.
        submitted_ids = {cl.line_id for cl in body.lines if cl.line_id is not None}
        for old in existing:
            if old[0] not in submitted_ids:
                conn.execute(
                    text("DELETE FROM receipt_lines WHERE id=:lid"),
                    {"lid": old[0]},
                )

        next_line_no = max((r[1] for r in existing), default=0)
        for item in prepared:
            cl = item["line"]
            if item["existing"] is not None:
                conn.execute(
                    text("UPDATE receipt_lines SET raw_name=:raw,"
                         " quantity=:qty, unit=:unit, price=:price,"
                         " canonical_ingredient_id=:canon,"
                         " is_stock_item=:stock WHERE id=:lid"),
                    {"raw": item["raw_name"], "qty": cl.quantity,
                     "unit": item["unit"], "price": cl.price,
                     "canon": item["canonical_id"],
                     "stock": cl.is_stock_item, "lid": cl.line_id},
                )
            else:
                next_line_no += 1
                conn.execute(
                    text("INSERT INTO receipt_lines (receipt_id, line_no,"
                         " raw_name, quantity, unit, price, currency,"
                         " canonical_ingredient_id, is_stock_item)"
                         " VALUES (:rid, :line_no, :raw, :qty, :unit,"
                         " :price, :cur, :canon, :stock)"),
                    {"rid": receipt_id, "line_no": next_line_no,
                     "raw": item["raw_name"], "qty": cl.quantity,
                     "unit": item["unit"], "price": cl.price,
                     "cur": row[7], "canon": item["canonical_id"],
                     "stock": cl.is_stock_item},
                )
        # Re-run §6.4 on the receipt's full corrected line set.
        lines_total = conn.execute(
            text("SELECT COALESCE(SUM(price), 0) FROM receipt_lines"
                 " WHERE receipt_id=:rid"),
            {"rid": receipt_id},
        ).scalar_one()
        total_amount = row[6]  # NUMERIC from the receipt row
        if total_amount <= 0 and lines_total > 0 and not row[15]:
            # Upload rows start at 0.00 with total_amount_present=false until
            # structuring reads a total. A missing machine total can therefore
            # open review without evidence. At that point the user-corrected
            # line set is the only available evidence; confirming it is an
            # explicit human approval of its sum. An explicitly read zero total
            # (total_amount_present=true) must never be overwritten this way.
            total_amount = lines_total
            conn.execute(
                text("UPDATE receipts SET total_amount=:total,"
                     " total_amount_present=true, updated_at=now()"
                     " WHERE id=:rid"),
                {"total": total_amount, "rid": receipt_id},
            )
        ok, error_msg = check_reconciliation(lines_total, total_amount)
        if not ok:
            # Corrected lines are saved; stays needs_review with the
            # updated error_message; processed_at marks this run.
            conn.execute(
                text("UPDATE receipts SET error_message=:msg,"
                     " processed_at=now(), updated_at=now()"
                     " WHERE id=:rid"),
                {"msg": error_msg, "rid": receipt_id},
            )
        else:
            # Reconciliation passed: create inventory for stock lines
            # (same expiry logic as the worker), then complete.
            # Defensive: a needs_review receipt should have no inventory,
            # but never create duplicates if one somehow exists.
            conn.execute(
                text("DELETE FROM inventory_items WHERE receipt_id=:rid"),
                {"rid": receipt_id},
            )
            lines_now = conn.execute(
                text("SELECT id, raw_name, quantity, unit, price, currency,"
                     " canonical_ingredient_id, is_stock_item"
                     " FROM receipt_lines WHERE receipt_id=:rid"
                     " ORDER BY line_no"),
                {"rid": receipt_id},
            ).all()
            added = datetime.now(ZoneInfo("Asia/Shanghai")).date()
            # Phase 2 Step 5 (§7.3): same expiry logic as the worker —
            # seed > RAG > +3. RAG is consulted only when the seed shelf
            # life is NULL, once per canonical name; a RAG failure
            # degrades to +3 and never fails the confirm. (Twin of
            # worker.main._rag_shelf_life_days; kept separate so the API
            # module never imports the Redis worker.)
            rag_cache: dict = {}
            for ln in lines_now:
                if ln[7] and ln[2] > 0:
                    canon = master_by_id.get(ln[6])
                    rag_days = None
                    if canon is not None \
                            and canon.get("shelf_life") is None:
                        name = canon["name"]
                        if name not in rag_cache:
                            try:
                                found = shelf_life_days_for(name)
                                rag_cache[name] = (
                                    found["days"] if found else None)
                            except Exception:
                                rag_cache[name] = None
                        rag_days = rag_cache[name]
                    insert_inventory_item(
                        conn, uuid.UUID(str(row[1])), receipt_id, ln[0],
                        ln[1], canon, ln[2], ln[3], ln[4], ln[5], added,
                        rag_shelf_life_days=rag_days)
            # §3.1: the receipt's one ledger row, in the SAME DB
            # transaction as the inventory creation — a receipt
            # completed via confirm gets its ledger row too, and
            # ux_transactions_receipt blocks a second one.
            insert_receipt_transaction(
                conn, uuid.UUID(str(row[1])), receipt_id, total_amount, row[7],
                row[5])
            conn.execute(
                text("UPDATE receipts SET status='completed',"
                     " error_message=NULL, processed_at=now(),"
                     " updated_at=now() WHERE id=:rid"),
                {"rid": receipt_id},
            )
    # Read the fresh detail only AFTER the transaction commits, so the
    # returned receipt reflects the confirmed lines and new status.
    return get_receipt(receipt_id, ident)


@router.get("/{receipt_id}/image")
def get_receipt_image(receipt_id: uuid.UUID,
                      ident: Identity = Depends(require_auth)):
    engine = get_engine()
    with engine.connect() as conn:
        row = conn.execute(
            text("SELECT household_id, image_url, image_object_key"
                 " FROM receipts WHERE id=:rid"),
            {"rid": receipt_id},
        ).first()
        if not row:
            raise HTTPException(status_code=404, detail="Receipt not found")
        require_receipt_household(uuid.UUID(str(row[0])), ident)
    object_key = row[2]
    if object_key:
        try:
            content = read_object_image(object_key)
        except ReceiptImageNotFoundError as exc:
            raise HTTPException(
                status_code=404, detail="Image file not found") from exc
        except ReceiptImageStoreError as exc:
            raise HTTPException(
                status_code=503,
                detail="收据图片存储服务暂时不可用，请稍后再试。") from exc
        ext = Path(object_key).suffix.lower()
        return Response(content=content,
                        media_type=ALLOWED_EXT.get(ext, "image/jpeg"))
    # image_url stores the API path (§5.5), not a file path; legacy rows use
    # {receipt_id}.{ext} under the household directory on local disk.
    candidates = sorted((_storage_dir() / str(row[0])).glob(f"{receipt_id}.*"))
    if not candidates:
        raise HTTPException(status_code=404, detail="Image file not found")
    path = candidates[0]
    ext = path.suffix.lower()
    return FileResponse(path, media_type=ALLOWED_EXT.get(ext, "image/jpeg"))
