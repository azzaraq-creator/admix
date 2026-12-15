"""회원 없이 협업 확정(cafe_store.partnered_at)

가입은 나중에 하겠다는 매장을 관리자가 매장만 등록해 관리한다 — 영업 기록의 "협업 확정"으로 회원 연결 없이도 협업 확정 매장이 된다.
협업 확정 매장 = 연결 회원이 있거나 이 칸이 찬 매장. 회원을 이으면(가입 뒤 매장 ID 연결) 콜라보 기록은 매장에 붙어 있어 그대로 보인다.

Revision ID: 130_store_partnered_at
Revises: 129_signed_document
"""
import sqlalchemy as sa
from alembic import op

revision = "130_store_partnered_at"
down_revision = "129_signed_document"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("cafe_store", sa.Column("partnered_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("cafe_store", "partnered_at")
