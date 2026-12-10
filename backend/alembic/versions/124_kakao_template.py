"""카카오톡 상황별 템플릿(안내 · 광고) · 공통 줄 · 메일 템플릿 — 어드민 메일 · 카카오톡 메뉴

Revision ID: 124_kakao_template
Revises: 123_marketing_email_only
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision = "124_kakao_template"
down_revision = "123_marketing_email_only"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "kakao_template",
        sa.Column("key", sa.String(40), primary_key=True),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("body", sa.Text(), nullable=True),
        sa.Column("button", sa.String(14), nullable=True),
        sa.Column("ad", sa.Boolean(), nullable=True),
        sa.Column("image_mode", sa.String(10), nullable=True),
        sa.Column("image_url", sa.String(500), nullable=True),
        sa.Column("updated_by", UUID(as_uuid=True), sa.ForeignKey("admin.id", ondelete="SET NULL"), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_table(
        "kakao_setting",
        sa.Column("key", sa.String(40), primary_key=True),
        sa.Column("value", sa.Text(), nullable=False),
        sa.Column("updated_by", UUID(as_uuid=True), sa.ForeignKey("admin.id", ondelete="SET NULL"), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )

    op.create_table(
        "mail_template",
        sa.Column("key", sa.String(40), primary_key=True),
        # 끄면 그 상황엔 메일을 보내지 않는다(카카오톡은 따로).
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("subject", sa.String(200), nullable=True),
        sa.Column("body", JSONB(), nullable=True),
        sa.Column("button", sa.String(40), nullable=True),
        sa.Column("button_style", JSONB(), nullable=True),
        # 광고 메일인지 — NULL = 상황 기본. 광고면 제목 "(광고)" · 수신거부 바닥글 · 마케팅 이메일 동의 회원에게만.
        sa.Column("ad", sa.Boolean(), nullable=True),
        sa.Column("updated_by", UUID(as_uuid=True), sa.ForeignKey("admin.id", ondelete="SET NULL"), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table("mail_template")
    op.drop_table("kakao_setting")
    op.drop_table("kakao_template")
