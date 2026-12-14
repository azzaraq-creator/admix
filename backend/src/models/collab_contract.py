"""콜라보 계약서(110) — 광고주 진행 확정 뒤 광고주 계약서(스캔 · 직접 받음) · 매장 전용 계약서(전자 서명 링크)."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from src.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class CollabContract(Base):
    __tablename__ = "collab_contract"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    collab_id = Column(UUID(as_uuid=True), ForeignKey("collab.id", ondelete="CASCADE"), nullable=False, index=True)
    # brand(광고주 — 콜라보마다 하나) / store(확정한 참여 매장마다 하나)
    party = Column(String(10), nullable=False)
    participant_id = Column(
        UUID(as_uuid=True), ForeignKey("collab_participant.id", ondelete="CASCADE"), nullable=True, unique=True
    )
    # brand: pending → submitted → confirmed / store: pending → signed
    status = Column(String(20), nullable=False, default="pending", server_default="pending")
    # 매장 서명 페이지 주소(/contract/<token>) — 로그인 없이 연다.
    token = Column(String(64), nullable=True, unique=True)
    # 광고주 계약서 스캔본(광고주가 올림 · admix가 대신 올림).
    file_url = Column(String(500), nullable=True)
    file_name = Column(String(255), nullable=True)
    file_size = Column(Integer, nullable=True)
    # upload(광고주가 올림) / admin(admix가 대신 올림) / direct(원본을 직접 받음 — 파일 없이 확인)
    received_via = Column(String(10), nullable=True)
    submitted_at = Column(DateTime(timezone=True), nullable=True)
    confirmed_at = Column(DateTime(timezone=True), nullable=True)
    # 매장 전자 서명한 때. 서명자 이름 · 손 서명은 보관 문서(signed_document)의 담당자 정보에만 둔다(129).
    signed_at = Column(DateTime(timezone=True), nullable=True)
    # 서명한 회원(126) — 매장 하나에 회원이 여럿이라 다른 회원 화면에 누가 서명했는지 보인다.
    signed_user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    signed_user = relationship("User", foreign_keys=[signed_user_id])
    # 광고주가 진행을 확정한 때(이 콜라보 계약서 줄이 생긴 때).
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)

    # 서명한 매장 계약서의 보관 문서(129) — 이 줄을 지워도 문서는 남는다.
    document = relationship(
        "SignedDocument",
        primaryjoin="and_(foreign(SignedDocument.source_id) == CollabContract.id, "
        "SignedDocument.kind == 'store_contract')",
        viewonly=True,
        uselist=False,
    )

    @property
    def signer_name(self) -> str | None:
        """서명자 이름 — 10년이 지나 담당자 정보를 지웠으면 None."""
        signer = self.document.signer if self.document is not None else None
        return signer.signer_name if signer is not None else None

    @property
    def signature(self) -> str | None:
        """손 서명 PNG(data URL) — 10년이 지나 담당자 정보를 지웠으면 None."""
        signer = self.document.signer if self.document is not None else None
        return signer.signature if signer is not None else None


class CollabDeal(Base):
    """콜라보 진행 거래(110) — 목표 미달 진행 답 · 광고주 취소 · 입금 기한 공지 · 입금 확인 · admix 제작. 콜라보마다 한 줄."""

    __tablename__ = "collab_deal"

    collab_id = Column(UUID(as_uuid=True), ForeignKey("collab.id", ondelete="CASCADE"), primary_key=True)
    # 목표 미달 때 광고주 답 — "proceed"(이대로 진행). 안 하면 캠페인을 취소한다(cancelled_at).
    decision = Column(String(10), nullable=True)
    decided_at = Column(DateTime(timezone=True), nullable=True)
    # 진행 확정한 쪽 — advertiser · admix(대신 진행 확정). 확정한 때는 광고주 계약서 줄 created_at.
    proceeded_by = Column(String(10), nullable=True)
    # 광고주가 캠페인(진행 확정 전) · 콜라보(진행 확정 뒤)를 취소한 때 — collab.status 도 cancelled 로 바꾼다.
    cancelled_at = Column(DateTime(timezone=True), nullable=True)
    # 취소한 쪽 — advertiser · admix(광고주 대신 취소). 비면 광고주.
    cancelled_by = Column(String(10), nullable=True)
    # 입금 기한 — 계약서를 보낼 때 admix가 정한다(기본값 보내는 날 +7일).
    payment_due = Column(Date, nullable=True)
    # 금액 정한 확정 매장 합계 — 계산서 합계는 이 금액 + 금액 협의 매장 금액(store_costs) + 제작비(production_costs).
    payment_amount = Column(Integer, nullable=True)
    # admix 제작비 — 제작 항목마다 금액 [{"label", "amount"}].
    production_costs = Column(JSONB, nullable=True)
    # 금액 협의 매장 금액 — 매장마다 [{"storeId", "name", "amount"}](112).
    store_costs = Column(JSONB, nullable=True)
    payment_noticed_at = Column(DateTime(timezone=True), nullable=True)
    paid_at = Column(DateTime(timezone=True), nullable=True)
    # admix 제작(진행 항목 중 준비 주체가 admix) — 입금 확인 뒤에만 시작한다.
    production_started_at = Column(DateTime(timezone=True), nullable=True)
    production_done_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)


class CollabEvent(Base):
    """콜라보 기록 한 줄(113) — 어드민 모집 마감 · 다시 열기와, 다시 열 때 지워지는 진행 확정 · 계약서 올림 · 진행 답.
    kind 는 광고주 기록과 같은 이름(proceeded · contract_upload · contract_direct · decision · recruit_reopened · recruit_closed · confirm_closed · confirm_reopened)."""

    __tablename__ = "collab_event"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    collab_id = Column(UUID(as_uuid=True), ForeignKey("collab.id", ondelete="CASCADE"), nullable=False, index=True)
    kind = Column(String(30), nullable=False)
    # brand · admix
    actor = Column(String(10), nullable=False)
    detail = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)


class CollabProductionItem(Base):
    """admix 제작 항목 하나(115) — 어떻게 시작했는지 · 시작 · 완료. 항목 이름(조건이 있으면 조건)으로 진행 항목과 잇는다."""

    __tablename__ = "collab_production_item"
    __table_args__ = (UniqueConstraint("collab_id", "label", name="uq_collab_production_item_label"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    collab_id = Column(UUID(as_uuid=True), ForeignKey("collab.id", ondelete="CASCADE"), nullable=False, index=True)
    label = Column(String(60), nullable=False)
    # 어떻게 시작했는지 — 업체 · 수량 · 방법 등.
    start_note = Column(Text, nullable=True)
    started_at = Column(DateTime(timezone=True), nullable=True)
    done_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)

    photos = relationship(
        "CollabProductionPhoto",
        cascade="all, delete-orphan",
        order_by="CollabProductionPhoto.created_at",
        lazy="selectin",
    )


class CollabProductionPhoto(Base):
    """제작 사진 한 장(115) — step: draft 시안 · process 과정 · done 완료."""

    __tablename__ = "collab_production_photo"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    item_id = Column(
        UUID(as_uuid=True), ForeignKey("collab_production_item.id", ondelete="CASCADE"), nullable=False, index=True
    )
    step = Column(String(10), nullable=False)
    image_url = Column(String(500), nullable=False)
    # 올린 관리자 이름(없으면 이메일).
    uploaded_by = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)
