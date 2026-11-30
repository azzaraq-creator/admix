"""콜라보 참여 — 광고주가 고른 신청 매장(picked_at)

11-26부터 선착순 대신 신청 순서대로 광고주에게 보이고 광고주가 직접 고른다. 그동안 고른 것은 광고주 브라우저에만 남아
어드민 · 제휴사에 이어지지 않았다(2026-11-30 사용자: "제휴사 하나 콜라보 신청했는데 왜 광고주한테 신청이 안 들어와?").
고른 때를 참여 기록에 남긴다 — 비어 있으면 후보. 신청(applied) 상태에서만 뜻이 있고, 확정 요청 · 확정은 고른 매장이다.
어드민은 이 값으로 광고주가 고른 매장에 확정 요청을 보낸다.

Revision ID: 104_collab_participant_pick
Revises: 103_collab_request_by_admin
"""
import sqlalchemy as sa
from alembic import op

revision = "104_collab_participant_pick"
down_revision = "103_collab_request_by_admin"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("collab_participant", sa.Column("picked_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("collab_participant", "picked_at")
