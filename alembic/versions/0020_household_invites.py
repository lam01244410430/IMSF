"""0020_household_invites — single-use household invitation codes.

Families need a real way to share one ledger without exposing household data
to whoever knows an email address. Codes are single-use, expire, and only the
SHA-256 hash is stored; the plaintext code is returned once to the owner.

Revision ID: 0020
Revises: 0019
Create Date: 2026-12-23
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID as PG_UUID

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "household_invites",
        sa.Column("id", PG_UUID(), primary_key=True,
                  server_default=sa.text("gen_random_uuid()")),
        sa.Column("household_id", PG_UUID(), sa.ForeignKey(
            "households.id", ondelete="CASCADE"), nullable=False),
        sa.Column("code_hash", sa.String(64), nullable=False),
        sa.Column("created_by_user_id", PG_UUID(), sa.ForeignKey(
            "users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", sa.TIMESTAMP(timezone=True),
                  nullable=False, server_default=sa.text("now()")),
        sa.Column("expires_at", sa.TIMESTAMP(timezone=True), nullable=False),
        sa.Column("used_by_user_id", PG_UUID(), sa.ForeignKey(
            "users.id", ondelete="CASCADE"), nullable=True),
        sa.Column("used_at", sa.TIMESTAMP(timezone=True), nullable=True),
        sa.CheckConstraint("length(code_hash) = 64",
                           name="ck_household_invites_code_hash_length"),
        sa.UniqueConstraint("code_hash",
                            name="uq_household_invites_code_hash"),
    )
    op.create_index(
        "ix_household_invites_household_active",
        "household_invites",
        ["household_id"],
        postgresql_where=sa.text("used_at IS NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_household_invites_household_active",
                  table_name="household_invites")
    op.drop_table("household_invites")
