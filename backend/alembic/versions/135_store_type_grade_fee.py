"""매장 유형별 등급 하루 금액(cafe_store_type.grade_fees) — {"S": 원, "A": 원, "B": 원, "C": 원}

있던 유형은 지금까지 모든 매장에 쓰던 값(S 40만 · A 20만 · B 10만 · C 5만 원)으로 채운다.

Revision ID: 135_store_type_grade_fee
Revises: 134_collab_report_note
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "135_store_type_grade_fee"
down_revision = "134_collab_report_note"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "cafe_store_type",
        sa.Column(
            "grade_fees",
            JSONB,
            nullable=False,
            server_default=sa.text("""'{"S": 400000, "A": 200000, "B": 100000, "C": 50000}'::jsonb"""),
        ),
    )


def downgrade() -> None:
    op.drop_column("cafe_store_type", "grade_fees")
