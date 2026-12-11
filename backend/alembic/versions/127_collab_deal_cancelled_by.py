"""콜라보 취소한 쪽(collab_deal.cancelled_by)

advertiser — 광고주가 취소, admix — 관리자가 광고주 대신 취소. 비면 예전 줄(광고주로 본다).
매장에는 어느 쪽이든 광고주 취소로 알리고, 관리자 광고주 기록에만 대리를 표시한다.

Revision ID: 127_collab_deal_cancelled_by
Revises: 126_collab_store_actor
"""
import sqlalchemy as sa
from alembic import op

revision = "127_collab_deal_cancelled_by"
down_revision = "126_collab_store_actor"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("collab_deal", sa.Column("cancelled_by", sa.String(10), nullable=True))


def downgrade() -> None:
    op.drop_column("collab_deal", "cancelled_by")
