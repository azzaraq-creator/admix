"""콜라보 사진 — 설치 · 점검 단계마다 여러 장(collab_photo 의 단계당 한 장 제약을 뺀다)

2026-11-30 사용자: "설치, 점검별로 사진 여러 장 등록할 수 있게 해줘."
예전엔 (participant_id, step) 이 유일해 다시 올리면 바뀌었다. 이제 어드민은 단계마다 여러 장을 더한다(서비스에서 10장까지).
매장이 올리는 점검 사진은 지금처럼 매장이 올린 자기 사진을 바꾼다.

Revision ID: 107_collab_photo_multi
Revises: 106_collab_participant_log
"""
from alembic import op

revision = "107_collab_photo_multi"
down_revision = "106_collab_participant_log"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("uq_collab_photo_step", "collab_photo", type_="unique")
    op.create_index("ix_collab_photo_participant_step", "collab_photo", ["participant_id", "step"])


def downgrade() -> None:
    op.drop_index("ix_collab_photo_participant_step", table_name="collab_photo")
    # 되돌릴 땐 단계마다 가장 최근 한 장만 남긴다.
    op.execute(
        """
        DELETE FROM collab_photo a USING collab_photo b
        WHERE a.participant_id = b.participant_id AND a.step = b.step
          AND (a.created_at, a.id) < (b.created_at, b.id)
        """
    )
    op.create_unique_constraint("uq_collab_photo_step", "collab_photo", ["participant_id", "step"])
