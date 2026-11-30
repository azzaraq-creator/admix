"""콜라보 의뢰 — 어드민이 대신 작성한 의뢰서(created_by_admin_id) · 회원 아닌 광고주(advertiser_company, user_id 비움) · 누가 취소(cancelled_by)

광고주가 전화로 부탁하는 경우처럼 admix가 광고주 대신 의뢰서를 써서 올린다(2026-11-27 사용자: "콜라보 의뢰 화면에서
관리자가 직접 의뢰서 작성해서 올릴 수 있게"). 가입한 광고주면 그 회원 · 브랜드 것으로 쌓이고, 누가 썼는지만 남긴다.
created_by_admin_id 가 비어 있으면 광고주가 직접 보낸 의뢰서다.

가입하지 않은 광고주도 어드민이 직접 적는다(같은 날 사용자: "광고주를 가입한 사람 아니어도 수기로 작성 가능하게").
이때는 user_id · brand_id 를 비우고 광고주(회사) 이름은 advertiser_company, 브랜드 이름은 brand_name 에 적는다.
되돌릴 때 회원 아닌 광고주 의뢰가 남아 있으면 user_id NOT NULL 이 실패한다 — 그 의뢰를 먼저 정리해야 한다(지우지 않는다).

어드민도 의뢰를 취소한다(같은 날 사용자: "취소 기능도 추가해서 여기에 취소 버튼을 추가해 줘"). 누가 취소했는지 cancelled_by 에
advertiser · admix 로 남긴다. 예전에 취소한 줄은 모두 광고주가 취소한 것이라 advertiser 로 채운다.

어드민도 기획안을 확정한다(같은 날 사용자: "어드민이 직접 확정할 수 있게 확정 버튼도 추가해 줘") — 누가 확정했는지 confirmed_by 에
advertiser · admix 로 남긴다. 예전에 확정한 줄은 회원 의뢰면 광고주, 회원 아닌 광고주 의뢰면 admix 가 확정한 것이다.

Revision ID: 103_collab_request_by_admin
Revises: 102_collab_ops
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "103_collab_request_by_admin"
down_revision = "102_collab_ops"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "advertiser_collab_requests",
        sa.Column(
            "created_by_admin_id",
            UUID(as_uuid=True),
            sa.ForeignKey("admin.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "advertiser_collab_requests",
        sa.Column("advertiser_company", sa.String(100), nullable=True),
    )
    op.alter_column("advertiser_collab_requests", "user_id", existing_type=UUID(as_uuid=True), nullable=True)
    op.add_column(
        "advertiser_collab_requests",
        sa.Column("cancelled_by", sa.String(20), nullable=True),
    )
    op.execute("UPDATE advertiser_collab_requests SET cancelled_by = 'advertiser' WHERE status = 'cancelled'")
    op.add_column(
        "advertiser_collab_requests",
        sa.Column("confirmed_by", sa.String(20), nullable=True),
    )
    op.execute(
        "UPDATE advertiser_collab_requests SET confirmed_by = CASE WHEN user_id IS NULL THEN 'admix' ELSE 'advertiser' END "
        "WHERE confirmed_at IS NOT NULL"
    )


def downgrade() -> None:
    op.drop_column("advertiser_collab_requests", "confirmed_by")
    op.drop_column("advertiser_collab_requests", "cancelled_by")
    op.alter_column("advertiser_collab_requests", "user_id", existing_type=UUID(as_uuid=True), nullable=False)
    op.drop_column("advertiser_collab_requests", "advertiser_company")
    op.drop_column("advertiser_collab_requests", "created_by_admin_id")
