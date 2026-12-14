"""인증 도메인 모델 — 사용자 + 리프레시 토큰 + 소셜 계정 + 비밀번호 재설정."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import (
    Boolean,
    Column,
    Date,
    DateTime,
    ForeignKey,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import object_session, relationship

from src.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


_KST = timezone(timedelta(hours=9))

# 지금 제휴사 기본협약서 판 — 프런트 partners/_components/agreement.json 의 version 과 같아야 한다(다르면 동의가 409).
# 협약서 내용을 바꾸면 둘 다 올린다 — 예전 판에 동의한 회원은 새 판에 다시 동의한다(2026-11-18 사용자).
# 2026-11-18 사용자: "지금 하는 걸 1.0으로" — 운영에 나간 v1.3 다음이지만 새 협약서부터 1.0으로 다시 센다(판이 다르면 다시 동의).
PARTNER_AGREEMENT_VERSION = "1.0"


# 회원 유형 순서 — 가입 화면 카드와 같다(프런트 lib/memberCategory.ts MEMBER_CATEGORIES).
CATEGORY_ORDER = ("general", "advertiser", "agency", "media_owner", "partner")


class User(Base):
    __tablename__ = "users"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    # 로그인 아이디 — 이메일가입은 email 과 동일, SNS 가입은 제공자(카카오/네이버) 이메일.
    login_id = Column(String(255), nullable=False, unique=True, index=True)
    # 연락받을(인증) 이메일 — 수신 가능 여부만 검증하므로 중복 허용(unique 아님).
    email = Column(String(255), nullable=False, index=True)
    password = Column(String(255), nullable=True)
    name = Column(String(100), nullable=True)
    phone = Column(String(30), nullable=True, unique=True)
    role = Column(String(20), nullable=False, default="user")
    verified = Column(Boolean, nullable=False, default=False)
    verify_token = Column(String(255), nullable=True)
    # 회원(member) 운영 필드 — 설계서 §3.1
    # 개인/기업 구분 — 가입 시 더 이상 받지 않지만 기존 회원 데이터 보존용으로 남겨둔다.
    membership_type = Column(String(20), nullable=False, default="individual")  # individual/corporate
    # 회원 유형(가입 1단계 "회원 유형 선택") — advertiser/agency/media_owner/general/partner(제휴사: 매장·콜라보, 063).
    # 도입 전 가입자는 membership_type 으로 채웠다(개인→general, 기업→advertiser, 마이그레이션 041).
    member_category = Column(
        String(20), nullable=False, default="general", server_default="general"
    )
    company_name = Column(String(200), nullable=True)
    # 옛 광고주 브랜드 사진(066) — 브랜드가 여러 개가 되면서 advertiser_brands(068)로 옮겼다. 화면은 더 쓰지 않는다.
    brand_image_url = Column(String(500), nullable=True)
    # 광고주 담당자 정보(068, 모두 선택) — 가입 때 · 내 정보에서. 직함은 아래 position 을 같이 쓴다.
    contact_name = Column(String(100), nullable=True)
    department = Column(String(100), nullable=True)  # 소속팀
    business_card_url = Column(String(500), nullable=True)  # 명함 파일(/uploads/business-card/...)
    business_card_name = Column(String(255), nullable=True)
    # 제휴사(콜라보) 회원 고유번호(P-0001, 069) — 담당자가 어드민에서 미리 등록한 매장과 이 번호로 잇는다.
    partner_code = Column(String(12), nullable=True, unique=True)
    # 제휴사(콜라보) 기본협약 동의 — 동의 시각 · 협약 버전(065). 비어 있으면 아직 동의 전(로그인 시 이어서 하기 창).
    partner_agreed_at = Column(DateTime(timezone=True), nullable=True)
    partner_agreement_version = Column(String(20), nullable=True)
    # 협약서 문서번호(097 · 098) — "ADMIX-COLLAB-{서명 날짜 KST}-{무작위 6자리}", 동의할 때 매긴다. 다시 서명하면 새 번호.
    # 097 때 매긴 번호("20261118-00001")는 그대로 남는다.
    partner_agreement_no = Column(String(40), nullable=True, unique=True)
    # 협약서 표지의 세 시각(098) — 요청일시: 가입 뒤 협약서 작성으로 넘어간 때(처음 협약 = 가입 시각, 동의할 때 정한다).
    # 작성일시: 이번 작성을 시작한 때(진행 상태 첫 저장). 체결일시는 partner_agreed_at.
    partner_agreement_requested_at = Column(DateTime(timezone=True), nullable=True)
    partner_agreement_started_at = Column(DateTime(timezone=True), nullable=True)
    # 동의 전 진행 상태(화면이 정한 JSON — 단계 · 읽은 주제 · 별지 확인 등). 다시 로그인하면 여기서 이어서 한다.
    partner_agreement_progress = Column(JSONB, nullable=True)
    # 기본협약 전자 서명(078) — 서명자 이름 · 구분(representative/delegate) · 서명 그림(PNG) · 동의 때 IP.
    # 서명 시각은 partner_agreed_at. 서명을 받기 전에 동의한 회원은 비어 있다.
    partner_signer_name = Column(String(100), nullable=True)
    partner_signer_role = Column(String(20), nullable=True)
    partner_signature_url = Column(String(500), nullable=True)
    partner_signed_ip = Column(String(64), nullable=True)
    # 기본협약 해지(갱신 거절, 096) — 해지를 누른 시각 · 협약이 끝나는 날(KST, 그날부터 효력 없음 = 그때의 다음 갱신일).
    # 종료일 전에는 해지를 취소할 수 있다(둘 다 지운다).
    partner_termination_requested_at = Column(DateTime(timezone=True), nullable=True)
    partner_termination_effective_on = Column(Date, nullable=True)
    # 직책 · 직함 — 어드민 회원 상세의 "직책", 광고주 담당자 정보의 "직함"(068).
    position = Column(String(100), nullable=True)
    industry = Column(String(100), nullable=True)
    marketing_consent = Column(Boolean, nullable=False, default=False)
    # 마케팅 정보 받을 방법(083) — 문자 · 이메일, 둘 다 가능. 동의(marketing_consent)가 켜져 있을 때만 쓴다.
    marketing_sms = Column(Boolean, nullable=False, default=False, server_default="false")
    marketing_email = Column(Boolean, nullable=False, default=False, server_default="false")
    # 슈퍼 계정 묶음(087) — 유형마다 따로 쓰는 계정들을 같은 값으로 묶어 프로필 메뉴 "계정 전환"으로 오간다. 보통 회원은 비어 있다.
    account_group_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    # active/dormant/sanctioned/withdrawn · withdrawing(탈퇴 신청 — 30일 유예, 128)
    status = Column(String(20), nullable=False, default="active")
    admin_memo = Column(Text, nullable=True)
    withdrawn_at = Column(DateTime(timezone=True), nullable=True)
    # 탈퇴를 신청한 때(128) — 30일 뒤 계정을 지운다(member_withdrawal_service). 그 안에 로그인하면 비운다.
    withdraw_requested_at = Column(DateTime(timezone=True), nullable=True)
    # 마지막 로그인(091) — 토큰을 새로 받을 때마다(로그인 · 소셜 · 계정 전환 · 로그인 유지) auth_service.issue_tokens 가 적는다.
    # updated_at(마지막 업데이트)은 바꾸지 않는다.
    last_login_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False)

    refresh_tokens = relationship(
        "RefreshToken", back_populates="user", cascade="all, delete-orphan"
    )
    social_accounts = relationship(
        "SocialAccount", back_populates="user", cascade="all, delete-orphan"
    )
    password_resets = relationship(
        "PasswordReset", back_populates="user", cascade="all, delete-orphan"
    )
    business_registration = relationship(
        "BusinessRegistration",
        back_populates="user",
        uselist=False,
        cascade="all, delete-orphan",
    )
    sanctions = relationship(
        "MemberSanction", back_populates="user", cascade="all, delete-orphan"
    )
    proposals = relationship(
        "Proposal", back_populates="member", passive_deletes=True
    )
    inquiries = relationship("Inquiry", back_populates="member")

    @property
    def linked_accounts(self) -> list[dict]:
        """같은 묶음(account_group_id)의 계정들 — 자기 자신 포함, 회원 유형 순서(일반 · 광고주 · 대행사 · 매체사 · 제휴사).
        묶음이 없으면 빈 목록. 탈퇴한 계정은 뺀다."""
        session = object_session(self)
        if self.account_group_id is None or session is None:
            return []
        rows = (
            session.query(User.id, User.member_category)
            .filter(User.account_group_id == self.account_group_id, User.status != "withdrawn")
            .all()
        )
        rows.sort(key=lambda r: CATEGORY_ORDER.index(r.member_category) if r.member_category in CATEGORY_ORDER else 99)
        return [{"id": r.id, "member_category": r.member_category} for r in rows]

    @property
    def partner_agreement_ended(self) -> bool:
        """기본협약을 해지해 끝났는지(096) — 종료일(KST)이 오늘이거나 지났으면. 그 전날까지는 유효하다.
        해지하면 종료일은 해지한 다음 날이라(2026-11-26) 다음 날 00:00부터 끝난다."""
        ends = self.partner_termination_effective_on
        return ends is not None and ends <= datetime.now(_KST).date()

    @property
    def partner_agreement_in_force(self) -> bool:
        """협약이 유지 중인지 — 협약했고 해지해 끝나지 않았으면(예전 판 협약도 해지 전까진 유지). 유지 중이면 탈퇴할 수 없다."""
        return self.member_category == "partner" and self.partner_agreed_at is not None and not self.partner_agreement_ended

    @property
    def partner_agreement_outdated(self) -> bool:
        """예전 판 협약서에 동의했는지 — 협약서 내용이 바뀌면 새 판에 다시 동의받는다(2026-11-18 사용자)."""
        return self.partner_agreed_at is not None and self.partner_agreement_version != PARTNER_AGREEMENT_VERSION

    @property
    def partner_agreed_at_effective(self) -> datetime | None:
        """지금 유효한 협약의 동의 시각 — 동의 전이거나 해지해 끝났거나 예전 판에 동의했으면 None.
        제휴사 화면 · 콜라보 참여 · 매장 연결은 이 값으로 본다(끝나면 다시 협약, 2026-11-18 사용자 "응")."""
        if self.partner_agreement_ended or self.partner_agreement_outdated:
            return None
        return self.partner_agreed_at

    @property
    def sns_provider(self) -> str | None:
        """로그인에 사용된 소셜 제공자(kakao/naver). 이메일 가입은 None."""
        return self.social_accounts[0].provider if self.social_accounts else None


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    token = Column(String(512), nullable=False, unique=True, index=True)
    user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    expires_at = Column(DateTime(timezone=True), nullable=False)
    revoked = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=_utcnow, nullable=False)

    user = relationship("User", back_populates="refresh_tokens")


class SocialAccount(Base):
    __tablename__ = "social_accounts"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    provider = Column(String(20), nullable=False)
    provider_id = Column(String(255), nullable=False)
    user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    access_token = Column(Text, nullable=True)
    refresh_token = Column(Text, nullable=True)
    expires_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_utcnow, nullable=False)

    user = relationship("User", back_populates="social_accounts")

    __table_args__ = (
        UniqueConstraint("provider", "provider_id", name="uq_social_accounts_provider"),
    )


class EmailVerification(Base):
    """이메일 인증코드 — 회원가입/SNS 가입 시 수신 가능한 이메일 확인용.

    유저 생성 전에도 발급되므로 email 기준으로 관리(FK 없음).
    """
    __tablename__ = "email_verifications"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(String(255), nullable=False, index=True)
    code = Column(String(10), nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    verified = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=_utcnow, nullable=False)


class PasswordReset(Base):
    __tablename__ = "password_resets"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    token = Column(String(255), nullable=False, unique=True, index=True)
    user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    expires_at = Column(DateTime(timezone=True), nullable=False)
    used = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=_utcnow, nullable=False)

    user = relationship("User", back_populates="password_resets")


class MemberWithdrawal(Base):
    """탈퇴 기록(128) — 신청 한 번에 한 줄. 복구하면 restored_at, 30일 뒤 계정을 지우면(확정) completed_at.
    지운 뒤에도 관리자 "탈퇴 회원"에 보이게 이름 · 연락처는 가려서 두고, 확정하고 10년 뒤 지운다.
    계정이 없어지니 user_id 는 외래 키가 아니다."""

    __tablename__ = "member_withdrawal"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    member_category = Column(String(20), nullable=True)
    name_masked = Column(String(100), nullable=True)
    login_id_masked = Column(String(255), nullable=True)
    phone_masked = Column(String(30), nullable=True)
    company_name = Column(String(200), nullable=True)
    # 탈퇴할 때 회원이 적은 사유(선택, 500자까지)
    reason = Column(Text, nullable=True)
    requested_at = Column(DateTime(timezone=True), nullable=False)
    restored_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
