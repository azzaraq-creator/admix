"""철수 완료 기록.

collab_participant.removed_at — admix가 그 매장에서 철수(회수)를 마쳤다고 기록한 때. 매장 화면은 이 기록이 있어야
그 콜라보를 완료로 보고, 어드민은 확정 매장이 모두 철수하면 콜라보를 완료로 본다.
예전 콜라보는 철수일이 지났으면 완료로 보던 대로 남게, 철수일 다음 날 00:00(KST)으로 채운다.

Revision ID: 119_collab_removal_done
Revises: 118_collab_photo_review_visit
"""
import sqlalchemy as sa
from alembic import op

revision = "119_collab_removal_done"
down_revision = "118_collab_photo_review_visit"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("collab_participant", sa.Column("removed_at", sa.DateTime(timezone=True), nullable=True))
    op.execute(
        """
        UPDATE collab_participant AS p
        SET removed_at = ((c.removal_date + 1)::timestamp AT TIME ZONE 'Asia/Seoul')
        FROM collab AS c
        WHERE p.collab_id = c.id
          AND p.status = 'confirmed'
          AND c.status <> 'cancelled'
          AND c.removal_date < (now() AT TIME ZONE 'Asia/Seoul')::date
        """
    )


def downgrade() -> None:
    op.drop_column("collab_participant", "removed_at")
