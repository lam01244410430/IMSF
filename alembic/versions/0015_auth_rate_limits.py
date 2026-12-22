"""0015_auth_rate_limits — database-backed auth rate-limit state.

Email-auth registration/login throttles and password lockout are stored in
PostgreSQL rather than Redis. PostgreSQL is already required for auth, and a
durable store preserves lockouts across deploys/restarts without splitting
security state across two stores. The upgrade also makes a one-time,
best-effort copy of unexpired legacy Redis keys when Redis is reachable, so
active lockouts/quotas survive cutover. Rows expire by timestamp; expired
rows may be removed opportunistically by the app.

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-22
"""

import os

import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def _copy_legacy_redis_state() -> None:
    """Best-effort cutover import; never block schema migration on Redis."""
    try:
        import redis as redis_lib
    except ImportError:
        return

    try:
        client = redis_lib.Redis.from_url(
            os.environ.get("REDIS_URL", "redis://127.0.0.1:6379/0"),
            decode_responses=True,
            socket_connect_timeout=1,
            socket_timeout=1,
        )
        rows = []
        for prefix in (
            "login_rl:", "login_attempts:", "login_lock:", "register_rl:",
        ):
            for key in client.scan_iter(f"{prefix}*"):
                ttl = client.ttl(key)
                if ttl <= 0:
                    continue
                raw = client.get(key)
                try:
                    count = int(raw) if raw is not None else 1
                except ValueError:
                    count = 1
                rows.append({"key": key, "count": count, "ttl": ttl})
        if not rows:
            return
        conn = op.get_bind()
        for row in rows:
            conn.execute(
                sa.text(
                    "INSERT INTO auth_rate_limits"
                    " (key, count, expires_at, updated_at)"
                    " VALUES (:key, :count,"
                    " now() + CAST(:ttl AS integer) * INTERVAL '1 second',"
                    " now())"
                    " ON CONFLICT (key) DO NOTHING"
                ),
                row,
            )
    except redis_lib.RedisError:
        # Redis may be absent precisely because this migration is part of the
        # outage fix. The table is still correct; only inaccessible ephemeral
        # legacy state cannot be copied.
        return


def upgrade() -> None:
    op.create_table(
        "auth_rate_limits",
        sa.Column("key", sa.Text(), primary_key=True),
        sa.Column("count", sa.Integer(), nullable=False),
        sa.Column("expires_at", sa.TIMESTAMP(timezone=True), nullable=False),
        sa.Column(
            "updated_at",
            sa.TIMESTAMP(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index(
        "ix_auth_rate_limits_expires_at",
        "auth_rate_limits",
        ["expires_at"],
    )
    _copy_legacy_redis_state()


def downgrade() -> None:
    op.drop_index("ix_auth_rate_limits_expires_at",
                  table_name="auth_rate_limits")
    op.drop_table("auth_rate_limits")
