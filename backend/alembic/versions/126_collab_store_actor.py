"""매장 동작을 한 회원(collab_participant_log · collab_photo · collab_notice_read · collab_contract · collab_participant)

매장 하나에 회원이 여럿이라(094) 참여 · 미참여 · 확정 · 거절 · 사진 · 재입고 요청 · 공지 확인 · 계약서 서명을
매장 단위로 한 번만 받는다. 누가 했는지 남겨 다른 회원 화면에 "누가 · 언제"를 보인다. 예전 기록은 비어 있다.

Revision ID: 126_collab_store_actor
Revises: 125_collab_test_users
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "126_collab_store_actor"
down_revision = "125_collab_test_users"
branch_labels = None
depends_on = None

COLUMNS = (
    ("collab_participant_log", "user_id"),
    ("collab_photo", "user_id"),
    ("collab_notice_read", "user_id"),
    ("collab_contract", "signed_user_id"),
    ("collab_participant", "restock_user_id"),
)


def upgrade() -> None:
    for table, column in COLUMNS:
        op.add_column(
            table,
            sa.Column(
                column,
                UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL", name=f"fk_{table}_{column}"),
                nullable=True,
            ),
        )


def downgrade() -> None:
    for table, column in reversed(COLUMNS):
        op.drop_constraint(f"fk_{table}_{column}", table, type_="foreignkey")
        op.drop_column(table, column)
