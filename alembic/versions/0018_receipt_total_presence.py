"""0018_receipt_total_presence — distinguish missing and explicit zero totals.

Upload rows use total_amount=0.00 as a placeholder until structuring reads the
printed total. A printed zero total and a missing total therefore need separate
provenance before review confirmation may infer a human-approved total.

Revision ID: 0018
Revises: 0017
Create Date: 2026-12-22
"""

import sqlalchemy as sa
from alembic import op

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "receipts",
        sa.Column("total_amount_present", sa.Boolean(), nullable=False,
                  server_default=sa.text("false")),
    )
    # Existing positive totals could only have come from a successful parse or
    # a completed human correction; zero rows predate provenance and are kept
    # conservative as missing/upload placeholders.
    op.execute(
        "UPDATE receipts SET total_amount_present = true WHERE total_amount > 0"
    )


def downgrade() -> None:
    op.drop_column("receipts", "total_amount_present")
