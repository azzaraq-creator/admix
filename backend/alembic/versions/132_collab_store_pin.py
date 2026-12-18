"""광고주 매장 고정(collab_store_pin) — 관심 매장 대신 매장 찾기 · 의뢰서 목록 맨 위에

Revision ID: 132_collab_store_pin
Revises: 131_collab_request_setting
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "132_collab_store_pin"
down_revision = "131_collab_request_setting"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "collab_store_pin",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "member_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "media_id",
            sa.String(20),
            sa.ForeignKey("media.media_id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("member_id", "media_id", name="uq_collab_store_pin_member_media"),
    )
    op.create_index("ix_collab_store_pin_member_id", "collab_store_pin", ["member_id"])


def downgrade() -> None:
    op.drop_index("ix_collab_store_pin_member_id", table_name="collab_store_pin")
    op.drop_table("collab_store_pin")
