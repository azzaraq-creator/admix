"""콜라보 참여 — 매장이 최종 확정 요청을 거절한 사유(decline_reason) · 누가 닫았는지(declined_by)

확정 요청을 받은 매장이 확정 대신 거절할 수 있다(2026-11-30 사용자: "거절하는 버튼도 추가해 줘. 그리고 선택 입력으로
사유를 적을 수 있게 해줘"). 거절하면 미참여(declined)로 닫고, 적은 사유(선택)와 declined_by='store'를 남긴다.
광고주 제외 · 어드민 미참여도 같은 declined 라 declined_by 로 가른다(비면 예전 기록 · 어드민 · 광고주).

Revision ID: 105_collab_participant_decline
Revises: 104_collab_participant_pick
"""
import sqlalchemy as sa
from alembic import op

revision = "105_collab_participant_decline"
down_revision = "104_collab_participant_pick"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("collab_participant", sa.Column("decline_reason", sa.Text(), nullable=True))
    op.add_column("collab_participant", sa.Column("declined_by", sa.String(length=20), nullable=True))


def downgrade() -> None:
    op.drop_column("collab_participant", "declined_by")
    op.drop_column("collab_participant", "decline_reason")
