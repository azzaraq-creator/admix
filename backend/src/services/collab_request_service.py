"""광고주 콜라보 의뢰(081) — 광고주가 보내고(확인 창 체크 후), 어드민이 서류처럼 읽는다(2026-11-11 사용자).

광고주: create(보내기) · update(고친 의뢰 다시 보내기, 같은 줄) · save_plan_file(추가 기획 첨부).
어드민: admin_list · admin_get(처음 열면 admin_viewed_at) · plan_file · new_count(사이드 메뉴 숫자).

기획안 첨부(2026-11-12 사용자: "어드민도 파일을 첨부할 수 있게"): 차수 내용의 files — 추가 기획에 붙은 파일 목록
[{id, name, size, by}]. 광고주가 의뢰서에 붙인 파일은 id "request"(0차부터 들어 있다), admix가 기획안에 붙인 파일은
admin_upload_round_file 로 먼저 올려 두고(uploads/collab-request-plan/<의뢰 id>/<id>) 보낼 때 목록에 넣는다.
광고주는 차수에 들어간 파일만 받을 수 있다(round_file). files 가 없는 옛 차수는 바로 앞 차수 목록을 이어받는다.

기획안 차수(085, 2026-11-12 사용자): admix가 의뢰를 항목별로 고쳐 보내면(admin_send_round → proposed) 광고주가
수정 전 · 후를 보고 다시 고쳐 보내거나(send_round → revised) 확정한다(confirm → confirmed). 몇 차례든 오간다.
의뢰 표 줄은 광고주가 처음 보낸 의뢰서(0차) 그대로 두고, 고친 내용은 차수 표에 통째로 쌓는다.
진행 단계(모집 · 확정 · 입금)는 아직 광고주 화면 예시 데이터라 여기선 다루지 않는다.
"""
from __future__ import annotations

import os
import re
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from fastapi import HTTPException, UploadFile
from sqlalchemy import String, cast, func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, object_session

from src.config import get_settings
from src.models.advertiser_brand import AdvertiserBrand
from src.models.admin import Admin
from src.models.advertiser_collab_request import AdvertiserCollabRequest, AdvertiserCollabRequestRound
from src.models.partners_store import PartnersStore
from src.models.user import User
from src.services import slack_notify
from src.services.advertiser_brand_service import serialize as serialize_brand

KST = timezone(timedelta(hours=9))

ITEM_KEYS = ("promo", "consumable", "goods", "display", "menu", "space")
PREP_KEYS = ("ready", "made", "admix")
COURSES = ("standard", "rush")
MIN_PERIOD_DAYS = 3
MAX_PREFERRED = 50
MAX_TARGET_STORES = 500

# 추가 기획 첨부 — 의뢰서 화면과 같은 규칙(기획서 1개, 20MB).
PLAN_FILE_MAX = 20 * 1024 * 1024
PLAN_FILE_EXTS = {
    ".pdf", ".ppt", ".pptx", ".key", ".doc", ".docx", ".hwp", ".hwpx", ".xls", ".xlsx", ".zip",
    ".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic",
}
# 기획안 첨부 — 차수 하나에 모두 합쳐 10개까지(광고주 의뢰서 첨부 포함), 파일마다 20MB.
ROUND_FILE_MAX_COUNT = 10
REQUEST_FILE_ID = "request"
ROUND_FILE_DIR = "collab-request-plan"
ROUND_FILE_ID = re.compile(r"^[0-9a-f]{32}\.[a-z0-9]{1,5}$")


def _today_kst() -> date:
    return datetime.now(KST).date()


def _iso(value) -> str | None:
    return value.isoformat() if value else None


def _bad(detail: str) -> HTTPException:
    return HTTPException(status_code=400, detail=detail)


def ensure_advertiser(user: User) -> User:
    if user.member_category != "advertiser":
        raise HTTPException(status_code=403, detail="광고주 회원만 콜라보를 의뢰할 수 있어요.")
    return user


def ensure_verified_advertiser(user: User) -> User:
    """새 의뢰는 사업자등록증 인증을 마친 광고주만(2026-11-17 사용자: 승인을 받아야 콜라보를 진행할 수 있다)."""
    from src.services.partners_service import is_verified_advertiser  # partners_service 가 이 모듈을 가져다 쓴다

    ensure_advertiser(user)
    if not is_verified_advertiser(user):
        raise HTTPException(status_code=403, detail="사업자등록증 승인을 받은 뒤에 의뢰할 수 있어요.")
    return user


# ── 받은 값 정리 ─────────────────────────────────────────────────────────


def _text(value, *, max_len: int, label: str, required: bool = False) -> str | None:
    v = (value or "").strip() if isinstance(value, str) or value is None else None
    if v is None:
        raise _bad(f"{label} 값이 올바르지 않아요.")
    if not v:
        if required:
            raise _bad(f"{label}을(를) 적어 주세요.")
        return None
    if len(v) > max_len:
        raise _bad(f"{label}은(는) {max_len}자까지 적을 수 있어요.")
    return v


def _date(value, label: str) -> date:
    if isinstance(value, date):
        return value
    try:
        return date.fromisoformat(str(value))
    except (TypeError, ValueError):
        raise _bad(f"{label}이(가) 올바르지 않아요.") from None


def _brand(db: Session, user: User, brand_id) -> AdvertiserBrand:
    try:
        brand = db.get(AdvertiserBrand, uuid.UUID(str(brand_id)))
    except (TypeError, ValueError):
        brand = None
    if brand is None or brand.user_id != user.id:
        raise _bad("브랜드를 다시 골라 주세요.")
    return brand


# admix 제작 가능 확인(12-01 사용자 "의뢰서, 기획안 적을 때 admix 제작이 있으면 제작이 가능한지 체크해서 알려주는 기능",
# "admix가 확인해 표시") — admix 제작(prep admix) 기본안에만 makeCheck {status: ok | hard, note}. ok = 제작 가능, hard = 어려움(사유 필수).
# checking 확인 중(12-01 사용자 "확인 중도 넣어줘") · ok 제작 가능 · hard 어려움(사유 필수).
MAKE_CHECK_STATUSES = ("checking", "ok", "hard")


def _make_check(raw) -> dict | None:
    if raw is None:
        return None
    if not isinstance(raw, dict) or raw.get("status") not in (*MAKE_CHECK_STATUSES, None):
        raise _bad("제작 가능 확인 값이 올바르지 않아요.")
    status = raw.get("status")
    if status is None:
        return None
    note = _text(raw.get("note"), max_len=100, label="제작 확인 사유", required=status == "hard")
    return {"status": status, "note": note}


def _items(raw, *, checks: bool = False, base: list | None = None, draft: bool = False) -> list[dict]:
    """기본안 — checks 면 admix가 적은 제작 가능 확인(makeCheck)을 받는다(admix가 쓴 의뢰서 · 차수).
    아니면(광고주) 받지 않고, 앞 의뢰서 · 차수(base)에 같은 기본안이 준비 상태 · 조건 그대로 있으면 그 확인을 이어 간다 —
    광고주가 조건을 고치면 admix가 다시 확인해야 하니 지운다.
    draft(의뢰서)면 기본안 · 준비 상태 · 세부 설명을 비워도 된다(준비 상태를 비우면 "" = 미정) — admix가 채워 기획안으로 보낸다.
    기획안 차수는 기본안 하나 이상 · 준비 상태 · 조건 모두 필수."""
    if draft and not raw:
        return []
    if not isinstance(raw, list) or not raw:
        raise _bad("콜라보 기본안을 하나 이상 골라 주세요.")
    out: list[dict] = []
    seen: set[str] = set()
    for x in raw:
        if not isinstance(x, dict):
            raise _bad("콜라보 기본안 값이 올바르지 않아요.")
        key = x.get("key")
        prep = x.get("prep")
        if key not in ITEM_KEYS or key in seen:
            raise _bad("콜라보 기본안 값이 올바르지 않아요.")
        if draft and prep in (None, ""):
            prep = ""
        elif prep not in PREP_KEYS:
            raise _bad("기본안마다 준비 상태를 골라 주세요.")
        # 의뢰서는 세부 구성(포스터 · 배너 …) · 직접 입력 · 세부 설명을 한 글로 묶어 보낸다 — 그래서 200자.
        note = _text(x.get("note"), max_len=200, label="기본안 조건", required=not draft) or ""
        seen.add(key)
        row = {"key": key, "prep": prep, "note": note}
        if prep == "admix":
            if checks:
                check = _make_check(x.get("makeCheck"))
            else:
                was = next((b for b in base or [] if isinstance(b, dict) and b.get("key") == key), None)
                same = was is not None and was.get("prep") == "admix" and (was.get("note") or "").strip() == note
                check = was.get("makeCheck") if same else None
            if check:
                row["makeCheck"] = check
        out.append(row)
    # 화면 순서대로.
    return sorted(out, key=lambda x: ITEM_KEYS.index(x["key"]))


def _preferred(db: Session, ids) -> list[dict]:
    """지정 희망 매장 — 매장 표에서 찾아 의뢰 당시 이름 · 지역 · 등급 · 금액을 적어 둔다. 없는 매장은 뺀다."""
    if not ids:
        return []
    if not isinstance(ids, list) or len(ids) > MAX_PREFERRED:
        raise _bad(f"지정 희망 매장은 {MAX_PREFERRED}곳까지 고를 수 있어요.")
    uids: list[uuid.UUID] = []
    for i in ids:
        try:
            u = uuid.UUID(str(i))
        except ValueError:
            continue
        if u not in uids:
            uids.append(u)
    stores = {s.id: s for s in db.query(PartnersStore).filter(PartnersStore.id.in_(uids)).all()} if uids else {}
    return [_store_ref(stores[u]) for u in uids if u in stores]


def clean_scope(raw) -> dict[str, str]:
    from src.services.partners_service import clean_scope as _clean  # partners_service 가 이 모듈을 가져다 쓴다

    return _clean(raw)


def _store_ref(s: PartnersStore) -> dict:
    """광고주에게 보이는 매장 한 줄 — 이름 · 지역 · 등급 · 금액(지정 희망 매장 · 신청 매장이 같이 쓴다)."""
    from src.services.partners_service import grade_day_fee  # partners_service 가 이 모듈을 가져다 쓴다

    return {
        "id": str(s.id),
        "code": s.store_code,
        "name": s.name,
        "area": " ".join(x for x in (s.city, s.district) if x) or (s.address or ""),
        "grade": s.collab_grade,
        "fee": s.collab_fee,
        # 등급 하루 금액(원) — 매장 유형의 등급 금액(135), 의뢰 당시 값.
        "dayFee": grade_day_fee(s),
        # 휴무일(요일 · 공휴일 키) — 화면이 콜라보 기간 중 쉬는 날을 세어 금액에서 뺀다.
        "closed": list((s.hours or {}).get("closed") or []),
    }


def _int(value, label: str, *, lo: int = 0, hi: int = 10**10) -> int:
    try:
        n = int(value)
    except (TypeError, ValueError):
        raise _bad(f"{label} 값이 올바르지 않아요.") from None
    if n < lo or n > hi:
        raise _bad(f"{label} 값이 올바르지 않아요.")
    return n


def _estimate(raw) -> dict | None:
    """화면이 보여 준 예상 비용(참고용) — 숫자만 받는다."""
    if not isinstance(raw, dict):
        return None
    keys = ("total", "preferred", "rest", "avg", "negotiable")
    return {k: _int(raw.get(k, 0), "예상 비용") for k in keys}


# 광고주가 비워 보낸 칸(schedule.leftToAdmix) — 캠페인명 · 진행 기간 · 담당자 · 기본안 · 준비 상태 · 매장 수 · 최소 매장 수.
LEFT_TO_ADMIX_KEYS = ("title", "period", "contact", "items", "prep", "stores", "minStores")

SCHEDULE_DATE_KEYS = (
    "requestDate", "reviewEnd", "noticeDate", "recruitEnd", "confirmDue",
    "installStart", "startDate", "endDate", "removalDate", "midReport",
)


def _schedule(raw) -> dict | None:
    """화면이 보여 준 예상 일정(참고용) — 날짜와 일수만 받는다."""
    if not isinstance(raw, dict):
        return None
    out: dict = {}
    for k in SCHEDULE_DATE_KEYS:
        if raw.get(k):
            out[k] = _date(raw[k], "예상 일정").isoformat()
    for k in ("installDays", "prepBusinessDays"):
        if raw.get(k) is not None:
            out[k] = _int(raw[k], "예상 일정", hi=1000)
    # 중간 보고가 여러 번(2026-11-27)이면 날짜 목록도 — midReport 는 첫 날(예전 화면이 읽는다).
    if isinstance(raw.get("midReports"), list):
        out["midReports"] = [_date(v, "예상 일정").isoformat() for v in raw["midReports"][:MID_REPORT_MAX] if v]
    if "makeItems" in raw:
        out["makeItems"] = bool(raw["makeItems"])
    # 준비 기간이 빠듯한데도 권한 날짜(recommendedStart)보다 일찍 진행하는 데 동의(11-12 사용자) — 광고주 확인 창에서
    # 체크해야 보낼 수 있다. 동의한 기록으로 남겨 어드민 의뢰서에 보인다.
    if raw.get("earlyStartAgreed"):
        out["earlyStartAgreed"] = True
        if raw.get("recommendedStart"):
            out["recommendedStart"] = _date(raw["recommendedStart"], "예상 일정").isoformat()
    # 광고주가 비워 보낸 칸 — 화면이 추천 값으로 채워 보내고, admix가 기획안에서 정한다(어드민 의뢰서에 보인다).
    if isinstance(raw.get("leftToAdmix"), list):
        out["leftToAdmix"] = [k for k in LEFT_TO_ADMIX_KEYS if k in raw["leftToAdmix"]]
    return out


def _apply(db: Session, user: User | None, req: AdvertiserCollabRequest, data: dict, *, admin: bool = False) -> None:
    """의뢰서 칸 검사 · 저장. admin — admix가 대신 쓰는 의뢰서(103): 담당자는 비워도 된다(2026-11-27 사용자:
    "다 필수 입력 말고, 선택 입력으로" — 광고주 · 브랜드는 같은 날 "다시 필수 입력으로"). 적은 전화번호는 형식만 본다."""
    # 회원 아닌 광고주(103, user 없음) — admin_create 가 적은 브랜드 이름 그대로.
    if user is not None:
        brand = _brand(db, user, data.get("brand_id"))
        req.brand_id = brand.id
        req.brand_name = brand.name
        req.brand_image_url = brand.image_url
    req.title = _text(data.get("title"), max_len=30, label="캠페인명", required=True)
    req.summary = _text(data.get("summary"), max_len=100, label="한 줄 소개")

    start = _date(data.get("start_date"), "시작일")
    end = _date(data.get("end_date"), "종료일")
    if start <= _today_kst():
        raise _bad("시작일은 내일부터 고를 수 있어요.")
    if (end - start).days + 1 < MIN_PERIOD_DAYS:
        raise _bad(f"진행 기간은 최소 {MIN_PERIOD_DAYS}일이에요.")
    req.start_date, req.end_date = start, end

    # 담당자는 비워 보내도 된다 — admix가 계정 정보로 연락한다. 적은 전화번호는 형식만 본다.
    contact = _contact(data.get("contact"), required=False)
    req.contact_name, req.contact_phone, req.contact_role = contact["name"], contact["phone"], contact["role"]

    req.items = _items(data.get("items"), checks=admin, base=None if admin else (req.items or []), draft=True)
    req.extra_plan = _text(data.get("extra_plan"), max_len=1000, label="추가 기획")

    course = data.get("course")
    if course not in COURSES:
        raise _bad("모집 코스를 골라 주세요.")
    req.course = course
    req.min_stores = _int(data.get("min_stores"), "최소 매장 수", lo=1, hi=MAX_TARGET_STORES)
    req.target_stores = _int(data.get("target_stores"), "목표 매장 수", lo=1, hi=MAX_TARGET_STORES)
    if req.target_stores < req.min_stores:
        raise _bad("목표 매장 수는 최소 매장 수보다 적을 수 없어요.")

    req.preferred = _preferred(db, data.get("preferred_store_ids"))
    req.memo = _text(data.get("memo"), max_len=1000, label="admix에 남길 말")
    req.estimate = _estimate(data.get("estimate"))
    req.schedule = _schedule(data.get("schedule"))


def _contact(raw, *, required: bool) -> dict:
    """콜라보 담당자 {name, phone, role} — 의뢰서 · 기획안 차수가 같이 쓴다. required 가 아니면 비워도 되고, 적은 전화번호는 형식만 본다."""
    raw = raw if isinstance(raw, dict) else {}
    name = _text(raw.get("name") if isinstance(raw.get("name"), str) else None, max_len=10, label="담당자 이름", required=required)
    phone = "".join(ch for ch in str(raw.get("phone") or "") if ch.isdigit())
    if (phone or required) and not 9 <= len(phone) <= 11:
        raise _bad("전화번호를 9~11자리 숫자로 적어 주세요.")
    role = _text(
        raw.get("role") if isinstance(raw.get("role"), str) else None, max_len=20, label="직책 또는 소속팀", required=required
    )
    return {"name": name or "", "phone": phone, "role": role or ""}


def _next_code(db: Session) -> str:
    prefix = f"CR-{_today_kst():%y%m%d}-"
    last = (
        db.query(AdvertiserCollabRequest.code)
        .filter(AdvertiserCollabRequest.code.like(f"{prefix}%"))
        .order_by(AdvertiserCollabRequest.code.desc())
        .first()
    )
    n = int(last[0].removeprefix(prefix)) + 1 if last else 1
    return f"{prefix}{n:02d}"


# ── 광고주 ───────────────────────────────────────────────────────────────


def brand_image(req: AdvertiserCollabRequest) -> str | None:
    """브랜드 사진 — 지금 브랜드 사진(2026-11-30 사용자: "브랜드 사진 새로 업로드했는데 여기엔 업데이트가 안 되네").
    브랜드를 지웠거나 회원 아닌 광고주 의뢰(103)면 보낸 때 사진."""
    return req.brand.image_url if req.brand is not None else req.brand_image_url


def serialize_mine(req: AdvertiserCollabRequest) -> dict:
    return {
        "id": str(req.id),
        "code": req.code,
        "status": req.status,
        "createdAt": _iso(req.created_at),
        "updatedAt": _iso(req.updated_at),
        "cancelledAt": _iso(req.cancelled_at),
        "planFileName": req.plan_file_name,
        # admix가 대신 써서 올린 의뢰서(103) — 광고주가 직접 보낸 것과 같게 이어진다.
        "writtenBy": "admix" if req.created_by_admin_id else "advertiser",
    }


def _collab_period(collab) -> dict:
    from src.services import collab_service

    return {
        "installDate": collab.install_date.isoformat(),
        "startDate": collab.start_date.isoformat(),
        "endDate": collab.end_date.isoformat(),
        "removalDate": collab.removal_date.isoformat(),
        "checks": list(collab.checks or collab_service.make_checks(collab.start_date, collab.end_date)),
    }


def _attach_closed(req: AdvertiserCollabRequest, out: dict) -> dict:
    """지정 희망 매장 줄(의뢰서 · 차수마다)에 지금 매장 휴무일을 붙인다 — 저장한 의뢰 당시 값에는 없다.
    화면이 콜라보 기간 중 쉬는 날을 세어 매장 금액에서 뺀다."""
    # 저장된 JSON 을 건드리지 않게 줄을 복사해 바꿔 끼운다.
    holders = [out, out.get("original") or {}]
    holders += [r["content"] for r in out.get("rounds") or [] if isinstance(r.get("content"), dict)]
    rows: list[dict] = []
    for h in holders:
        if isinstance(h.get("preferred"), list):
            h["preferred"] = [dict(p) for p in h["preferred"] if isinstance(p, dict)]
            rows += h["preferred"]
    db = object_session(req)
    if not rows or db is None:
        return out
    uids = set()
    for p in rows:
        try:
            uids.add(uuid.UUID(str(p.get("id"))))
        except ValueError:
            pass
    stores = {str(s.id): s for s in db.query(PartnersStore).filter(PartnersStore.id.in_(uids)).all()} if uids else {}
    for p in rows:
        st = stores.get(str(p.get("id")))
        p["closed"] = list((st.hours or {}).get("closed") or []) if st is not None else []
    return out


def serialize_mine_full(req: AdvertiserCollabRequest) -> dict:
    """내가 보낸 의뢰 한 건 전부 — 내 콜라보 · 상세 · 고쳐 다시 보내기가 이걸로 그린다(11-12, 다른 탭 · 다시 로그인해도 보이게)."""
    out = _serialize_mine_full(req)
    return _attach_closed(req, out)


def _serialize_mine_full(req: AdvertiserCollabRequest) -> dict:
    from src.services import collab_service

    return {
        **serialize_mine(req),
        "brandId": str(req.brand_id) if req.brand_id else None,
        "brandName": req.brand_name,
        "brandImageUrl": brand_image(req),
        "title": req.title,
        "summary": req.summary,
        "startDate": _iso(req.start_date),
        "endDate": _iso(req.end_date),
        "contact": {"name": req.contact_name, "phone": req.contact_phone, "role": req.contact_role},
        "items": req.items or [],
        "extraPlan": req.extra_plan,
        "planFile": (
            {"name": req.plan_file_name, "size": req.plan_file_size} if req.plan_file_url else None
        ),
        "course": req.course,
        "minStores": req.min_stores,
        "targetStores": req.target_stores,
        "preferred": req.preferred or [],
        "memo": req.memo,
        "estimate": req.estimate,
        **_plan_block(req),
        "entries": _entries(req),
        "changes": _changes(req),
        # 이은 매장 모집 콜라보의 최소 · 목표 매장 수(109, 12-01 사용자 — 어드민이 콜라보에서 고치면 광고주 화면도 따라가게).
        # 모집 전(콜라보 없음)이면 null — 화면은 기획안 · 의뢰서 값을 쓴다.
        # 모집 기간 · 매장 확정 기한 · 모집 마감 시각(111) — 어드민이 기간을 늘리거나 마감 · 다시 열면 광고주 화면도 따라간다.
        "collab": (
            {
                "minStores": req.collab.min_stores,
                "targetStores": req.collab.target_stores,
                "recruitStart": req.collab.recruit_start.isoformat(),
                "recruitEnd": req.collab.recruit_end.isoformat(),
                # 확정을 마감했으면(121) 마감한 때까지.
                "confirmDue": _iso(collab_service.confirm_due_of(req.collab)),
                "recruitClosedAt": _iso(req.collab.recruit_closed_at),
                # 확정을 마감한 때(121) — 화면은 이때 기한 대신 마감 시각을 보인다.
                "confirmClosedAt": _iso(req.collab.confirm_closed_at),
                # 진행 확정한 때 — 그날부터 매장 고르기 · 확정이 끝난다(모집 마감만으론 확정 기한까지 고른다).
                "proceededAt": _iso(req.collab.brand_contract.created_at) if req.collab.brand_contract else None,
                # 진행 일정 — 어드민이 콜라보에서 날짜를 고치면 광고주 일정 · 목록도 이 값을 따른다(매장 화면과 같은 값).
                **_collab_period(req.collab),
                # 결과 보고서 글(134) — admix가 쓴 칸만. 쓴 관리자 이름은 보내지 않는다.
                "reportNote": _report_note(req.collab.report_note),
            }
            if req.collab is not None
            else None
        ),
    }


def _report_note(note: dict | None) -> dict | None:
    if not note:
        return None
    return {k: note.get(k) for k in ("summary", "result", "feedback", "next", "updatedAt")}


# 광고주에게 보내는 참여 — 신청 · 확정 요청 · 확정 · 빠짐(declined) · 취소. "미참여"(passed)로 답한 매장은 신청한 적이 없을 수도 있어 뺀다.
ENTRY_STATUSES = ("applied", "requested", "confirmed", "declined", "cancelled")


def _entries(req: AdvertiserCollabRequest) -> list[dict]:
    """이 의뢰로 연 매장 모집에 들어온 신청(2026-11-30 사용자: "제휴사 하나 콜라보 신청했는데 왜 광고주한테 신청이 안 들어와?").
    신청 순 — 광고주 상세 "신청 매장" 표가 이걸로 그린다. picked 는 광고주가 고른 매장(104)."""
    collab = req.collab
    if collab is None:
        return []
    parts = sorted(
        (p for p in collab.participants if p.status in ENTRY_STATUSES and p.store is not None),
        key=lambda p: (p.applied_at, str(p.id)),
    )
    return [
        {
            "storeId": str(p.store_id),
            "status": p.status,
            "picked": p.picked_at is not None,
            "appliedAt": _iso(p.applied_at),
            "pickedAt": _iso(p.picked_at),
            "requestedAt": _iso(p.requested_at),
            "confirmedAt": _iso(p.confirmed_at),
            "confirmNo": p.confirm_no,
            "closedAt": _iso(p.closed_at),
            # 매장이 확정 요청을 거절했나 · 적은 사유(105, 2026-11-30 사용자 "광고주 화면에도 거절 사유 보여줘").
            # 광고주 제외 · 어드민 미참여도 declined 라 declined_by 로 가른다.
            "declinedByStore": p.status == "declined" and p.declined_by == "store",
            "declineReason": p.decline_reason if p.status == "declined" else None,
            # 신청 매장끼리 견줘 보게 가능 범위 · 규모(좌석 수)도. 표 매장 이름 아래 줄은 도로명 주소(상세 주소 포함).
            "store": {
                **_store_ref(p.store),
                "image": (p.store.image_urls or [None])[0],
                "scope": clean_scope(p.store.scope),
                "seats": p.store.seats,
                "address": " ".join(x for x in (p.store.address, p.store.address_detail) if x) or None,
            },
            # 철수 방문 일시 — 광고주 진행 흐름 "완료" 날짜(확정 매장 중 가장 늦은 철수, 없으면 콜라보 철수일).
            "removalVisitAt": _iso(p.removal_visit_at) if p.status == "confirmed" else None,
            # 설치 · 점검 사진(118) — admix가 올렸거나 검토해 올린 것만, 확정 매장만. at = 올린 때(새 사진 N).
            "photos": [
                {"id": str(ph.id), "step": ph.step, "url": ph.image_url, "at": _iso(ph.published_at)}
                for ph in sorted((x for x in p.photos if x.published_at is not None), key=lambda x: x.published_at)
            ]
            if p.status == "confirmed"
            else [],
        }
        for p in parts
    ]


def _changes(req: AdvertiserCollabRequest) -> list[dict]:
    """매장 변동(117) — 진행 확정 뒤 빠진 확정 매장 · 사유 · 대체 매장 제안과 진행. 광고주 상세 "매장 변동" 탭.
    state: none 찾는 중 · proposed 답 기다림 · rejected 거절 · requested 확정 기다림 · failed 확정 안 됨 · replaced 대체 완료."""
    from src.services import collab_service

    collab = req.collab
    if collab is None:
        return []

    def ref(s) -> dict | None:
        if s is None:
            return None
        return {**_store_ref(s), "image": (s.image_urls or [None])[0]}

    out = []
    for ch in collab.store_changes:
        store = ref(ch.participant.store if ch.participant else None)
        if store is None:
            continue
        rep = ch.replacement
        out.append(
            {
                "id": str(ch.id),
                "at": _iso(ch.created_at),
                "reason": ch.reason,
                "state": collab_service.change_state(ch),
                "store": store,
                "proposed": ref(ch.proposed_store),
                "proposedAt": _iso(ch.proposed_at),
                "answeredAt": _iso(ch.answered_at),
                "replacementDue": _iso(collab_service.confirm_due_of(collab, rep)) if rep is not None else None,
            }
        )
    return out


def answer_change(db: Session, user: User, request_id: str, change_id: str, accept: bool) -> dict:
    """광고주가 대체 매장 제안에 답한다(117) — 수락하면 그 매장에 확정 요청이 간다. 바뀐 의뢰 한 건을 돌려준다."""
    from src.services import collab_service

    ensure_verified_advertiser(user)
    req = _mine_or_404(db, user, request_id)
    _not_cancelled(req)
    if req.collab is None:
        raise HTTPException(status_code=404, detail="매장 변동을 찾을 수 없어요.")
    requested = collab_service.answer_store_change(db, req.collab, change_id, accept)
    db.commit()
    if requested is not None:
        from src.services.collab_confirm_mail import notify_requested

        notify_requested(db, [requested])
    db.refresh(req)
    return serialize_mine_full(req)


def undo_change_answer(db: Session, user: User, request_id: str, change_id: str) -> dict:
    """광고주가 대체 매장 제안에 한 답(거절 · 수락)을 되돌린다(117) — 다시 답 기다림. 바뀐 의뢰 한 건을 돌려준다."""
    from src.services import collab_service

    ensure_verified_advertiser(user)
    req = _mine_or_404(db, user, request_id)
    _not_cancelled(req)
    if req.collab is None:
        raise HTTPException(status_code=404, detail="매장 변동을 찾을 수 없어요.")
    collab_service.undo_store_change_answer(db, req.collab, change_id)
    db.commit()
    db.refresh(req)
    return serialize_mine_full(req)


def list_mine(db: Session, user: User) -> list[dict]:
    """내가 보낸 의뢰 — 최근 보낸 순."""
    ensure_advertiser(user)
    rows = (
        db.query(AdvertiserCollabRequest)
        .filter(AdvertiserCollabRequest.user_id == user.id)
        .order_by(AdvertiserCollabRequest.created_at.desc())
        .all()
    )
    return [serialize_mine_full(r) for r in rows]


def create(db: Session, user: User, data: dict) -> dict:
    ensure_verified_advertiser(user)
    req = AdvertiserCollabRequest(user_id=user.id, status="submitted")
    _apply(db, user, req, data)
    req.code = _next_code(db)
    db.add(req)
    db.commit()
    db.refresh(req)
    slack_notify.collab_request_sent(req)
    return serialize_mine_full(req)


def _mine_or_404(db: Session, user: User, request_id: str) -> AdvertiserCollabRequest:
    try:
        req = db.get(AdvertiserCollabRequest, uuid.UUID(request_id))
    except ValueError:
        req = None
    if req is None or req.user_id != user.id:
        raise HTTPException(status_code=404, detail="의뢰를 찾을 수 없어요.")
    return req


def _not_cancelled(req: AdvertiserCollabRequest) -> None:
    if req.status == "cancelled":
        raise HTTPException(status_code=409, detail="취소한 의뢰는 고칠 수 없어요. 새로 의뢰해 주세요.")


def cancel(db: Session, user: User, request_id: str) -> dict:
    """의뢰 취소(084) — 지우지 않고 cancelled 로 남긴다(2026-11-12 사용자: "취소해도 내역엔 남게, 어드민에도").
    updated_at 은 "고쳐 다시 보낸 때"라 그대로 둔다(onupdate 막기). 이미 취소했으면 그대로 돌려준다."""
    ensure_advertiser(user)
    req = _mine_or_404(db, user, request_id)
    if req.status == "confirmed":
        # 확정한 기획안(085)은 콜라보 준비가 시작돼 여기서 거둘 수 없다.
        raise HTTPException(status_code=409, detail="확정한 기획안은 여기서 취소할 수 없어요. admix에 문의해 주세요.")
    if req.status != "cancelled":
        M = AdvertiserCollabRequest
        db.query(M).filter(M.id == req.id).update(
            {
                M.status: "cancelled",
                M.cancelled_at: datetime.now(timezone.utc),
                M.cancelled_by: "advertiser",
                M.updated_at: M.updated_at,
            },
            synchronize_session=False,
        )
        db.commit()
        db.refresh(req)
    return serialize_mine_full(req)


def update(db: Session, user: User, request_id: str, data: dict) -> dict:
    """고친 의뢰 다시 보내기 — 같은 줄을 통째로 바꾸고 다시 '새 의뢰'로(어드민 숫자에 다시 센다).
    keep_plan_file 이 거짓이면 올려 둔 첨부를 지운다(새 파일은 save_plan_file 로 따로)."""
    ensure_advertiser(user)
    req = _mine_or_404(db, user, request_id)
    _not_cancelled(req)
    if req.rounds or req.status != "submitted":
        # admix 기획안이 한 번이라도 오갔으면 의뢰서를 통째로 바꾸지 않고 기획안에서 항목별로 고친다(085).
        raise HTTPException(status_code=409, detail="admix 기획안이 오간 의뢰는 기획안에서 항목별로 고쳐 주세요.")
    _apply(db, user, req, data)
    if not data.get("keep_plan_file", True):
        _remove_plan_file(req)
    req.status = "submitted"
    req.admin_viewed_at = None
    db.commit()
    db.refresh(req)
    slack_notify.collab_request_resent(req)
    return serialize_mine_full(req)


def _plan_path(url: str | None) -> Path | None:
    if not url:
        return None
    return Path(get_settings().upload_dir) / url.removeprefix("/uploads/")


def _remove_plan_file(req: AdvertiserCollabRequest) -> None:
    path = _plan_path(req.plan_file_url)
    if path is not None:
        path.unlink(missing_ok=True)
    req.plan_file_url = None
    req.plan_file_name = None
    req.plan_file_size = None


def save_plan_file(db: Session, user: User, request_id: str, file: UploadFile) -> dict:
    """추가 기획 첨부 — 기획서 1개, 20MB. 이미 있으면 바꾼다."""
    ensure_advertiser(user)
    req = _mine_or_404(db, user, request_id)
    _not_cancelled(req)
    ext, content = _read_upload(file)
    _remove_plan_file(req)
    rel = f"collab-request/{user.id}/{uuid.uuid4().hex}{ext}"
    dest = Path(get_settings().upload_dir) / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(content)
    req.plan_file_url = f"/uploads/{rel}"
    req.plan_file_name = (file.filename or dest.name)[:255]
    req.plan_file_size = len(content)
    db.commit()
    db.refresh(req)
    return serialize_mine_full(req)


def admin_save_plan_file(db: Session, request_id: str, file: UploadFile) -> dict:
    """admix가 대신 쓴 의뢰서(103)의 추가 기획 첨부 — 광고주 의뢰서 첨부(save_plan_file)와 같은 규칙(1개, 20MB, 있으면 바꿈).
    광고주가 직접 보낸 의뢰서의 첨부는 건드리지 않는다(admix 파일은 기획안 차수에 붙인다)."""
    req = _admin_or_404(db, request_id)
    if req.created_by_admin_id is None:
        raise HTTPException(status_code=409, detail="광고주가 보낸 의뢰서의 첨부는 바꿀 수 없어요.")
    _not_cancelled(req)
    ext, content = _read_upload(file)
    _remove_plan_file(req)
    rel = f"collab-request/{req.user_id or 'admix'}/{uuid.uuid4().hex}{ext}"
    dest = Path(get_settings().upload_dir) / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(content)
    M = AdvertiserCollabRequest
    db.query(M).filter(M.id == req.id).update(
        {
            M.plan_file_url: f"/uploads/{rel}",
            M.plan_file_name: (file.filename or dest.name)[:255],
            M.plan_file_size: len(content),
            M.updated_at: M.updated_at,
        },
        synchronize_session=False,
    )
    db.commit()
    return admin_get(db, request_id)


def _read_upload(file: UploadFile) -> tuple[str, bytes]:
    """첨부 검사 — 의뢰서 첨부와 같은 확장자 · 20MB."""
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in PLAN_FILE_EXTS:
        raise _bad("PDF · PPT · 문서 · 이미지 파일만 올릴 수 있어요.")
    content = file.file.read(PLAN_FILE_MAX + 1)
    if len(content) > PLAN_FILE_MAX:
        raise _bad("20MB 이하 파일만 올릴 수 있어요.")
    return ext, content


def _round_file_path(req: AdvertiserCollabRequest, file_id: str) -> Path | None:
    if not isinstance(file_id, str) or not ROUND_FILE_ID.match(file_id):
        return None
    return Path(get_settings().upload_dir) / ROUND_FILE_DIR / str(req.id) / file_id


def _request_file_entry(req: AdvertiserCollabRequest) -> dict | None:
    if not req.plan_file_url:
        return None
    return {
        "id": REQUEST_FILE_ID,
        "name": req.plan_file_name or "첨부 파일",
        "size": req.plan_file_size,
        "by": "advertiser",
    }


# ── 어드민 ───────────────────────────────────────────────────────────────


def _advertiser(u: User | None) -> dict | None:
    if u is None:
        return None
    return {
        "id": str(u.id),
        "loginId": u.login_id,
        "name": u.name,
        "email": u.email,
        "phone": u.phone,
        "companyName": u.company_name,
        "contactName": u.contact_name,
        "position": u.position,
        "department": u.department,
    }


def _admin_row(req: AdvertiserCollabRequest, user: User | None) -> dict:
    # 캠페인 · 기간 · 매장 · 비용은 마지막 기획안 차수(085) 값으로 — 차수가 없으면 처음 의뢰서 그대로.
    c = _latest_content(req)
    estimate = c.get("estimate") or {}
    return {
        "id": str(req.id),
        "code": req.code,
        "status": req.status,
        # 취소한 의뢰는 처리할 일이 없어 "새 의뢰"로 세지 않는다.
        "isNew": req.admin_viewed_at is None and req.status != "cancelled",
        "cancelledAt": _iso(req.cancelled_at),
        # 누가 취소했나(103) — advertiser · admix. 취소 안 했으면 None.
        "cancelledBy": (req.cancelled_by or "advertiser") if req.status == "cancelled" else None,
        # 누가 확정했나(103) — advertiser · admix. 확정 안 했으면 None.
        "confirmedBy": _confirmed_by(req),
        "brandName": req.brand_name,
        "brandImageUrl": brand_image(req),
        "title": c.get("title"),
        "startDate": c.get("startDate"),
        "endDate": c.get("endDate"),
        "course": c.get("course"),
        "minStores": c.get("minStores"),
        "targetStores": c.get("targetStores"),
        "itemKeys": [x.get("key") for x in (c.get("items") or [])],
        "preferredCount": len(c.get("preferred") or []),
        "estimateTotal": estimate.get("total"),
        "estimateNegotiable": estimate.get("negotiable", 0),
        # 담당자도 기획안에서 고칠 수 있다(2026-11-27) — 마지막 차수 담당자.
        "contactName": (c.get("contact") or {}).get("name") or req.contact_name,
        "advertiser": _advertiser(user),
        # 1차 의뢰서를 누가 썼는지(103) — admix가 광고주 대신 써서 올렸으면 "admix".
        "writtenBy": "admix" if req.created_by_admin_id else "advertiser",
        # 가입하지 않은 광고주(103) — 회원이 없는 의뢰(어드민이 직접 적음, 회사 이름은 비울 수 있다). 회원 의뢰면 false · null.
        "guest": req.user_id is None,
        "guestCompany": req.advertiser_company if req.user_id is None else None,
        "createdAt": _iso(req.created_at),
        "updatedAt": _iso(req.updated_at),
        # 기획안 차수(085) — 몇 차까지 오갔는지 · 마지막에 누가 보냈는지 · 확정한 때.
        "roundCount": len(req.rounds or []),
        "lastRoundAuthor": req.rounds[-1].author if req.rounds else None,
        "confirmedAt": _iso(req.confirmed_at),
        # 확정 뒤 어드민이 연 매장 모집 콜라보(101) — 없으면 아직 모집 전.
        "collabId": str(req.collab_id) if req.collab_id else None,
        # 이은 콜라보를 취소했나(12-01 사용자 "데이터 취소됐는데 아직도 상태가 확정") — 광고주 취소(110) · 어드민 공개 상태 취소.
        # 의뢰 상태(confirmed)는 그대로 두고 어드민 목록 · 상세 칩만 "취소"로.
        "collabCancelled": req.collab is not None and req.collab.status == "cancelled",
    }


def admin_list(
    db: Session, *, keyword: str | None = None, status: str | None = None, page: int = 1, page_size: int = 20
) -> tuple[int, list[dict]]:
    from src.models.collab import Collab

    q = db.query(AdvertiserCollabRequest, User).outerjoin(User, User.id == AdvertiserCollabRequest.user_id)
    M = AdvertiserCollabRequest
    # 이은 콜라보를 취소한 의뢰 — 상태는 확정이어도 "취소" 칸에 센다(12-01).
    collab_cancelled = M.collab.has(Collab.status == "cancelled")
    if status == "active":
        # 의뢰 목록 기본 — 아직 의뢰 단계인 것만(확정은 매장 모집으로 넘어가고, 취소는 끝난 것).
        q = q.filter(M.status.in_(("submitted", "proposed", "revised")))
    elif status == "new":
        q = q.filter(M.admin_viewed_at.is_(None), M.status != "cancelled")
    elif status == "viewed":
        q = q.filter(M.admin_viewed_at.isnot(None), M.status != "cancelled")
    elif status == "cancelled":
        q = q.filter(or_(M.status == "cancelled", collab_cancelled))
    elif status == "confirmed":
        q = q.filter(M.status == "confirmed", ~collab_cancelled)
    elif status in PLAN_STATUSES:
        q = q.filter(M.status == status)
    kw = (keyword or "").strip()
    if kw:
        like = f"%{kw}%"
        q = q.filter(
            or_(
                AdvertiserCollabRequest.code.ilike(like),
                AdvertiserCollabRequest.title.ilike(like),
                AdvertiserCollabRequest.brand_name.ilike(like),
                AdvertiserCollabRequest.advertiser_company.ilike(like),
                AdvertiserCollabRequest.contact_name.ilike(like),
                AdvertiserCollabRequest.contact_phone.ilike(f"%{''.join(c for c in kw if c.isdigit()) or kw}%"),
                User.company_name.ilike(like),
                User.name.ilike(like),
                User.login_id.ilike(like),
                cast(AdvertiserCollabRequest.preferred, String).ilike(like),
            )
        )
    total = q.count()
    rows = (
        q.order_by(AdvertiserCollabRequest.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return total, [_admin_row(r, u) for r, u in rows]


def admin_create(db: Session, admin: Admin, data: dict) -> dict:
    """admix가 광고주 대신 의뢰서를 써서 올린다(103, 2026-11-27 사용자: "관리자가 직접 의뢰서 작성해서 올릴 수 있게" —
    광고주가 전화로 부탁할 때). 접수(submitted)로 시작해 기획안을 이어 보낸다. 칸 규칙은 광고주가 보낼 때와 같고(_apply),
    광고주가 쓰는 "admix에 남길 말"은 비운다. 쓴 관리자만 남기고, 어드민이 쓴 것이라 "새 의뢰"로 세지 않는다.

    - 가입한 광고주(user_id): 그 회원 · 브랜드의 의뢰로 쌓여 광고주 화면에도 보인다. 사업자 인증을 마친 광고주만
      (광고주 직접 의뢰와 같은 조건).
    - 가입하지 않은 광고주(user_id 없음, 같은 날 사용자: "가입한 사람 아니어도 수기로"): 광고주(회사) 이름 · 브랜드 이름을
      글로 적는다. 광고주 화면이 없어 확정도 어드민이 대신 한다(admin_confirm).
    - 담당자는 비워도 된다(같은 날 사용자: "다 필수 입력 말고, 선택 입력으로"). 광고주 · 브랜드는 꼭 적는다(같은 날
      "다시 필수 입력으로") — 회원이면 그 회원 브랜드, 가입하지 않은 광고주면 회사 · 브랜드 이름.
    """
    from src.services.partners_service import is_verified_advertiser  # partners_service 가 이 모듈을 가져다 쓴다

    user: User | None = None
    company: str | None = None
    if data.get("user_id"):
        try:
            user = db.get(User, uuid.UUID(str(data.get("user_id"))))
        except (TypeError, ValueError):
            user = None
        if user is None or user.member_category != "advertiser" or user.status == "withdrawn":
            raise _bad("광고주 회원을 다시 골라 주세요.")
        if not is_verified_advertiser(user):
            raise _bad("사업자등록증 승인을 받은 광고주만 고를 수 있어요.")
    else:
        company = _text(data.get("guest_company"), max_len=100, label="광고주", required=True)
    req = AdvertiserCollabRequest(
        user_id=user.id if user else None,
        advertiser_company=company,
        status="submitted",
        created_by_admin_id=admin.id,
        admin_viewed_at=datetime.now(timezone.utc),
    )
    if user is None:
        req.brand_id = None
        req.brand_name = _text(data.get("guest_brand"), max_len=100, label="브랜드", required=True)
        req.brand_image_url = None
    _apply(db, user, req, {**data, "memo": None}, admin=True)
    req.code = _next_code(db)
    db.add(req)
    db.commit()
    db.refresh(req)
    return admin_get(db, str(req.id))


def _admin_or_404(db: Session, request_id: str) -> AdvertiserCollabRequest:
    try:
        req = db.get(AdvertiserCollabRequest, uuid.UUID(request_id))
    except ValueError:
        req = None
    if req is None:
        raise HTTPException(status_code=404, detail="의뢰를 찾을 수 없어요.")
    return req


def admin_get(db: Session, request_id: str) -> dict:
    """의뢰서 한 장 — 처음 열면 '봄'으로 적어 사이드 메뉴 숫자에서 빠진다."""
    req = _admin_or_404(db, request_id)
    user = db.get(User, req.user_id) if req.user_id else None
    brand = db.get(AdvertiserBrand, req.brand_id) if req.brand_id else None
    out = _admin_row(req, user)
    if req.admin_viewed_at is None:
        # updated_at 은 광고주가 보낸(고쳐 다시 보낸) 때라, 어드민이 열었다고 바뀌지 않게 그대로 둔다(onupdate 막기).
        M = AdvertiserCollabRequest
        db.query(M).filter(M.id == req.id).update(
            {M.admin_viewed_at: datetime.now(timezone.utc), M.updated_at: M.updated_at},
            synchronize_session=False,
        )
        db.commit()
        db.refresh(req)
    # 상세는 서류(처음 의뢰서)가 기준 — 목록 줄의 마지막 차수 값을 처음 의뢰서 값으로 되돌린다. 차수는 아래 rounds 에.
    out.update(_original_content(req))
    out.update(
        contact={"name": req.contact_name, "phone": req.contact_phone, "role": req.contact_role},
        planFile=(
            {"name": req.plan_file_name, "size": req.plan_file_size} if req.plan_file_url else None
        ),
        memo=req.memo,
        brand=serialize_brand(brand) if brand else None,
        viewedAt=_iso(req.admin_viewed_at),
        **_plan_block(req),
    )
    return out


def plan_file(db: Session, request_id: str) -> tuple[Path, str]:
    req = _admin_or_404(db, request_id)
    path = _plan_path(req.plan_file_url)
    if path is None:
        raise HTTPException(status_code=404, detail="첨부 파일이 없어요.")
    if not path.is_file():
        raise HTTPException(status_code=404, detail="파일을 찾을 수 없어요.")
    return path, (req.plan_file_name or path.name)


def submitted_count(db: Session) -> int:
    """admix가 처리할 의뢰 수 — 사이드 메뉴 "콜라보 의뢰" 옆 숫자(2026-11-12 사용자: 몇 건 들어왔는지).
    기획안 차수(085) 뒤로는 admix 차례인 의뢰만 센다: 접수(submitted) · 광고주가 고쳐 보냄(revised)."""
    return (
        db.query(func.count(AdvertiserCollabRequest.id))
        .filter(AdvertiserCollabRequest.status.in_(ADMIX_TURN_STATUSES))
        .scalar()
        or 0
    )


def new_count(db: Session) -> int:
    """어드민이 아직 열어 보지 않은 의뢰 수 — 바뀌면 사이드 메뉴가 의뢰 목록을 다시 불러온다."""
    return (
        db.query(func.count(AdvertiserCollabRequest.id))
        .filter(
            AdvertiserCollabRequest.admin_viewed_at.is_(None),
            AdvertiserCollabRequest.status != "cancelled",
        )
        .scalar()
        or 0
    )


# ── 기획안 차수(085) ─────────────────────────────────────────────────────

Round = AdvertiserCollabRequestRound

# 항목 키 — 비교 · 수정 이유의 단위. 기본안은 6가지가 각각 한 항목.
# 중간 보고(midReport, 2026-11-18 사용자) — 진행 기간 안의 하루. 비우면 화면이 기간의 50% 날로 잡는다. 처음엔 어드민만 골랐고 12-01부터 광고주도 고친다.
# 2026-11-27 사용자 "중간 보고를 추가할 수도 있게" — midReports(날 여러 개, 최대 MID_REPORT_MAX). 예전 차수는 midReport 하나.
# 담당자(contact, 2026-11-27 사용자: "담당자의 정보도 수정할 수 있게") — 이름 · 전화번호 · 직책을 한 항목으로.
FIELD_KEYS: tuple[str, ...] = (
    "title", "summary", "contact", "period", "midReport", "course", "stores",
    *(f"item:{k}" for k in ITEM_KEYS),
    *(f"ops:{k}" for k in ("space", "staffScript", "checkPhoto", "benefit")),
    "extraPlan", "preferred",
)
# 매장 운영(2026-11-27 사용자: "시작 전에 해야 할 거를 … 기획안 확정하기 전에 작성을 어딘가에서") — 기획안 차수에서 적고
# (admix · 광고주 모두 고칠 수 있다) 모집을 시작하면 콜라보의 같은 칸으로 넘긴다. 처음 의뢰서(0차)엔 없다.
# 비교 · 수정 이유 단위는 네 가지 — 매장 혜택(benefit)은 지급 시점(benefitWhen)과 한 항목.
OPS_FIELDS: dict[str, tuple[str, int]] = {
    "space": ("설치 자리", 200),
    "staffScript": ("직원 안내 멘트", 500),
    "checkPhoto": ("점검 사진", 200),
    "benefit": ("받을 것", 200),  # 11-27 사용자 "혜택이 아니라 받을 것"
    "benefitWhen": ("지급 시점", 100),
}
NOTE_MAX = 300
# 목록에서 거를 수 있는 기획안 상태.
PLAN_STATUSES = ("submitted", "proposed", "revised", "confirmed")
# admix가 기획안을 보낼(다시 보낼) 차례 — 사이드 메뉴 숫자는 이 가운데 proposed 를 뺀다(광고주 차례).
ADMIX_TURN_STATUSES = ("submitted", "revised")


def _original_content(req: AdvertiserCollabRequest) -> dict:
    """0차 — 광고주가 처음 보낸 의뢰서의 고칠 수 있는 내용."""
    return {
        "title": req.title,
        "summary": req.summary,
        "contact": {"name": req.contact_name or "", "phone": req.contact_phone or "", "role": req.contact_role or ""},
        "startDate": _iso(req.start_date),
        "endDate": _iso(req.end_date),
        "course": req.course,
        "minStores": req.min_stores,
        "targetStores": req.target_stores,
        "items": req.items or [],
        "extraPlan": req.extra_plan,
        "files": [f for f in [_request_file_entry(req)] if f],
        "preferred": req.preferred or [],
        "estimate": req.estimate,
        "schedule": req.schedule,
    }


def _round_contents(req: AdvertiserCollabRequest) -> list[dict]:
    """차수마다 내용 — files 가 없는 옛 차수(첨부 전)는 바로 앞 차수의 목록을 이어받는다. 0차는 넣지 않는다.
    담당자(contact)가 없는 옛 차수(2026-11-27 전)도 바로 앞 차수(처음은 의뢰서) 담당자를 이어받는다 — '수정'으로 보이지 않게."""
    original = _original_content(req)
    files, contact = original["files"], original["contact"]
    out: list[dict] = []
    for r in req.rounds or []:
        content = dict(r.content or {})
        if not isinstance(content.get("files"), list):
            content["files"] = files
        if not isinstance(content.get("contact"), dict):
            content["contact"] = contact
        files, contact = content["files"], content["contact"]
        out.append(content)
    return out


def _latest_content(req: AdvertiserCollabRequest) -> dict:
    contents = _round_contents(req)
    return contents[-1] if contents else _original_content(req)


MID_REPORT_MAX = 3  # 콜라보 점검일 check1 · check2 · check3


def _chosen_mid_reports(content: dict) -> list[str]:
    """고른 중간 보고 날 — midReports(여러 개, 11-27), 없으면 예전 차수의 midReport 하나."""
    many = content.get("midReports")
    if isinstance(many, list) and many:
        return [str(x) for x in many if x]
    one = content.get("midReport")
    return [str(one)] if one else []


def _effective_mid_reports(content: dict) -> list[str]:
    """실제 중간 보고 날들 — 고른 날(기간 안, 날짜순)이 있으면 그날들, 없으면 진행 기간의 50% 날 하나(화면 checkpoints 와
    같은 계산, 반올림은 JS Math.round 처럼 .5 올림)."""
    s, e = content.get("startDate"), content.get("endDate")
    chosen = _chosen_mid_reports(content)
    try:
        start, end = date.fromisoformat(str(s)), date.fromisoformat(str(e))
    except ValueError:
        return chosen
    picked = sorted({m for m in chosen if str(s) <= m <= str(e)})
    if picked:
        return picked
    n = (end - start).days + 1
    day = min(n, max(1, int(n * 0.5 + 0.5)))
    return [(start + timedelta(days=day - 1)).isoformat()]


def _field_value(content: dict, key: str):
    """항목 하나의 비교 값 — 빈 글자와 없음은 같게 본다."""
    if key == "period":
        return (content.get("startDate"), content.get("endDate"))
    if key == "midReport":
        # 실제 날로 비교 — 둘 다 비어 있어도 진행 기간이 바뀌어 50% 날이 옮겨졌으면 '수정'(2026-11-18).
        return tuple(_effective_mid_reports(content))
    if key == "stores":
        return (content.get("minStores"), content.get("targetStores"))
    if key == "contact":
        ct = content.get("contact") or {}
        v = tuple(str(ct.get(k) or "").strip() for k in ("name", "phone", "role"))
        return v if any(v) else None
    if key.startswith("item:"):
        k = key.removeprefix("item:")
        row = next((x for x in content.get("items") or [] if x.get("key") == k), None)
        if not row:
            return None
        # 제작 가능 확인(admix 제작만)도 비교에 — 확인만 바꿔도 '수정'(12-01 사용자 "제작 확인 중, 제작 가능, 제작 어려움도
        # 2차 수정 내역에 보이게 해줘"). 프런트 fieldValue 와 같다.
        check = row.get("makeCheck") if row.get("prep") == "admix" else None
        check_v = (check.get("status"), (check.get("note") or "").strip()) if isinstance(check, dict) else None
        return (row.get("prep"), (row.get("note") or "").strip(), check_v)
    if key == "preferred":
        return [p.get("id") for p in content.get("preferred") or []]
    if key.startswith("ops:"):
        ops = content.get("ops") or {}

        def val(k: str):
            v = ops.get(k)
            return v.strip() if isinstance(v, str) and v.strip() else None

        k = key.removeprefix("ops:")
        return (val("benefit"), val("benefitWhen")) if k == "benefit" else val(k)
    if key == "extraPlan":
        # 추가 기획 = 글 + 첨부 — 파일을 붙이거나 빼도 이 항목이 '수정'이다.
        v = content.get("extraPlan")
        text = v.strip() if isinstance(v, str) and v.strip() else None
        return (text, [f.get("id") for f in content.get("files") or [] if isinstance(f, dict)])
    v = content.get(key)
    return v.strip() if isinstance(v, str) and v.strip() else (v or None)


def changed_keys(before: dict, after: dict) -> list[str]:
    return [k for k in FIELD_KEYS if _field_value(before, k) != _field_value(after, k)]


def _clean_files(req: AdvertiserCollabRequest, raw, base: dict, *, author: str) -> list[dict]:
    """추가 기획 첨부 목록 — 광고주는 기획안에서 첨부를 바꾸지 않는다(앞 차수 그대로).
    admix 는 앞 차수에 있던 파일 · 광고주 의뢰서 첨부를 남기거나 빼고, 미리 올려 둔 파일(admin_upload_round_file)을 더한다."""
    known = {f.get("id"): f for f in base.get("files") or [] if isinstance(f, dict)}
    if author != "admix":
        return list(known.values())
    if raw is None:
        return list(known.values())
    if not isinstance(raw, list):
        raise _bad("첨부 파일 값이 올바르지 않아요.")
    request_file = _request_file_entry(req)
    out: list[dict] = []
    for f in raw:
        fid = f.get("id") if isinstance(f, dict) else None
        if not isinstance(fid, str) or any(x["id"] == fid for x in out):
            continue
        if fid in known:
            out.append(known[fid])
        elif fid == REQUEST_FILE_ID and request_file:
            out.append(request_file)
        else:
            path = _round_file_path(req, fid)
            if path is None or not path.is_file():
                raise _bad("올린 첨부 파일을 찾을 수 없어요. 파일을 다시 올려 주세요.")
            name = _text(f.get("name") if isinstance(f.get("name"), str) else None, max_len=255, label="파일 이름")
            out.append({"id": fid, "name": name or fid, "size": path.stat().st_size, "by": "admix"})
    if len(out) > ROUND_FILE_MAX_COUNT:
        raise _bad(f"첨부 파일은 {ROUND_FILE_MAX_COUNT}개까지예요.")
    return out


def _mid_reports(raw: dict, base: dict, start: date, end: date, *, author: str) -> list[str] | None:
    """중간 보고 날들(2026-11-18 사용자: "중간 보고를 언제 할지도 어드민에서 같이 선택", 11-27 "중간 보고를
    추가할 수도 있게" — 최대 MID_REPORT_MAX 번). 날짜순 · 겹치지 않게 적고, 비우면 None(화면이 50% 날로 잡는다).
    광고주 차수도 고친다(12-01 사용자 "중간 점검일도 수정할 수 있게 해줘") — 진행 기간을 바꿔 기간 밖이 된 날은 조용히 빼고,
    보내지 않으면(예전 화면) 앞 차수 값 그대로. admix 는 기간 밖 날을 막는다."""
    if author != "admix":
        sent = "midReports" in raw or "midReport" in raw
        kept: set[str] = set()
        for v in _chosen_mid_reports(raw if sent else base):
            if sent:
                d = _date(v, "중간 보고 날")
            else:
                try:
                    d = date.fromisoformat(v)
                except ValueError:
                    continue
            if start <= d <= end:
                kept.add(d.isoformat())
        if len(kept) > MID_REPORT_MAX:
            raise _bad(f"중간 보고는 {MID_REPORT_MAX}번까지예요.")
        return sorted(kept) or None
    days: set[str] = set()
    for v in _chosen_mid_reports(raw):
        d = _date(v, "중간 보고 날")
        if not start <= d <= end:
            raise _bad("중간 보고 날은 진행 기간 안에서 골라 주세요.")
        days.add(d.isoformat())
    if len(days) > MID_REPORT_MAX:
        raise _bad(f"중간 보고는 {MID_REPORT_MAX}번까지예요.")
    return sorted(days) or None


def _clean_content(db: Session, req: AdvertiserCollabRequest, raw, base: dict, *, author: str) -> dict:
    """차수 하나의 내용 — 의뢰서와 같은 규칙으로 검사한다. 지정 희망 매장은 앞 차수에 있던 매장은 그때 값 그대로,
    새로 넣은 매장만 매장 표에서 찾아 적는다(금액이 바뀌었다고 '수정'으로 보이지 않게)."""
    if not isinstance(raw, dict):
        raise _bad("기획안 값이 올바르지 않아요.")
    out: dict = {
        "title": _text(raw.get("title"), max_len=30, label="캠페인명", required=True),
        "summary": _text(raw.get("summary"), max_len=100, label="한 줄 소개"),
        # 담당자 — 기획안에선 비워도 된다(admix가 대신 쓴 의뢰서와 같게), 적은 전화번호는 형식만 본다.
        # 보내지 않으면(예전 화면) 앞 차수 담당자 그대로.
        "contact": _contact(raw["contact"], required=False) if "contact" in raw else base.get("contact"),
    }
    start = _date(raw.get("startDate"), "시작일")
    end = _date(raw.get("endDate"), "종료일")
    # 기간을 고칠 때만 '내일부터'를 본다 — 손대지 않은 기간까지 막으면 오래 걸린 의뢰는 보낼 수 없다.
    if (start.isoformat(), end.isoformat()) != _field_value(base, "period") and start <= _today_kst():
        raise _bad("시작일은 내일부터 고를 수 있어요.")
    if (end - start).days + 1 < MIN_PERIOD_DAYS:
        raise _bad(f"진행 기간은 최소 {MIN_PERIOD_DAYS}일이에요.")
    out["startDate"], out["endDate"] = start.isoformat(), end.isoformat()
    out["midReports"] = _mid_reports(raw, base, start, end, author=author)

    course = raw.get("course")
    if course not in COURSES:
        raise _bad("모집 코스를 골라 주세요.")
    out["course"] = course
    out["minStores"] = _int(raw.get("minStores"), "최소 매장 수", lo=1, hi=MAX_TARGET_STORES)
    out["targetStores"] = _int(raw.get("targetStores"), "목표 매장 수", lo=1, hi=MAX_TARGET_STORES)
    if out["targetStores"] < out["minStores"]:
        raise _bad("목표 매장 수는 최소 매장 수보다 적을 수 없어요.")

    out["items"] = _items(raw.get("items"), checks=author == "admix", base=base.get("items") or [])
    out["ops"] = _ops(raw.get("ops"))
    out["extraPlan"] = _text(raw.get("extraPlan"), max_len=1000, label="추가 기획")
    out["files"] = _clean_files(req, raw.get("files"), base, author=author)

    ids = raw.get("preferredIds")
    if ids is None:
        ids = [p.get("id") for p in raw.get("preferred") or [] if isinstance(p, dict)]
    if not isinstance(ids, list) or len(ids) > MAX_PREFERRED:
        raise _bad(f"지정 희망 매장은 {MAX_PREFERRED}곳까지 고를 수 있어요.")
    known = {p.get("id"): p for p in base.get("preferred") or []}
    found = {p["id"]: p for p in _preferred(db, [i for i in ids if str(i) not in known])}
    preferred: list[dict] = []
    for i in ids:
        p = known.get(str(i)) or found.get(str(i))
        if p and all(x["id"] != p["id"] for x in preferred):
            preferred.append(p)
    if len(preferred) > out["targetStores"]:
        raise _bad(f"지정 희망 매장({len(preferred)}곳)보다 목표 매장 수가 적어요.")
    out["preferred"] = preferred
    out["estimate"] = _estimate(raw.get("estimate"))
    out["schedule"] = _schedule(raw.get("schedule"))
    return out


def _ops(raw) -> dict | None:
    """매장 운영 — 칸마다 글(빈 칸은 None). 모두 비면 None."""
    if raw is None:
        return None
    if not isinstance(raw, dict):
        raise _bad("매장 운영 값이 올바르지 않아요.")
    out = {
        k: _text(raw.get(k) if isinstance(raw.get(k), str) else None, max_len=n, label=label)
        for k, (label, n) in OPS_FIELDS.items()
    }
    return out if any(out.values()) else None


def _clean_notes(raw) -> dict:
    """항목별 수정 이유 {항목 키: 글} — 모르는 키 · 빈 글은 뺀다."""
    if not isinstance(raw, dict):
        return {}
    out: dict = {}
    for k, v in raw.items():
        if k in FIELD_KEYS:
            t = _text(v if isinstance(v, str) else None, max_len=NOTE_MAX, label="수정 이유")
            if t:
                out[k] = t
    return out


def serialize_round(r: AdvertiserCollabRequestRound, content: dict | None = None) -> dict:
    return {
        "round": r.round_no,
        "author": r.author,
        "baseRound": r.base_round_no,
        "content": content if content is not None else r.content,
        "notes": r.notes or {},
        "changed": r.changed or [],
        "createdAt": _iso(r.created_at),
    }


def _plan_block(req: AdvertiserCollabRequest) -> dict:
    """의뢰 응답에 붙는 기획안 — 0차(처음 의뢰서) · 차수들 · 확정한 때 · 실제 모집 시작일.
    recruitStart(2026-11-26) — 어드민이 매장 모집을 연 날(이은 콜라보의 모집 시작). 있으면 화면 일정은 확정 다음 날이 아니라
    이날을 모집 공지로 보고 뒤(모집 마감 · 검토 · 확정)를 다시 센다. 아직 안 열었으면 None."""
    collab = req.collab
    return {
        "original": _original_content(req),
        "rounds": [serialize_round(r, c) for r, c in zip(req.rounds or [], _round_contents(req))],
        "confirmedAt": _iso(req.confirmed_at),
        "confirmedBy": _confirmed_by(req),
        "recruitStart": collab.recruit_start.isoformat() if collab is not None else None,
    }


def _check_base(req: AdvertiserCollabRequest, data: dict) -> None:
    """펼쳐 둔 차수가 지금 마지막 차수인지 — 그사이 상대가 보냈으면 덮어쓰지 않게 다시 보게 한다."""
    latest = req.rounds[-1].round_no if req.rounds else 0
    try:
        seen = int(data.get("baseRound"))
    except (TypeError, ValueError):
        raise _bad("기획안 차수 값이 올바르지 않아요.") from None
    if seen != latest:
        raise HTTPException(status_code=409, detail="그사이 기획안이 바뀌었어요. 새로 불러와서 다시 확인해 주세요.")


def _add_round(
    db: Session,
    req: AdvertiserCollabRequest,
    data: dict,
    *,
    author: str,
    admin_id=None,
    require_change: bool,
) -> AdvertiserCollabRequestRound:
    _check_base(req, data)
    base = _latest_content(req)
    content = _clean_content(db, req, data.get("content"), base, author=author)
    changed = changed_keys(base, content)
    if require_change and not changed:
        raise _bad("바꾼 항목이 없어요. 그대로 괜찮으면 확정해 주세요.")
    notes = _clean_notes(data.get("notes"))
    latest = req.rounds[-1].round_no if req.rounds else 0
    r = Round(
        request_id=req.id,
        round_no=latest + 1,
        author=author,
        base_round_no=latest,
        content=content,
        notes=notes,
        changed=changed,
        admin_id=admin_id,
    )
    req.rounds.append(r)
    return r


def _commit_round(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409, detail="그사이 기획안이 바뀌었어요. 새로 불러와서 다시 확인해 주세요."
        ) from None


def admin_send_round(db: Session, admin: Admin, request_id: str, data: dict) -> dict:
    """admix 기획안 보내기 — 지금 펼친 차수(처음 의뢰서 또는 광고주가 고친 차수)를 항목별로 고쳐 광고주에게 보낸다.
    바꾼 항목이 없어도 보낼 수 있다(이대로 진행해도 된다는 기획안). 광고주 확인을 기다리는 중에도 다시 고쳐 보낼 수 있다.
    updated_at 은 광고주가 보낸 때로 쓰므로 그대로 둔다."""
    req = _admin_or_404(db, request_id)
    if req.status == "cancelled":
        raise HTTPException(status_code=409, detail="취소한 의뢰예요.")
    if req.status == "confirmed":
        raise HTTPException(status_code=409, detail="광고주가 이미 확정한 기획안이에요.")
    _add_round(db, req, data, author="admix", admin_id=admin.id, require_change=False)
    db.flush()
    M = AdvertiserCollabRequest
    db.query(M).filter(M.id == req.id).update(
        {M.status: "proposed", M.updated_at: M.updated_at}, synchronize_session=False
    )
    _commit_round(db)
    db.refresh(req)
    return admin_get(db, request_id)


def admin_upload_round_file(db: Session, request_id: str, file: UploadFile) -> dict:
    """admix 기획안 첨부 올리기 — 파일만 올려 두고 id 를 돌려준다. 기획안을 보낼 때 content.files 에 넣어야 광고주에게 간다."""
    req = _admin_or_404(db, request_id)
    if req.status == "cancelled":
        raise HTTPException(status_code=409, detail="취소한 의뢰예요.")
    if req.status == "confirmed":
        raise HTTPException(status_code=409, detail="광고주가 이미 확정한 기획안이에요.")
    ext, content = _read_upload(file)
    file_id = f"{uuid.uuid4().hex}{ext}"
    dest = _round_file_path(req, file_id)
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(content)
    name = (file.filename or file_id)[:255]
    return {"id": file_id, "name": name, "size": len(content), "by": "admix"}


def _file_of(req: AdvertiserCollabRequest, file_id: str, *, sent_only: bool) -> tuple[Path, str]:
    """첨부 한 개 — "request" 는 광고주 의뢰서 첨부. sent_only 면 차수에 넣어 보낸 파일만(광고주)."""
    if file_id == REQUEST_FILE_ID:
        path = _plan_path(req.plan_file_url)
        name = req.plan_file_name
    else:
        listed = next(
            (f for c in _round_contents(req) for f in c.get("files") or [] if f.get("id") == file_id),
            None,
        )
        if sent_only and listed is None:
            raise HTTPException(status_code=404, detail="첨부 파일이 없어요.")
        path = _round_file_path(req, file_id)
        name = listed.get("name") if listed else None
    if path is None or not path.is_file():
        raise HTTPException(status_code=404, detail="파일을 찾을 수 없어요.")
    return path, (name or path.name)


def admin_round_file(db: Session, request_id: str, file_id: str) -> tuple[Path, str]:
    return _file_of(_admin_or_404(db, request_id), file_id, sent_only=False)


def round_file(db: Session, user: User, request_id: str, file_id: str) -> tuple[Path, str]:
    """광고주가 기획안 첨부 받기 — 내 의뢰의, 차수에 들어간 파일(또는 내 의뢰서 첨부)만."""
    ensure_advertiser(user)
    return _file_of(_mine_or_404(db, user, request_id), file_id, sent_only=True)


def send_round(db: Session, user: User, request_id: str, data: dict) -> dict:
    """광고주가 admix 기획안을 항목별로 다시 고쳐 보내기 — admix 차례로 돌아가고 어드민에 새 의뢰처럼 센다."""
    ensure_advertiser(user)
    req = _mine_or_404(db, user, request_id)
    _not_cancelled(req)
    if req.status == "confirmed":
        raise HTTPException(status_code=409, detail="이미 확정한 기획안이에요.")
    if req.status != "proposed":
        raise HTTPException(status_code=409, detail="admix가 검토하고 있어요. 기획안이 오면 고칠 수 있어요.")
    r = _add_round(db, req, data, author="advertiser", require_change=True)
    req.status = "revised"
    req.admin_viewed_at = None
    _commit_round(db)
    db.refresh(req)
    slack_notify.collab_round_sent(req, r.round_no, _latest_content(req).get("title") or req.title)
    return serialize_mine_full(req)


def _confirmed_by(req: AdvertiserCollabRequest) -> str | None:
    """누가 확정했나 — 적힌 값, 없으면(103 전) 회원 의뢰는 광고주 · 회원 아닌 광고주 의뢰는 admix."""
    if req.confirmed_at is None:
        return None
    return req.confirmed_by or ("admix" if req.user_id is None else "advertiser")


def confirm(db: Session, user: User, request_id: str, data: dict) -> dict:
    """광고주가 admix 기획안을 확정 — 본 차수가 지금 마지막 차수일 때만. updated_at 은 그대로 둔다."""
    ensure_advertiser(user)
    req = _mine_or_404(db, user, request_id)
    _not_cancelled(req)
    if req.status == "confirmed":
        return serialize_mine_full(req)
    if req.status != "proposed" or not req.rounds:
        raise HTTPException(status_code=409, detail="확정할 admix 기획안이 없어요.")
    latest = req.rounds[-1].round_no
    try:
        seen = int((data or {}).get("round"))
    except (TypeError, ValueError):
        raise _bad("기획안 차수 값이 올바르지 않아요.") from None
    if seen != latest:
        raise HTTPException(status_code=409, detail="그사이 기획안이 바뀌었어요. 새로 불러와서 다시 확인해 주세요.")
    M = AdvertiserCollabRequest
    db.query(M).filter(M.id == req.id).update(
        {
            M.status: "confirmed",
            M.confirmed_at: datetime.now(timezone.utc),
            M.confirmed_by: "advertiser",
            M.updated_at: M.updated_at,
        },
        synchronize_session=False,
    )
    db.commit()
    db.refresh(req)
    slack_notify.plan_confirmed(req, _latest_content(req).get("title") or req.title)
    return serialize_mine_full(req)


APPLICANT_ACTIONS = ("pick", "unpick", "exclude")


def applicant_action(db: Session, user: User, request_id: str, store_id: str, action: str) -> dict:
    """광고주가 신청 매장에 확정 요청 보내기 · 빼기 · 제외 요청(104, 2026-11-30 사용자) — 화면 규칙(advertiserPreview pickStore · excludeStore) 그대로.

    pick 은 그 매장에 바로 확정 요청을 보낸다(같은 날 사용자: "확정 요청 보내기로 바꿔줘" — 예전엔 고르기만 하고 어드민이 보냈다).
    pick · unpick 은 신청(applied) 매장만, 모집 시작부터 매장 확정 기한까지(모집 중에도 · 목표보다 많이도, 11-26).
    unpick 은 예전에 고르기만 해 둔 매장(신청 + picked_at)을 후보로 되돌린다.
    exclude(화면 "취소")는 확정 요청을 보낸 매장의 요청을 거둔다. 매장은 신청(applied)으로 돌아간다 — 신청 순서는 그대로.
    빈자리는 후보 중에서 다시 고른다. 이력은 unrequested(광고주가 확정 요청 취소).
    """
    from src.services import collab_service

    ensure_verified_advertiser(user)
    req = _mine_or_404(db, user, request_id)
    _not_cancelled(req)
    if action not in APPLICANT_ACTIONS:
        raise _bad("알 수 없는 요청이에요.")
    collab = req.collab
    if req.status != "confirmed" or collab is None or collab.status != "published":
        raise HTTPException(status_code=409, detail="매장 모집 중인 콜라보에서만 고를 수 있어요.")
    # 진행 확정 뒤엔 매장을 더 고르거나 확정 요청을 보낼 수 없다. 모집 마감만 했으면 신청한 매장 중에서 확정 기한까지 고른다.
    if collab_service.proceeded(collab):
        raise HTTPException(status_code=409, detail="진행을 확정한 뒤엔 매장을 고르거나 확정 요청을 보낼 수 없어요.")
    try:
        sid = uuid.UUID(str(store_id))
    except ValueError:
        sid = None
    p = next((x for x in collab.participants if x.store_id == sid), None)
    if p is None:
        raise HTTPException(status_code=404, detail="신청 매장을 찾을 수 없어요.")
    today = _today_kst()
    due = collab_service.confirm_due_of(collab).astimezone(collab_service.KST).date()
    if not (collab.recruit_start <= today <= due):
        raise HTTPException(status_code=409, detail="매장 확정 기한이 지나 바꿀 수 없어요. 담당자에게 알려 주세요.")
    # 확정 마감(121) — 새 확정 요청(고르기)만 막는다. 이미 보낸 요청은 마감 때 미참여로 닫혔다.
    if action == "pick" and collab_service.confirm_closed(collab):
        raise HTTPException(status_code=409, detail="확정을 마감해서 매장을 더 고를 수 없어요. 담당자에게 알려 주세요.")
    now = datetime.now(timezone.utc)
    if action == "exclude":
        if p.status != "requested":
            raise HTTPException(status_code=409, detail="확정 요청을 보낸 매장만 취소할 수 있어요. 새로고침해 주세요.")
        p.status = "applied"
        p.picked_at = p.requested_at = p.closed_at = None
        p.decline_reason = p.declined_by = None
        collab_service._log(p, "unrequested", "brand")
    else:
        if p.status != "applied":
            raise HTTPException(status_code=409, detail="신청 상태인 매장만 고르거나 뺄 수 있어요. 새로고침해 주세요.")
        if action == "unpick":
            p.picked_at = None
            collab_service._log(p, "unpicked", "brand")
        else:
            p.picked_at = p.picked_at or now
            collab_service._set_status(db, p, "requested", actor="brand")
    db.commit()
    if action == "pick":
        from src.services.collab_confirm_mail import notify_requested

        notify_requested(db, [p])
    db.refresh(req)
    return serialize_mine_full(req)


def admin_cancel(db: Session, admin: Admin, request_id: str) -> dict:
    """어드민 의뢰 취소(103, 2026-11-27 사용자: "취소 기능도 추가해서 여기에 취소 버튼을") — 광고주 취소(084)처럼 지우지 않고
    cancelled 로 남기고, 누가 취소했는지(admix)만 다르다. 광고주가 거둘 수 없는 확정 기획안도 admix는 취소한다
    (광고주 화면 "admix에 문의해 주세요"). 매장 모집을 시작했으면 콜라보가 돌고 있어 콜라보 진행에서 취소한다.
    updated_at 은 광고주가 보낸 때라 그대로 둔다. 이미 취소했으면 그대로 돌려준다."""
    from src.models.collab import Collab

    req = _admin_or_404(db, request_id)
    if req.status == "cancelled":
        return admin_get(db, request_id)
    if req.collab_id and db.get(Collab, req.collab_id) is not None:
        raise HTTPException(status_code=409, detail="매장 모집을 시작한 의뢰예요. 콜라보 진행에서 취소해 주세요.")
    M = AdvertiserCollabRequest
    db.query(M).filter(M.id == req.id).update(
        {
            M.status: "cancelled",
            M.cancelled_at: datetime.now(timezone.utc),
            M.cancelled_by: "admix",
            M.updated_at: M.updated_at,
        },
        synchronize_session=False,
    )
    db.commit()
    return admin_get(db, request_id)


def admin_confirm(db: Session, admin: Admin, request_id: str, data: dict) -> dict:
    """어드민이 대신 확정 — 전화 등으로 광고주에게 확정을 받으면 어드민이 적는다(103: 회원 아닌 광고주, 2026-11-27 사용자
    "어드민이 직접 확정할 수 있게 확정 버튼도 추가해 줘" 부터 가입한 광고주 의뢰도). 기획안 차수가 있을 때(admix 기획안을 보낸
    뒤 proposed · 광고주가 고쳐 보낸 뒤 revised), 본 차수가 지금 마지막 차수일 때만 — 마지막 차수 내용이 확정 기획안이 된다.
    confirmed_by = admix."""
    req = _admin_or_404(db, request_id)
    if req.status == "cancelled":
        raise HTTPException(status_code=409, detail="취소한 의뢰예요.")
    if req.status == "confirmed":
        return admin_get(db, request_id)
    if req.status not in ("proposed", "revised") or not req.rounds:
        raise HTTPException(status_code=409, detail="확정할 기획안이 없어요. 기획안을 먼저 만들어 주세요.")
    try:
        seen = int((data or {}).get("round"))
    except (TypeError, ValueError):
        raise _bad("기획안 차수 값이 올바르지 않아요.") from None
    if seen != req.rounds[-1].round_no:
        raise HTTPException(status_code=409, detail="그사이 기획안이 바뀌었어요. 새로 불러와서 다시 확인해 주세요.")
    M = AdvertiserCollabRequest
    db.query(M).filter(M.id == req.id).update(
        {
            M.status: "confirmed",
            M.confirmed_at: datetime.now(timezone.utc),
            M.confirmed_by: "admix",
            M.updated_at: M.updated_at,
        },
        synchronize_session=False,
    )
    db.commit()
    return admin_get(db, request_id)


def admin_unconfirm(db: Session, admin: Admin, request_id: str) -> dict:
    """확정 취소 — 확정 전으로 되돌린다. 마지막 차수를 admix가 보냈으면 광고주 확인 중(proposed), 광고주가 고쳐 보냈으면
    광고주 수정(revised). 그 뒤 기획안을 다시 고쳐 보내거나 다시 확정한다. 매장 모집을 시작했으면 콜라보가 돌고 있어 막는다.
    updated_at 은 광고주가 보낸 때라 그대로 둔다. 이미 확정 전이면 그대로 돌려준다."""
    from src.models.collab import Collab

    req = _admin_or_404(db, request_id)
    if req.status == "cancelled":
        raise HTTPException(status_code=409, detail="취소한 의뢰예요.")
    if req.status != "confirmed":
        return admin_get(db, request_id)
    if req.collab_id and db.get(Collab, req.collab_id) is not None:
        raise HTTPException(status_code=409, detail="매장 모집을 시작한 의뢰는 확정을 취소할 수 없어요.")
    back = "proposed" if not req.rounds or req.rounds[-1].author == "admix" else "revised"
    M = AdvertiserCollabRequest
    db.query(M).filter(M.id == req.id).update(
        {
            M.status: back,
            M.confirmed_at: None,
            M.confirmed_by: None,
            M.updated_at: M.updated_at,
        },
        synchronize_session=False,
    )
    db.commit()
    return admin_get(db, request_id)


# ── 확정 → 매장 모집 시작(101, 2026-11-26 사용자: "기획안 확정되면 어드민에서 바로 매장 모집 시작할 수 있게") ──

# 기본안 이름 — 화면 ITEM_LABEL(lib/advertiserPreview.ts)과 같다. 콜라보 진행 항목 이름이 된다.
ITEM_LABELS = {
    "promo": "브랜딩 홍보물",
    "consumable": "브랜딩 소모품",
    "goods": "브랜드 굿즈",
    "display": "DP 및 체험",
    "menu": "협업 메뉴",
    "space": "공간 연출",
}
# 모집 일정 — 화면이 확정 기획안 일정(confirmedScheduleOf, 영업일 · 공휴일 규칙)으로 세어 보낸다. 서버는 순서만 본다(_apply_collab).
RECRUIT_DATE_KEYS = ("recruit_start", "recruit_end", "confirm_due", "install_date", "removal_date")


def _test_user_ids(db: Session, codes: list[str]) -> list[str]:
    """테스트 콜라보에 고른 제휴사 회원 고유번호 → 회원 id. 하나라도 못 찾으면(활동 중 제휴사가 아니면) 막는다."""
    wanted = list(dict.fromkeys(str(c).strip().upper() for c in codes if str(c).strip()))
    if not wanted:
        raise _bad("테스트로 열 때는 받을 회원을 한 명 이상 골라 주세요.")
    users = (
        db.query(User)
        .filter(User.partner_code.in_(wanted), User.member_category == "partner", User.status == "active")
        .all()
    )
    found = {u.partner_code: u for u in users}
    missing = [c for c in wanted if c not in found]
    if missing:
        raise _bad(f"활동 중인 제휴사 회원을 찾지 못했어요: {', '.join(missing)}")
    return [str(found[c].id) for c in wanted]


def admin_start_recruiting(db: Session, request_id: str, data: dict) -> dict:
    """확정한 의뢰의 마지막 차수(= 광고주가 확정한 기획안)로 매장 모집 콜라보를 만들고 의뢰에 잇는다.

    브랜드 · 캠페인명 · 한 줄 소개 · 진행 기간 · 목표 매장 수 · 기본안(이름 · 조건 · 누가 준비) · 매장 운영은 기획안 그대로,
    모집 시작 · 마감 · 확정 기한 · 설치 · 철수는 화면이 보낸 날짜 — 모집 시작은 오늘(누른 날)이어야 한다(11-26).
    바로 공개(published)라 제휴사 매장에 보인다.
    이미 시작했으면(이은 콜라보가 남아 있으면) 막는다 — 콜라보를 지웠으면 다시 시작할 수 있다.
    """
    from src.models.collab import Collab
    from src.services import collab_service

    req = _admin_or_404(db, request_id)
    if req.status != "confirmed":
        raise HTTPException(status_code=409, detail="광고주가 기획안을 확정한 의뢰만 매장 모집을 시작할 수 있어요.")
    if req.collab_id and db.get(Collab, req.collab_id) is not None:
        raise HTTPException(status_code=409, detail="이미 매장 모집을 시작했어요.")
    c = _latest_content(req)
    ops = c.get("ops") or {}
    items = [
        {"label": ITEM_LABELS.get(x.get("key"), x.get("key") or ""), "note": x.get("note") or "", "prep": x.get("prep")}
        for x in (c.get("items") or [])
    ]
    payload = {
        "brand_name": req.brand_name,
        "brand_image_url": brand_image(req),
        "title": c.get("title") or req.title,
        "summary": c.get("summary"),
        "collab_type": "made" if any(i["prep"] in ("made", "admix") for i in items) else "ready",
        "items": items,
        "target_stores": c.get("targetStores") or req.target_stores,
        # 최소 매장 수(109, 12-01) — 기획안 그대로, 없으면 의뢰서.
        "min_stores": c.get("minStores") or req.min_stores,
        # 매장 운영(2026-11-27) — 기획안에 적은 그대로. 비면 콜라보도 비고 매장 화면은 예전 고정 문구.
        "space": ops.get("space"),
        "staff_script": ops.get("staffScript"),
        "check_photo": ops.get("checkPhoto"),
        "benefit": ops.get("benefit"),
        "benefit_when": ops.get("benefitWhen"),
        "start_date": c.get("startDate"),
        "end_date": c.get("endDate"),
        # 중간 보고 날 = 매장 점검일(2026-11-27) — 기획안에서 고른 날들, 없으면 50% 날.
        "check_dates": _effective_mid_reports(c),
        "status": "published",
        "admin_memo": f"광고주 의뢰 {req.code}에서 매장 모집을 시작했어요.",
    }
    for k in RECRUIT_DATE_KEYS:
        if not (data or {}).get(k):
            raise _bad("모집 일정을 다시 확인해 주세요.")
        payload[k] = data[k]
    codes = (data or {}).get("test_partner_codes")
    if codes is not None:
        payload["test_user_ids"] = _test_user_ids(db, codes)
        payload["admin_memo"] = f"광고주 의뢰 {req.code}에서 테스트로 매장 모집을 시작했어요."
    # 누른 그날 바로 모집 시작(2026-11-26 사용자: "시작 누른 순간 바로 모집 시작되게") — 화면이 오늘부터 센 일정만 받는다.
    if str(payload["recruit_start"])[:10] != _today_kst().isoformat():
        raise _bad("모집은 오늘부터 시작해요. 새로고침한 뒤 다시 눌러 주세요.")
    collab = collab_service.admin_create(db, payload)
    # 어드민이 모집을 연 것이라 광고주가 보낸 때(updated_at)는 그대로 둔다(onupdate 막기).
    M = AdvertiserCollabRequest
    db.query(M).filter(M.id == req.id).update(
        {M.collab_id: uuid.UUID(collab["id"]), M.updated_at: M.updated_at},
        synchronize_session=False,
    )
    db.commit()
    return collab


# ── 매장 모집을 시작한 뒤 콜라보를 고치면 → 확정 기획안도 고친 내용으로 ──

def _clean_str(v) -> str | None:
    return v.strip() if isinstance(v, str) and v.strip() else None


def _content_from_collab(collab, base: dict) -> dict:
    """콜라보 값으로 다시 적은 기획안 내용 — 콜라보에 없는 칸(담당자 · 코스 · 추가 기획 · 첨부 · 지정 희망 매장)은 base 그대로.
    기본안은 이름으로 키를 찾는다(기본안 6개 밖의 예전 진행 항목은 기획안에 없어 뺀다). 예상 일정은 콜라보 날짜로 적는다."""
    from src.services.collab_service import make_checks

    out = dict(base)
    out["title"] = collab.title
    out["summary"] = _clean_str(collab.summary)
    start, end = collab.start_date, collab.end_date
    out["startDate"], out["endDate"] = start.isoformat(), end.isoformat()
    # 50% 날(기본 점검일) 그대로면 고른 날이 없는 것 — 기간을 바꿔도 50% 날로 따라가게.
    checks = [k.get("date") for k in collab.checks or [] if k.get("date")]
    out["midReports"] = [] if checks == [k["date"] for k in make_checks(start, end)] else checks

    key_of = {v: k for k, v in ITEM_LABELS.items()}
    was = {x.get("key"): x for x in base.get("items") or [] if isinstance(x, dict)}
    items: list[dict] = []
    for it in collab.items or []:
        key = key_of.get(str(it.get("label") or "").strip())
        if not key or any(x["key"] == key for x in items):
            continue
        w = was.get(key) or {}
        prep = it.get("prep") if it.get("prep") in PREP_KEYS else (w.get("prep") or "ready")
        row = {"key": key, "prep": prep, "note": str(it.get("note") or "").strip()}
        if prep == "admix" and w.get("prep") == "admix" and w.get("makeCheck"):
            row["makeCheck"] = w["makeCheck"]
        items.append(row)
    if items:
        out["items"] = sorted(items, key=lambda x: ITEM_KEYS.index(x["key"]))

    ops = {
        "space": _clean_str(collab.space),
        "staffScript": _clean_str(collab.staff_script),
        "checkPhoto": _clean_str(collab.check_photo),
        "benefit": _clean_str(collab.benefit),
        "benefitWhen": _clean_str(collab.benefit_when),
    }
    out["ops"] = ops if any(ops.values()) else None

    out["targetStores"] = collab.target_stores
    if collab.min_stores:
        out["minStores"] = collab.min_stores
    est = base.get("estimate")
    if isinstance(est, dict) and out["targetStores"] != base.get("targetStores"):
        # 예상 비용 = 지정 매장 금액 + 나머지 매장 × 평균(화면 estimateOf 와 같다).
        rest = max(0, int(out["targetStores"] or 0) - len(out.get("preferred") or []))
        out["estimate"] = {**est, "rest": rest, "total": int(est.get("preferred") or 0) + rest * int(est.get("avg") or 0)}

    schedule = dict(base.get("schedule") or {})
    due = collab.confirm_due.astimezone(KST).date() if collab.confirm_due else None
    for k, v in (
        ("noticeDate", collab.recruit_start),
        ("recruitEnd", collab.recruit_end),
        ("confirmDue", due),
        ("installStart", collab.install_date),
        ("startDate", start),
        ("endDate", end),
        ("removalDate", collab.removal_date),
    ):
        if v:
            schedule[k] = v.isoformat()
    mids = _effective_mid_reports(out)
    schedule["midReports"], schedule["midReport"] = mids, (mids[0] if mids else None)
    out["schedule"] = schedule
    return out


def sync_confirmed_plan(db: Session, collab, admin_id=None) -> int | None:
    """확정한 의뢰로 연 콜라보를 어드민이 고치면 — 바뀐 기획안 항목이 있을 때 admix n+1차로 쌓는다. 의뢰는 확정 그대로라
    마지막 차수(= 확정 기획안)가 고친 내용이 된다. 기획안에 없는 칸(모집 일정 · 관리 메모 등)만 바꿨으면 쌓지 않는다.
    커밋은 부르는 쪽에서. 돌려주는 값: 새 차수 번호(쌓지 않았으면 None)."""
    req = db.query(AdvertiserCollabRequest).filter(AdvertiserCollabRequest.collab_id == collab.id).first()
    if req is None or req.status != "confirmed":
        return None
    base = _latest_content(req)
    content = _content_from_collab(collab, base)
    changed = changed_keys(base, content)
    if not changed:
        return None
    latest = req.rounds[-1].round_no if req.rounds else 0
    req.rounds.append(
        Round(
            request_id=req.id,
            round_no=latest + 1,
            author="admix",
            base_round_no=latest,
            content=content,
            notes={},
            changed=changed,
            admin_id=admin_id,
        )
    )
    return latest + 1


# ── 매장 모집(어드민 "콜라보 관리 → 매장 모집", 2026-11-26 사용자) ─────────────────────────────

# 모집 현황에 오는 콜라보 단계 — 모집 전 · 모집 중 · 선정 · 확정 중. 앞선 것부터(지금 손이 가는 순).
# 진행을 확정하면(preparing 준비) 모집이 끝난 것이라 여기서 빠지고 콜라보 진행에만 남는다.
RECRUIT_PHASE_ORDER = {"recruiting": 0, "selecting": 1, "scheduled": 2}


def _recruit_ready_query(db: Session):
    """광고주가 확정했는데 아직 매장 모집을 열지 않은 의뢰."""
    M = AdvertiserCollabRequest
    return db.query(M).filter(M.status == "confirmed", M.collab_id.is_(None))


def recruit_ready_count(db: Session) -> int:
    """사이드 메뉴 "매장 모집" 옆 숫자 — 모집 시작을 기다리는 확정 의뢰 수."""
    return _recruit_ready_query(db).with_entities(func.count(AdvertiserCollabRequest.id)).scalar() or 0


def admin_recruit_board(db: Session) -> dict:
    """매장 모집 화면 — ready: 모집 시작 전(확정 순, 기획안 내용까지 — 화면이 확정 일정을 센다),
    collabs: 모집 현황(모집 전 · 모집 중 · 선정 · 확정 중 콜라보, 매장 수 · 이어진 의뢰)."""
    from src.models.collab import Collab
    from src.services import collab_service

    M = AdvertiserCollabRequest
    ready = (
        _recruit_ready_query(db)
        .outerjoin(User, User.id == M.user_id)
        .add_entity(User)
        .order_by(M.confirmed_at.asc(), M.created_at.asc())
        .all()
    )
    today = _today_kst()
    rows = [
        c
        for c in db.query(Collab).filter(Collab.status == "published").all()
        if collab_service.phase_of(c, today) in RECRUIT_PHASE_ORDER
    ]

    def sort_key(c):
        ph = collab_service.phase_of(c, today)
        day = {"recruiting": c.recruit_end, "selecting": c.install_date, "scheduled": c.recruit_start}[ph]
        return (RECRUIT_PHASE_ORDER[ph], day, c.created_at or datetime.min.replace(tzinfo=timezone.utc))

    rows.sort(key=sort_key)
    ids = [c.id for c in rows]
    counts = collab_service._counts(db, ids)
    linked = (
        dict(
            (cid, (str(rid), code))
            for cid, rid, code in db.query(M.collab_id, M.id, M.code).filter(M.collab_id.in_(ids))
        )
        if ids
        else {}
    )
    collabs = []
    for c in rows:
        row = collab_service.admin_serialize(c, counts.get(c.id))
        rid, code = linked.get(c.id, (None, None))
        row["requestId"] = rid
        row["requestCode"] = code
        # 목록은 실제로 받는 기한 — 확정을 마감했으면(121) 마감한 때까지.
        row["confirmDue"] = _iso(collab_service.confirm_due_of(c))
        collabs.append(row)
    return {
        "ready": [{**_admin_row(r, u), "content": _latest_content(r)} for r, u in ready],
        "collabs": collabs,
    }
