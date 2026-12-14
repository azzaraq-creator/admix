"""회원 탈퇴 30일 유예(users.withdraw_requested_at) + 탈퇴 기록(member_withdrawal) + 지운 회원의 문의 · 접속 기록 남기기

탈퇴를 신청하면 status=withdrawing · withdraw_requested_at 을 적고 30일 뒤에 계정을 지운다. 그 안에 로그인하면 되살린다.
member_withdrawal 은 신청(사유) · 복구 · 확정을 한 줄로 남긴다 — 계정을 지운 뒤엔 이름 · 연락처를 가린 값만 두고 10년 보관.
계정을 지워도 문의(inquiry.former_member_id)와 접속 기록(user_login_log, 외래 키 뺌)은 보관 기간까지 남긴다
— 접속 기록 3개월 뒤 삭제, 문의 3년 뒤 이름 · 연락처 가림(inquiry.masked_at).

Revision ID: 128_member_withdrawal
Revises: 127_collab_deal_cancelled_by
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "128_member_withdrawal"
down_revision = "127_collab_deal_cancelled_by"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("withdraw_requested_at", sa.DateTime(timezone=True), nullable=True))
    op.create_table(
        "member_withdrawal",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        # 계정을 지운 뒤에도 남는 줄이라 외래 키를 걸지 않는다.
        sa.Column("user_id", UUID(as_uuid=True), nullable=False, index=True),
        sa.Column("member_category", sa.String(20), nullable=True),
        sa.Column("name_masked", sa.String(100), nullable=True),
        sa.Column("login_id_masked", sa.String(255), nullable=True),
        sa.Column("phone_masked", sa.String(30), nullable=True),
        sa.Column("company_name", sa.String(200), nullable=True),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("requested_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("restored_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column("inquiry", sa.Column("former_member_id", UUID(as_uuid=True), nullable=True))
    op.create_index("ix_inquiry_former_member_id", "inquiry", ["former_member_id"])
    op.add_column("inquiry", sa.Column("masked_at", sa.DateTime(timezone=True), nullable=True))
    for fk in sa.inspect(op.get_bind()).get_foreign_keys("user_login_log"):
        if fk["referred_table"] == "users" and fk.get("name"):
            op.drop_constraint(fk["name"], "user_login_log", type_="foreignkey")


def downgrade() -> None:
    op.execute("DELETE FROM user_login_log WHERE user_id NOT IN (SELECT id FROM users)")
    op.create_foreign_key(
        "user_login_log_user_id_fkey", "user_login_log", "users", ["user_id"], ["id"], ondelete="CASCADE"
    )
    op.drop_column("inquiry", "masked_at")
    op.drop_index("ix_inquiry_former_member_id", table_name="inquiry")
    op.drop_column("inquiry", "former_member_id")
    op.drop_table("member_withdrawal")
    op.drop_column("users", "withdraw_requested_at")
