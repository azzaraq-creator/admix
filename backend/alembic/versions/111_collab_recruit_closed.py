"""콜라보 모집 마감 시각(collab.recruit_closed_at)

진행 확정 = 모집 마감. 어드민이 마감 · 다시 열기를 자유롭게 바꿀 수 있게 마감을 광고주 계약서 줄에서 따지지 않고
콜라보 칸 하나로 둔다. 비면 모집 기간대로 열림, 차 있으면 기간이 남아도 마감.
진행 확정 때 채우고, 어드민이 마감 · 다시 열기를 바꾼다. 이미 진행 확정한 콜라보는 광고주 계약서 줄을 만든 때로 채운다.

Revision ID: 111_collab_recruit_closed
Revises: 110_collab_contract
"""
import sqlalchemy as sa
from alembic import op

revision = "111_collab_recruit_closed"
down_revision = "110_collab_contract"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("collab", sa.Column("recruit_closed_at", sa.DateTime(timezone=True), nullable=True))
    op.execute(
        """
        UPDATE collab c
        SET recruit_closed_at = k.created_at
        FROM collab_contract k
        WHERE k.collab_id = c.id AND k.party = 'brand'
        """
    )


def downgrade() -> None:
    op.drop_column("collab", "recruit_closed_at")
