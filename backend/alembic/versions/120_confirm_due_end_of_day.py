"""매장 확정 기한은 날짜만 — 시각 없이 그날 밤 12시(23:59:59 KST)까지.

어드민이 시각을 골라 둔 콜라보 확정 기한(collab.confirm_due)을 그 한국 날짜의 23:59:59로 맞춘다.
매장별 기한(collab_participant.confirm_due, 117)은 처음부터 23:59:59라 그대로.

Revision ID: 120_confirm_due_end_of_day
Revises: 119_collab_removal_done
"""
from alembic import op

revision = "120_confirm_due_end_of_day"
down_revision = "119_collab_removal_done"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        UPDATE collab
        SET confirm_due = (((confirm_due AT TIME ZONE 'Asia/Seoul')::date + time '23:59:59') AT TIME ZONE 'Asia/Seoul')
        WHERE confirm_due IS NOT NULL
        """
    )


def downgrade() -> None:
    # 고르던 시각은 남지 않아 되돌릴 수 없다 — 날짜는 그대로라 그냥 둔다.
    pass
