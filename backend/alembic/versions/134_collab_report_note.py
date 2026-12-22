"""콜라보 결과 보고서 임시 글(collab.report_note) — 양식이 정해지기 전 admix가 쓰는 총평 · 진행 결과 · 매장 반응 · 다음 제안

Revision ID: 134_collab_report_note
Revises: 133_store_intro_1000
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "134_collab_report_note"
down_revision = "133_store_intro_1000"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("collab", sa.Column("report_note", JSONB, nullable=True))


def downgrade() -> None:
    op.drop_column("collab", "report_note")
