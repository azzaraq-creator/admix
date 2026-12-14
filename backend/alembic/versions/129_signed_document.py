"""협약서 · 계약서 보관(signed_document) + 담당자 정보(signed_document_signer) 나눔

서명한 기본협약서(예전 partner_agreement_record)와 콜라보 매장 계약서(collab_contract 중 서명한 매장 줄)를
회원 · 매장 · 콜라보와 이어지지 않는 문서 줄로 옮긴다 — 회원이 탈퇴하거나 매장 · 콜라보를 지워도 남는다.
개인정보(서명자 이름 · 대표자명 · 회원 이름 · 연락처 · 서명 · 서명 IP)는 signed_document_signer 에만 두고,
협약 · 계약이 끝난 날(ended_at)부터 10년 뒤 그 줄만 지운다. 문서 줄은 기간 없이 남는다.

예전 자리(partner_agreement_record 표 · collab_contract.signer_name · signature 칸)는 배포 중 옛 코드가 잠깐 읽을 수 있어
지우지 않고 개인정보만 비운다(다음 마이그레이션에서 지운다).

Revision ID: 129_signed_document
Revises: 128_member_withdrawal
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "129_signed_document"
down_revision = "128_member_withdrawal"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "signed_document",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        # agreement 기본협약서 · store_contract 콜라보 매장 계약서
        sa.Column("kind", sa.String(20), nullable=False),
        # 매장 계약서가 나온 collab_contract 줄 — 외래 키 없이(콜라보 · 매장을 지워도 남게).
        sa.Column("source_id", UUID(as_uuid=True), nullable=True),
        sa.Column("doc_no", sa.String(40), nullable=True),
        sa.Column("version", sa.String(20), nullable=True),
        sa.Column("member_id", UUID(as_uuid=True), nullable=True),
        sa.Column("partner_code", sa.String(20), nullable=True),
        sa.Column("collab_id", UUID(as_uuid=True), nullable=True),
        sa.Column("brand_name", sa.String(100), nullable=True),
        sa.Column("collab_title", sa.String(200), nullable=True),
        sa.Column("period_start", sa.Date(), nullable=True),
        sa.Column("period_end", sa.Date(), nullable=True),
        sa.Column("store_id", UUID(as_uuid=True), nullable=True),
        sa.Column("store_name", sa.String(500), nullable=True),
        sa.Column("store_address", sa.String(700), nullable=True),
        sa.Column("business_name", sa.String(200), nullable=True),
        sa.Column("business_no", sa.String(30), nullable=True),
        sa.Column("business_address", sa.String(700), nullable=True),
        sa.Column("signer_role", sa.String(20), nullable=True),
        sa.Column("requested_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("signed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("termination_requested_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("termination_effective_on", sa.Date(), nullable=True),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("person_purged_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("kind", "source_id", name="uq_signed_document_source"),
    )
    op.create_index("ix_signed_document_member_id", "signed_document", ["member_id"])
    op.create_index("ix_signed_document_collab_id", "signed_document", ["collab_id"])
    op.create_index("ix_signed_document_kind_signed_at", "signed_document", ["kind", "signed_at"])
    op.create_table(
        "signed_document_signer",
        sa.Column(
            "document_id",
            UUID(as_uuid=True),
            sa.ForeignKey("signed_document.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("signer_name", sa.String(100), nullable=True),
        sa.Column("representative_name", sa.String(100), nullable=True),
        sa.Column("member_name", sa.String(100), nullable=True),
        sa.Column("phone", sa.String(30), nullable=True),
        sa.Column("email", sa.String(255), nullable=True),
        # 기본협약서는 서명 그림 파일 주소(/uploads/…), 매장 계약서는 PNG data URL.
        sa.Column("signature", sa.Text(), nullable=True),
        sa.Column("signed_ip", sa.String(64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )

    # 기본협약서 — 이력 줄 id 를 그대로 쓴다. 끝난 날 = 해지 종료일(KST 0시), 아니면 다음 협약에 서명한 때.
    op.execute(
        """
        INSERT INTO signed_document (
            id, kind, doc_no, version, member_id, partner_code, store_name,
            business_name, business_no, business_address, signer_role,
            requested_at, started_at, signed_at, termination_requested_at, termination_effective_on,
            ended_at, created_at
        )
        SELECT r.id, 'agreement', r.agreement_no, r.version, r.user_id, u.partner_code,
               (SELECT string_agg(s.name, ', ' ORDER BY m.created_at)
                  FROM cafe_store_member m JOIN cafe_store s ON s.id = m.store_id
                 WHERE m.user_id = r.user_id),
               b.business_name, b.business_registration_no,
               NULLIF(concat_ws(' ', b.address, b.address_detail), ''),
               r.signer_role, r.requested_at, r.started_at, r.agreed_at,
               r.termination_requested_at, r.termination_effective_on,
               COALESCE(
                   r.termination_effective_on::timestamp AT TIME ZONE 'Asia/Seoul',
                   (SELECT min(n.agreed_at) FROM partner_agreement_record n
                     WHERE n.user_id = r.user_id AND n.agreed_at > r.agreed_at)
               ),
               r.created_at
          FROM partner_agreement_record r
          JOIN users u ON u.id = r.user_id
          LEFT JOIN business_registration b ON b.user_id = r.user_id
        """
    )
    op.execute(
        """
        INSERT INTO signed_document_signer (
            document_id, signer_name, representative_name, member_name, phone, email, signature, signed_ip, created_at
        )
        SELECT r.id, r.signer_name, b.representative_name, u.name, u.phone, u.email,
               r.signature_url, r.signed_ip, r.created_at
          FROM partner_agreement_record r
          JOIN users u ON u.id = r.user_id
          LEFT JOIN business_registration b ON b.user_id = r.user_id
        """
    )
    # 콜라보 매장 계약서 — 서명한 줄만. 끝난 날은 보관 작업이 콜라보 · 참여 상태를 보고 정한다.
    op.execute(
        """
        INSERT INTO signed_document (
            kind, source_id, member_id, partner_code, collab_id, brand_name, collab_title,
            period_start, period_end, store_id, store_name, store_address,
            business_name, business_no, business_address, signed_at, created_at
        )
        SELECT 'store_contract', c.id, c.signed_user_id, u.partner_code, c.collab_id, co.brand_name, co.title,
               co.start_date, co.end_date, p.store_id, s.name,
               NULLIF(concat_ws(' ', s.address, s.address_detail), ''),
               b.business_name, b.business_registration_no,
               NULLIF(concat_ws(' ', b.address, b.address_detail), ''),
               COALESCE(c.signed_at, c.created_at), COALESCE(c.signed_at, c.created_at)
          FROM collab_contract c
          JOIN collab co ON co.id = c.collab_id
          LEFT JOIN collab_participant p ON p.id = c.participant_id
          LEFT JOIN cafe_store s ON s.id = p.store_id
          LEFT JOIN users u ON u.id = c.signed_user_id
          LEFT JOIN business_registration b ON b.user_id = c.signed_user_id
         WHERE c.party = 'store' AND c.status = 'signed'
        """
    )
    op.execute(
        """
        INSERT INTO signed_document_signer (
            document_id, signer_name, representative_name, member_name, phone, email, signature, created_at
        )
        SELECT d.id, c.signer_name, b.representative_name, u.name, u.phone, u.email, c.signature, d.created_at
          FROM signed_document d
          JOIN collab_contract c ON c.id = d.source_id
          LEFT JOIN users u ON u.id = c.signed_user_id
          LEFT JOIN business_registration b ON b.user_id = c.signed_user_id
         WHERE d.kind = 'store_contract'
        """
    )
    # 예전 자리의 개인정보는 비운다(칸 · 표는 다음 마이그레이션에서 지운다).
    op.execute("UPDATE partner_agreement_record SET signer_name = NULL, signature_url = NULL, signed_ip = NULL")
    op.execute("UPDATE collab_contract SET signer_name = NULL, signature = NULL WHERE party = 'store'")


def downgrade() -> None:
    op.execute(
        """
        UPDATE partner_agreement_record r
           SET signer_name = g.signer_name, signature_url = g.signature, signed_ip = g.signed_ip
          FROM signed_document_signer g
         WHERE g.document_id = r.id
        """
    )
    # 새 코드가 만든 협약(이력 줄이 없는 것)도 되돌린다 — 회원이 남아 있는 것만(외래 키).
    op.execute(
        """
        INSERT INTO partner_agreement_record (
            id, user_id, agreement_no, version, requested_at, started_at, agreed_at,
            signer_name, signer_role, signature_url, signed_ip,
            termination_requested_at, termination_effective_on, created_at
        )
        SELECT d.id, d.member_id, d.doc_no, d.version, d.requested_at, d.started_at, d.signed_at,
               g.signer_name, d.signer_role, g.signature, g.signed_ip,
               d.termination_requested_at, d.termination_effective_on, d.created_at
          FROM signed_document d
          LEFT JOIN signed_document_signer g ON g.document_id = d.id
         WHERE d.kind = 'agreement'
           AND d.member_id IN (SELECT id FROM users)
           AND d.id NOT IN (SELECT id FROM partner_agreement_record)
        """
    )
    op.execute(
        """
        UPDATE collab_contract c
           SET signer_name = g.signer_name, signature = g.signature
          FROM signed_document d
          JOIN signed_document_signer g ON g.document_id = d.id
         WHERE d.kind = 'store_contract' AND d.source_id = c.id
        """
    )
    op.drop_table("signed_document_signer")
    op.drop_index("ix_signed_document_kind_signed_at", table_name="signed_document")
    op.drop_index("ix_signed_document_collab_id", table_name="signed_document")
    op.drop_index("ix_signed_document_member_id", table_name="signed_document")
    op.drop_table("signed_document")
