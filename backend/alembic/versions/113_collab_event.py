"""콜라보 기록(collab_event) — 어드민 모집 마감 · 다시 열기, 다시 열 때 지워지는 진행 확정 기록

모집을 다시 열면 진행 확정(광고주 계약서 줄)이 지워져 거기서 읽던 기록도 사라진다 — 지우기 전에 이 표로 옮기고,
마감 · 다시 열기도 할 때마다 한 줄씩 남긴다. 어드민 콜라보 상세 "광고주 기록"이 같이 읽는다.

Revision ID: 113_collab_event
Revises: 112_collab_deal_store_costs
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "113_collab_event"
down_revision = "112_collab_deal_store_costs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "collab_event",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "collab_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("collab.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("kind", sa.String(30), nullable=False),
        sa.Column("actor", sa.String(10), nullable=False),
        sa.Column("detail", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("collab_event")
