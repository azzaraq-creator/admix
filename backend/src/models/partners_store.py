"""제휴사(콜라보) 매장 — admix 담당자가 어드민 "콜라보 → 매장 관리"에서 등록하고, 제휴사 회원(고유번호 P-0001)과 잇는다.
제휴사는 내 매장에서 보기만 하고, 고칠 곳은 "수정 요청"(PartnersStoreRequest)으로 보낸다. 광고주는 콜라보할 매장을 찾아본다.

매장을 저장하면 매체 찾기에 보이도록 media 표에 "콜라보" 카테고리 줄을 함께 만든다(media_id, CF-0001).
그 줄은 partners_service.sync_media 가 매장 값으로 덮어쓴다 — 어드민 매체 관리·AI 추천에는 나오지 않는다.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from src.database import Base


# 매체 찾기에서 콜라보 매장이 쓰는 카테고리(대) — media_service·ai_index 가 같은 값을 쓴다.
PARTNERS_MEDIA_CATEGORY = "콜라보"

# 등급별 하루 금액(원) 기본값 — 새 매장 유형이 처음 갖는 값이고, 유형이 없는 매장은 이 값을 쓴다(135).
GRADE_DAY_FEE_DEFAULT = {"S": 400_000, "A": 200_000, "B": 100_000, "C": 50_000}


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class PartnersStoreType(Base):
    """매장 유형(카페 · 식당 …, 070) — 이름과 등급별 하루 금액(135). 유형별 매장 어필 칩 · 조건 메모는 없앴다(칸만 남음).
    어드민 "콜라보 → 매장 유형 관리"에서 관리한다."""

    __tablename__ = "cafe_store_type"

    id = Column(Integer, primary_key=True, autoincrement=True)
    name = Column(String(20), nullable=False, unique=True)
    sort_order = Column(Integer, nullable=False, default=0, server_default="0")
    tags = Column(JSONB, nullable=False, default=list, server_default="[]")  # 예전 매장 어필 칩 값 — 11-17 없앰, 읽고 쓰지 않음
    notes = Column(JSONB, nullable=False, default=list, server_default="[]")  # 예전 자주 쓰는 조건 메모 — 11-17 없앰, 읽고 쓰지 않음
    # 등급별 하루 금액(원) {"S": 400000, …}(135) — 이 유형 매장의 기준 금액. 매장 편집에서 등급을 고르면 매장 금액에 채우고,
    # 광고주 매장 팜플렛 · 의뢰서 예상 비용도 이 값을 쓴다. 유형이 없는 매장은 partners_service.GRADE_DAY_FEE_DEFAULT.
    grade_fees = Column(
        JSONB,
        nullable=False,
        default=lambda: dict(GRADE_DAY_FEE_DEFAULT),
        server_default=text("""'{"S": 400000, "A": 200000, "B": 100000, "C": 50000}'::jsonb"""),
    )
    created_at = Column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False)


class PartnersStore(Base):
    __tablename__ = "cafe_store"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    # 매장 ID — 담당자가 미리 등록해 두고, 제휴사 회원과 이 번호로 잇는다(069). 094부터 무작위 S-XXXX-XXXX
    # (헷갈리는 0 · O · 1 · I · L 은 빼고, 11-17 사용자: "매장ID를 좀 어렵게") — partners_service.new_store_code.
    store_code = Column(String(12), nullable=True, unique=True)
    # 예전 연결 회원 칸(cafe_store.owner_user_id)은 094부터 쓰지 않는다 — 연결 회원은 members(cafe_store_member, 여러 명).
    # 배포 때 옛 코드가 잠깐 읽을 수 있어 DB 칸은 남겨 두었다(다음 마이그레이션에서 지운다).
    # 매체 찾기에 보이는 media 줄(CF-0001). 숨김이거나 좌표가 없으면 비어 있다.
    media_id = Column(
        String(20), ForeignKey("media.media_id", ondelete="SET NULL"), nullable=True, unique=True
    )
    name = Column(String(200), nullable=False)
    # 매장 유형(카페 · 식당 …) — 매장 폼의 칩 값이 유형에 따라 바뀐다. 유형을 지우면 비워진다(070).
    store_type_id = Column(
        Integer, ForeignKey("cafe_store_type.id", ondelete="SET NULL"), nullable=True, index=True
    )
    address = Column(String(500), nullable=False)  # 도로명 주소
    address_detail = Column(String(200), nullable=True)
    city = Column(String(100), nullable=True)
    district = Column(String(100), nullable=True)
    latitude = Column(Numeric(10, 7), nullable=True)
    longitude = Column(Numeric(10, 7), nullable=True)
    # 사진 주소(장수 제한 없음) — 분류 순으로 두고, 분류마다 첫 장이 그 분류의 대표 사진(매체 찾기 · 광고주 매장 카드에 보인다).
    image_urls = Column(JSONB, nullable=False, default=list, server_default="[]")
    # 사진 분류 — 사진 주소 → exterior 외관 · interior 내관 · counter 카운터 · menu 메뉴 · etc 기타(069, 073).
    image_kinds = Column(JSONB, nullable=False, default=dict, server_default="{}")
    # 사진 메모 — 사진 주소 → 짧은 메모(어드민이 적고, 광고주 매장 상세에서 사진 설명으로 보인다, 073).
    image_memos = Column(JSONB, nullable=False, default=dict, server_default="{}")
    # 사진 올린 때 — 사진 주소 → ISO 시각(UTC). 저장할 때 처음 보는 주소에만 붙고, 어드민 매장 폼 메모 아래에 보인다(075).
    image_dates = Column(JSONB, nullable=False, default=dict, server_default="{}")
    phone = Column(String(30), nullable=True)  # 매장 전화 또는 사장님 휴대폰
    owner_name = Column(String(100), nullable=True)
    tags = Column(JSONB, nullable=False, default=list, server_default="[]")  # 예전 매장 어필 — 11-17 사용자 요청으로 없앰, 읽고 쓰지 않음
    # 예전 조건 메모(069) — 11-17 가능 범위(scope)로 바뀌어 읽고 쓰지 않는다(칸만 남음).
    notes = Column(JSONB, nullable=False, default=list, server_default="[]")
    # 가능 범위(093) — {"print": "ok", "goods": "no", …} 항목마다 가능 · 불가능(partners_service.SCOPE_ITEMS), 고르지 않은 항목은 없다.
    scope = Column(JSONB, nullable=False, default=dict, server_default="{}")
    # 주요 고객층 · 소개(최대 1000자) · 규모(좌석 수) — 093, 어드민 매장 정보 탭 · 영업 기록 매장 정보에서 적는다(11-17 사용자).
    main_customers = Column(String(100), nullable=True)
    intro = Column(String(1000), nullable=True)
    seats = Column(Integer, nullable=True)
    # 운영 시간 글(화면에 보이는 것) — 어드민 입력값(hours)이 있으면 서버가 그 값으로 만든다.
    business_hours = Column(String(300), nullable=True)
    # 운영 시간 입력값 — {"slots": [{"days": daily|weekday|weekend, "open": "10:00", "close": "22:00"}] (2개까지),
    # "closed": ["mon", …, "sun", "holiday"]}(073). 예전에 글로만 적은 매장은 null.
    hours = Column(JSONB, nullable=True)
    status = Column(String(20), nullable=False, default="active", server_default="active")  # active/hidden
    # 회원 없이 협업 확정한 때(130) — 영업 기록 "협업 확정". 협업 확정 매장 = 연결 회원이 있거나 이 칸이 찬 매장(is_partnered).
    partnered_at = Column(DateTime(timezone=True), nullable=True)
    admin_memo = Column(Text, nullable=True)
    # 콜라보 등급(S·A·B·C, 기준은 아직 정하지 않음)과 매장별 금액(1건, 원) — admix가 어드민에서 정한다. 광고주·어드민만 본다(067).
    collab_grade = Column(String(1), nullable=True)
    collab_fee = Column(Integer, nullable=True)
    # 등급 점수 — 항목(sales 매출 50 · seats 규모 20 · collab 공간 활용 30)별 {score, memo}. 어드민만 본다(077).
    grade_scores = Column(JSONB, nullable=False, default=dict, server_default="{}")
    created_at = Column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False)

    store_type = relationship("PartnersStoreType")
    # 연결 회원 — 먼저 연결한 순(094).
    members = relationship(
        "PartnersStoreMember",
        back_populates="store",
        order_by="PartnersStoreMember.created_at",
        cascade="all, delete-orphan",
    )

    @property
    def member_users(self) -> list:
        """연결 회원(User) — 먼저 연결한 순."""
        return [m.user for m in self.members if m.user is not None]


class PartnersStoreMember(Base):
    """매장 연결 회원(094) — 매장 하나에 제휴사 회원 여럿, 회원 하나에 매장 여럿(11-17 사용자: "n:1도 되게").
    대표 · 매니저를 나누지 않고 권한은 모두 같다(사용자: "구분 안 하고 권한 똑같이").
    via — admin 담당자가 연결 · request 회원이 매장 ID로 연결 요청 → 어드민 승인 · lead 영업 기록 회원 연결."""

    __tablename__ = "cafe_store_member"
    __table_args__ = (UniqueConstraint("store_id", "user_id", name="uq_cafe_store_member"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    store_id = Column(
        UUID(as_uuid=True), ForeignKey("cafe_store.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    via = Column(String(20), nullable=False, default="admin", server_default="admin")
    created_at = Column(DateTime(timezone=True), default=_utcnow, nullable=False)

    store = relationship("PartnersStore", back_populates="members")
    user = relationship("User")


class PartnersStoreRequest(Base):
    """매장 수정 요청 — 제휴사가 내 매장 정보에서 바꿀 항목을 골라 새 값을 보내고(074),
    어드민 "콜라보 → 수정 요청"에서 반영(처리 완료)하거나 처리 불가(사유)로 답한다(069)."""

    __tablename__ = "cafe_store_request"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    store_id = Column(
        UUID(as_uuid=True), ForeignKey("cafe_store.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    # 바꿀 항목 — name · address · hours · phone · owner_name · scope(partners_service.REQUEST_FIELDS). 예전 tags · notes는 기록만.
    # "inquiry" 는 추가 요청 · 문의(글은 content, 11-12). 예전 자유 입력은 비어 있다.
    # "link_store" 는 매장 연결 요청(094) — 아직 연결되지 않은 회원(user_id)이 매장 ID로 이 매장(store_id)에 연결을 요청한다.
    field = Column(String(20), nullable=True)
    # "무엇에서 → 무엇으로" 글(서버가 만든다). before_text 는 반영할 때 그때 매장 값으로 다시 맞춘다.
    before_text = Column(Text, nullable=True)
    after_text = Column(Text, nullable=True)
    # 반영할 값 그대로 — 주소는 {address, address_detail, city, district, latitude, longitude}, 운영 시간은 hours 입력값.
    after_value = Column(JSONB, nullable=True)
    # 담당자에게 남기는 메모(선택). 추가 요청 · 문의와 예전 자유 입력 요청은 이 글이 요청 자체.
    content = Column(Text, nullable=True)
    status = Column(String(20), nullable=False, default="pending", server_default="pending")  # pending/done/rejected
    # 담당자 답 — 처리 불가(rejected)면 사유(꼭 적는다).
    admin_reply = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=_utcnow, nullable=False)
    # 마지막으로 바뀐 때 — 보냄 · 다시 보냄 · 처리(074).
    updated_at = Column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False)
    handled_at = Column(DateTime(timezone=True), nullable=True)

    store = relationship("PartnersStore")
    user = relationship("User")
