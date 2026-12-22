"""Copy legacy local receipt images into configured S3-compatible storage.

Operational one-shot backfill. It never deletes local files: rows whose image
is missing or unreadable are left unchanged for manual inspection.
"""

import os
import sys
import uuid
from pathlib import Path

from sqlalchemy import text

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from app.api.receipts import ALLOWED_EXT
from app.db import get_engine
from app.receipt_image_store import (object_image_exists, put_object_image,
                                     receipt_object_key)


def storage_dir() -> Path:
    return Path(os.environ.get("RECEIPT_STORAGE_DIR",
                               "/var/lib/imsf/receipts"))


def main() -> int:
    if not os.environ.get("S3_BUCKET"):
        print("S3_BUCKET is not configured; aborting without changes")
        return 2
    engine = get_engine()
    copied = already = missing = failed = 0
    with engine.connect() as conn:
        rows = conn.execute(
            text("SELECT id, household_id FROM receipts"
                 " WHERE image_object_key IS NULL ORDER BY created_at")
        ).all()
    for receipt_id, household_id in rows:
        candidates = sorted((storage_dir() / str(household_id)).glob(
            f"{receipt_id}.*"))
        if not candidates:
            print(f"missing local image receipt={receipt_id}; left unchanged")
            missing += 1
            continue
        path = candidates[0]
        ext = path.suffix.lower()
        key = receipt_object_key(household_id, receipt_id, ext)
        try:
            if object_image_exists(key):
                already += 1
            else:
                put_object_image(key, path.read_bytes(),
                                 ALLOWED_EXT.get(ext, "image/jpeg"))
                copied += 1
            with engine.begin() as conn:
                conn.execute(
                    text("UPDATE receipts SET image_object_key=:key,"
                         " updated_at=now() WHERE id=:rid"
                         " AND image_object_key IS NULL"),
                    {"key": key, "rid": uuid.UUID(str(receipt_id))},
                )
        except Exception as exc:  # noqa: BLE001 — continue with other rows
            print(f"failed receipt={receipt_id}: {exc}")
            failed += 1
    print(f"done copied={copied} already={already} missing={missing}"
          f" failed={failed} total={len(rows)}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
