"""콜라보 참여 이력(collab_participant_log) — 상태가 바뀔 때마다 한 줄씩 쌓는다

참여 줄(collab_participant)엔 단계마다 마지막 일시만 있어(applied_at · requested_at · confirmed_at · closed_at),
되돌렸다 다시 하면 예전 일시가 지워졌다(2026-11-30 사용자: "거절한 걸 신청으로 상태를 바꿨는데 이전 로그들이 다 지워졌어.
안 지워지고, 로그로 이어서 적어줘"). 이제 신청 · 광고주 고름 · 확정 요청 · 확정 · 거절 · 미참여 · 취소를 지우지 않고 쌓는다.

kind = applied · added(어드민이 대신 넣음) · picked · unpicked · requested · confirmed · declined · cancelled · passed · withdrawn
actor = store · admix · brand (비면 누가 했는지 모르는 예전 기록)
detail = 확정 번호 · 확정한 사람, 거절 사유 같은 덧붙일 말

예전 줄은 지금 남은 일시로 채운다 — 이미 지워진 일시는 되살릴 수 없다.

Revision ID: 106_collab_participant_log
Revises: 105_collab_participant_decline
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "106_collab_participant_log"
down_revision = "105_collab_participant_decline"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "collab_participant_log",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column(
            "participant_id",
            UUID(as_uuid=True),
            sa.ForeignKey("collab_participant.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("actor", sa.String(length=10), nullable=True),
        sa.Column("detail", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )
    op.create_index(
        "ix_collab_participant_log_participant", "collab_participant_log", ["participant_id", "created_at"]
    )

    # 예전 줄 채우기 — 남아 있는 일시로.
    # 신청: 미참여로 바로 답한 줄(신청 없이 passed 로 만들어져 applied_at ≈ closed_at)은 뺀다.
    op.execute(
        """
        INSERT INTO collab_participant_log (participant_id, kind, actor, created_at)
        SELECT id, 'applied', NULL, applied_at FROM collab_participant
        WHERE applied_at IS NOT NULL
          AND NOT (status = 'passed' AND closed_at IS NOT NULL
                   AND abs(extract(epoch FROM closed_at - applied_at)) < 5)
        """
    )
    # 광고주 고름 · 확정 요청: 몇 초 안이면 광고주가 확정 요청을 보낸 한 번(104 — 고르면 바로 확정 요청).
    op.execute(
        """
        INSERT INTO collab_participant_log (participant_id, kind, actor, created_at)
        SELECT id, 'picked', 'brand', picked_at FROM collab_participant
        WHERE picked_at IS NOT NULL
          AND (requested_at IS NULL OR abs(extract(epoch FROM requested_at - picked_at)) >= 10)
        """
    )
    op.execute(
        """
        INSERT INTO collab_participant_log (participant_id, kind, actor, created_at)
        SELECT id, 'requested',
               CASE WHEN picked_at IS NOT NULL AND abs(extract(epoch FROM requested_at - picked_at)) < 10
                    THEN 'brand' END,
               requested_at
        FROM collab_participant WHERE requested_at IS NOT NULL
        """
    )
    op.execute(
        """
        INSERT INTO collab_participant_log (participant_id, kind, actor, detail, created_at)
        SELECT id, 'confirmed', NULL,
               nullif(concat_ws(' · ', confirm_no, confirmer), ''), confirmed_at
        FROM collab_participant WHERE confirmed_at IS NOT NULL
        """
    )
    op.execute(
        """
        INSERT INTO collab_participant_log (participant_id, kind, actor, detail, created_at)
        SELECT id, status, CASE WHEN declined_by = 'store' THEN 'store' END,
               CASE WHEN declined_by = 'store' THEN decline_reason END, closed_at
        FROM collab_participant
        WHERE closed_at IS NOT NULL AND status IN ('declined', 'cancelled', 'passed')
        """
    )


def downgrade() -> None:
    op.drop_index("ix_collab_participant_log_participant", table_name="collab_participant_log")
    op.drop_table("collab_participant_log")
