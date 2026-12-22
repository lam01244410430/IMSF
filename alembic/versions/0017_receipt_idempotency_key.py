"""0017_receipt_idempotency_key — durable receipt upload idempotency.

Redis remains the fast path, but the database unique index is the atomic
authority for concurrent retries. Keys are stored as SHA-256 hashes so raw
client keys are not persisted and unbounded header values cannot exceed the
index key size. Unexpired legacy Redis mappings are copied best-effort.

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-22
"""

import hashlib
import os

import sqlalchemy as sa
from alembic import op

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None

_IDEMPOTENCY_PREFIX = "imsf:idempotency:"


def _copy_legacy_redis_keys() -> None:
    """Best-effort cutover import; never block schema migration on Redis."""
    try:
        import redis as redis_lib
    except ImportError:
        return

    try:
        client = redis_lib.Redis.from_url(
            os.environ.get("REDIS_URL", "redis://127.1:6379/0"),
            decode_responses=True,
            socket_connect_timeout=1,
            socket_timeout=1,
        )
        rows = []
        for key in client.scan_iter(f"{_IDEMPOTENCY_PREFIX}*"):
            tail = key[len(_IDEMPOTENCY_PREFIX):]
            if len(tail) <= 37:
                continue
            household_id, client_key = tail[:36], tail[37:]
            receipt_id = client.get(key)
            if not client_key or not receipt_id:
                continue
            rows.append({
                "rid": receipt_id,
                "household_id": household_id,
                "hash": hashlib.sha256(client_key.encode("utf-8")).hexdigest(),
            })
        if not rows:
            return
        conn = op.get_bind()
        for row in rows:
            conn.execute(
                sa.text(
                    "UPDATE receipts SET idempotency_key_hash=:hash"
                    " WHERE id=:rid AND household_id=:household_id"
                    " AND idempotency_key_hash IS NULL"
                ),
                row,
            )
    except redis_lib.RedisError:
        return


def upgrade() -> None:
    op.add_column(
        "receipts",
        sa.Column("idempotency_key_hash", sa.Text(), nullable=True),
    )
    op.create_index(
        "ux_receipts_household_idempotency",
        "receipts",
        ["household_id", "idempotency_key_hash"],
        unique=True,
        postgresql_where=sa.text("idempotency_key_hash IS NOT NULL"),
    )
    _copy_legacy_redis_keys()


def downgrade() -> None:
    op.drop_index("ux_receipts_household_idempotency", table_name="receipts")
    op.drop_column("receipts", "idempotency_key_hash")
