"""제휴사(콜라보) 매장 — /partners 대시보드(제휴사 보기 · 광고주 찾아보기)와 어드민 "콜라보" 매장 · 회원 · 수정 요청.

- 매장 등록 · 수정은 admix 담당자가 어드민에서만 한다(069). 제휴사 회원은 고유번호(P-0001)로 매장(S-0001)과 이어지고,
  한 회원이 매장 여러 곳을 가질 수 있다. 제휴사는 내 매장에서 보기만 하고, 고칠 곳은 "수정 요청"으로 보낸다.
- 기본협약은 사업자등록증 없이도 맺는다(2026-11-18 사용자: 등록증은 선택, 어드민 "임시 승인"은 없앴다).
  콜라보 신청 · 확정은 관리자가 등록증을 인증해야 열린다(collab_service._ensure_not_provisional).
  예전에 임시 승인한 회원(status=provisional)은 그대로 남아 있고 인증 전으로 본다.
- 주소를 저장하면 카카오 주소 검색으로 위도·경도·시도·구군을 채운다(좌표를 직접 넘기면 그 값).
- 공개(active)이고 좌표가 있는 매장은 media 표에 "콜라보" 줄을 함께 두어 매체 찾기 지도·목록에 보인다.
  숨기거나 지우면 그 줄도 지운다. 이 줄은 AI 추천(검색 표)·어드민 매체 관리에서 빠진다.
"""
from __future__ import annotations

import base64
import binascii
import json
import logging
import os
import re
import secrets
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

from fastapi import HTTPException, UploadFile
from sqlalchemy import String, case, func, or_
from sqlalchemy.orm import Session, joinedload, selectinload

from src.config import get_settings
from src.models.partners_store import (
    GRADE_DAY_FEE_DEFAULT,
    PARTNERS_MEDIA_CATEGORY,
    PartnersStore,
    PartnersStoreMember,
    PartnersStoreRequest,
    PartnersStoreType,
)
from src.models.collab_lead import CollabLead
from src.models.media_image import MediaImage
from src.models.media_master import Media
from src.models.member_profile import BusinessRegistration
from src.models.signed_document import SignedDocument
from src.models.user import PARTNER_AGREEMENT_VERSION, User
from src.services import kakao_address
from src.services import media_service as ms
from src.services import member_service
from src.services.member_service import log_biz_rejection
from src.services.auth_service import set_marketing
from src.services import login_log_service
from src.services import signed_document_service as sds
from src.services import slack_notify

log = logging.getLogger(__name__)

# 매장 사진 — 장수 제한 없음(2026-11-12 사용자, 예전 30장), 긴 변 2000px로 줄여 둔다(어드민에서만 올린다, 069).
IMAGE_MAX_SIDE = 2000
# 사진 분류 — 화면(frontend/lib/partners.ts PHOTO_KINDS)과 같은 순서 · 값. 분류마다 대표 사진이 하나씩 있고,
# 대표 사진은 매체 찾기 · 광고주 매장 카드에, 나머지는 매장 상세에서 보인다(2026-11-10 사용자).
# DP 가능 공간 · 프로모션 공간은 2026-11-12 사용자 추가.
PHOTO_KINDS = ("exterior", "interior", "counter", "dp_space", "promo_space", "menu", "etc")
DEFAULT_PHOTO_KIND = "etc"
# 어드민에서만 보는 분류 — 광고주 · 제휴사 화면과 매체 찾기에는 내보내지 않는다(메뉴, 2026-11-12 사용자).
ADMIN_ONLY_PHOTO_KINDS = frozenset({"menu"})
# 예전 분류(좌석 · 화장실, ~11-10)는 내관으로 본다 — 073 이 저장된 값도 바꿨다.
_LEGACY_PHOTO_KIND = {"seat": "interior", "restroom": "interior"}
PHOTO_MEMO_MAX_LEN = 50
# 운영 시간(073) — 요일 구분 · 휴무일. 화면 frontend/lib/partners.ts HOURS_DAYS · CLOSED_DAYS 와 같다.
# 11-27 사용자 "요일별로 선택할 수 있는 옵션도": 월~일 하나씩도 고른다. 겹치는 구분(매일 + 월요일, 평일 + 화요일 …)은 막는다.
HOURS_DAYS = {
    "daily": "매일",
    "weekday": "평일",
    "weekend": "주말(공휴일)",
    "mon": "월요일",
    "tue": "화요일",
    "wed": "수요일",
    "thu": "목요일",
    "fri": "금요일",
    "sat": "토요일",
    "sun": "일요일",
    # 11-27 사용자 "월요일 외 평일 이런 식으로": 다른 줄이 고르지 않은 나머지 평일 · 나머지 요일(한 줄만).
    # 글에는 "월요일 외 평일" · "월요일 외 매일"처럼 다른 줄 이름을 붙인다(hours_days_label).
    "rest_weekday": "나머지 평일",
    "rest": "나머지 요일",
}
# 요일 구분마다 덮는 날 — 겹침 확인 · 글 순서(월요일부터)에 쓴다. 나머지(rest*)는 다른 줄을 보고 센다(hours_days_cover).
_WEEK = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
HOURS_DAY_COVERS = {
    "daily": set(_WEEK),
    "weekday": set(_WEEK[:5]),
    "weekend": {"sat", "sun"},
    **{d: {d} for d in _WEEK},
}
HOURS_REST = {"rest_weekday": set(_WEEK[:5]), "rest": set(_WEEK)}


def _rest_basis(days: str, all_days: list[str]) -> list[str]:
    """나머지 줄이 빼는 다른 줄(고정 구분) — 나머지 평일은 평일에 걸친 줄만. 월요일부터 순서."""
    base = HOURS_REST[days]
    fixed = [d for d in all_days if d not in HOURS_REST and HOURS_DAY_COVERS[d] & base]
    return sorted(fixed, key=lambda d: min(_WEEK.index(x) for x in HOURS_DAY_COVERS[d]))


def hours_days_cover(days: str, all_days: list[str]) -> set[str]:
    """그 줄이 덮는 날 — 나머지는 다른 고정 줄이 덮지 않은 날."""
    if days not in HOURS_REST:
        return HOURS_DAY_COVERS[days]
    taken = set().union(*(HOURS_DAY_COVERS[d] for d in all_days if d not in HOURS_REST))
    return HOURS_REST[days] - taken


def _first_day(days: str) -> int:
    return min(_WEEK.index(x) for x in HOURS_DAY_COVERS[days])


def _hours_order(days: str, all_days: list[str]) -> float:
    """글 순서 — 고정 줄은 덮는 첫 요일 순, 나머지 줄은 그 이름에 붙는 줄들 바로 뒤("월요일 · 월요일 외 평일 · 주말")."""
    if days not in HOURS_REST:
        return _first_day(days)
    basis = _rest_basis(days, all_days)
    return max((_first_day(d) for d in basis), default=-1) + 0.5


def hours_days_label(days: str, all_days: list[str]) -> str:
    """요일 구분 이름 — 나머지는 "월요일 외 평일" · "월요일 · 주말(공휴일) 외 매일"."""
    if days not in HOURS_REST:
        return HOURS_DAYS[days]
    basis = _rest_basis(days, all_days)
    if not basis:
        return HOURS_DAYS[days]
    return f"{' · '.join(HOURS_DAYS[d] for d in basis)} 외 {'평일' if days == 'rest_weekday' else '매일'}"
CLOSED_DAYS = {
    "mon": "월요일",
    "tue": "화요일",
    "wed": "수요일",
    "thu": "목요일",
    "fri": "금요일",
    "sat": "토요일",
    "sun": "일요일",
    "holiday": "공휴일",
}
MAX_HOURS_SLOTS = 7  # 요일마다 한 줄씩이면 7줄(겹치지 않게 고르면 이보다 많을 수 없다)
# 매장 어필(tags)은 2026-11-17 사용자 요청으로 없앴다 — DB 칸(cafe_store.tags · cafe_store_type.tags)만 남고 읽고 쓰지 않는다.
# 가능 범위(093, 2026-11-17 사용자: 조건 메모 대신) — 항목마다 가능(ok) · 불가능(no), 고르지 않은 항목은 넣지 않는다.
# 화면 frontend/lib/partners.ts COLLAB_SCOPE_ITEMS 와 같은 순서 · 키. 예전 조건 메모(cafe_store.notes · cafe_store_type.notes)는
# DB 칸만 남고 읽고 쓰지 않는다.
SCOPE_ITEMS = {
    "print": "브랜딩 제작물",
    "goods": "브랜드 굿즈",
    "supplies": "브랜딩 소모품",
    "dp": "DP 및 체험",
    "menu": "협업 메뉴",
    "space": "공간 활용",
}
SCOPE_VALUES = {"ok": "가능", "no": "불가능"}
# 주요 고객층 · 소개 · 규모(좌석 수) 한도(093) — 화면 입력칸 maxLength 와 같다.
MAIN_CUSTOMERS_MAX = 100
INTRO_MAX = 1000
SEATS_MAX = 9999
PARTNERS_MEDIA_SMALL = "매장"
# 회원 · 매장 고유번호 머리 — P-0001(제휴사 회원), S-0001(매장). 매장은 한 글자 — 매체 ID 머리(정류장 ST 등)는
# 모두 두 글자라 겹쳐 보이지 않게(2026-11-10 사용자, 예전 ST-0001).
PARTNER_CODE_PREFIX = "P"
STORE_CODE_PREFIX = "S"
# 콜라보 메뉴·매장 상세를 볼 수 있는 회원 유형.
PARTNERS_VIEWER_CATEGORIES = {"advertiser", "partner"}
# 콜라보 등급 — S · A · B · C(기준은 아직 정하지 않았다, 화면 frontend/lib/partners.ts 와 같다).
COLLAB_GRADES = ("S", "A", "B", "C")
# 매장별 금액 상한(1건, 원) — 잘못 친 값(0 하나 더)을 막는 정도.
MAX_COLLAB_FEE = 100_000_000
# 등급 점수 항목과 만점(비중, 합쳐 100점, 2026-11-10 사용자) — sales 매출(작년 1년 또는 최근 3개월 영수증 수량) ·
# seats 규모(좌석 수) · collab 공간 활용(협업 방식). 항목마다 점수와 이유 · 값 메모. 화면 frontend/lib/partners.ts 와 같다(077).
GRADE_CRITERIA = {"sales": 50, "seats": 20, "collab": 30}
GRADE_MEMO_MAX_LEN = 300

# 매장 유형 — 이름 길이(유형은 이름만 둔다, 11-17).
STORE_TYPE_NAME_MAX = 20

_FIELDS = (
    "name",
    "address",
    "address_detail",
    "city",
    "district",
    "phone",
    "owner_name",
    "business_hours",
)


# ── 권한 ────────────────────────────────────────────────────────────────


def ensure_viewer(user: User | None) -> User:
    """광고주·제휴사(콜라보)만 콜라보 매장 목록·상세를 볼 수 있다."""
    if user is None:
        raise HTTPException(status_code=401, detail="로그인이 필요합니다.")
    if user.member_category not in PARTNERS_VIEWER_CATEGORIES:
        raise HTTPException(
            status_code=403, detail="광고주 또는 제휴사(콜라보) 회원만 이용할 수 있어요."
        )
    return user


def ensure_partner(user: User) -> User:
    if user.member_category != "partner":
        raise HTTPException(status_code=403, detail="제휴사(콜라보) 회원만 매장을 등록할 수 있어요.")
    return user


# 매장 ID(094) — S-XXXX-XXXX, 숫자 · 대문자 중 헷갈리는 0 · O · 1 · I · L 을 뺀 8자(11-17 사용자: "매장ID를 좀 어렵게").
# 순번이 아니라 남의 매장 ID를 짐작해 연결을 요청하기 어렵다. 화면 lib/partners formatStoreCodeInput 과 같은 규칙.
# 첫 글자는 S 가 아니다 — 입력 칸이 맨 앞 S 를 머리(S-)로 보고 떼어 내므로(s7kq2… 를 치는 중에도 헷갈리지 않게).
STORE_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
STORE_CODE_FIRST = STORE_CODE_ALPHABET.replace("S", "")
STORE_CODE_BODY_LEN = 8


# 제휴사 회원 고유번호 — 매장 ID 와 같은 모양 P-XXXX-XXXX(같은 글자들, 첫 글자는 P 가 아니다 — 입력 칸이 맨 앞 P 를 머리로 뗀다).
PARTNER_CODE_FIRST = STORE_CODE_ALPHABET.replace("P", "")


def new_partner_code(db: Session) -> str:
    """겹치지 않는 새 제휴사 회원 고유번호."""
    while True:
        body = secrets.choice(PARTNER_CODE_FIRST) + "".join(
            secrets.choice(STORE_CODE_ALPHABET) for _ in range(STORE_CODE_BODY_LEN - 1)
        )
        code = f"{PARTNER_CODE_PREFIX}-{body[:4]}-{body[4:]}"
        if db.query(User.id).filter(User.partner_code == code).first() is None:
            return code


def new_store_code(db: Session) -> str:
    """겹치지 않는 새 매장 ID."""
    while True:
        body = secrets.choice(STORE_CODE_FIRST) + "".join(
            secrets.choice(STORE_CODE_ALPHABET) for _ in range(STORE_CODE_BODY_LEN - 1)
        )
        code = f"{STORE_CODE_PREFIX}-{body[:4]}-{body[4:]}"
        if db.query(PartnersStore.id).filter(PartnersStore.store_code == code).first() is None:
            return code


def normalize_store_code(raw: str | None) -> str:
    """매장 ID 입력 다듬기 — 소문자 · 띄어쓰기 · 하이픈은 상관없다(s-7kq2-m9xd · 7KQ2M9XD → S-7KQ2-M9XD).
    8자(머리 S 빼고)가 아니면 다듬은 글 그대로 — 찾지 못한다."""
    code = re.sub(r"[^0-9A-Z]", "", (raw or "").upper())
    if len(code) == STORE_CODE_BODY_LEN + 1 and code.startswith(STORE_CODE_PREFIX):
        code = code[1:]
    if len(code) == STORE_CODE_BODY_LEN:
        return f"{STORE_CODE_PREFIX}-{code[:4]}-{code[4:]}"
    return code


# ── 연결 회원(094) ──────────────────────────────────────────────────────
# 매장 하나에 제휴사 회원 여럿 — 권한은 모두 같다(11-17 사용자). 예전엔 매장마다 한 명(owner_user_id).


def is_member(store: PartnersStore, user: User | None) -> bool:
    return user is not None and any(m.user_id == user.id for m in store.members)


def add_member(store: PartnersStore, user: User, via: str = "admin") -> bool:
    """연결 — 이미 연결돼 있으면 그대로(False). 커밋은 부르는 쪽에서."""
    if is_member(store, user):
        return False
    store.members.append(PartnersStoreMember(user_id=user.id, via=via, created_at=datetime.now(timezone.utc)))
    return True


def remove_member(store: PartnersStore, user_id: uuid.UUID | None) -> bool:
    for m in list(store.members):
        if m.user_id == user_id:
            store.members.remove(m)
            return True
    return False


def set_members(store: PartnersStore, users: list[User], via: str = "admin") -> None:
    """연결 회원을 이 목록대로 — 빠진 회원은 끊고, 새 회원은 잇는다(이미 있던 연결은 연결한 때 · 방식 그대로)."""
    wanted = {u.id for u in users}
    for m in list(store.members):
        if m.user_id not in wanted:
            store.members.remove(m)
    for u in users:
        add_member(store, u, via)


def is_partnered(store: PartnersStore) -> bool:
    """협업 확정 매장 — 연결 회원이 있거나, 회원 없이 영업 기록에서 협업 확정했다(130)."""
    return bool(store.members) or store.partnered_at is not None


def store_keyword_clause(kw: str):
    """매장 찾기 — 매장명 · 주소 · 동네 · 매장 ID(소문자 · 하이픈 없이도) · 연결 회원(고유번호 · 아이디 · 이름)."""
    like = f"%{kw}%"
    return or_(
        PartnersStore.name.ilike(like),
        PartnersStore.address.ilike(like),
        PartnersStore.district.ilike(like),
        PartnersStore.store_code.ilike(like),
        PartnersStore.store_code == normalize_store_code(kw),
        PartnersStore.members.any(
            PartnersStoreMember.user.has(
                or_(User.partner_code.ilike(like), User.login_id.ilike(like), User.name.ilike(like))
            )
        ),
    )


def partnered_clause():
    """is_partnered 의 쿼리 조건(PartnersStore)."""
    return or_(PartnersStore.members.any(), PartnersStore.partnered_at.isnot(None))


def partnered_points(db: Session) -> list[dict]:
    """콜라보 소개 지도 점 — 공개 중인 협업 확정 매장의 좌표만(이름 · 주소 등 다른 칸은 주지 않는다). 로그인 없이."""
    rows = (
        db.query(PartnersStore.latitude, PartnersStore.longitude)
        .filter(
            PartnersStore.status == "active",
            partnered_clause(),
            PartnersStore.latitude.isnot(None),
            PartnersStore.longitude.isnot(None),
        )
        .all()
    )
    return [{"lat": round(float(lat), 5), "lng": round(float(lng), 5)} for lat, lng in rows]


def lead_points(db: Session) -> list[dict]:
    """콜라보 소개 지도 점 — 협업 제안 중인 영업 기록 카페의 좌표만. 매장과 이어진 줄(협업 확정 · 매장 거울 줄)과 폐업은 뺀다."""
    rows = (
        db.query(CollabLead.latitude, CollabLead.longitude)
        .filter(
            CollabLead.store_id.is_(None),
            CollabLead.from_store.is_(False),
            or_(CollabLead.status.is_(None), CollabLead.status != "폐업"),
            CollabLead.latitude.isnot(None),
            CollabLead.longitude.isnot(None),
        )
        .all()
    )
    return [{"lat": round(float(lat), 5), "lng": round(float(lng), 5)} for lat, lng in rows]


def _members_of_user(user_id):
    """이 회원이 연결된 매장 — PartnersStore 조건."""
    return PartnersStore.members.any(PartnersStoreMember.user_id == user_id)


def ensure_partner_code(db: Session, user: User) -> str | None:
    """제휴사 회원 고유번호 — 없으면 새로 매긴다(가입 직후 /auth/me 에서). 제휴사가 아니면 None."""
    if user.member_category != "partner":
        return None
    if not user.partner_code:
        user.partner_code = new_partner_code(db)
        db.commit()
        db.refresh(user)
    return user.partner_code


# 기본협약 서명자 구분 — 화면의 대표자 · 위임받은 담당자(agreementShared ROLE_LABEL).
SIGNER_ROLES = ("representative", "delegate")
SIGNER_NAME_MAX_LEN = 50
# 서명 그림 — 화면이 보내는 PNG(data URL). 손 서명 한 장이면 수십 KB라 넉넉히 1MB까지.
SIGNATURE_MAX_BYTES = 1024 * 1024
_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_PNG_DATA_URL = "data:image/png;base64,"


def _save_signature(user: User, data_url: str) -> str:
    """서명 그림 저장 — "data:image/png;base64,…" 를 풀어 PNG 인지 보고 upload_dir/partner-signature/{회원 id}/ 에 둔다."""
    prefix = _PNG_DATA_URL
    if not isinstance(data_url, str) or not data_url.startswith(prefix):
        raise HTTPException(status_code=400, detail="서명을 다시 해 주세요.")
    try:
        content = base64.b64decode(data_url[len(prefix):], validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=400, detail="서명을 다시 해 주세요.")
    if not content.startswith(_PNG_MAGIC) or len(content) > SIGNATURE_MAX_BYTES:
        raise HTTPException(status_code=400, detail="서명을 다시 해 주세요.")
    dest_dir = Path(get_settings().upload_dir) / "partner-signature" / str(user.id)
    dest_dir.mkdir(parents=True, exist_ok=True)
    stored_name = f"{uuid.uuid4().hex}.png"
    (dest_dir / stored_name).write_bytes(content)
    return f"/uploads/partner-signature/{user.id}/{stored_name}"


# 협약서 문서번호 — "ADMIX-COLLAB-{서명 날짜(KST)}-{무작위 6자리}"(098, 2026-11-19 사용자: "ADMIX-어쩌고-날짜-랜덤번호").
# 순번 대신 무작위라 그날 몇 번째 협약인지 드러나지 않는다. 겹치면 다시 뽑는다(유니크 제약이 마지막 안전장치).
AGREEMENT_NO_PREFIX = "ADMIX-COLLAB"
_AGREEMENT_NO_TRIES = 20


def _next_agreement_no(db: Session, signed_at: datetime) -> str:
    day = signed_at.astimezone(_KST).strftime("%Y%m%d")
    for _ in range(_AGREEMENT_NO_TRIES):
        no = f"{AGREEMENT_NO_PREFIX}-{day}-{secrets.randbelow(900_000) + 100_000}"
        if not db.query(User.id).filter(User.partner_agreement_no == no).first():
            return no
    raise HTTPException(status_code=503, detail="협약서 번호를 만들지 못했어요. 잠시 뒤 다시 시도해 주세요.")


def _record_out(r: SignedDocument) -> dict:
    """협약 이력 한 줄. 서명 IP 는 어드민에서만(2026-11-19 사용자: "IP는 어드민에서만 보이게") — 제휴사 화면엔 빼고 보낸다.
    서명자 이름은 담당자 정보에서 — 끝난 지 10년이 지나 지웠으면 비어 있다."""
    iso = lambda v: v.isoformat() if v else None  # noqa: E731
    return {
        "id": str(r.id),
        "agreementNo": r.doc_no,
        "version": r.version,
        "requestedAt": iso(r.requested_at),
        "startedAt": iso(r.started_at),
        "agreedAt": iso(r.signed_at),
        "signerName": r.signer.signer_name if r.signer is not None else None,
        "signerRole": r.signer_role,
        "terminationRequestedAt": iso(r.termination_requested_at),
        "terminationEffectiveOn": iso(r.termination_effective_on),
    }


def agreement_records(db: Session, user: User) -> list[dict]:
    """협약 이력(099) — 서명할 때마다 쌓인 줄(보관 문서, 129), 최근 것부터. 제휴사 협약서 화면의 "협약 이력"."""
    ensure_partner(user)
    return [_record_out(r) for r in sds.agreements_of(db, user.id)]


def agreement_record(user: User) -> dict:
    return {
        "agreedAt": user.partner_agreed_at.isoformat() if user.partner_agreed_at else None,
        "version": user.partner_agreement_version,
        "agreementNo": user.partner_agreement_no,
        "requestedAt": user.partner_agreement_requested_at.isoformat() if user.partner_agreement_requested_at else None,
        "startedAt": user.partner_agreement_started_at.isoformat() if user.partner_agreement_started_at else None,
        "signerName": user.partner_signer_name,
        "signerRole": user.partner_signer_role,
        "signatureUrl": user.partner_signature_url,
    }


def agree(
    db: Session,
    user: User,
    version: str,
    signer_name: str,
    signer_role: str,
    signature: str,
    ip: str | None = None,
) -> dict:
    """기본협약 동의 기록 — 처음 동의한 시각 · 서명(이름 · 구분 · 손 서명 그림 · IP)을 남기고, 다시 눌러도 바꾸지 않는다(078).
    사업자등록증은 따지지 않는다(11-18 사용자: 선택 사항)."""
    ensure_partner(user)
    # 해지해 끝난 협약(096)이거나 예전 판에 동의했으면 새로 서명받아 다시 기록한다 — 해지 기록은 지운다(다시 1년씩 자동 갱신).
    if user.partner_agreed_at_effective is None:
        # 화면이 보여 준 판이 지금 판이 아니면(예전 화면을 열어 둔 채 동의) 받지 않는다 — 바로 또 옛 판이 된다.
        if version != PARTNER_AGREEMENT_VERSION:
            raise HTTPException(status_code=409, detail="협약서가 바뀌었어요. 새로고침한 뒤 다시 동의해 주세요.")
        name = (signer_name or "").strip()
        if not name or len(name) > SIGNER_NAME_MAX_LEN:
            raise HTTPException(status_code=400, detail="서명자 이름을 적어 주세요.")
        if signer_role not in SIGNER_ROLES:
            raise HTTPException(status_code=400, detail="서명자 구분을 골라 주세요.")
        now = datetime.now(timezone.utc)
        # 작성일시(098) — 이번 작성을 시작한 시각. 기록이 없거나 지난 협약 때 것이면 지금(서명 시각)으로.
        started = user.partner_agreement_started_at
        if started is None or (user.partner_agreed_at is not None and started <= user.partner_agreed_at):
            started = now
        # 요청일시(098, 2026-11-19 사용자: "회원가입 후 작성하라고 넘어가는 단계의 시간") — 처음 협약은 가입 시각.
        # 다시 하는 협약은 다시 해야 하게 된 때 — 해지로 끝났으면 종료일(KST 0시),
        # 판이 바뀌었으면 협약서 화면을 처음 연 때(mark_renew_requested, 2026-11-25 사용자 — 예전엔 작성 시작과 같은 시각이라 "이상해").
        # 화면을 연 기록이 없으면(그 전에 열었던 회원) 작성 시작으로.
        if user.partner_agreed_at is None:
            requested = user.created_at or started
        elif user.partner_agreement_ended:
            end = user.partner_termination_effective_on
            requested = datetime(end.year, end.month, end.day, tzinfo=_KST)
        else:
            opened = user.partner_agreement_requested_at
            requested = min(opened, started) if opened is not None and opened > user.partner_agreed_at else started
        renewed = user.partner_agreed_at is not None
        user.partner_signature_url = _save_signature(user, signature)
        user.partner_signer_name = name
        user.partner_signer_role = signer_role
        user.partner_signed_ip = (ip or "")[:64] or None
        user.partner_agreed_at = now
        user.partner_agreement_started_at = started
        user.partner_agreement_requested_at = requested
        user.partner_agreement_version = version
        user.partner_agreement_no = _next_agreement_no(db, now)
        user.partner_termination_requested_at = None
        user.partner_termination_effective_on = None
        # 협약 이력 = 보관 문서(129) — 서명할 때마다 한 장. users 칸은 다음 서명 때 덮어쓰지만 문서는 탈퇴해도 남는다.
        sds.record_agreement(
            db,
            user,
            signed_at=now,
            signer_name=name,
            signer_role=signer_role,
            signature_url=user.partner_signature_url,
            ip=user.partner_signed_ip,
        )
        # 진행 상태(서명자 구분 등)는 남겨 둔다 — 동의 뒤 협약 화면을 다시 열 때 그대로 보여 준다.
        db.commit()
        db.refresh(user)
        slack_notify.agreement_signed(db, user, renewed=renewed)
    return agreement_record(user)


# 진행 상태 크기 — 체크 · 이름 같은 작은 JSON에 완료한 손 서명 그림(PNG data URL)이 함께 실린다
# (11-13 사용자: 서명을 완료하고 새로고침해도 남게). 동의 때 받는 서명 크기(1.5MB)에 여유를 둔다.
AGREEMENT_PROGRESS_MAX_LEN = 1_600_000


# 다시 하는 협약의 진행 상태 표시(096) — 값은 끝난 협약의 종료일.
RENEW_KEY = "renewOf"


def _renew_tag(user: User) -> str | None:
    """다시 하는 협약이면 그 표시 — 해지해 끝났으면 종료일, 예전 판에 동의했으면 지금 판("v2.0"). 아니면 None."""
    if user.partner_agreement_ended:
        return user.partner_termination_effective_on.isoformat()
    if user.partner_agreement_outdated:
        return f"v{PARTNER_AGREEMENT_VERSION}"
    return None


def agreement_progress(user: User) -> object:
    """기본협약 진행 상태 — 해지해 끝난 협약이나 예전 판 협약을 다시 하면 지난 협약 때 상태(완료 · 서명)는 버리고 처음부터(096)."""
    ensure_partner(user)
    progress = user.partner_agreement_progress
    tag = _renew_tag(user)
    if tag is not None and not (isinstance(progress, dict) and progress.get(RENEW_KEY) == tag):
        return None
    return progress


def mark_renew_requested(db: Session, user: User) -> None:
    """예전 판에 동의한 회원이 협약서 화면을 처음 연 때를 요청일시로 적어 둔다(2026-11-25 사용자: 다시 하는 협약의 요청일시 =
    "협약서 화면을 처음 연 때"). 서명하면 agree 가 이 값을 표지 · 협약 이력에 쓴다. 이미 이번 판 것으로 적혀 있으면 그대로.
    처음 협약은 가입 시각, 해지로 끝난 협약은 종료일이라 여기서 적지 않는다."""
    if user.member_category != "partner" or not user.partner_agreement_outdated or user.partner_agreement_ended:
        return
    opened = user.partner_agreement_requested_at
    if opened is None or opened <= user.partner_agreed_at:
        user.partner_agreement_requested_at = datetime.now(timezone.utc)
        db.commit()


def save_agreement_progress(db: Session, user: User, progress: object) -> dict:
    """기본협약 진행 상태 저장 — 동의 전에만. 화면이 정한 JSON(dict)만 받는다.
    signature 는 완료한 손 서명(PNG data URL)만 — 동의를 마치면 진행 상태와 함께 지워지고 서명은 파일로 남는다."""
    ensure_partner(user)
    tag = _renew_tag(user)
    if user.partner_agreed_at is not None and tag is None:
        return {"ok": True}
    if progress is not None:
        signature = progress.get("signature") if isinstance(progress, dict) else None
        if (
            not isinstance(progress, dict)
            or len(json.dumps(progress)) > AGREEMENT_PROGRESS_MAX_LEN
            or (signature is not None and not (isinstance(signature, str) and signature.startswith(_PNG_DATA_URL)))
        ):
            raise HTTPException(status_code=400, detail="진행 상태를 저장하지 못했어요.")
    # 끝난 협약 · 예전 판 협약을 다시 하는 중이면 그 표시를 적어 둔다 — 지난 협약 때 진행 상태와 구분한다(agreement_progress).
    if tag is not None and isinstance(progress, dict):
        progress = {**progress, RENEW_KEY: tag}
    # 작성일시(098) — 이번 작성의 첫 저장 시각. 처음이거나, 남은 값이 지난 협약(예전 판 · 해지 끝남) 때 것이면 새로.
    started = user.partner_agreement_started_at
    if isinstance(progress, dict) and (
        started is None or (user.partner_agreed_at is not None and started <= user.partner_agreed_at)
    ):
        user.partner_agreement_started_at = datetime.now(timezone.utc)
    user.partner_agreement_progress = progress
    db.commit()
    return {"ok": True}


# ── 직렬화 ──────────────────────────────────────────────────────────────


def _num(v) -> float | None:
    return float(v) if v is not None else None


def _photo_kind(kind: str | None) -> str:
    k = _LEGACY_PHOTO_KIND.get(kind or "", kind or "")
    return k if k in PHOTO_KINDS else DEFAULT_PHOTO_KIND


def images_of(store: PartnersStore, *, admin: bool = False) -> list[dict]:
    """사진 — [{url, kind, cover, memo, uploadedAt}] (image_urls 순서). cover 는 분류마다 먼저 나오는 한 장(대표).
    memo 는 광고주 매장 상세에서 사진 설명으로 보인다(2026-11-10 사용자). uploadedAt 은 올린 때(어드민 폼 메모 아래, 075).
    admin 이 아니면 어드민 전용 분류(메뉴)는 뺀다."""
    kinds = store.image_kinds or {}
    memos = store.image_memos or {}
    dates = store.image_dates or {}
    seen: set[str] = set()
    out: list[dict] = []
    for u in store.image_urls or []:
        kind = _photo_kind(kinds.get(u))
        if not admin and kind in ADMIN_ONLY_PHOTO_KINDS:
            continue
        out.append(
            {
                "url": u,
                "kind": kind,
                "cover": kind not in seen,
                "memo": memos.get(u) or "",
                "uploadedAt": dates.get(u),
            }
        )
        seen.add(kind)
    return out


def cover_urls(store: PartnersStore) -> list[str]:
    """분류별 대표 사진(분류 순) — 매체 찾기 · 광고주 매장 카드에 보인다. 어드민 전용 분류(메뉴)는 빠진다."""
    covers = {p["kind"]: p["url"] for p in images_of(store) if p["cover"]}
    return [covers[k] for k in PHOTO_KINDS if k in covers]


def photo_kind_map(image_urls: list[str] | None, image_kinds: dict | None) -> dict[str, str]:
    """사진 주소 → 분류(어드민 전용 분류는 뺀다) — 매체 찾기 · 광고주 매장 카드가 사진마다 분류를 적는다(11-12 사용자)."""
    kinds = image_kinds or {}
    out: dict[str, str] = {}
    for u in image_urls or []:
        kind = _photo_kind(kinds.get(u))
        if kind not in ADMIN_ONLY_PHOTO_KINDS:
            out[u] = kind
    return out


def serialize(store: PartnersStore, *, admin: bool = False, pricing: bool = False) -> dict:
    """pricing — 콜라보 등급·금액을 넣는다(광고주 · 어드민만, 매장 쪽에는 보이지 않는다).
    admin 이 아니면 어드민 전용 분류(메뉴) 사진은 imageUrls · images 둘 다에서 뺀다."""
    images = images_of(store, admin=admin)
    out = dict(
        id=str(store.id),
        storeCode=store.store_code,
        mediaId=store.media_id,
        name=store.name,
        storeTypeId=store.store_type_id,
        storeType=store.store_type.name if store.store_type else None,
        address=store.address,
        addressDetail=store.address_detail,
        city=store.city,
        district=store.district,
        latitude=_num(store.latitude),
        longitude=_num(store.longitude),
        imageUrls=[p["url"] for p in images],
        images=images,
        phone=store.phone,
        ownerName=store.owner_name,
        mainCustomers=store.main_customers,
        intro=store.intro,
        seats=store.seats,
        scope=clean_scope(store.scope),
        businessHours=store.business_hours,
        hours=store.hours,
        status=store.status,
        createdAt=store.created_at.isoformat() if store.created_at else None,
        updatedAt=store.updated_at.isoformat() if store.updated_at else None,
    )
    if admin or pricing:
        # 협업 확정 매장인지(연결 회원 또는 회원 없이 협업 확정, 130) — 광고주 의뢰서 지정 매장 목록은 이 매장만.
        out.update(
            collabGrade=store.collab_grade,
            collabFee=store.collab_fee,
            # 등급 하루 금액(원) — 매장 유형의 등급 금액(135), 등급이 없으면 None(금액 협의).
            gradeDayFee=grade_day_fee(store),
            partnered=is_partnered(store),
        )
    if admin:
        out.update(
            adminMemo=store.admin_memo,
            gradeScores=dict(store.grade_scores or {}),
            # 회원 없이 협업 확정한 때(130).
            partneredAt=store.partnered_at.isoformat() if store.partnered_at else None,
            # 연결 회원(094) — 먼저 연결한 순. via 는 admin 담당자 연결 · request 연결 요청 승인 · lead 영업 기록.
            members=[
                dict(
                    userId=str(m.user_id),
                    loginId=m.user.login_id,
                    partnerCode=m.user.partner_code,
                    name=m.user.name,
                    companyName=m.user.company_name,
                    bizStatus=(
                        m.user.business_registration.status if m.user.business_registration else "unregistered"
                    ),
                    via=m.via,
                    linkedAt=m.created_at.isoformat() if m.created_at else None,
                )
                for m in store.members
                if m.user is not None
            ],
        )
    return out


def serialize_mine(store: PartnersStore, user: User) -> dict:
    """내 매장 — 매장 ID(다른 회원에게 알려 줘 연결 요청을 받게)와 함께 연결된 회원 이름(나 표시, 11-17)."""
    out = serialize(store)
    out["linkedMembers"] = [
        dict(name=m.user.name or m.user.company_name or "이름 없음", isMe=m.user_id == user.id)
        for m in store.members
        if m.user is not None
    ]
    return out


# ── 값 정리 ─────────────────────────────────────────────────────────────


def _clean_images(urls) -> list[str]:
    out = [str(u).strip() for u in (urls or []) if str(u).strip()]
    return list(dict.fromkeys(out))


def _clean_photo_set(images) -> tuple[list[str], dict[str, str], dict[str, str]]:
    """[{url, kind, cover, memo}] → (사진 주소 순서, 주소 → 분류, 주소 → 메모). 모르는 분류는 기타.
    순서는 분류 순(외관 → 기타)이고, 분류 안에서는 대표(cover)가 맨 앞 — 분류마다 첫 장이 대표다."""
    items: list[tuple[str, str, bool, str, int]] = []
    seen: set[str] = set()
    for i, it in enumerate(images or []):
        it = it or {}
        url = str(it.get("url") or "").strip()
        if not url or url in seen:
            continue
        seen.add(url)
        memo = " ".join(str(it.get("memo") or "").split())
        if len(memo) > PHOTO_MEMO_MAX_LEN:
            raise HTTPException(status_code=400, detail=f"사진 메모는 {PHOTO_MEMO_MAX_LEN}자까지 쓸 수 있어요.")
        items.append((url, _photo_kind(str(it.get("kind") or "").strip()), bool(it.get("cover")), memo, i))
    items.sort(key=lambda x: (PHOTO_KINDS.index(x[1]), not x[2], x[4]))
    urls = _clean_images([x[0] for x in items])
    return urls, {x[0]: x[1] for x in items}, {x[0]: x[3] for x in items if x[3]}


def _clean_grade_scores(value) -> dict:
    """등급 점수 {항목: {score, memo}} — 모르는 항목은 버리고, 점수는 0 ~ 만점(소수 첫째 자리까지), 둘 다 비면 그 항목은 뺀다."""
    out: dict = {}
    for key, item in (value or {}).items():
        if key not in GRADE_CRITERIA or not isinstance(item, dict):
            continue
        score = item.get("score")
        if score is not None:
            try:
                score = round(float(score), 1)
            except (TypeError, ValueError):
                raise HTTPException(status_code=400, detail="등급 점수는 숫자로 적어 주세요.") from None
            if not 0 <= score <= GRADE_CRITERIA[key]:
                raise HTTPException(
                    status_code=400, detail=f"등급 점수는 0 ~ {GRADE_CRITERIA[key]}점으로 적어 주세요."
                )
            score = int(score) if score.is_integer() else score
        memo = str(item.get("memo") or "").strip()
        if len(memo) > GRADE_MEMO_MAX_LEN:
            raise HTTPException(status_code=400, detail=f"등급 점수 메모는 {GRADE_MEMO_MAX_LEN}자까지 쓸 수 있어요.")
        if score is not None or memo:
            out[key] = {"score": score, "memo": memo}
    return out


def _hhmm(value) -> str:
    t = str(value or "").strip()
    parts = t.split(":")
    if len(parts) == 2 and all(p.isdigit() for p in parts):
        h, m = int(parts[0]), int(parts[1])
        if 0 <= h <= 23 and 0 <= m <= 59:
            return f"{h:02d}:{m:02d}"
    raise HTTPException(status_code=400, detail="운영 시간을 다시 확인해 주세요.")


def _clean_hours(raw) -> dict | None:
    """운영 시간 입력값 정리 — 요일 구분(매일 · 평일 · 주말 · 월~일)별 여는 · 닫는 시간, 휴무일. 비었으면 None.
    겹치는 구분(매일 + 다른 것, 평일 + 화요일, 주말 + 토요일 …)은 막고, 월요일부터 덮는 순서로 정렬한다."""
    if not raw:
        return None
    slots: list[dict] = []
    for s in raw.get("slots") or []:
        days = (s or {}).get("days")
        if days not in HOURS_DAYS:
            raise HTTPException(status_code=400, detail="운영 시간의 요일 구분을 다시 골라 주세요.")
        if days not in HOURS_REST:
            clash = next(
                (x for x in slots if x["days"] not in HOURS_REST and HOURS_DAY_COVERS[x["days"]] & HOURS_DAY_COVERS[days]),
                None,
            )
            if clash is not None:
                raise HTTPException(
                    status_code=400,
                    detail=f"운영 시간의 '{HOURS_DAYS[clash['days']]}'과 '{HOURS_DAYS[days]}'이 겹쳐요.",
                )
        slots.append({"days": days, "open": _hhmm(s.get("open")), "close": _hhmm(s.get("close"))})
    if len(slots) > MAX_HOURS_SLOTS:
        raise HTTPException(status_code=400, detail=f"운영 시간은 {MAX_HOURS_SLOTS}개까지 넣을 수 있어요.")
    all_days = [x["days"] for x in slots]
    rests = [d for d in all_days if d in HOURS_REST]
    if len(rests) > 1:
        raise HTTPException(status_code=400, detail="'나머지' 운영 시간은 한 줄만 넣을 수 있어요.")
    for d in rests:
        if not _rest_basis(d, all_days) or not hours_days_cover(d, all_days):
            raise HTTPException(
                status_code=400, detail=f"'{HOURS_DAYS[d]}'에 해당하는 요일이 없어요. 다른 줄을 먼저 골라 주세요."
            )
    slots.sort(key=lambda x: _hours_order(x["days"], all_days))
    picked = set(raw.get("closed") or [])
    if picked - set(CLOSED_DAYS):
        raise HTTPException(status_code=400, detail="휴무일을 다시 골라 주세요.")
    closed = [d for d in CLOSED_DAYS if d in picked]
    if not slots and not closed:
        return None
    return {"slots": slots, "closed": closed}


def hours_text(hours: dict | None) -> str | None:
    """운영 시간 글 — "평일 10:00 ~ 22:00 · 주말(공휴일) 11:00 ~ 21:00 (월요일 휴무)"."""
    if not hours:
        return None
    slots = hours.get("slots") or []
    all_days = [s["days"] for s in slots]
    text = " · ".join(f"{hours_days_label(s['days'], all_days)} {s['open']} ~ {s['close']}" for s in slots)
    closed = ", ".join(CLOSED_DAYS[d] for d in hours.get("closed") or [] if d in CLOSED_DAYS)
    if closed:
        text = f"{text} ({closed} 휴무)" if text else f"{closed} 휴무"
    return text or None


def clean_scope(raw) -> dict[str, str]:
    """가능 범위 — 아는 항목 · 값(ok · no)만 항목 순서대로. 모르는 값은 버린다(고르지 않은 것으로)."""
    if not isinstance(raw, dict):
        return {}
    return {k: raw[k] for k in SCOPE_ITEMS if raw.get(k) in SCOPE_VALUES}


def clean_intro(v) -> str | None:
    """소개 — 줄마다 앞뒤 공백을 다듬고 빈 줄은 뺀다(줄바꿈은 그대로)."""
    lines = [" ".join(line.split()) for line in str(v or "").splitlines()]
    text = "\n".join(line for line in lines if line)
    if len(text) > INTRO_MAX:
        raise HTTPException(status_code=400, detail=f"소개는 {INTRO_MAX}자까지 입력할 수 있습니다.")
    return text or None


def clean_seats(v) -> int | None:
    """규모(좌석 수) — 비우면 None, 0 ~ SEATS_MAX 숫자만."""
    if v is None or v == "":
        return None
    try:
        n = int(v)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="좌석 수는 숫자로 적어 주세요.") from None
    if not 0 <= n <= SEATS_MAX:
        raise HTTPException(status_code=400, detail=f"좌석 수는 {SEATS_MAX:,}석까지 적을 수 있어요.")
    return n


def scope_text(scope) -> str | None:
    """화면 글 — "브랜딩 제작물 가능, 브랜드 굿즈 불가능"(수정 요청 이전 · 이후 칸). 고른 게 없으면 None."""
    scope = clean_scope(scope)
    return ", ".join(f"{SCOPE_ITEMS[k]} {SCOPE_VALUES[v]}" for k, v in scope.items()) or None


def _apply(store: PartnersStore, data: dict, *, admin: bool) -> None:
    """요청 값을 매장에 옮긴다. 주소가 바뀌면 좌표를 다시 찾는다."""
    prev_address = store.address
    for key in _FIELDS:
        if key in data:
            v = data[key]
            v = v.strip() if isinstance(v, str) else v
            setattr(store, key, v or None)
    if "images" in data:
        store.image_urls, store.image_kinds, store.image_memos = _clean_photo_set(data["images"])
    elif "image_urls" in data:
        store.image_urls = _clean_images(data["image_urls"])
        kinds, memos = store.image_kinds or {}, store.image_memos or {}
        store.image_kinds = {u: kinds.get(u, DEFAULT_PHOTO_KIND) for u in store.image_urls}
        store.image_memos = {u: memos[u] for u in store.image_urls if memos.get(u)}
    if "images" in data or "image_urls" in data:
        # 올린 때 — 이미 있던 사진은 그대로, 처음 보는 주소만 지금 시각(분류 · 메모를 바꿔도 날짜는 그대로).
        dates, now = store.image_dates or {}, datetime.now(timezone.utc).isoformat()
        store.image_dates = {u: dates.get(u) or now for u in store.image_urls}
    if admin:
        if "hours" in data:
            store.hours = _clean_hours(data["hours"])
            store.business_hours = hours_text(store.hours)
        if "scope" in data:
            store.scope = clean_scope(data["scope"])
        if "main_customers" in data:
            store.main_customers = _short_text(data["main_customers"], max_len=MAIN_CUSTOMERS_MAX)
        if "intro" in data:
            store.intro = clean_intro(data["intro"])
        if "seats" in data:
            store.seats = clean_seats(data["seats"])
        if "status" in data and data["status"] in ("active", "hidden"):
            store.status = data["status"]
        if "admin_memo" in data:
            store.admin_memo = (data["admin_memo"] or "").strip() or None
        if "collab_grade" in data:
            grade = (data["collab_grade"] or "").strip().upper() or None
            if grade is not None and grade not in COLLAB_GRADES:
                raise HTTPException(status_code=400, detail="콜라보 등급은 S · A · B · C 중에서 골라 주세요.")
            store.collab_grade = grade
        if "collab_fee" in data:
            fee = data["collab_fee"]
            if fee is not None and not (0 < int(fee) <= MAX_COLLAB_FEE):
                raise HTTPException(status_code=400, detail="매장 금액을 다시 확인해 주세요.")
            store.collab_fee = int(fee) if fee is not None else None
        if "grade_scores" in data:
            store.grade_scores = _clean_grade_scores(data["grade_scores"])

    if not (store.name or "").strip():
        raise HTTPException(status_code=400, detail="매장명을 입력해 주세요.")
    if not (store.address or "").strip():
        raise HTTPException(status_code=400, detail="매장 주소를 입력해 주세요.")
    # 매장 사진은 선택 — 없으면 매체 찾기 카드도 사진 없이 보인다.

    lat, lng = data.get("latitude"), data.get("longitude")
    if lat is not None and lng is not None:
        store.latitude, store.longitude = Decimal(str(lat)), Decimal(str(lng))
        if store.address != prev_address or not store.city:
            _fill_region(store, with_coords=False)
    elif store.address != prev_address or store.latitude is None:
        _fill_region(store, with_coords=True)


def _fill_region(store: PartnersStore, *, with_coords: bool) -> None:
    """카카오 주소 검색으로 시도·구군(+좌표)을 채운다. 못 찾아도 저장은 막지 않는다(좌표 없으면 지도에 안 보임)."""
    try:
        found = kakao_address.lookup(store.address)
    except kakao_address.AddressLookupError as exc:
        log.warning("콜라보 매장 주소 좌표 찾기 실패(%s): %s", store.address, exc)
        if with_coords:
            store.latitude = store.longitude = None
        return
    store.city = found.get("city") or store.city
    store.district = found.get("district") or store.district
    if with_coords:
        lat, lng = found.get("latitude"), found.get("longitude")
        store.latitude = Decimal(str(lat)) if lat is not None else None
        store.longitude = Decimal(str(lng)) if lng is not None else None


def geocode(address: str) -> dict:
    """어드민 폼 "좌표 자동 입력" — 주소 → 위도·경도·시도·구군."""
    try:
        found = kakao_address.lookup(address)
    except kakao_address.AddressLookupError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    return dict(
        latitude=found.get("latitude"),
        longitude=found.get("longitude"),
        city=found.get("city"),
        district=found.get("district"),
    )


# ── 매체 찾기 연동(media 줄) ───────────────────────────────────────────


def on_map(store: PartnersStore) -> bool:
    """매장이 지도(매체 찾기 · 매장 찾기)에 뜨는지 — 공개 + 위치."""
    return store.status == "active" and store.latitude is not None and store.longitude is not None


def _lead_of(db: Session, store: PartnersStore) -> CollabLead | None:
    """협업 확정으로 만든 매장이면 그 영업 기록(090 — 매장이 지도에 없을 땐 영업 기록이 지도에 뜬다)."""
    if store.id is None:
        return None
    return db.query(CollabLead).filter(CollabLead.store_id == store.id).first()


def _follow_lead(db: Session, store: PartnersStore) -> None:
    """협업 확정으로 만든 매장이면 고친 값을 그 영업 기록에도 적는다(2026-11-25 사용자: "수정 요청을 반영하면 영업 기록도 같이").
    sync_media 보다 먼저 — 매장이 비공개면 지도엔 영업 기록이 뜨는데, 그 줄이 새 값으로 그려지게."""
    lead = _lead_of(db, store)
    if lead is not None:
        from src.services import collab_lead_service  # 그쪽이 이 모듈을 가져다 쓴다

        collab_lead_service.follow_store(lead, store)


def fill_media(
    db: Session,
    m: Media,
    *,
    name: str,
    address: str | None,
    address_detail: str | None,
    city: str | None,
    district: str | None,
    latitude,
    longitude,
    description: str | None,
    image_urls: list[str],
) -> None:
    """지도용 media 줄(콜라보 매장 카테고리)에 값을 채운다 — 매장 · 영업 기록(090)이 같이 쓴다."""
    m.name = name
    m.second_name = None
    m.category_large = PARTNERS_MEDIA_CATEGORY
    m.category_small = PARTNERS_MEDIA_SMALL
    m.media_source = "FIXED"
    m.address = address
    m.accurate_address = address
    m.address_detail = address_detail
    m.city = city
    m.district = district
    m.latitude = latitude
    m.longitude = longitude
    m.description = description
    m.thumbnail_url = image_urls[0] if image_urls else None
    m.image_count = len(image_urls)
    db.query(MediaImage).filter(MediaImage.media_id == m.media_id).delete(synchronize_session=False)
    for i, url in enumerate(image_urls):
        db.add(MediaImage(media_id=m.media_id, image_url=url, sort_order=i, is_thumbnail=i == 0))
    db.flush()
    db.expire(m, ["images"])


def sync_media(db: Session, store: PartnersStore) -> None:
    """매장 값을 매체 찾기용 media 줄에 맞춘다. 커밋은 부르는 쪽에서.

    협업 확정으로 만든 매장이면 지도 자리(매체 ID)를 영업 기록과 주고받는다(090) — 매장이 지도에 뜨면 영업 기록 줄을 이어받고,
    비공개로 바꾸면 영업 기록이 다시 그 줄로 뜬다. 매체 ID 가 그대로라 광고주가 누른 하트(관심 매장)가 끊기지 않는다.
    """
    lead = _lead_of(db, store)
    m = db.get(Media, store.media_id) if store.media_id else None
    if not on_map(store):
        if m is not None:
            store.media_id = None
            db.flush()
            if lead is not None and lead.media_id is None:
                lead.media_id = m.media_id
                db.flush()
            else:
                db.delete(m)
        if lead is not None:
            from src.services import collab_lead_service  # 그쪽이 이 모듈을 가져다 쓴다

            collab_lead_service.sync_lead_media(db, lead)
        return
    if m is None and lead is not None and lead.media_id:
        m = db.get(Media, lead.media_id)
        lead.media_id = None
        db.flush()
        if m is not None:
            store.media_id = m.media_id
            db.flush()
    if m is None:
        m = Media(media_id=ms._next_media_id(db, PARTNERS_MEDIA_CATEGORY))
        db.add(m)
        db.flush()
        store.media_id = m.media_id
    # 매체 찾기 카드에는 분류별 대표 사진만(분류 순) — 나머지는 매장 상세에서 본다(2026-11-10 사용자).
    fill_media(
        db,
        m,
        name=store.name,
        address=store.address,
        address_detail=store.address_detail,
        city=store.city,
        district=store.district,
        latitude=store.latitude,
        longitude=store.longitude,
        description=None,  # 예전엔 매장 어필(#칩)을 넣었다 — 11-17 없앰
        image_urls=cover_urls(store),
    )


def _delete_store(db: Session, store: PartnersStore) -> None:
    """매장을 지운다(커밋은 부르는 쪽에서). 협업 확정으로 만든 매장이면 영업 기록은 확정 전으로 — 지도 자리도 영업 기록이 이어받는다(090).
    매장 등록에서 생긴 영업 기록(122, 매장의 거울)은 같이 지운다."""
    lead = _lead_of(db, store)
    mirror = lead is not None and lead.from_store
    m = db.get(Media, store.media_id) if store.media_id else None
    store.media_id = None
    db.flush()
    if m is not None:
        if lead is not None and lead.media_id is None and not mirror:
            lead.media_id = m.media_id
        else:
            db.delete(m)
    if lead is not None:
        lead.store_id = None
        lead.store = None
    db.flush()
    db.delete(store)
    db.flush()
    if mirror:
        db.delete(lead)
        db.flush()
    elif lead is not None:
        from src.services import collab_lead_service

        collab_lead_service.sync_lead_media(db, lead)


# ── 사진 올리기 ────────────────────────────────────────────────────────


def upload_image(file: UploadFile, folder: str = "cafe", max_side: int = IMAGE_MAX_SIDE) -> str:
    """사진 한 장을 S3(로컬은 upload_dir)에 올리고 주소를 돌려준다 — 매체 사진과 같은 규칙(10MB), 긴 변 max_side 로 줄인다.
    folder — 매장 사진은 cafe, 광고주 브랜드 사진은 brand, 콜라보 설치 · 점검 사진은 collab."""
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ms._MEDIA_IMAGE_EXTS:
        raise HTTPException(status_code=400, detail="JPG·PNG·WEBP·GIF 이미지만 올릴 수 있어요.")
    content = file.file.read(ms._MEDIA_IMAGE_MAX_BYTES + 1)
    if len(content) > ms._MEDIA_IMAGE_MAX_BYTES:
        raise HTTPException(status_code=400, detail="사진은 한 장에 10MB 이하만 올릴 수 있어요.")
    content = ms.shrink_media_image(content, ext, max_side=max_side)
    settings = get_settings()
    key = f"{folder}/{uuid.uuid4().hex}{ext}"
    if settings.media_image_storage == "local":
        dest = Path(settings.upload_dir) / key
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(content)
        return f"/uploads/{key}"
    ms._s3_client().put_object(
        Bucket=settings.s3_bucket,
        Key=key,
        Body=content,
        ContentType=ms._MEDIA_IMAGE_CONTENT_TYPES.get(ext, "application/octet-stream"),
    )
    return ms._s3_public_url(settings.s3_bucket, settings.aws_region, key)


# ── 조회 ────────────────────────────────────────────────────────────────


def _find_store(db: Session, key: str) -> PartnersStore | None:
    """매장 id(UUID) 또는 매체 찾기 media_id(CF-0001)로 찾는다."""
    try:
        return db.get(PartnersStore, uuid.UUID(key))
    except ValueError:
        return db.query(PartnersStore).filter(PartnersStore.media_id == key).first()


def _get_or_404(db: Session, key: str) -> PartnersStore:
    """매장 id(UUID) 또는 매체 찾기 media_id(CF-0001)로 찾는다."""
    store = _find_store(db, key)
    if store is None:
        raise HTTPException(status_code=404, detail="매장을 찾을 수 없어요.")
    return store


def _keyword_filter(q, keyword: str | None):
    kw = (keyword or "").strip()
    if not kw:
        return q
    like = f"%{kw}%"
    return q.filter(
        or_(
            PartnersStore.name.ilike(like),
            PartnersStore.address.ilike(like),
            PartnersStore.district.ilike(like),
        )
    )


def is_verified_advertiser(user: User | None) -> bool:
    """사업자등록증 인증을 마친 광고주 — 2026-11-17 사용자: 승인 전 광고주는 대시보드 · 매장 찾기만 보고,
    매장 찾기에선 금액 · 가능 범위를 가린다(화면). 서버는 금액을 내려 주지 않고 의뢰를 막는다(collab_request_service)."""
    if user is None or user.member_category != "advertiser":
        return False
    reg = user.business_registration
    return reg is not None and reg.status == "verified"


def _pricing(user: User | None) -> bool:
    """콜라보 등급·금액을 볼 수 있는 회원 — 사업자등록증 인증을 마친 광고주만(매장끼리는 서로의 금액을 보지 않는다, 11-17 인증 조건 추가)."""
    return is_verified_advertiser(user)


def list_public(
    db: Session, *, keyword: str | None = None, city: str | None = None, user: User | None = None
) -> list[dict]:
    """광고주 콜라보 매장 찾기 — 공개 매장(최근 등록 순) 다음에 지도에 뜬 영업 기록(협업 확정 전 매장, 090). 광고주에게는 등급·금액을 함께 준다.
    협업 확정과 상관없이 매장 관리에 있는 매장은 모두 보인다(2026-11-13 사용자) — 예전엔 제휴사 회원에 연결된 매장만(11-11)."""
    from src.services import collab_lead_service  # 그쪽이 이 모듈을 가져다 쓴다

    q = db.query(PartnersStore).filter(PartnersStore.status == "active")
    q = _keyword_filter(q, keyword)
    if city:
        q = q.filter(PartnersStore.city == city)
    pricing = _pricing(user)
    stores = [serialize(s, pricing=pricing) for s in q.order_by(PartnersStore.created_at.desc()).all()]
    leads = collab_lead_service.list_public(db, keyword=keyword, city=city, pricing=pricing)
    return stores + leads


# 광고주가 아닌 회원(일반 · 대행사 · 매체사 · 제휴사)이 남의 매장을 볼 때 빼는 칸 — admix 매체 찾기의 간단한 매장 정보 팝업
# (2026-11-19 사용자: "팝업까진 보게, 금액 · 가능 범위는 노출하지 않고 간단한 정보만"). 금액은 _pricing 이 이미 뺀다.
# 매장 ID 도 뺀다 — 남의 매장 ID 로 연결을 요청하지 못하게(094). 연락처 · 사장님 이름은 팝업에 없는 칸이다.
_BRIEF_HIDDEN = ("storeCode", "phone", "ownerName")


def _brief(out: dict) -> dict:
    for k in _BRIEF_HIDDEN:
        out[k] = None
    out["scope"] = {}
    return out


def get_public(db: Session, key: str, user: User) -> dict:
    """매장 정보 팝업 — 로그인한 회원 누구나. 광고주가 아니면 간단한 정보만(_brief), 내 매장(연결 회원)은 그대로."""
    full = user.member_category == "advertiser"
    store = _find_store(db, key)
    if store is None:
        # 지도에 뜬 영업 기록(090) — 매장 모양으로, 공개해도 되는 칸만.
        from src.services import collab_lead_service

        out = collab_lead_service.get_public(db, key, pricing=_pricing(user))
        if out is None:
            raise HTTPException(status_code=404, detail="매장을 찾을 수 없어요.")
        out["isMine"] = False
        return out if full else _brief(out)
    # 숨긴 매장은 연결 회원만 본다.
    mine = is_member(store, user)
    if store.status != "active" and not mine:
        raise HTTPException(status_code=404, detail="매장을 찾을 수 없어요.")
    out = serialize(store, pricing=_pricing(user))
    out["isMine"] = mine
    return out if full or mine else _brief(out)


# ── 제휴사 본인 매장(보기 · 수정 요청) ──────────────────────────────────


def list_mine(db: Session, user: User) -> list[dict]:
    """내 매장 — 연결된 매장(먼저 연결한 것이 앞). 숨긴 매장도 연결 회원에게는 보인다."""
    ensure_partner(user)
    rows = (
        db.query(PartnersStore)
        .join(PartnersStoreMember, PartnersStoreMember.store_id == PartnersStore.id)
        .filter(PartnersStoreMember.user_id == user.id)
        .options(selectinload(PartnersStore.members).joinedload(PartnersStoreMember.user))
        .order_by(PartnersStoreMember.created_at)
        .all()
    )
    return [serialize_mine(s, user) for s in rows]


def own_store(db: Session, user: User, store_id: str) -> PartnersStore:
    """이 제휴사 회원에게 연결된 매장 — 아니면 404. 연결 회원은 누구나 같은 권한(094)."""
    ensure_partner(user)
    store = _get_or_404(db, store_id)
    if not is_member(store, user):
        raise HTTPException(status_code=404, detail="매장을 찾을 수 없어요.")
    return store


# 수정 요청 — 제휴사가 내 매장 정보에서 바꿀 항목을 골라 새 값을 보낸다(074). 화면 이름은 프런트 lib/partners 와 같다.
REQUEST_FIELDS = {
    "name": "매장명",
    "address": "주소",
    "hours": "운영 시간",
    "phone": "매장 번호",
    "owner_name": "사장님",
    "scope": "가능 범위",
}
# 예전 요청 이름 — 없앤 항목도 수정 기록에는 이름으로 보인다(매장 특징 = 매장 어필 · 조건 = 조건 메모, 11-17 없앰).
# 새로 보내거나 반영하지는 않는다.
PAST_REQUEST_FIELDS = {"tags": "매장 특징", "notes": "조건"}
REQUEST_STATUSES = ("pending", "done", "rejected")
REQUEST_MEMO_MAX_LEN = 500
# 추가 요청 · 문의(11-12) — 위 항목 말고 사진 · 매장 유형 · 콜라보 같은 것도 글로 보낸다. 글은 content 에 두고,
# 반영할 값이 없어 어드민 "처리 완료"는 매장을 바꾸지 않는다(답은 admin_reply). 확인 중이어도 보낼 때마다 따로 쌓인다.
INQUIRY_FIELD = "inquiry"
INQUIRY_LABEL = "추가 요청 · 문의"
INQUIRY_MAX_LEN = 1000
# 매장 추가 요청(11-16 사용자: "제휴사도 매장을 여러 개 — 내 매장에서 매장 추가 요청, 매장명으로") — 새 매장 이름은 after_text.
# 요청을 보낸 매장(store_id)에 붙여 그 매장 수정 기록 · 어드민 수정 요청함에 같이 보인다. 반영할 값이 없어 "처리 완료"는
# 매장을 바꾸지 않는다 — 어드민이 매장을 등록해 이 회원에게 연결한다(한 회원에 매장 여러 곳, 069).
ADD_STORE_FIELD = "add_store"
ADD_STORE_LABEL = "매장 추가"
# 매장 연결 요청(094, 11-17 사용자) — 기본협약을 마친 회원이 매장 ID로 이미 등록된 매장에 연결을 요청한다(매니저 · 공동 운영자).
# store_id 는 연결할 매장, user_id 는 요청한 회원. 어드민이 "처리 완료"하면 연결 회원이 되고, 처리 불가면 사유를 남긴다.
# 그 매장 수정 기록(제휴사 내 매장)에는 보이지 않는다 — 요청한 회원은 가입 03 단계 · 대시보드에서 상태를 본다.
LINK_STORE_FIELD = "link_store"
LINK_STORE_LABEL = "매장 연결"


def _short_text(v, *, max_len: int) -> str | None:
    t = " ".join(str(v or "").split())
    if len(t) > max_len:
        raise HTTPException(status_code=400, detail=f"{max_len}자까지 쓸 수 있어요.")
    return t or None


def _coord(v) -> float | None:
    try:
        return float(v) if v is not None else None
    except (TypeError, ValueError):
        return None


def _clean_request_value(field: str, raw):
    """요청한 새 값 정리 — 매장명 · 주소는 비울 수 없고, 나머지는 비우기(지우기) 요청도 된다."""
    if field == "name":
        v = _short_text(raw, max_len=200)
        if not v:
            raise HTTPException(status_code=400, detail="매장명을 적어 주세요.")
        return v
    if field == "address":
        raw = raw if isinstance(raw, dict) else {}
        address = _short_text(raw.get("address"), max_len=500)
        if not address:
            raise HTTPException(status_code=400, detail="주소를 검색해 주세요.")
        lat, lng = _coord(raw.get("latitude")), _coord(raw.get("longitude"))
        if lat is None or lng is None or not (-90 <= lat <= 90 and -180 <= lng <= 180):
            lat = lng = None  # 반영할 때 서버가 주소로 다시 찾는다
        return dict(
            address=address,
            address_detail=_short_text(raw.get("address_detail"), max_len=200),
            city=_short_text(raw.get("city"), max_len=100),
            district=_short_text(raw.get("district"), max_len=100),
            latitude=lat,
            longitude=lng,
        )
    if field == "hours":
        return _clean_hours(raw if isinstance(raw, dict) else None)
    if field == "phone":
        return _short_text(raw, max_len=30)
    if field == "owner_name":
        return _short_text(raw, max_len=100)
    if field == "scope":
        return clean_scope(raw)
    raise HTTPException(status_code=400, detail="바꿀 항목을 골라 주세요.")


def _value_text(field: str, value) -> str | None:
    """요청 값 → 화면 글. 비었으면 None(화면엔 "비움")."""
    if value in (None, "", [], {}):
        return None
    if field == "address":
        return " ".join(x for x in (value.get("address"), value.get("address_detail")) if x) or None
    if field == "hours":
        return hours_text(value)
    if field == "scope":
        return scope_text(value)
    return str(value)


def _store_text(store: PartnersStore, field: str) -> str | None:
    """지금 매장 값 → 화면 글(내 매장 정보에 보이는 그대로)."""
    if field == "name":
        return store.name
    if field == "address":
        return _value_text("address", {"address": store.address, "address_detail": store.address_detail})
    if field == "hours":
        return store.business_hours or None  # 예전에 글로만 적은 운영 시간도 그대로
    if field == "phone":
        return store.phone or None
    if field == "owner_name":
        return store.owner_name or None
    if field == "scope":
        return scope_text(store.scope)
    return None


def _apply_data(field: str, value) -> dict:
    """요청 값 → 어드민 매장 수정(_apply) 값."""
    if field == "address":
        # 상세 주소는 비우기도 반영하고, 시도 · 구군 · 좌표는 비었으면 그대로 두었다가 서버가 주소로 찾는다.
        return {k: v for k, v in (value or {}).items() if v is not None or k == "address_detail"}
    return {field: value}


def serialize_request(r: PartnersStoreRequest, *, admin: bool = False) -> dict:
    # 글로 보낸 요청 — 추가 요청 · 문의와 예전 자유 입력(field 없음). 글이 곧 요청이라 after 로 보낸다.
    free = r.field is None or r.field == INQUIRY_FIELD
    out = dict(
        id=str(r.id),
        storeId=str(r.store_id),
        field=r.field,
        fieldLabel=(
            INQUIRY_LABEL
            if r.field == INQUIRY_FIELD
            else ADD_STORE_LABEL
            if r.field == ADD_STORE_FIELD
            else LINK_STORE_LABEL
            if r.field == LINK_STORE_FIELD
            else REQUEST_FIELDS.get(r.field or "") or PAST_REQUEST_FIELDS.get(r.field or "", "기타")
        ),
        before=r.before_text,
        after=r.content if free else r.after_text,
        value=r.after_value,
        memo=None if free else r.content,
        status=r.status,
        adminReply=r.admin_reply,
        createdAt=r.created_at.isoformat() if r.created_at else None,
        updatedAt=(r.updated_at or r.created_at).isoformat() if (r.updated_at or r.created_at) else None,
        handledAt=r.handled_at.isoformat() if r.handled_at else None,
    )
    if admin:
        store, user = r.store, r.user
        out.update(
            storeName=store.name if store else None,
            storeCode=store.store_code if store else None,
            userId=str(r.user_id) if r.user_id else None,
            userName=user.name if user else None,
            userLoginId=user.login_id if user else None,
            partnerCode=user.partner_code if user else None,
        )
    return out


def create_request(
    db: Session, user: User, store_id: str, field: str, value, memo: str | None = None
) -> dict:
    """내 매장 수정 요청 — 바꿀 항목과 새 값. 같은 항목에 확인 중인 요청이 있으면 그 요청을 새 값으로 바꾼다.
    추가 요청 · 문의(INQUIRY_FIELD)는 value 가 글이고, 보낼 때마다 새 요청이 된다."""
    store = own_store(db, user, store_id)
    if field == INQUIRY_FIELD:
        text = (value if isinstance(value, str) else "").strip()
        if not text:
            raise HTTPException(status_code=400, detail="요청하거나 문의할 내용을 적어 주세요.")
        if len(text) > INQUIRY_MAX_LEN:
            raise HTTPException(status_code=400, detail=f"{INQUIRY_MAX_LEN}자까지 적을 수 있어요.")
        r = PartnersStoreRequest(
            store_id=store.id, user_id=user.id, field=INQUIRY_FIELD, content=text, status="pending"
        )
        db.add(r)
        db.commit()
        db.refresh(r)
        slack_notify.store_edit_requested(store.id, r.updated_at)
        return serialize_request(r)
    if field == ADD_STORE_FIELD:
        name = _short_text(value if isinstance(value, str) else "", max_len=200)
        if not name:
            raise HTTPException(status_code=400, detail="추가할 매장명을 적어 주세요.")
        linked = db.query(PartnersStore.id).filter(
            _members_of_user(user.id), func.lower(PartnersStore.name) == name.lower()
        )
        if linked.first() is not None:
            raise HTTPException(status_code=400, detail="이미 연결된 매장이에요.")
        asked = db.query(PartnersStoreRequest.id).filter(
            PartnersStoreRequest.user_id == user.id,
            PartnersStoreRequest.field == ADD_STORE_FIELD,
            PartnersStoreRequest.status == "pending",
            func.lower(PartnersStoreRequest.after_text) == name.lower(),
        )
        if asked.first() is not None:
            raise HTTPException(status_code=400, detail="이미 추가를 요청한 매장이에요. 담당자가 확인하고 있어요.")
        r = PartnersStoreRequest(
            store_id=store.id, user_id=user.id, field=ADD_STORE_FIELD, after_text=name, status="pending"
        )
        db.add(r)
        db.commit()
        db.refresh(r)
        return serialize_request(r)
    if field not in REQUEST_FIELDS:
        raise HTTPException(status_code=400, detail="바꿀 항목을 골라 주세요.")
    value = _clean_request_value(field, value)
    after_text = _value_text(field, value)
    before_text = _store_text(store, field)
    if after_text == before_text:
        raise HTTPException(status_code=400, detail="지금과 같은 값이에요. 바꿀 값을 넣어 주세요.")
    memo = (memo or "").strip() or None
    if memo and len(memo) > REQUEST_MEMO_MAX_LEN:
        raise HTTPException(status_code=400, detail=f"메모는 {REQUEST_MEMO_MAX_LEN}자까지 적을 수 있어요.")
    r = (
        db.query(PartnersStoreRequest)
        .filter(
            PartnersStoreRequest.store_id == store.id,
            PartnersStoreRequest.field == field,
            PartnersStoreRequest.status == "pending",
        )
        .order_by(PartnersStoreRequest.created_at.desc())
        .first()
    )
    if r is None:
        r = PartnersStoreRequest(store_id=store.id, field=field, status="pending")
        db.add(r)
    r.user_id = user.id
    r.before_text, r.after_text, r.after_value, r.content = before_text, after_text, value, memo
    r.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(r)
    slack_notify.store_edit_requested(store.id, r.updated_at)
    return serialize_request(r)


def list_my_requests(db: Session, user: User, store_id: str) -> list[dict]:
    """내 매장 수정 기록 — 마지막으로 바뀐 순."""
    store = own_store(db, user, store_id)
    rows = (
        db.query(PartnersStoreRequest)
        .filter(
            PartnersStoreRequest.store_id == store.id,
            or_(PartnersStoreRequest.field.is_(None), PartnersStoreRequest.field != LINK_STORE_FIELD),
        )
        .order_by(PartnersStoreRequest.updated_at.desc(), PartnersStoreRequest.created_at.desc())
        .limit(50)
        .all()
    )
    return [serialize_request(r) for r in rows]


# ── 매장 연결 요청(094) ──────────────────────────────────────────────────
# 기본협약을 마친 제휴사 회원이 매장 ID로 이미 등록된 매장에 연결을 요청한다 → 어드민 "수정 요청"에서 처리 완료하면 연결.


def _ensure_can_link(user: User) -> None:
    ensure_partner(user)
    if user.partner_agreed_at_effective is None:  # 해지해 끝난 협약도(096) — 다시 협약하면 된다
        raise HTTPException(status_code=400, detail="협약서를 작성한 뒤 매장 연결을 요청할 수 있어요.")


def _store_by_code_or_404(db: Session, code: str) -> PartnersStore:
    raw = normalize_store_code(code)
    store = db.query(PartnersStore).filter(PartnersStore.store_code == raw).first() if raw else None
    if store is None:
        raise HTTPException(status_code=404, detail="매장을 찾지 못했어요. 매장 ID를 다시 확인해 주세요.")
    return store


def _pending_link(db: Session, store: PartnersStore, user: User) -> PartnersStoreRequest | None:
    return (
        db.query(PartnersStoreRequest)
        .filter(
            PartnersStoreRequest.store_id == store.id,
            PartnersStoreRequest.user_id == user.id,
            PartnersStoreRequest.field == LINK_STORE_FIELD,
            PartnersStoreRequest.status == "pending",
        )
        .first()
    )


def lookup_link_store(db: Session, user: User, code: str) -> dict:
    """매장 ID로 매장 확인 — 요청 전에 이름 · 주소를 보여 준다(11-17 사용자: "응. 보여줘")."""
    _ensure_can_link(user)
    store = _store_by_code_or_404(db, code)
    return dict(
        storeCode=store.store_code,
        name=store.name,
        address=" ".join(x for x in (store.address, store.address_detail) if x),
        linked=is_member(store, user),
        pending=_pending_link(db, store, user) is not None,
    )


def serialize_link_request(r: PartnersStoreRequest) -> dict:
    store = r.store
    return dict(
        id=str(r.id),
        storeCode=store.store_code if store else None,
        storeName=store.name if store else None,
        address=" ".join(x for x in (store.address, store.address_detail) if x) if store else None,
        status=r.status,
        adminReply=r.admin_reply,
        createdAt=r.created_at.isoformat() if r.created_at else None,
        handledAt=r.handled_at.isoformat() if r.handled_at else None,
    )


def create_link_request(db: Session, user: User, code: str) -> dict:
    _ensure_can_link(user)
    store = _store_by_code_or_404(db, code)
    if is_member(store, user):
        raise HTTPException(status_code=400, detail="이미 연결된 매장이에요.")
    if _pending_link(db, store, user) is not None:
        raise HTTPException(status_code=400, detail="이미 연결을 요청한 매장이에요. 담당자 확인을 기다려 주세요.")
    others_linked = bool(store.members)
    r = PartnersStoreRequest(
        store_id=store.id,
        user_id=user.id,
        field=LINK_STORE_FIELD,
        after_text=f"{store.store_code} {store.name}",
        status="pending",
    )
    db.add(r)
    db.commit()
    db.refresh(r)
    if others_linked:
        slack_notify.store_link_requested(user, store)
    return serialize_link_request(r)


def list_link_requests(db: Session, user: User) -> list[dict]:
    """내 매장 연결 요청 — 최근 순 10건(기다림 · 연결됨 · 처리 불가)."""
    ensure_partner(user)
    rows = (
        db.query(PartnersStoreRequest)
        .options(joinedload(PartnersStoreRequest.store))
        .filter(PartnersStoreRequest.user_id == user.id, PartnersStoreRequest.field == LINK_STORE_FIELD)
        .order_by(PartnersStoreRequest.created_at.desc())
        .limit(10)
        .all()
    )
    return [serialize_link_request(r) for r in rows]


def cancel_link_request(db: Session, user: User, request_id: str) -> None:
    """기다리는 연결 요청 취소 — 지운다(처리한 요청은 그대로)."""
    ensure_partner(user)
    try:
        r = db.get(PartnersStoreRequest, uuid.UUID(request_id))
    except ValueError:
        r = None
    if r is None or r.user_id != user.id or r.field != LINK_STORE_FIELD:
        raise HTTPException(status_code=404, detail="요청을 찾을 수 없어요.")
    if r.status != "pending":
        raise HTTPException(status_code=400, detail="이미 처리된 요청이에요.")
    db.delete(r)
    db.commit()


# ── 어드민 · 매장 ──────────────────────────────────────────────────────


def admin_query(
    db: Session,
    *,
    keyword: str | None = None,
    status: str | None = None,
    linked: str | None = None,
    store_type: int | None = None,
    grade: str | None = None,
):
    """어드민 매장 목록 조건(목록 · 엑셀이 같이 쓴다).
    linked — yes(협업 확정 매장) · no(협업 확정 전), 비우면 전체. store_type — 매장 유형 id(비우면 전체).
    grade — 콜라보 등급(S · A · B · C), none 이면 등급 미정, 비우면 전체."""
    q = db.query(PartnersStore).options(
        selectinload(PartnersStore.members).joinedload(PartnersStoreMember.user), joinedload(PartnersStore.store_type)
    )
    kw = (keyword or "").strip()
    if kw:
        q = q.filter(store_keyword_clause(kw))
    if status in ("active", "hidden"):
        q = q.filter(PartnersStore.status == status)
    # 협업 확정 매장(yes) = 연결 회원이 있거나 회원 없이 협업 확정한 매장(130), 아니면(no) 영업 기록에만 있는 매장.
    if linked == "yes":
        q = q.filter(partnered_clause())
    elif linked == "no":
        q = q.filter(~partnered_clause())
    if store_type is not None:
        q = q.filter(PartnersStore.store_type_id == store_type)
    if grade == "none":
        q = q.filter(PartnersStore.collab_grade.is_(None))
    elif grade in COLLAB_GRADES:
        q = q.filter(PartnersStore.collab_grade == grade)
    return q


def admin_list(
    db: Session,
    *,
    keyword: str | None = None,
    status: str | None = None,
    linked: str | None = None,
    store_type: int | None = None,
    grade: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[int, list[dict]]:
    q = admin_query(db, keyword=keyword, status=status, linked=linked, store_type=store_type, grade=grade)
    total = q.count()
    rows = (
        q.order_by(PartnersStore.created_at.desc())
        .offset((max(page, 1) - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return total, [serialize(s, admin=True) for s in rows]


def admin_get(db: Session, store_id: str) -> dict:
    store = _get_or_404(db, store_id)
    out = serialize(store, admin=True)
    out["requestsPending"] = (
        db.query(func.count(PartnersStoreRequest.id))
        .filter(PartnersStoreRequest.store_id == store.id, PartnersStoreRequest.status == "pending")
        .scalar()
    )
    return out


def normalize_partner_code(raw: str | None) -> str:
    """고유번호 입력 다듬기 — 소문자 · 띄어쓰기 · 하이픈은 상관없다(p-7kq2-m9xd · 7KQ2M9XD → P-7KQ2-M9XD).
    숫자만인 예전 순번(P-0001 · P1 · 0001)은 P-0001 로. 그 밖엔 다듬은 글 그대로 — 찾지 못한다."""
    t = (raw or "").strip().upper().replace(" ", "")
    clean = re.sub(r"[^0-9A-Z]", "", t)
    body = clean[1:] if len(clean) == STORE_CODE_BODY_LEN + 1 and clean.startswith(PARTNER_CODE_PREFIX) else clean
    if len(body) == STORE_CODE_BODY_LEN and not body.isdigit():
        return f"{PARTNER_CODE_PREFIX}-{body[:4]}-{body[4:]}"
    digits = t.removeprefix(f"{PARTNER_CODE_PREFIX}-").removeprefix(PARTNER_CODE_PREFIX)
    if digits.isdigit():
        return f"{PARTNER_CODE_PREFIX}-{int(digits):04d}"
    return t


def partner_by_code(db: Session, code: str | None) -> User | None:
    """제휴사 회원 고유번호(P-7KQ2-M9XD, 대소문자 · 하이픈 없이도 받는다 · 예전 순번 P-0001 도)로 찾는다."""
    raw = normalize_partner_code(code)
    if not raw:
        return None
    user = db.query(User).filter(User.partner_code == raw).first()
    if user is None or user.member_category != "partner":
        raise HTTPException(status_code=400, detail=f"제휴사 회원을 찾지 못했어요: {code}")
    return user


def _members_from(db: Session, data: dict) -> list[User] | None:
    """연결 회원 — member_codes(고유번호 목록, 094). 보내지 않으면 None(바꾸지 않는다), 빈 목록이면 모두 끊는다."""
    if "member_codes" not in data or data["member_codes"] is None:
        return None
    users: list[User] = []
    for code in data["member_codes"]:
        user = partner_by_code(db, code)
        if user is not None and all(u.id != user.id for u in users):
            users.append(user)
    return users


def _apply_store_type(db: Session, store: PartnersStore, data: dict) -> None:
    """매장 유형(카페 · 식당 …) — 보낸 때만 바꾼다. null 이면 미지정."""
    if "store_type_id" not in data:
        return
    type_id = data["store_type_id"]
    if type_id is not None and db.get(PartnersStoreType, type_id) is None:
        raise HTTPException(status_code=400, detail="매장 유형을 다시 골라 주세요.")
    store.store_type_id = type_id


def create_store(db: Session, data: dict) -> PartnersStore:
    """새 매장(매장 ID S-XXXX-XXXX) — 커밋은 부르는 쪽에서(영업 기록 협업 확정도 같은 묶음으로 저장한다).
    member_codes 로 연결 회원을, member_via 로 연결 방식(기본 admin, 영업 기록은 lead)을 정한다."""
    store = PartnersStore(status="active", image_urls=[], image_kinds={}, image_memos={}, image_dates={}, scope={})
    store.store_code = new_store_code(db)
    users = _members_from(db, data)
    if users:
        set_members(store, users, via=data.get("member_via") or "admin")
    _apply_store_type(db, store, data)
    _apply(store, data, admin=True)
    db.add(store)
    db.flush()
    sync_media(db, store)
    return store


def admin_create(db: Session, data: dict) -> dict:
    """매장 등록 — 연결 회원이 없으면 영업 기록에 남는다(122, 그 줄 id 를 leadId 로), 있으면 협업 확정 매장."""
    store = create_store(db, data)
    lead_id = None
    if not store.members:
        from src.services import collab_lead_service  # 그쪽이 이 모듈을 가져다 쓴다

        lead_id = str(collab_lead_service.lead_from_store(db, store).id)
    db.commit()
    db.refresh(store)
    return {**serialize(store, admin=True), "leadId": lead_id}


def admin_update(db: Session, store_id: str, data: dict) -> dict:
    store = _get_or_404(db, store_id)
    users = _members_from(db, data)
    if users is not None:
        set_members(store, users)
    _apply_store_type(db, store, data)
    _apply(store, data, admin=True)
    _follow_lead(db, store)
    sync_media(db, store)
    db.commit()
    db.refresh(store)
    return serialize(store, admin=True)


def admin_delete(db: Session, store_id: str) -> None:
    _delete_store(db, _get_or_404(db, store_id))
    db.commit()


# ── 어드민 · 매장 유형(매장 유형 관리) ───────────────────────────────────────


def type_grade_fees(t: PartnersStoreType | None) -> dict[str, int]:
    """유형의 등급별 하루 금액(원, 135) — 유형이 없거나 빈 등급은 기본값."""
    raw = (t.grade_fees if t is not None else None) or {}
    return {
        g: int(raw[g]) if isinstance(raw.get(g), (int, float)) else GRADE_DAY_FEE_DEFAULT[g] for g in COLLAB_GRADES
    }


def grade_day_fee(store: PartnersStore) -> int | None:
    """매장의 등급 하루 금액(원) — 매장 유형의 그 등급 금액. 등급이 없으면 None(금액 협의)."""
    if store.collab_grade not in COLLAB_GRADES:
        return None
    return type_grade_fees(store.store_type)[store.collab_grade]


def serialize_store_type(t: PartnersStoreType, store_count: int = 0) -> dict:
    return dict(
        id=t.id,
        name=t.name,
        sortOrder=t.sort_order,
        storeCount=store_count,
        gradeFees=type_grade_fees(t),
    )


def list_store_types(db: Session) -> list[dict]:
    """매장 유형 — 순서대로, 유형마다 그 유형인 매장 수(지울 때 안내)."""
    counts = dict(
        db.query(PartnersStore.store_type_id, func.count(PartnersStore.id))
        .filter(PartnersStore.store_type_id.isnot(None))
        .group_by(PartnersStore.store_type_id)
        .all()
    )
    rows = db.query(PartnersStoreType).order_by(PartnersStoreType.sort_order, PartnersStoreType.id).all()
    return [serialize_store_type(t, counts.get(t.id, 0)) for t in rows]


def _store_type_or_404(db: Session, type_id: int) -> PartnersStoreType:
    t = db.get(PartnersStoreType, type_id)
    if t is None:
        raise HTTPException(status_code=404, detail="매장 유형을 찾을 수 없어요.")
    return t


def _apply_type_values(db: Session, t: PartnersStoreType, data: dict) -> None:
    if "name" in data:
        name = " ".join(str(data["name"] or "").split())
        if not name:
            raise HTTPException(status_code=400, detail="유형 이름을 적어 주세요.")
        if len(name) > STORE_TYPE_NAME_MAX:
            raise HTTPException(status_code=400, detail=f"유형 이름은 {STORE_TYPE_NAME_MAX}자까지 쓸 수 있어요.")
        same = db.query(PartnersStoreType).filter(PartnersStoreType.name == name).first()
        if same is not None and same.id != t.id:
            raise HTTPException(status_code=400, detail=f"'{name}' 유형이 이미 있어요.")
        t.name = name
    if "sort_order" in data and data["sort_order"] is not None:
        t.sort_order = int(data["sort_order"])
    if data.get("grade_fees") is not None:
        raw = data["grade_fees"]
        fees = type_grade_fees(t)
        for g in COLLAB_GRADES:
            if g not in raw:
                continue
            v = raw[g]
            if v is None or isinstance(v, bool) or not isinstance(v, (int, float)):
                raise HTTPException(status_code=400, detail=f"{g}등급 금액을 적어 주세요.")
            if v < 0 or v > MAX_COLLAB_FEE:
                raise HTTPException(status_code=400, detail=f"{g}등급 금액이 올바르지 않아요.")
            fees[g] = int(v)
        t.grade_fees = fees


def create_store_type(db: Session, data: dict) -> dict:
    last = db.query(func.max(PartnersStoreType.sort_order)).scalar() or 0
    t = PartnersStoreType(name="", sort_order=last + 1)
    _apply_type_values(db, t, {"name": data.get("name"), **data})
    db.add(t)
    db.commit()
    db.refresh(t)
    return serialize_store_type(t)


def update_store_type(db: Session, type_id: int, data: dict) -> dict:
    """등급 금액을 바꾸면 이 유형 매장 중 매장 금액이 앞 유형 금액 그대로인 매장도 새 금액으로 바꾼다(광고주 화면에 바로).
    매장에서 따로 적은 금액 · 금액 협의(빈 칸) 매장은 그대로 — 응답 feeApplied · feeKept 가 그 수."""
    t = _store_type_or_404(db, type_id)
    before = type_grade_fees(t)
    _apply_type_values(db, t, data)
    after = type_grade_fees(t)
    applied = kept = 0
    for g in COLLAB_GRADES:
        if after[g] == before[g]:
            continue
        same = PartnersStore.store_type_id == t.id, PartnersStore.collab_grade == g
        applied += (
            db.query(PartnersStore)
            .filter(*same, PartnersStore.collab_fee == before[g])
            .update({PartnersStore.collab_fee: after[g]}, synchronize_session=False)
        )
        kept += (
            db.query(func.count(PartnersStore.id))
            .filter(*same, PartnersStore.collab_fee.isnot(None), PartnersStore.collab_fee != after[g])
            .scalar()
            or 0
        )
    db.commit()
    db.refresh(t)
    count = db.query(func.count(PartnersStore.id)).filter(PartnersStore.store_type_id == t.id).scalar() or 0
    return {**serialize_store_type(t, count), "feeApplied": applied, "feeKept": kept}


def base_grade_fees(db: Session) -> dict[str, int]:
    """아직 정하지 않은 매장(의뢰서 나머지 매장)의 등급 하루 금액 — 맨 앞 매장 유형의 금액, 유형이 없으면 기본값."""
    first = db.query(PartnersStoreType).order_by(PartnersStoreType.sort_order, PartnersStoreType.id).first()
    return type_grade_fees(first)


def delete_store_type(db: Session, type_id: int) -> None:
    """유형을 지우면 그 유형이던 매장은 "미지정"이 된다(매장의 칩 · 조건 값은 그대로)."""
    t = _store_type_or_404(db, type_id)
    db.query(PartnersStore).filter(PartnersStore.store_type_id == t.id).update(
        {PartnersStore.store_type_id: None}, synchronize_session=False
    )
    db.delete(t)
    db.commit()


# ── 어드민 · 수정 요청 ─────────────────────────────────────────────────


def admin_list_requests(
    db: Session,
    *,
    status: str | None = None,
    store_id: str | None = None,
    user_id: str | None = None,
    field: str | None = None,
    kind: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[int, list[dict]]:
    """user_id · field — 회원 상세가 그 회원의 매장 연결 요청(link_store)만 받을 때(094).
    kind — 요청함의 유형별 묶음(11-17 사용자: "유형별로 아코디언"): link 매장 연결 · add 매장 추가 ·
    field 정보 수정(항목 요청) · inquiry 추가 요청 · 문의(예전 자유 입력 포함)."""
    q = db.query(PartnersStoreRequest).options(
        joinedload(PartnersStoreRequest.store), joinedload(PartnersStoreRequest.user)
    )
    if status in REQUEST_STATUSES:
        q = q.filter(PartnersStoreRequest.status == status)
    if store_id:
        q = q.filter(PartnersStoreRequest.store_id == _get_or_404(db, store_id).id)
    if user_id:
        try:
            q = q.filter(PartnersStoreRequest.user_id == uuid.UUID(user_id))
        except ValueError:
            return 0, []
    if field:
        q = q.filter(PartnersStoreRequest.field == field)
    col = PartnersStoreRequest.field
    if kind == "link":
        q = q.filter(col == LINK_STORE_FIELD)
    elif kind == "add":
        q = q.filter(col == ADD_STORE_FIELD)
    elif kind == "inquiry":
        q = q.filter(or_(col == INQUIRY_FIELD, col.is_(None)))
    elif kind == "field":
        # 지금 항목 + 없앤 항목(매장 특징 · 조건)으로 예전에 보낸 요청
        q = q.filter(col.isnot(None), col.notin_([LINK_STORE_FIELD, ADD_STORE_FIELD, INQUIRY_FIELD]))
    total = q.count()
    rows = (
        q.order_by(
            case((PartnersStoreRequest.status == "pending", 0), else_=1),
            PartnersStoreRequest.updated_at.desc(),
        )
        .offset((max(page, 1) - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return total, [serialize_request(r, admin=True) for r in rows]


def admin_update_request(db: Session, request_id: str, data: dict) -> dict:
    """답 저장 · 처리. done 은 요청 값을 매장에 반영한다(반영 전 값을 그때 매장 값으로 다시 적는다).
    rejected 는 사유(admin_reply)가 있어야 한다. 반영한 요청은 되돌리지 않는다(매장 화면에서 고친다)."""
    try:
        r = db.get(PartnersStoreRequest, uuid.UUID(request_id))
    except ValueError:
        r = None
    if r is None:
        raise HTTPException(status_code=404, detail="요청을 찾을 수 없어요.")
    now = datetime.now(timezone.utc)
    prev_status = r.status
    if "admin_reply" in data:
        r.admin_reply = (data["admin_reply"] or "").strip() or None
    status = data.get("status")
    if status is not None and status != r.status:
        if status not in REQUEST_STATUSES:
            raise HTTPException(status_code=400, detail="처리 상태를 다시 골라 주세요.")
        if r.status == "done":
            raise HTTPException(status_code=400, detail="이미 반영한 요청이에요. 바꿀 곳은 매장 화면에서 고쳐 주세요.")
        if status == "rejected" and not r.admin_reply:
            raise HTTPException(status_code=400, detail="처리 불가 사유를 적어 주세요.")
        if status == "done" and r.field == LINK_STORE_FIELD:
            store, member = r.store, r.user
            if store is None:
                raise HTTPException(status_code=404, detail="매장을 찾을 수 없어요.")
            if member is None or member.member_category != "partner":
                raise HTTPException(status_code=400, detail="요청한 회원을 찾을 수 없어요.")
            add_member(store, member, via="request")
            sync_media(db, store)
        if status == "done" and r.field in REQUEST_FIELDS:
            store = r.store
            if store is None:
                raise HTTPException(status_code=404, detail="매장을 찾을 수 없어요.")
            r.before_text = _store_text(store, r.field)
            _apply(store, _apply_data(r.field, r.after_value), admin=True)
            _follow_lead(db, store)  # 영업 기록에도(11-25)
            sync_media(db, store)
        r.status = status
        r.handled_at = now if status in ("done", "rejected") else None
    elif r.status == "rejected" and not r.admin_reply:
        raise HTTPException(status_code=400, detail="처리 불가 사유를 적어 주세요.")
    r.updated_at = now
    db.commit()
    db.refresh(r)
    if r.status == "done" and prev_status != "done":
        from src.services import store_request_mail

        store_request_mail.request_done(r)  # 반영 메일 — 5분 모아 한 통
    return serialize_request(r, admin=True)


# ── 어드민 · 제휴사 회원 ───────────────────────────────────────────────

# 임시 승인(provisional)은 없앴다(11-18 사용자) — 예전에 임시 승인한 회원은 되돌리기 · 인증 완료로 정리한다.
BIZ_ACTIONS = ("verify", "reject", "reset")


def _latest_iso(*times: datetime | None) -> str | None:
    """가장 늦은 시각(ISO) — 모두 비었으면 None."""
    found = [t for t in times if t]
    return max(found).isoformat() if found else None


_KST = timezone(timedelta(hours=9))
# 협약 기간 — 서명일부터 1년, 만료일까지 갱신 거절이 없으면 1년씩 자동 갱신(협약서 협약 기간 조항).
AGREEMENT_TERM_YEARS = 1


def _add_years(d: date, n: int) -> date:
    """n년 뒤 같은 날 — 2월 29일은 없는 해엔 2월 28일."""
    try:
        return d.replace(year=d.year + n)
    except ValueError:
        return d.replace(year=d.year + n, day=28)


def agreement_term(u: User, today: date | None = None) -> dict:
    """기본협약 기간(KST 날짜) — 지금 기간 시작일 · 다음 자동 갱신일(지금 기간 끝 다음 날) · 해지 기록.
    해지했으면 종료일(effective_on)부터 효력이 없다 — 지나면 agreementEnded, 그 뒤엔 갱신일을 셈하지 않는다."""
    empty = dict(
        agreementTermStart=None,
        agreementRenewsOn=None,
        terminationRequestedAt=None,
        terminationEffectiveOn=None,
        agreementEnded=False,
    )
    if u.partner_agreed_at is None:
        return empty
    today = today or datetime.now(_KST).date()
    signed = u.partner_agreed_at.astimezone(_KST).date()
    ends = u.partner_termination_effective_on
    ended = ends is not None and ends <= today
    # 기준일 — 끝났으면 마지막 날(종료일 전날), 아니면 오늘. 그날이 든 기간과 다음 갱신일.
    ref = ends - timedelta(days=1) if ended else today
    n = AGREEMENT_TERM_YEARS
    while _add_years(signed, n) <= ref:
        n += AGREEMENT_TERM_YEARS
    return dict(
        agreementTermStart=_add_years(signed, n - AGREEMENT_TERM_YEARS).isoformat(),
        agreementRenewsOn=None if ended else _add_years(signed, n).isoformat(),
        terminationRequestedAt=(
            u.partner_termination_requested_at.isoformat() if u.partner_termination_requested_at else None
        ),
        terminationEffectiveOn=ends.isoformat() if ends else None,
        agreementEnded=ended,
    )


def _member_summary(u: User, stores: list[PartnersStore]) -> dict:
    reg = u.business_registration
    return dict(
        id=str(u.id),
        partnerCode=u.partner_code,
        loginId=u.login_id,
        email=u.email,
        name=u.name,
        phone=u.phone,
        companyName=u.company_name,
        snsProvider=u.sns_provider,
        createdAt=u.created_at.isoformat() if u.created_at else None,
        # 마지막 업데이트 — 회원 정보 · 사업자 등록(올림 · 임시 승인 · 인증) 중 늦은 쪽(어드민 회원 목록, 2026-11-10 사용자).
        updatedAt=_latest_iso(u.updated_at, reg.updated_at if reg else None),
        # 마지막 로그인(091, 2026-11-16 사용자) — 기록이 없으면 None.
        lastLoginAt=u.last_login_at.isoformat() if u.last_login_at else None,
        # 마케팅 정보 수신 동의 · 받을 방법(083) — 어드민 회원 목록 · 상세에 보인다(2026-11-24 사용자). 방법은 동의했을 때만 뜻이 있다.
        marketingConsent=u.marketing_consent,
        marketingSms=u.marketing_sms,
        marketingEmail=u.marketing_email,
        agreedAt=u.partner_agreed_at.isoformat() if u.partner_agreed_at else None,
        agreementVersion=u.partner_agreement_version,
        # 협약서 문서번호(097) — 협약서 PDF 에 들어간다.
        agreementNo=u.partner_agreement_no,
        # 요청 · 작성일시(098) — 가입 뒤 협약서 작성으로 넘어간 때 · 작성을 시작한 때. 협약서 PDF 표지에 들어간다.
        agreementRequestedAt=u.partner_agreement_requested_at.isoformat() if u.partner_agreement_requested_at else None,
        agreementStartedAt=u.partner_agreement_started_at.isoformat() if u.partner_agreement_started_at else None,
        # 예전 판 협약서에 동의 — 새 판에 다시 동의하기 전(2026-11-18 사용자).
        agreementOutdated=u.partner_agreement_outdated,
        # 기본협약 전자 서명(078) — 어드민 회원 상세에 보인다.
        signerName=u.partner_signer_name,
        signerRole=u.partner_signer_role,
        signatureUrl=u.partner_signature_url,
        signedIp=u.partner_signed_ip,
        # 협약 기간 · 다음 자동 갱신일 · 해지(096) — 어드민 회원 상세 기본협약 칸(2026-11-18 사용자).
        **agreement_term(u),
        bizStatus=reg.status if reg else "unregistered",
        bizFileName=reg.license_file_name if reg else None,
        bizUploadedAt=reg.license_uploaded_at.isoformat() if reg and reg.license_uploaded_at else None,
        bizProvisionalAt=reg.provisional_at.isoformat() if reg and reg.provisional_at else None,
        bizVerifiedAt=reg.verified_at.isoformat() if reg and reg.verified_at else None,
        bizRejectReason=reg.reject_reason if reg else None,
        # 가입 때 적은 매장 정보(089) — 상호 · 사업자 번호(000-00-00000) · 대표자명 · 주소(+ 상세 주소).
        bizName=reg.business_name if reg else None,
        bizNo=reg.business_registration_no if reg else None,
        bizRepresentative=reg.representative_name if reg else None,
        bizAddress=reg.address if reg else None,
        bizAddressDetail=reg.address_detail if reg else None,
        stores=[
            dict(id=str(s.id), storeCode=s.store_code, name=s.name, status=s.status) for s in stores
        ],
    )


def _partner_or_404(db: Session, member_id: str) -> User:
    try:
        user = db.get(User, uuid.UUID(member_id))
    except ValueError:
        user = None
    if user is None or user.member_category != "partner":
        raise HTTPException(status_code=404, detail="제휴사 회원을 찾을 수 없어요.")
    return user


def _stores_by_owner(db: Session, owner_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[PartnersStore]]:
    """회원마다 연결된 매장(먼저 연결한 순, 094)."""
    out: dict[uuid.UUID, list[PartnersStore]] = {}
    if not owner_ids:
        return out
    for m in (
        db.query(PartnersStoreMember)
        .options(joinedload(PartnersStoreMember.store))
        .filter(PartnersStoreMember.user_id.in_(owner_ids))
        .order_by(PartnersStoreMember.created_at)
    ):
        out.setdefault(m.user_id, []).append(m.store)
    return out


def admin_list_members(
    db: Session,
    *,
    keyword: str | None = None,
    agreement: str | None = None,
    biz: str | None = None,
    store: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[int, list[dict]]:
    """제휴사 회원 — 최근 가입 순(현장에서 방금 가입한 회원을 바로 찾게).
    agreement: done/none · biz: unregistered/reviewing/verified/rejected/provisional · store: yes/no."""
    q = (
        db.query(User)
        .options(joinedload(User.business_registration), selectinload(User.social_accounts))
        .filter(User.member_category == "partner", User.status != "withdrawn")
    )
    kw = (keyword or "").strip()
    if kw:
        like = f"%{kw}%"
        conds = [
            User.partner_code.ilike(like),
            User.login_id.ilike(like),
            User.email.ilike(like),
            User.name.ilike(like),
            User.phone.ilike(like),
            User.company_name.ilike(like),
        ]
        # 연락처는 숫자만 저장돼 있어 "010-1234" 처럼 '-'를 넣어 찾아도 맞게.
        digits = "".join(ch for ch in kw if ch.isdigit())
        if len(digits) >= 3 and all(ch.isdigit() or ch in "- " for ch in kw):
            conds.append(func.regexp_replace(User.phone, "[^0-9]", "", "g").like(f"%{digits}%"))
        q = q.filter(or_(*conds))
    # 예전 판에 동의한 회원은 "협약 전"으로 — 새 판에 다시 동의해야 한다(판이 비어 있는 옛 기록도).
    if agreement == "done":
        q = q.filter(User.partner_agreed_at.isnot(None), User.partner_agreement_version == PARTNER_AGREEMENT_VERSION)
    elif agreement == "none":
        q = q.filter(
            or_(
                User.partner_agreed_at.is_(None),
                User.partner_agreement_version.is_distinct_from(PARTNER_AGREEMENT_VERSION),
            )
        )
    if biz:
        q = q.outerjoin(BusinessRegistration, BusinessRegistration.user_id == User.id)
        if biz == "unregistered":
            q = q.filter(or_(BusinessRegistration.id.is_(None), BusinessRegistration.status == "unregistered"))
        else:
            q = q.filter(BusinessRegistration.status == biz)
    if store in ("yes", "no"):
        has = db.query(PartnersStoreMember.id).filter(PartnersStoreMember.user_id == User.id).exists()
        q = q.filter(has if store == "yes" else ~has)
    total = q.count()
    rows = (
        q.order_by(User.created_at.desc())
        .offset((max(page, 1) - 1) * page_size)
        .limit(page_size)
        .all()
    )
    by_owner = _stores_by_owner(db, [u.id for u in rows])
    return total, [_member_summary(u, by_owner.get(u.id, [])) for u in rows]


def admin_get_member(db: Session, member_id: str) -> dict:
    user = _partner_or_404(db, member_id)
    ensure_partner_code(db, user)
    stores = _stores_by_owner(db, [user.id]).get(user.id, [])
    return _member_summary(user, stores)


def admin_update_member(db: Session, member_id: str, data: dict) -> dict:
    """제휴사 회원 정보 — 연락처(2026-11-10 사용자: 회원 상세에서 바꾸고, 비밀번호는 따로 문의) · 마케팅 수신(11-25).
    연락처는 숫자만 저장한다(9 ~ 11자리, '-'는 화면이 넣는다). 비우면 지운다. 다른 회원과 겹치면 막는다.
    마케팅 수신은 받을 방법(알림톡 · 이메일)을 보낸다 — 하나라도 켜면 동의, 둘 다 끄면 비동의(2026-11-25 사용자: "관리자가 직접 바꿀 수 있게").
    안 보낸 방법은 지금 화면에 보이는 값(동의했을 때만 켜짐)으로 둔다."""
    user = _partner_or_404(db, member_id)
    if "marketing_sms" in data or "marketing_email" in data:
        agreed = bool(user.marketing_consent)
        sms = data.get("marketing_sms")
        email = data.get("marketing_email")
        sms = bool(sms) if sms is not None else agreed and bool(user.marketing_sms)
        email = bool(email) if email is not None else agreed and bool(user.marketing_email)
        set_marketing(user, sms or email, sms, email)
    if "phone" in data:
        digits = "".join(ch for ch in str(data["phone"] or "") if ch.isdigit())
        if digits and not 9 <= len(digits) <= 11:
            raise HTTPException(status_code=400, detail="연락처는 9 ~ 11자리 숫자로 적어 주세요.")
        if digits and db.query(User.id).filter(User.phone == digits, User.id != user.id).first():
            raise HTTPException(status_code=409, detail="이미 다른 회원이 쓰는 연락처예요.")
        user.phone = digits or None
    db.commit()
    db.refresh(user)
    return admin_get_member(db, member_id)


def admin_member_logins(db: Session, member_id: str, page: int = 1, size: int = 10) -> dict:
    """제휴사 회원 로그인 기록(100, 2026-11-26 사용자: "회원을 선택하면 로그인 로그를 확인할 수 있게") — 최근 것부터.
    10줄씩 쪽을 넘겨 본다(11-26 사용자: "10개씩 페이지 넘겨서 볼 수 있게")."""
    user = _partner_or_404(db, member_id)
    # 가입도 한 줄로(11-27 사용자) — 가입 때 남긴 줄이 없으면 가입일시로 붙인다.
    return login_log_service.recent(db, user.id, page, size, joined_at=user.created_at)


def admin_lookup_member(db: Session, code: str) -> dict:
    """고유번호로 회원 미리 보기 — 매장 화면에서 연결하기 전에 누구인지 확인."""
    user = partner_by_code(db, code)
    stores = _stores_by_owner(db, [user.id]).get(user.id, [])
    return _member_summary(user, stores)


def apply_biz_action(
    db: Session, user: User, action: str, reason: str | None = None, admin_id: uuid.UUID | None = None
) -> None:
    """사업자 인증 상태 바꾸기 — 제휴사 · 광고주(11-18) 회원 상세가 같이 쓴다. 커밋까지 한다.

    verify 인증 완료 · reject 반려 · reset 미등록(파일이 있으면 검토 대기)으로. 임시 승인은 없앴다(11-18).
    반려는 기록 표(095)에도 한 줄 남긴다 — 다시 올리거나 인증해도 지우지 않는다.
    """
    if action not in BIZ_ACTIONS:
        raise HTTPException(status_code=400, detail="알 수 없는 처리예요.")
    reg = user.business_registration
    if reg is None:
        reg = BusinessRegistration(user_id=user.id, status="unregistered")
        db.add(reg)
        user.business_registration = reg
    now = datetime.now(timezone.utc)
    if action == "verify":
        reg.status = "verified"
        reg.verified_at = now
        reg.reject_reason = None
        reg.rejected_at = None
    elif action == "reject":
        reg.status = "rejected"
        reg.reject_reason = (reason or "").strip() or None
        reg.rejected_at = now
        reg.verified_at = None
        log_biz_rejection(db, reg, admin_id)
    else:
        reg.status = "reviewing" if reg.license_file_url else "unregistered"
        reg.reject_reason = None
        reg.rejected_at = None
        reg.verified_at = None
        reg.provisional_at = None
    db.commit()


AGREEMENT_ACTIONS = ("terminate", "cancel")


def admin_agreement_action(db: Session, member_id: str, action: str) -> dict:
    """기본협약 해지 · 해지 취소(096, 2026-11-18 사용자).
    해지 — 해지한 날까지 유효하고 다음 날 00:00(KST)부터 끝난다(2026-11-26 사용자: "해지한 날 바로 다음날 00시 00분에
    해지되게", 예전엔 다음 자동 갱신일까지 유효했다). 이미 확정된 캠페인은 그대로(협약서).
    취소 — 끝나기 전(해지한 그날 안)에만, 다시 1년씩 자동 갱신으로 돌아간다."""
    if action not in AGREEMENT_ACTIONS:
        raise HTTPException(status_code=400, detail="알 수 없는 처리예요.")
    user = _partner_or_404(db, member_id)
    if user.partner_agreed_at is None:
        raise HTTPException(status_code=400, detail="아직 협약하지 않은 회원이에요.")
    term = agreement_term(user)
    if action == "terminate":
        if user.partner_termination_effective_on is not None:
            raise HTTPException(status_code=409, detail="이미 해지한 협약이에요.")
        user.partner_termination_requested_at = datetime.now(timezone.utc)
        user.partner_termination_effective_on = datetime.now(_KST).date() + timedelta(days=1)
    else:
        if user.partner_termination_effective_on is None:
            raise HTTPException(status_code=409, detail="해지하지 않은 협약이에요.")
        if term["agreementEnded"]:
            raise HTTPException(status_code=409, detail="이미 끝난 협약은 되돌릴 수 없어요. 다시 협약해 주세요.")
        user.partner_termination_requested_at = None
        user.partner_termination_effective_on = None
    # 협약 이력(보관 문서) — 지금 협약서(가장 최근)에도 같이 적는다. 해지 종료일이 그 협약서가 끝난 날.
    latest = sds.latest_agreement(db, user.id)
    if latest is not None:
        sds.set_termination(latest, user.partner_termination_requested_at, user.partner_termination_effective_on)
    db.commit()
    return admin_get_member(db, member_id)


def admin_biz_action(
    db: Session,
    member_id: str,
    action: str,
    reason: str | None = None,
    admin_id: uuid.UUID | None = None,
    background=None,
) -> dict:
    """제휴사 회원 사업자 인증 — 인증 완료 · 반려 · 되돌리기. 인증 완료 · 반려는 결과 메일(background 가 있을 때)."""
    from src.services.biz_license_mail import queue_biz_result_email

    if action not in BIZ_ACTIONS:
        raise HTTPException(status_code=400, detail="알 수 없는 처리예요.")
    user = _partner_or_404(db, member_id)
    reg = user.business_registration
    prev_status, prev_reason = (reg.status, reg.reject_reason) if reg else (None, None)
    apply_biz_action(db, user, action, reason, admin_id)
    queue_biz_result_email(background, user, prev_status, prev_reason)
    return admin_get_member(db, member_id)


def admin_upload_biz_file(db: Session, member_id: str, file_name: str | None, content: bytes) -> dict:
    """관리자가 받은 사업자등록증을 대신 올린다(2026-11-19 사용자) — 회원이 올린 것과 같게 검토 대기가 되고,
    확인한 뒤 "인증 완료"를 누른다. 인증 완료였어도 파일을 바꾸면 검토 대기로 돌아간다."""
    user = _partner_or_404(db, member_id)
    member_service.store_license_upload(db, user.id, file_name, content)
    return admin_get_member(db, member_id)


def admin_link_store(db: Session, member_id: str, store_code: str) -> dict:
    """회원 화면에서 매장 ID로 매장을 잇는다 — 이미 다른 회원이 연결돼 있어도 같이 연결된다(094, 옮기지 않는다)."""
    user = _partner_or_404(db, member_id)
    raw = normalize_store_code(store_code)
    store = db.query(PartnersStore).filter(PartnersStore.store_code == raw).first()
    if store is None:
        raise HTTPException(status_code=400, detail=f"매장을 찾지 못했어요: {store_code}")
    if add_member(store, user):
        sync_media(db, store)
    db.commit()
    return admin_get_member(db, member_id)


def admin_unlink_store(db: Session, member_id: str, store_id: str) -> dict:
    user = _partner_or_404(db, member_id)
    store = _get_or_404(db, store_id)
    if remove_member(store, user.id):
        sync_media(db, store)
        db.commit()
    return admin_get_member(db, member_id)
