"""admix 제작 항목 기록(collab_production_item) · 제작 사진(collab_production_photo)

콜라보 진행 항목 중 준비 주체가 admix 인 것마다 — 어떻게 시작했는지(메모) · 시작 · 완료 때, 시안 · 과정 · 완료 사진.
항목은 이름(조건이 있으면 조건, 제작비 줄과 같은 이름)으로 잇는다. 콜라보 전체 제작 시작 · 완료(collab_deal)는 이 표에서 정한다.

Revision ID: 115_collab_production
Revises: 114_partner_code_random
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "115_collab_production"
down_revision = "114_partner_code_random"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "collab_production_item",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "collab_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("collab.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("label", sa.String(60), nullable=False),
        sa.Column("start_note", sa.Text(), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("done_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("collab_id", "label", name="uq_collab_production_item_label"),
    )
    op.create_table(
        "collab_production_photo",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "item_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("collab_production_item.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("step", sa.String(10), nullable=False),
        sa.Column("image_url", sa.String(500), nullable=False),
        sa.Column("uploaded_by", sa.String(255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table("collab_production_photo")
    op.drop_table("collab_production_item")
