"""테스트 콜라보(collab.test_user_ids)

비면 보통 콜라보. 차 있으면(제휴사 회원 id 문자열 목록) 그 회원들에게만 목록 · 상세 · 신청이 열리고,
새 콜라보 소식 · 확정 요청 · 계약서 · 공지 · 방문 · 취소 메일과 카카오톡도 그 회원들에게만 간다.
운영에서 실제 흐름을 시험할 때 쓴다.

Revision ID: 125_collab_test_users
Revises: 124_kakao_template
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "125_collab_test_users"
down_revision = "124_kakao_template"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("collab", sa.Column("test_user_ids", JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("collab", "test_user_ids")
