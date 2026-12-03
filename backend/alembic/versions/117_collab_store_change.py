"""매장 변동(collab_store_change) — 진행 확정 뒤 확정 매장이 진행하지 못해 빠진 기록과 대체 매장 제안.

어드민이 확정 매장을 "진행 못 함"으로 빼며 사유를 남기고, 대체 매장을 그때나 나중에 광고주에게 제안한다.
광고주가 수락하면 그 매장에 확정 요청이 간다(매장별 확정 기한 collab_participant.confirm_due) → 매장이 확정하면 대체 완료.
광고주 콜라보 상세 "매장 변동" 탭이 이 표를 읽는다.

Revision ID: 117_collab_store_change
Revises: 116_admin_refresh_family
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "117_collab_store_change"
down_revision = "116_admin_refresh_family"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "collab_store_change",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "collab_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("collab.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column(
            "participant_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("collab_participant.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("created_by", sa.String(255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        # 대체 매장 제안 — 다시 제안하면 덮는다. answer: 광고주 답(accepted · rejected), 비면 답 기다림.
        sa.Column(
            "proposed_store_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("cafe_store.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("proposed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("proposed_by", sa.String(255), nullable=True),
        sa.Column("answer", sa.String(10), nullable=True),
        sa.Column("answered_at", sa.DateTime(timezone=True), nullable=True),
        # 광고주가 수락해 확정 요청을 보낸 참여 줄.
        sa.Column(
            "replacement_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("collab_participant.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    # 매장별 확정 기한 — 비면 콜라보 확정 기한. 진행 확정 뒤 대체 매장 확정 요청에만 쓴다.
    op.add_column("collab_participant", sa.Column("confirm_due", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("collab_participant", "confirm_due")
    op.drop_table("collab_store_change")
