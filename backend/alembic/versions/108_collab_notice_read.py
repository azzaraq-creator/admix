"""콜라보 공지 확인 기록(collab_notice_read) — 어느 매장이 언제 "확인했어요"를 눌렀는지

2026-11-30 사용자: 공지 칸에서 "누가 확인하고, 확인 안 했는지도 볼 수 있게 해줘."
예전엔 참여 줄의 read_notice_ids 에 공지 id 만 쌓아 언제 확인했는지 몰랐다. 이제 한 줄씩 남긴다(read_notice_ids 도 매장 화면용으로 그대로 쓴다).
예전 확인은 때를 몰라 read_at 이 비어 있다.

Revision ID: 108_collab_notice_read
Revises: 107_collab_photo_multi
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "108_collab_notice_read"
down_revision = "107_collab_photo_multi"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "collab_notice_read",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column(
            "notice_id", UUID(as_uuid=True), sa.ForeignKey("collab_notice.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "participant_id",
            UUID(as_uuid=True),
            sa.ForeignKey("collab_participant.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("notice_id", "participant_id", name="uq_collab_notice_read"),
    )
    op.create_index("ix_collab_notice_read_notice", "collab_notice_read", ["notice_id"])
    # 예전 확인 — read_notice_ids 에 남은 공지 중 아직 있는 것만(지운 공지 id 는 버린다).
    op.execute(
        """
        INSERT INTO collab_notice_read (notice_id, participant_id, read_at)
        SELECT DISTINCT n.id, p.id, NULL::timestamptz
        FROM collab_participant p
        CROSS JOIN LATERAL jsonb_array_elements_text(p.read_notice_ids) AS r(nid)
        JOIN collab_notice n ON n.id::text = r.nid AND n.collab_id = p.collab_id
        """
    )


def downgrade() -> None:
    op.drop_index("ix_collab_notice_read_notice", table_name="collab_notice_read")
    op.drop_table("collab_notice_read")
