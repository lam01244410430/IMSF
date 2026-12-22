"""0016_receipt_image_object_key — durable object-storage reference.

Receipt images may live in S3-compatible object storage so web and worker
processes do not need a shared filesystem. Existing rows keep NULL and use
the legacy local-filesystem fallback.

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-22
"""

import sqlalchemy as sa
from alembic import op

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "receipts",
        sa.Column("image_object_key", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("receipts", "image_object_key")
