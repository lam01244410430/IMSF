"""0015_auth_rate_limits — database-backed auth rate-limit state.

Email-auth registration/login throttles and password lockout are stored in
PostgreSQL rather than Redis. PostgreSQL is already required for auth, and a
durable store preserves lockouts across deploys/restarts without splitting
security state across two stores. Rows expire by timestamp; expired rows may
be removed opportunistically by the app.

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-22
"""

import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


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


def downgrade() -> None:
    op.drop_index("ix_auth_rate_limits_expires_at", table_name="auth_rate_limits")
    op.drop_table("auth_rate_limits")
