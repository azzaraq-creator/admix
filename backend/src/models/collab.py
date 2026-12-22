"""콜라보 — admix가 어드민에서 여는 모집 공고와 매장별 참여(069).

흐름: 모집 공고(published) → 매장 선착순 신청(applied) → admix가 확정 요청(requested) → 매장이 진행 항목을 확인하고
최종 확정(confirmed, 확정서 번호) → 설치(admix 사진) → 진행 · 점검 사진(매장) → 철수 · 완료.
확정 요청 전 매장이 빠지거나(declined 미참여) 광고주 사정으로 접히면(cancelled) 참여 이력에만 남는다.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, Date, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from src.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def collab_open_to(collab, user) -> bool:
    """이 회원에게 보이고 알림이 가는 콜라보인지 — 보통 콜라보(test_user_ids 없음)는 누구나, 테스트 콜라보는 고른 회원만."""
    ids = getattr(collab, "test_user_ids", None)
    return ids is None or (user is not None and str(user.id) in ids)


class Collab(Base):
    __tablename__ = "collab"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    brand_name = Column(String(100), nullable=False)
    brand_image_url = Column(String(500), nullable=True)
    title = Column(String(200), nullable=False)
    summary = Column(Text, nullable=True)
    collab_type = Column(String(10), nullable=False, default="ready", server_default="ready")  # ready/made
    recruit_start = Column(Date, nullable=False)
    recruit_end = Column(Date, nullable=False)
    # 최종 확정 기한(시각까지) — 확정 요청을 받은 매장은 이때까지 확정한다.
    confirm_due = Column(DateTime(timezone=True), nullable=True)
    # 모집 마감 시각(111) — 비면 모집 기간대로, 차 있으면 기간이 남아도 마감. 진행 확정 때 채우고 어드민이 열고 닫는다.
    recruit_closed_at = Column(DateTime(timezone=True), nullable=True)
    # 확정 마감 시각(121) — 비면 매장 확정 기한까지 받고, 차 있으면 기한이 남아도 더 받지 않는다. 어드민이 마감 · 다시 받기.
    confirm_closed_at = Column(DateTime(timezone=True), nullable=True)
    install_date = Column(Date, nullable=False)
    start_date = Column(Date, nullable=False)
    end_date = Column(Date, nullable=False)
    removal_date = Column(Date, nullable=False)
    # 점검일 — [{step: check1, date: "2026-11-05", day: 3}, …] 진행 기간의 25 · 60 · 90% 날(저장할 때 서버가 만든다).
    checks = Column(JSONB, nullable=False, default=list, server_default="[]")
    task = Column(Text, nullable=True)  # 매장이 할 일 한 줄
    items = Column(JSONB, nullable=False, default=list, server_default="[]")  # [{label, note}] 진행 항목
    space = Column(String(200), nullable=True)
    quantity = Column(Integer, nullable=True)
    benefit = Column(String(200), nullable=True)
    # 매장 혜택 지급 시점 · 점검 사진 요청(102, 2026-11-27) — 비면 매장 화면이 "콜라보 시작 전 지급" · "남은 수량이 보이게 사진 한 장".
    benefit_when = Column(String(100), nullable=True)
    check_photo = Column(String(200), nullable=True)
    staff_script = Column(Text, nullable=True)
    target_stores = Column(Integer, nullable=False, default=1, server_default="1")
    # 최소 매장 수(109, 12-01) — 이만큼은 확정돼야 진행. 비면 정하지 않음. 의뢰에서 모집을 시작하면 기획안 값을 옮긴다.
    min_stores = Column(Integer, nullable=True)
    status = Column(String(20), nullable=False, default="draft", server_default="draft")  # draft/published/cancelled
    # 테스트 콜라보(125) — 비면 보통 콜라보, 차 있으면 이 제휴사 회원(id 문자열)들에게만 보이고 알림도 이들에게만 간다.
    test_user_ids = Column(JSONB, nullable=True)
    admin_memo = Column(Text, nullable=True)
    # 결과 보고서 임시 글(134) — {summary, result, feedback, next, updatedAt, updatedBy}. 양식이 정해지기 전 admix만 쓰고 본다.
    report_note = Column(JSONB(none_as_null=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False)

    participants = relationship(
        "CollabParticipant", back_populates="collab", cascade="all, delete-orphan", passive_deletes=True
    )
    notices = relationship(
        "CollabNotice",
        back_populates="collab",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="CollabNotice.created_at",
    )
    # 결과 보고서 파일(086) — 올린 순.
    report_files = relationship(
        "CollabReportFile",
        back_populates="collab",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="CollabReportFile.created_at",
    )
    # 광고주 계약서 줄(110) — 진행을 확정하면 생기고, 모집을 다시 열어 진행 확정을 되돌리면 지운다.
    # 단계(collab_service.phase_of)가 진행 확정 뒤를 "준비"로 가르는 데 쓴다. 읽기만.
    brand_contract = relationship(
        "CollabContract",
        primaryjoin="and_(Collab.id == foreign(CollabContract.collab_id), CollabContract.party == 'brand')",
        uselist=False,
        viewonly=True,
        lazy="selectin",
    )
    # 매장 변동(117) — 진행 확정 뒤 빠진 확정 매장 · 대체 매장, 남긴 순. 읽기만.
    store_changes = relationship("CollabStoreChange", viewonly=True, order_by="CollabStoreChange.created_at")

    @property
    def is_test(self) -> bool:
        return self.test_user_ids is not None

    def open_to(self, user) -> bool:
        return collab_open_to(self, user)

    def open_to_store(self, store) -> bool:
        """이 매장(연결 회원 중 누구라도)이 볼 수 있는 콜라보인지."""
        if self.test_user_ids is None:
            return True
        return store is not None and any(str(m.user_id) in self.test_user_ids for m in store.members)


class CollabParticipant(Base):
    """매장 한 곳의 콜라보 참여 — 신청부터 확정 · 사진 · 재입고 요청까지."""

    __tablename__ = "collab_participant"
    __table_args__ = (UniqueConstraint("collab_id", "store_id", name="uq_collab_participant_store"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    collab_id = Column(UUID(as_uuid=True), ForeignKey("collab.id", ondelete="CASCADE"), nullable=False)
    store_id = Column(
        UUID(as_uuid=True), ForeignKey("cafe_store.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    status = Column(String(20), nullable=False, default="applied", server_default="applied")
    applied_at = Column(DateTime(timezone=True), default=_utcnow, nullable=False)
    requested_at = Column(DateTime(timezone=True), nullable=True)
    confirmed_at = Column(DateTime(timezone=True), nullable=True)
    confirm_no = Column(String(30), nullable=True, unique=True)
    confirmer = Column(String(100), nullable=True)
    checked_items = Column(Integer, nullable=True)
    closed_at = Column(DateTime(timezone=True), nullable=True)  # 미참여 · 취소 처리 시각
    restock_requested_at = Column(DateTime(timezone=True), nullable=True)
    # 재입고를 요청한 회원(126) — 매장 하나에 회원이 여럿이라 다른 회원 화면에 누가 했는지 보인다.
    restock_user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    # 광고주가 고른 때(104) — 비면 후보. 신청(applied)일 때만 뜻이 있고, 확정 요청 · 확정은 고른 매장이다.
    picked_at = Column(DateTime(timezone=True), nullable=True)
    # 매장이 최종 확정 요청을 거절한 사유(105, 선택) · 누가 미참여로 닫았는지('store' = 매장 거절, 비면 어드민 · 광고주).
    decline_reason = Column(Text, nullable=True)
    declined_by = Column(String(20), nullable=True)
    read_notice_ids = Column(JSONB, nullable=False, default=list, server_default="[]")
    admin_memo = Column(Text, nullable=True)
    # 매장별 확정 기한(117) — 비면 콜라보 확정 기한. 진행 확정 뒤 대체 매장 확정 요청에만 쓴다.
    confirm_due = Column(DateTime(timezone=True), nullable=True)
    # 방문 안내(118) — 어드민이 매장에 보낸 설치 · 철수 방문 일시(설치는 예상 소요 분), *_sent_at 은 마지막으로 보낸 때.
    install_visit_at = Column(DateTime(timezone=True), nullable=True)
    install_visit_minutes = Column(Integer, nullable=True)
    install_visit_sent_at = Column(DateTime(timezone=True), nullable=True)
    removal_visit_at = Column(DateTime(timezone=True), nullable=True)
    removal_visit_sent_at = Column(DateTime(timezone=True), nullable=True)
    # 철수 완료(119) — admix가 이 매장에서 철수를 마쳤다고 기록한 때. 매장 화면은 이게 있어야 완료로 본다.
    removed_at = Column(DateTime(timezone=True), nullable=True)

    collab = relationship("Collab", back_populates="participants")
    store = relationship("PartnersStore")
    photos = relationship(
        "CollabPhoto",
        back_populates="participant",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="CollabPhoto.created_at",
    )
    restock_user = relationship("User", foreign_keys=[restock_user_id])
    # 참여 이력(106) — 상태가 바뀔 때마다 한 줄씩, 지우지 않고 쌓는다.
    logs = relationship(
        "CollabParticipantLog",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="CollabParticipantLog.created_at",
    )


class CollabParticipantLog(Base):
    """참여 이력 한 줄(106) — kind 는 신청 · 광고주 고름 · 확정 요청 · 확정 · 거절 · 미참여 · 취소 등, actor 는 누가(store · admix · brand)."""

    __tablename__ = "collab_participant_log"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    participant_id = Column(
        UUID(as_uuid=True), ForeignKey("collab_participant.id", ondelete="CASCADE"), nullable=False
    )
    kind = Column(String(20), nullable=False)
    actor = Column(String(10), nullable=True)
    detail = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=_utcnow, nullable=False)
    # 매장(actor=store) 동작을 한 회원(126) — 비면 예전 기록 · 어드민 · 광고주.
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    user = relationship("User", lazy="joined")


class CollabPhoto(Base):
    """설치(admix) · 1~3차 점검(매장 · admix) 사진 — 단계마다 여러 장(107). 매장 사진은 검토 전까지만 다시 올릴 수 있다."""

    __tablename__ = "collab_photo"
    __table_args__ = (Index("ix_collab_photo_participant_step", "participant_id", "step"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    participant_id = Column(
        UUID(as_uuid=True), ForeignKey("collab_participant.id", ondelete="CASCADE"), nullable=False
    )
    step = Column(String(10), nullable=False)
    image_url = Column(String(500), nullable=False)
    uploaded_by = Column(String(10), nullable=False, default="cafe", server_default="cafe")
    created_at = Column(DateTime(timezone=True), default=_utcnow, nullable=False)
    # 광고주에게 올린 때(118) — admix 사진은 올리는 순간, 매장 점검 사진은 어드민이 검토해 올린다. 비면 검토 대기.
    published_at = Column(DateTime(timezone=True), nullable=True)
    # 매장 사진을 올린 회원(126).
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    participant = relationship("CollabParticipant", back_populates="photos")
    user = relationship("User", lazy="joined")


class CollabNotice(Base):
    """콜라보 공지 — 확정한 매장의 진행 안내함에 보인다."""

    __tablename__ = "collab_notice"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    collab_id = Column(
        UUID(as_uuid=True), ForeignKey("collab.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title = Column(String(200), nullable=False)
    body = Column(Text, nullable=False)
    author = Column(String(100), nullable=False, default="admix 운영팀", server_default="admix 운영팀")
    created_at = Column(DateTime(timezone=True), default=_utcnow, nullable=False)

    collab = relationship("Collab", back_populates="notices")
    # 매장별 확인 기록(108) — 어드민 공지 칸 "확인 n곳 · 안 확인 n곳".
    reads = relationship("CollabNoticeRead", cascade="all, delete-orphan", passive_deletes=True)


class CollabNoticeRead(Base):
    """공지 확인(108, 11-30) — 제휴사가 진행 안내함에서 "확인했어요"를 누른 때. 108 전 확인은 때를 몰라 read_at 이 비었다."""

    __tablename__ = "collab_notice_read"
    __table_args__ = (UniqueConstraint("notice_id", "participant_id", name="uq_collab_notice_read"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    notice_id = Column(
        UUID(as_uuid=True), ForeignKey("collab_notice.id", ondelete="CASCADE"), nullable=False, index=True
    )
    participant_id = Column(
        UUID(as_uuid=True), ForeignKey("collab_participant.id", ondelete="CASCADE"), nullable=False
    )
    read_at = Column(DateTime(timezone=True), nullable=True)
    # 확인한 회원(126).
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    user = relationship("User", lazy="joined")


class CollabReportFile(Base):
    """콜라보 결과 보고서 파일(086) — 어드민 "콜라보 결과"에서 올려 모아 둔다. 여러 개 가능."""

    __tablename__ = "collab_report_file"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    collab_id = Column(
        UUID(as_uuid=True), ForeignKey("collab.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name = Column(String(255), nullable=False)
    url = Column(String(500), nullable=False)
    size = Column(Integer, nullable=False)
    uploaded_by = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_utcnow, nullable=False)

    collab = relationship("Collab", back_populates="report_files")


class CollabStoreChange(Base):
    """매장 변동(117) — 진행 확정 뒤 확정 매장이 진행하지 못해 빠진 기록과 대체 매장 제안.
    admix 제안(proposed_store) → 광고주 수락(answer=accepted, 확정 요청 replacement) · 거절(rejected) → 매장 확정이면 대체 완료."""

    __tablename__ = "collab_store_change"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    collab_id = Column(
        UUID(as_uuid=True), ForeignKey("collab.id", ondelete="CASCADE"), nullable=False, index=True
    )
    participant_id = Column(
        UUID(as_uuid=True), ForeignKey("collab_participant.id", ondelete="CASCADE"), nullable=False
    )
    reason = Column(Text, nullable=False)
    created_by = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_utcnow, nullable=False)
    proposed_store_id = Column(
        UUID(as_uuid=True), ForeignKey("cafe_store.id", ondelete="SET NULL"), nullable=True
    )
    proposed_at = Column(DateTime(timezone=True), nullable=True)
    proposed_by = Column(String(255), nullable=True)
    answer = Column(String(10), nullable=True)
    answered_at = Column(DateTime(timezone=True), nullable=True)
    replacement_id = Column(
        UUID(as_uuid=True), ForeignKey("collab_participant.id", ondelete="SET NULL"), nullable=True
    )

    participant = relationship("CollabParticipant", foreign_keys=[participant_id])
    proposed_store = relationship("PartnersStore", foreign_keys=[proposed_store_id])
    replacement = relationship("CollabParticipant", foreign_keys=[replacement_id])
