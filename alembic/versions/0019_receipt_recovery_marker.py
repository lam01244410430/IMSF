"""0019_receipt_recovery_marker — rate-limit queue recovery enqueues.

The worker uses processing_started_at to measure the age of the current
receipt-processing attempt. A separate nullable marker records when the
recovery scanner last enqueued a backstop copy, so recovery cannot flood
Redis while preserving the attempt timestamp for diagnostics.

Revision ID: 0019
Revises: 0018
Create Date: 2026-12-23
"""

import sqlalchemy as sa
from alembic import op

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "receipts",
        sa.Column("recovery_enqueued_at", sa.TIMESTAMP(timezone=True),
                  nullable=True),
    )
    op.create_index(
        "ix_receipts_recovery_scan",
        "receipts",
        [sa.text("COALESCE(processing_started_at, created_at)")],
        postgresql_where=sa.text("status IN ('pending', 'processing')"),
    )


def downgrade() -> None:
    op.drop_index("ix_receipts_recovery_scan", table_name="receipts")
    op.drop_column("receipts", "recovery_enqueued_at")
