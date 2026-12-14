"""협약서 · 계약서 보관(129) — 서명한 문서 한 장(signed_document)과 그 담당자 정보(signed_document_signer).

문서 줄은 회원 · 매장 · 콜라보에 외래 키를 걸지 않아 탈퇴 · 매장 삭제 · 콜라보 삭제와 상관없이 기간 없이 남는다.
개인정보는 담당자 정보 줄에만 두고, 협약 · 계약이 끝난 날(ended_at)부터 10년 뒤 그 줄만 지운다(person_purged_at).
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, Date, DateTime, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from src.database import Base

AGREEMENT = "agreement"
STORE_CONTRACT = "store_contract"
DOCUMENT_KINDS = (AGREEMENT, STORE_CONTRACT)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class SignedDocument(Base):
    __tablename__ = "signed_document"
    __table_args__ = (UniqueConstraint("kind", "source_id", name="uq_signed_document_source"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    kind = Column(String(20), nullable=False)
    # 매장 계약서가 나온 collab_contract 줄(외래 키 없음). 기본협약서는 비어 있다.
    source_id = Column(UUID(as_uuid=True), nullable=True)
    doc_no = Column(String(40), nullable=True)  # 협약서 문서번호
    version = Column(String(20), nullable=True)  # 협약서 판
    # 서명한 제휴사 회원(외래 키 없음 — 탈퇴로 지워져도 남는다).
    member_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    partner_code = Column(String(20), nullable=True)
    collab_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    brand_name = Column(String(100), nullable=True)
    collab_title = Column(String(200), nullable=True)
    period_start = Column(Date, nullable=True)  # 콜라보 기간
    period_end = Column(Date, nullable=True)
    store_id = Column(UUID(as_uuid=True), nullable=True)
    # 매장 이름 — 기본협약서는 서명 때 연결된 매장을 모두(", ").
    store_name = Column(String(500), nullable=True)
    store_address = Column(String(700), nullable=True)
    # 사업자 정보(가입 때 적은 매장 정보) — 상호 · 사업자 번호 · 사업장 주소.
    business_name = Column(String(200), nullable=True)
    business_no = Column(String(30), nullable=True)
    business_address = Column(String(700), nullable=True)
    signer_role = Column(String(20), nullable=True)  # representative 대표자 · delegate 위임자
    requested_at = Column(DateTime(timezone=True), nullable=True)
    started_at = Column(DateTime(timezone=True), nullable=True)
    signed_at = Column(DateTime(timezone=True), nullable=False)
    termination_requested_at = Column(DateTime(timezone=True), nullable=True)
    termination_effective_on = Column(Date, nullable=True)
    # 협약 · 계약이 끝난 때 — 담당자 정보 10년은 여기서 센다. 진행 중이면 비어 있다.
    ended_at = Column(DateTime(timezone=True), nullable=True)
    # 10년이 지나 담당자 정보를 지운 때.
    person_purged_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)

    signer = relationship(
        "SignedDocumentSigner",
        uselist=False,
        cascade="all, delete-orphan",
        passive_deletes=True,
        lazy="selectin",
    )


class SignedDocumentSigner(Base):
    """담당자 정보 — 서명자 이름 · 대표자명 · 회원 이름 · 연락처 · 서명 · 서명 IP. 끝난 날부터 10년 뒤 줄째 지운다."""

    __tablename__ = "signed_document_signer"

    document_id = Column(
        UUID(as_uuid=True), ForeignKey("signed_document.id", ondelete="CASCADE"), primary_key=True
    )
    signer_name = Column(String(100), nullable=True)
    representative_name = Column(String(100), nullable=True)
    member_name = Column(String(100), nullable=True)
    phone = Column(String(30), nullable=True)
    email = Column(String(255), nullable=True)
    # 기본협약서는 서명 그림 파일 주소(/uploads/…), 매장 계약서는 PNG data URL.
    signature = Column(Text, nullable=True)
    signed_ip = Column(String(64), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)
