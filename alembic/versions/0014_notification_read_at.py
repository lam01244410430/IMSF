"""0014_notification_read_at — server-side notification read timestamp.

Notification rows already have a `read` status in the open-state machine
(sent/delivered/read, before terminal responded/failed). This migration only
adds the audit timestamp used when a recipient's in-app notification is marked
as read, and backfills existing read rows from sent_at without deleting or
rewriting any notification content.

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-22
"""

import sqlalchemy as sa
from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "notifications",
        sa.Column("read_at", sa.TIMESTAMP(timezone=True), nullable=True),
    )
    op.execute(
        "UPDATE notifications SET read_at = sent_at"
        " WHERE status = 'read' AND read_at IS NULL"
    )


def downgrade() -> None:
    op.drop_column("notifications", "read_at")
