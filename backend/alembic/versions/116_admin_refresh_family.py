"""관리자 리프레시 토큰 묶음(family_id) · 바꾼 때(rotated_at)

로그인 한 번이 한 묶음이고, 열쇠를 바꿔도 같은 묶음을 이어받는다. 바꾼 지 오래된 열쇠가 다시 오면 그 묶음만 끊는다
(같은 계정의 다른 기기 로그인은 그대로). 막 바꾼 열쇠가 다시 오면(같은 브라우저 탭 여럿이 거의 동시에 바꿈) 끊지 않는다.
이미 있는 열쇠는 저마다 한 묶음(family_id = id)으로 채운다.

Revision ID: 116_admin_refresh_family
Revises: 115_collab_production
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "116_admin_refresh_family"
down_revision = "115_collab_production"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("admin_refresh_tokens", sa.Column("family_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column("admin_refresh_tokens", sa.Column("rotated_at", sa.DateTime(timezone=True), nullable=True))
    op.execute("UPDATE admin_refresh_tokens SET family_id = id WHERE family_id IS NULL")
    op.create_index("ix_admin_refresh_tokens_family_id", "admin_refresh_tokens", ["family_id"])


def downgrade() -> None:
    op.drop_index("ix_admin_refresh_tokens_family_id", table_name="admin_refresh_tokens")
    op.drop_column("admin_refresh_tokens", "rotated_at")
    op.drop_column("admin_refresh_tokens", "family_id")
