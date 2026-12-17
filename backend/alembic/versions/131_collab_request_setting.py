"""의뢰서 설정(collab_request_setting) — 업종별 추천을 어드민에서 고친다

한 줄(id=1)만 쓴다. industry_presets 가 비어 있으면(NULL) 코드의 기본 목록을 쓴다.

Revision ID: 131_collab_request_setting
Revises: 130_store_partnered_at
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "131_collab_request_setting"
down_revision = "130_store_partnered_at"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "collab_request_setting",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("industry_presets", postgresql.JSONB(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table("collab_request_setting")
