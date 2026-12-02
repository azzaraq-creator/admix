"""콜라보 계약서 보내기 — 금액 협의 매장 금액(collab_deal.store_costs)

매장 금액이 정해지지 않은(금액 협의) 확정 매장은 계약서를 보낼 때 admix가 매장마다 금액을 적는다.
[{"storeId", "name", "amount"}]. 계산서 매장 금액 = payment_amount(금액 정한 매장 합계) + 이 금액들.

Revision ID: 112_collab_deal_store_costs
Revises: 111_collab_recruit_closed
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "112_collab_deal_store_costs"
down_revision = "111_collab_recruit_closed"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("collab_deal", sa.Column("store_costs", postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("collab_deal", "store_costs")
