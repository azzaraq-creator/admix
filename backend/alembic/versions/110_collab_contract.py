"""콜라보 계약서(collab_contract) — 광고주가 진행을 확정하면 광고주 계약서 · 매장 전용 계약서가 한 줄씩 생긴다

2026-12-01 사용자: "확정을 하면 계약서 작성으로 넘어가게 해줘! 동일하게 매장에도 매장 전용 계약서로 넘어가게 해주고.
계약서 내용은 아직 미정 … 절차만. 광고주 계약서는 스캔으로 받던 직접 받아야 할 거 같고, 매장은 전자 서명 … 어드민에서 둘 다
확인 … 매장에게 url을 보내주려고 해. 그래서 url을 복사할 수 있게 어드민에"

- party='brand' — 콜라보마다 한 줄. pending(받기 전) → submitted(광고주가 스캔본을 올림 · admix가 대신 올림) → confirmed(admix 확인).
  직접 받은 원본은 파일 없이 admix가 확인 완료(received_via='direct').
- party='store' — 확정한 참여 매장마다 한 줄. token 으로 여는 서명 페이지(/contract/<token>, 로그인 없이)에서 손 서명 → signed.
- 광고주 진행 확정 때(광고주 계약서 줄이 생긴 때 = created_at) 함께 만든다. collab 표는 건드리지 않는다.
- 같은 날 사용자 흐름 "매장 확정 -> 계약서 작성 -> 계약서 작성 일자 기준으로 일주일 내로 입금 날짜 공지 -> admix 제작 있으면 제작 시작"
  — collab_deal(콜라보마다 한 줄): 목표 미달 진행 답 · 광고주 취소 · 입금 기한 공지(기한 · 금액) · 입금 확인 · admix 제작 시작 · 완료.
  예전엔 광고주 화면 탭 안에서만(예시) 돌던 값을 서버에 남겨 어드민 · 제휴사 화면이 따라오게 한다.

Revision ID: 110_collab_contract
Revises: 109_collab_min_stores
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision = "110_collab_contract"
down_revision = "109_collab_min_stores"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "collab_contract",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("collab_id", UUID(as_uuid=True), sa.ForeignKey("collab.id", ondelete="CASCADE"), nullable=False),
        sa.Column("party", sa.String(10), nullable=False),
        sa.Column(
            "participant_id",
            UUID(as_uuid=True),
            sa.ForeignKey("collab_participant.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("token", sa.String(64), nullable=True),
        sa.Column("file_url", sa.String(500), nullable=True),
        sa.Column("file_name", sa.String(255), nullable=True),
        sa.Column("file_size", sa.Integer(), nullable=True),
        sa.Column("received_via", sa.String(10), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("signer_name", sa.String(100), nullable=True),
        sa.Column("signature", sa.Text(), nullable=True),
        sa.Column("signed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint("token", name="uq_collab_contract_token"),
        sa.UniqueConstraint("participant_id", name="uq_collab_contract_participant"),
    )
    op.create_index("ix_collab_contract_collab", "collab_contract", ["collab_id"])
    op.create_table(
        "collab_deal",
        sa.Column(
            "collab_id", UUID(as_uuid=True), sa.ForeignKey("collab.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("decision", sa.String(10), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        # 진행 확정한 쪽 — advertiser(광고주) · admix(어드민 대신 진행 확정). 확정한 때는 광고주 계약서 줄 created_at.
        sa.Column("proceeded_by", sa.String(10), nullable=True),
        sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("payment_due", sa.Date(), nullable=True),
        # 확정 매장 금액(admix가 정한 값) — 계산서 합계는 이 금액 + 제작비.
        sa.Column("payment_amount", sa.Integer(), nullable=True),
        # admix 제작비 — 제작 항목마다 금액 [{label, amount}](12-01 사용자 "제작비를 적을 수 있는 기능 … 제작 항목마다 금액").
        sa.Column("production_costs", JSONB(), nullable=True),
        sa.Column("payment_noticed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("production_started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("production_done_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )
    # 광고주 계약서는 콜라보마다 하나.
    op.create_index(
        "uq_collab_contract_brand",
        "collab_contract",
        ["collab_id"],
        unique=True,
        postgresql_where=sa.text("party = 'brand'"),
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS collab_deal")
    op.drop_index("uq_collab_contract_brand", table_name="collab_contract")
    op.drop_index("ix_collab_contract_collab", table_name="collab_contract")
    op.drop_table("collab_contract")
