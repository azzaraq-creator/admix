"""매장 소개(cafe_store.intro) 한도 300 → 1000자

Revision ID: 133_store_intro_1000
Revises: 132_collab_store_pin
"""
import sqlalchemy as sa
from alembic import op

revision = "133_store_intro_1000"
down_revision = "132_collab_store_pin"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column(
        "cafe_store",
        "intro",
        existing_type=sa.String(300),
        type_=sa.String(1000),
        existing_nullable=True,
    )


def downgrade() -> None:
    op.alter_column(
        "cafe_store",
        "intro",
        existing_type=sa.String(1000),
        type_=sa.String(300),
        existing_nullable=True,
        postgresql_using="left(intro, 300)",
    )
