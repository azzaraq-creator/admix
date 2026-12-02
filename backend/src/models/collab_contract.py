"""콜라보 계약서(110) — 광고주 진행 확정 뒤 광고주 계약서(스캔 · 직접 받음) · 매장 전용 계약서(전자 서명 링크)."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, Date, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID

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
    # 매장 전자 서명 — 서명자 이름 · 손 서명 PNG(data URL) · 서명한 때.
    signer_name = Column(String(100), nullable=True)
    signature = Column(Text, nullable=True)
    signed_at = Column(DateTime(timezone=True), nullable=True)
    # 광고주가 진행을 확정한 때(이 콜라보 계약서 줄이 생긴 때).
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)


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
    # 입금 기한 공지 — 광고주 계약서를 admix가 확인한 날 기준 일주일 안(기본값 +7일, admix가 정한다).
    payment_due = Column(Date, nullable=True)
    # 확정 매장 금액 — 계산서 합계는 이 금액 + 제작비(production_costs).
    payment_amount = Column(Integer, nullable=True)
    # admix 제작비 — 제작 항목마다 금액 [{"label", "amount"}](12-01 사용자 "제작 항목마다 금액").
    production_costs = Column(JSONB, nullable=True)
    payment_noticed_at = Column(DateTime(timezone=True), nullable=True)
    paid_at = Column(DateTime(timezone=True), nullable=True)
    # admix 제작(진행 항목 중 준비 주체가 admix) — 입금 확인 뒤에만 시작한다.
    production_started_at = Column(DateTime(timezone=True), nullable=True)
    production_done_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)
