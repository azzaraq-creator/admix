"""점검 사진 검토 · 설치 / 철수 방문 안내.

collab_photo.published_at — 광고주에게 올린 때. admix가 올린 사진은 올리는 순간, 매장이 올린 점검 사진은 어드민이 검토해 올린다.
비면 광고주에겐 안 보이고, 매장이 올린 사진은 "검토 대기"로 어드민에 보인다. 예전 admix 사진은 올린 때로 채운다.

collab_participant 방문 안내 — 어드민이 매장마다 설치 · 철수 방문 일시를 보낸다(설치는 예상 소요 분도).
매장 콜라보 상세 · 대시보드 "다음 일정"이 읽는다. *_sent_at 은 마지막으로 보낸 때.

Revision ID: 118_collab_photo_review_visit
Revises: 117_collab_store_change
"""
import sqlalchemy as sa
from alembic import op

revision = "118_collab_photo_review_visit"
down_revision = "117_collab_store_change"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("collab_photo", sa.Column("published_at", sa.DateTime(timezone=True), nullable=True))
    op.execute("UPDATE collab_photo SET published_at = created_at WHERE uploaded_by = 'admix'")
    op.add_column("collab_participant", sa.Column("install_visit_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("collab_participant", sa.Column("install_visit_minutes", sa.Integer(), nullable=True))
    op.add_column("collab_participant", sa.Column("install_visit_sent_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("collab_participant", sa.Column("removal_visit_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("collab_participant", sa.Column("removal_visit_sent_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("collab_participant", "removal_visit_sent_at")
    op.drop_column("collab_participant", "removal_visit_at")
    op.drop_column("collab_participant", "install_visit_sent_at")
    op.drop_column("collab_participant", "install_visit_minutes")
    op.drop_column("collab_participant", "install_visit_at")
    op.drop_column("collab_photo", "published_at")
