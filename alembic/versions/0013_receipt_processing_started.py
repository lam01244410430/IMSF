"""0013_receipt_processing_started — current OCR job start time.

Receipt reprocessing (D-F2) reuses the same receipt row, so created_at is
the original upload time and cannot measure the age of the current
pending/processing pass. processing_started_at is set on upload and reset by
/reprocess; clients use it for polling/timeout age.

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-20
"""

import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "receipts",
        sa.Column("processing_started_at", sa.TIMESTAMP(timezone=True),
                  nullable=True),
    )
    op.execute(
        "UPDATE receipts SET processing_started_at = created_at"
        " WHERE status IN ('pending', 'processing')"
    )


def downgrade() -> None:
    op.drop_column("receipts", "processing_started_at")
