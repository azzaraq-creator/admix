"""매장 등록에서 생긴 영업 기록(collab_lead.from_store)

매장 관리는 연결 회원으로 나눈다 — 회원이 연결된 매장은 협업 확정 매장, 아닌 매장은 영업 기록. 영업 기록 줄이 없는
매장(어드민이 매장 등록으로 바로 만든 매장)은 영업 기록 목록을 열 때 매장 값으로 줄을 만든다(collab_lead_service.ensure_store_leads).
이 줄은 매장을 따라가는 거울이라 지도엔 따로 뜨지 않는다(매장 공개 상태대로만). 매장을 지우면 같이 지운다.

Revision ID: 122_collab_lead_from_store
Revises: 121_collab_confirm_closed
"""
import sqlalchemy as sa
from alembic import op

revision = "122_collab_lead_from_store"
down_revision = "121_collab_confirm_closed"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "collab_lead",
        sa.Column("from_store", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )


def downgrade() -> None:
    op.drop_column("collab_lead", "from_store")
