"""콜라보 확정 마감 시각(collab.confirm_closed_at)

모집(recruit_closed_at, 111)과 따로 매장 확정도 어드민이 마감 · 다시 받기를 바꾼다. 비면 매장 확정 기한까지 받고,
차 있으면 기한이 남아도 더 받지 않는다(그때 답하지 않은 확정 요청은 미참여, 새 확정 요청 · 확정도 막는다).

Revision ID: 121_collab_confirm_closed
Revises: 120_confirm_due_end_of_day
"""
import sqlalchemy as sa
from alembic import op

revision = "121_collab_confirm_closed"
down_revision = "120_confirm_due_end_of_day"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("collab", sa.Column("confirm_closed_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("collab", "confirm_closed_at")
