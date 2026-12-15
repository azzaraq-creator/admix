"""콜라보 영업 DB(071) — 가입 전 제휴사(매장) 영업 기록 목록 · 상세 · 저장, 원본 영업 앱 파일 가져오기.

API 는 원본 영업 앱(sales_records.data)과 같은 칸 이름(camelCase)으로 주고받는다 — 칸 설정(sales_settings)의 key 와 그대로 맞물린다.
빈 글 · 빈 날짜는 원본처럼 ""(DB 에는 NULL), 재방문은 참/거짓(원본 "yes"/"no").
"""
from __future__ import annotations

import copy
import uuid
from datetime import date, datetime, timezone
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import String, cast, exists, func, nulls_last, or_, text
from sqlalchemy.orm import Session

from src.models.collab_lead import CollabLead, CollabLeadSetting
from src.models.collab import CollabParticipant
from src.models.media_master import Media
from src.models.partners_store import PARTNERS_MEDIA_CATEGORY, PartnersStore, PartnersStoreRequest, PartnersStoreType
from src.services import media_service as ms
from src.services import partners_service
from src.services.partners_service import partner_by_code

# 원본 칸 이름 → 모델 속성. 글자 칸은 (속성, 최대 길이 — None 이면 제한 없음).
TEXT_FIELDS: dict[str, tuple[str, int | None]] = {
    "name": ("name", 200),
    "region": ("region", 100),
    "address": ("address", 300),
    "type": ("biz_type", 100),
    "grade": ("grade", 20),
    "potential": ("potential", 50),
    "status": ("status", 100),
    "owner": ("owner", 100),
    "note": ("note", None),
    "contactName": ("contact_name", 100),
    "contactTitle": ("contact_title", 100),
    "contactPhone": ("contact_phone", 100),
    "contactEmail": ("contact_email", 200),
    "contactOther": ("contact_other", None),
    "conversation": ("conversation", None),
    "followupMemo": ("followup_memo", None),
}
DATE_FIELDS = {"date": "visit_date", "followupDate": "followup_date"}
LIST_FIELDS = {"purposes": "purposes", "contacts": "contacts", "reactions": "reactions", "photoIds": "photo_ids"}

# 목록에서 고르는 조건 — 칸 이름 → 모델 속성(값 목록은 meta 가 지금 값에서 만든다).
FACET_FIELDS = {"status": "status", "potential": "potential", "grade": "grade", "region": "region", "type": "biz_type", "owner": "owner"}
SORTS = ("visit", "updated", "name", "source")
LIST_ITEM_MAX = 50
CUSTOM_TEXT_MAX = 2000


def _iso(dt: datetime | None) -> str:
    return dt.isoformat() if dt else ""


def serialize(lead: CollabLead) -> dict:
    out: dict = {"id": str(lead.id), "sourceId": lead.source_id or ""}
    for key, (attr, _) in TEXT_FIELDS.items():
        out[key] = getattr(lead, attr) or ""
    for key, attr in DATE_FIELDS.items():
        value = getattr(lead, attr)
        out[key] = value.isoformat() if value else ""
    for key, attr in LIST_FIELDS.items():
        out[key] = list(getattr(lead, attr) or [])
    out["revisit"] = bool(lead.revisit)
    out["custom"] = dict(lead.custom or {})
    out["createdAt"] = _iso(lead.created_at)
    out["updatedAt"] = _iso(lead.updated_at)
    out["hasSource"] = lead.source_data is not None
    # 연결한 제휴사 회원 고유번호(072) — 없으면 "". 회원 이름 · 상태는 화면이 고유번호로 따로 불러온다.
    out["partnerCode"] = (lead.partner.partner_code or "") if lead.partner else ""
    # 협업 확정으로 만든 매장(076) — 없으면 "". 확정해도 영업 기록 목록엔 그대로 남는다(11-12).
    out["storeId"] = str(lead.store_id) if lead.store_id else ""
    out["storeCode"] = (lead.store.store_code or "") if lead.store else ""
    # 협업 확정 매장의 지금 공개 상태(active · hidden) — 확정 전이면 "". 확정 뒤 업체 정보 탭 "공개 상태"가 이 값을 보여 준다.
    out["storeStatus"] = (lead.store.status or "") if lead.store else ""
    # 협업 확정 매장인지(122 · 130) — 연결 회원이 있거나 회원 없이 협업 확정했다. storeMembers — 그중 연결 회원이 있는지.
    # fromStore 는 매장 등록에서 생긴 줄.
    out["storeLinked"] = bool(lead.store is not None and partners_service.is_partnered(lead.store))
    out["storeMembers"] = bool(lead.store is not None and lead.store.members)
    out["fromStore"] = bool(lead.from_store)
    out["photos"] = photos_of(lead)
    # 협업 확정 매장 정보(092) — 업체 정보 탭 "매장 정보". 확정하면 이 값으로 매장을 만든다.
    out["storeInfo"] = store_info_of(lead)
    # 광고주 지도(090) — 위치가 없으면 지도에 안 뜬다. mediaId 는 지도에 영업 기록으로 떠 있을 때만(확정 매장이 이어받으면 "").
    out["latitude"] = float(lead.latitude) if lead.latitude is not None else None
    out["longitude"] = float(lead.longitude) if lead.longitude is not None else None
    out["mediaId"] = lead.media_id or ""
    return out


STORE_STATUSES = ("active", "hidden")


def lead_store_status(lead: CollabLead) -> str:
    """협업 확정할 때 매장 공개 상태(2026-11-19 사용자) — 업체 정보 탭 "공개 상태", 기본 공개(active)."""
    status = (lead.store_info or {}).get("status")
    return status if status in STORE_STATUSES else "active"


def store_info_of(lead: CollabLead) -> dict:
    """협업 확정 매장 정보(092) — 화면 모양으로, 빈 값도 칸은 채워 준다."""
    info = lead.store_info or {}
    return {
        "status": lead_store_status(lead),
        "storeTypeId": info.get("storeTypeId"),
        "phone": info.get("phone") or "",
        "ownerName": info.get("ownerName") or "",
        "mainCustomers": info.get("mainCustomers") or "",
        "intro": info.get("intro") or "",
        "seats": info.get("seats"),
        "hours": info.get("hours"),
        "scope": dict(info.get("scope") or {}),
    }


def photos_of(lead: CollabLead) -> list[dict]:
    """매장 사진(088) — [{url, kind, cover, memo, uploadedAt}] 저장 순서. cover 는 분류마다 먼저 나오는 한 장(대표)."""
    seen: set[str] = set()
    out: list[dict] = []
    for p in lead.photos or []:
        kind = partners_service._photo_kind(p.get("kind"))
        out.append(
            {
                "url": p.get("url") or "",
                "kind": kind,
                "cover": kind not in seen,
                "memo": p.get("memo") or "",
                "uploadedAt": p.get("uploadedAt"),
            }
        )
        seen.add(kind)
    return out


def to_source(lead: CollabLead) -> dict:
    """원본 영업 앱의 data 모양으로 되돌린다 — 가져온 뒤 원본과 칸 하나하나 맞는지 확인할 때 쓴다."""
    out = serialize(lead)
    out.pop("hasSource")
    out.pop("sourceId")
    out.pop("partnerCode")  # 원본 앱에 없는 칸(072)
    out.pop("storeId")  # 원본 앱에 없는 칸(076)
    out.pop("storeCode")
    out.pop("storeStatus")  # 원본 앱에 없는 칸(11-19)
    out.pop("storeLinked")  # 원본 앱에 없는 칸(122 · 130)
    out.pop("storeMembers")
    out.pop("fromStore")
    out.pop("photos")  # 원본 앱에 없는 칸(088) — 원본 사진은 photoIds
    out.pop("storeInfo")  # 원본 앱에 없는 칸(092)
    for key in ("latitude", "longitude", "mediaId"):  # 원본 앱에 없는 칸(090)
        out.pop(key)
    out["id"] = lead.source_id or ""
    out["revisit"] = "yes" if lead.revisit else "no"
    return out


# ── 값 정리 ─────────────────────────────────────────────────────────────


def _text(key: str, value, max_len: int | None, *, raw: bool) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise HTTPException(status_code=400, detail=f"{key} 값은 글자로 보내 주세요.")
    # 가져오기(raw)는 원본 그대로 — 앞뒤 공백도 고치지 않는다. 화면에서 저장할 때만 다듬는다.
    text = value if raw else value.strip()
    if not text:
        return None
    if max_len is not None and len(text) > max_len:
        raise HTTPException(status_code=400, detail=f"{key} 는 {max_len}자까지 쓸 수 있어요.")
    return text


def _date(key: str, value) -> date | None:
    if value in (None, ""):
        return None
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        raise HTTPException(status_code=400, detail=f"{key} 날짜를 다시 확인해 주세요(YYYY-MM-DD).") from None


def _list(key: str, value, *, raw: bool) -> list[str]:
    if value is None:
        return []
    if not isinstance(value, list):
        raise HTTPException(status_code=400, detail=f"{key} 값은 목록으로 보내 주세요.")
    out: list[str] = []
    for item in value:
        text = str(item) if raw else str(item).strip()
        if text and (raw or text not in out):
            out.append(text)
    if len(out) > LIST_ITEM_MAX and key != "photoIds":
        raise HTTPException(status_code=400, detail=f"{key} 는 {LIST_ITEM_MAX}개까지 넣을 수 있어요.")
    return out


def _custom(value) -> dict:
    """사용자 정의 칸 — 글자 · 숫자 · 비움만(원본처럼 숫자 칸에 글이 있어도 그대로 둔다)."""
    if value is None:
        return {}
    if not isinstance(value, dict):
        raise HTTPException(status_code=400, detail="추가 항목 값을 다시 확인해 주세요.")
    out: dict = {}
    for k, v in value.items():
        if v is None or isinstance(v, bool):
            v = ""
        if isinstance(v, str) and len(v) > CUSTOM_TEXT_MAX:
            raise HTTPException(status_code=400, detail=f"추가 항목은 한 칸에 {CUSTOM_TEXT_MAX}자까지 쓸 수 있어요.")
        if not isinstance(v, (str, int, float)):
            raise HTTPException(status_code=400, detail="추가 항목 값은 글자나 숫자로 보내 주세요.")
        out[str(k)] = v
    return out


def _parse_dt(value) -> datetime | None:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _clean_photos(lead: CollabLead, value) -> list[dict]:
    """[{url, kind, cover, memo}] → 저장 모양. 정리 규칙(분류 순 · 대표 맨 앞 · 메모 길이)은 협업 확정 매장 사진과 같다.
    올린 때는 이미 있던 사진은 그대로, 처음 보는 주소만 지금 시각."""
    urls, kinds, memos = partners_service._clean_photo_set(value if isinstance(value, list) else [])
    dates = {p.get("url"): p.get("uploadedAt") for p in lead.photos or []}
    now = datetime.now(timezone.utc).isoformat()
    return [{"url": u, "kind": kinds[u], "memo": memos.get(u, ""), "uploadedAt": dates.get(u) or now} for u in urls]


def _apply(lead: CollabLead, data: dict, *, raw: bool = False) -> None:
    """보낸 칸만 바꾼다. raw — 원본 파일 가져오기(글자를 다듬지 않는다)."""
    for key, (attr, max_len) in TEXT_FIELDS.items():
        if key in data:
            setattr(lead, attr, _text(key, data[key], max_len, raw=raw))
    for key, attr in DATE_FIELDS.items():
        if key in data:
            setattr(lead, attr, _date(key, data[key]))
    for key, attr in LIST_FIELDS.items():
        if key in data:
            setattr(lead, attr, _list(key, data[key], raw=raw))
    if "revisit" in data:
        v = data["revisit"]
        lead.revisit = v in (True, "yes", "Y", "y", "true", 1)
    if "custom" in data:
        lead.custom = _custom(data["custom"])
    if "photos" in data and not raw:
        lead.photos = _clean_photos(lead, data["photos"])
    if not lead.name:
        raise HTTPException(status_code=400, detail="업체명을 적어 주세요.")


STORE_PHONE_MAX = 30  # partners_store.phone
STORE_OWNER_NAME_MAX = 100  # partners_store.owner_name


def _apply_store_info(db: Session, lead: CollabLead, data: dict) -> None:
    """협업 확정 매장 정보(092) — storeInfo 를 보낸 때만, 통째로 바꾼다. 정리 규칙은 협업 확정 매장 저장과 같다."""
    if "storeInfo" not in data:
        return
    raw = data.get("storeInfo") or {}
    if not isinstance(raw, dict):
        raise HTTPException(status_code=400, detail="매장 정보를 다시 확인해 주세요.")
    info: dict = {}
    status = raw.get("status")
    if status is not None:
        if status not in STORE_STATUSES:
            raise HTTPException(status_code=400, detail="공개 상태를 다시 골라 주세요.")
        info["status"] = status
    type_id = raw.get("storeTypeId")
    if type_id is not None:
        if not isinstance(type_id, int) or db.get(PartnersStoreType, type_id) is None:
            raise HTTPException(status_code=400, detail="매장 유형을 다시 골라 주세요.")
        info["storeTypeId"] = type_id
    phone = _text("전화번호", raw.get("phone"), STORE_PHONE_MAX, raw=False)
    if phone:
        info["phone"] = phone
    owner_name = _text("사장 이름", raw.get("ownerName"), STORE_OWNER_NAME_MAX, raw=False)
    if owner_name:
        info["ownerName"] = owner_name
    main_customers = _text("주요 고객층", raw.get("mainCustomers"), partners_service.MAIN_CUSTOMERS_MAX, raw=False)
    if main_customers:
        info["mainCustomers"] = main_customers
    intro = partners_service.clean_intro(raw.get("intro"))
    if intro:
        info["intro"] = intro
    seats = partners_service.clean_seats(raw.get("seats"))
    if seats is not None:
        info["seats"] = seats
    hours = partners_service._clean_hours(raw.get("hours"))
    if hours:
        info["hours"] = hours
    scope = partners_service.clean_scope(raw.get("scope"))
    if scope:
        info["scope"] = scope
    lead.store_info = info


def _lead_store_type(db: Session, lead: CollabLead) -> int | None:
    """매장 유형 — 매장 정보(092)에서 고른 유형이 있으면 그것, 없으면 업체 유형으로 맞춘다."""
    chosen = (lead.store_info or {}).get("storeTypeId")
    if chosen is not None and db.get(PartnersStoreType, chosen) is not None:
        return chosen
    return _store_type_for(db, lead.biz_type)


def _apply_partner(db: Session, lead: CollabLead, data: dict) -> None:
    """연결할 제휴사 회원 — partnerCode(고유번호 P-0001). 보낸 때만 바꾸고, 비우면 연결을 끊는다."""
    if "partnerCode" not in data:
        return
    user = partner_by_code(db, data.get("partnerCode"))
    lead.partner_user_id = user.id if user else None
    lead.partner = user


# ── 목록 · 상세 · 저장 ──────────────────────────────────────────────────


def _setting(db: Session) -> CollabLeadSetting | None:
    return db.get(CollabLeadSetting, 1)


def meta(db: Session) -> dict:
    """칸 설정(이름 · 순서 · 보이기)과 고를 값(지금 들어 있는 값, 많은 순)."""
    setting = _setting(db)
    facets: dict[str, list[str]] = {}
    for key, attr in FACET_FIELDS.items():
        col = getattr(CollabLead, attr)
        rows = (
            db.query(col, func.count())
            .filter(col.isnot(None))
            .group_by(col)
            .order_by(func.count().desc(), col)
            .all()
        )
        facets[key] = [v for v, _ in rows]
    return {
        "columns": list(setting.columns) if setting else [],
        "customFields": list(setting.custom_fields) if setting else [],
        "facets": facets,
        "total": db.query(func.count(CollabLead.id)).scalar() or 0,
    }


def list_leads(
    db: Session,
    *,
    keyword: str | None = None,
    filters: dict[str, str | None] | None = None,
    sort: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[int, list[dict]]:
    # 협업 확정한 기록도 그대로 보인다(2026-11-12 사용자 — 영업 기록과 협업 확정 매장은 칸이 달라 따로 둔다). 확정 여부는 storeCode 로.
    ensure_store_leads(db)
    q = db.query(CollabLead)
    kw = (keyword or "").strip()
    if kw:
        like = f"%{kw}%"
        q = q.filter(
            or_(
                CollabLead.name.ilike(like),
                CollabLead.address.ilike(like),
                CollabLead.region.ilike(like),
                CollabLead.contact_name.ilike(like),
                CollabLead.contact_phone.ilike(like),
                CollabLead.contact_email.ilike(like),
                CollabLead.owner.ilike(like),
                CollabLead.note.ilike(like),
                CollabLead.conversation.ilike(like),
                CollabLead.followup_memo.ilike(like),
                cast(CollabLead.custom, String).ilike(like),
            )
        )
    for key, value in (filters or {}).items():
        if value and key in FACET_FIELDS:
            q = q.filter(getattr(CollabLead, FACET_FIELDS[key]) == value)
    total = q.count()
    sort = sort if sort in SORTS else "visit"
    if sort == "visit":
        order = [nulls_last(CollabLead.visit_date.desc()), CollabLead.sort_order]
    elif sort == "updated":
        order = [CollabLead.updated_at.desc(), CollabLead.sort_order]
    elif sort == "name":
        order = [CollabLead.name, CollabLead.sort_order]
    else:
        order = [CollabLead.sort_order]
    rows = q.order_by(*order).offset((page - 1) * page_size).limit(page_size).all()
    return total, [serialize(r) for r in rows]


def _get(db: Session, lead_id: str) -> CollabLead:
    try:
        key = uuid.UUID(str(lead_id))
    except ValueError:
        raise HTTPException(status_code=404, detail="영업 기록을 찾을 수 없어요.") from None
    lead = db.get(CollabLead, key)
    if not lead:
        raise HTTPException(status_code=404, detail="영업 기록을 찾을 수 없어요.")
    return lead


def get_lead(db: Session, lead_id: str) -> dict:
    return serialize(_get(db, lead_id))


def create_lead(db: Session, data: dict) -> dict:
    """새 영업 기록. 제휴사 회원을 연결해 만들면 바로 협업 확정(_sync_partner_store)."""
    lead = CollabLead(id=uuid.uuid4())
    _apply(lead, data)
    _apply_store_info(db, lead, data)
    _apply_location(lead, data, None)
    _apply_partner(db, lead, data)
    lead.sort_order = (db.query(func.max(CollabLead.sort_order)).scalar() or 0) + 1
    try:
        db.add(lead)
        db.flush()
        _sync_partner_store(db, lead, None, data)
        sync_lead_media(db, lead)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(lead)
    return serialize(lead)


def update_lead(db: Session, lead_id: str, data: dict) -> dict:
    """보낸 칸만 바꾼다. 제휴사 회원 연결이 바뀌면 협업 확정 매장도 맞춘다(_sync_partner_store).
    협업 확정한 기록은 매장이 가진 칸(업체명 · 주소 · 위치 · 매장 정보)을 받지 않는다 — 매장에서 고치면 여기에 적힌다(follow_store)."""
    lead = _get(db, lead_id)
    if lead.store_id:
        data = _without_store_owned(lead, data)
    prev_partner = lead.partner_user_id
    prev_address = _store_address_of(lead)[0]
    was_closed = is_closed(lead)
    try:
        _apply(lead, data)
        if is_closed(lead) and not was_closed:
            _hide_closed_store(db, lead)  # 진행 상태 칸에 폐업을 골라도 폐업 처리와 같게
        _apply_store_info(db, lead, data)
        _apply_location(lead, data, prev_address)
        _apply_partner(db, lead, data)
        lead.updated_at = datetime.now(timezone.utc)
        _sync_partner_store(db, lead, prev_partner, data)
        sync_lead_media(db, lead)
        db.commit()
    except Exception:
        db.rollback()  # 반쯤 바뀐 값이 세션에 남지 않게
        raise
    db.refresh(lead)
    return serialize(lead)


def _sync_partner_store(db: Session, lead: CollabLead, prev_partner: uuid.UUID | None, data: dict) -> None:
    """제휴사 회원 연결 = 협업 확정(2026-11-12 사용자: "회원을 연결하면 자동으로 협업 확정, 회원에게도 뜨게").

    회원 화면의 "연결 매장"은 매장의 연결 회원(cafe_store_member, 094)이라, 영업 기록에만 회원을 이어 두면 회원 쪽엔 매장이 없다.
    - 확정 전 기록에 회원이 연결돼 있으면(이번에 보낸 partnerCode 기준) 그 회원을 연결 회원으로 매장을 만든다 — 주소가 없으면 막는다.
    - 확정한 기록은 회원이 바뀔 때 예전 회원 연결을 끊고 새 회원을 잇는다(다른 연결 회원은 그대로). 끊으면 그 회원 연결만 끊는다.
    커밋은 부르는 쪽에서.
    """
    if "partnerCode" not in data:
        return
    store = lead.store
    if store is None:
        if lead.partner_user_id:
            if not _store_address_of(lead)[0]:
                raise HTTPException(
                    status_code=400,
                    detail="회원을 연결하면 협업 확정돼요. 주소나 지번주소를 먼저 적어 주세요.",
                )
            _make_store(db, lead, data.get("location"))
        return
    if lead.partner_user_id == prev_partner:
        return
    # 연결 회원이 여럿일 수 있다(094) — 예전 회원 연결만 끊고 새 회원을 더한다(다른 연결 회원은 그대로).
    if prev_partner:
        partners_service.remove_member(store, prev_partner)
    if lead.partner:
        partners_service.add_member(store, lead.partner, via="lead")
    partners_service.sync_media(db, store)


# ── 협업 확정(영업 기록 → 협업 확정 매장) ─────────────────────────────

# 사장 이름 칸에 옮길 매장 담당자 직함 — 매니저 · 관리자 같은 직원 이름은 옮기지 않는다.
OWNER_TITLES = ("대표", "사장", "점주", "오너")


def _store_type_for(db: Session, biz_type: str | None) -> int | None:
    """업체 유형 → 매장 유형. 이름이 같거나 들어 있으면 그 유형(유형 순서대로), 아니면 첫 유형(카페)."""
    types = db.query(PartnersStoreType).order_by(PartnersStoreType.sort_order, PartnersStoreType.id).all()
    text = (biz_type or "").strip()
    for t in types:
        if t.name == text:
            return t.id
    for t in types:
        if t.name and t.name in text:
            return t.id
    return types[0].id if types else None


# 추가 항목 "지번주소"(원본 칸)와 상세 주소(11-12, 상세 화면에서 카카오 주소 검색 + 직접 적기).
LOT_ADDRESS_KEY = "cf_lot_address"
LOT_DETAIL_KEY = "cf_lot_address_detail"


def _store_address_of(lead: CollabLead) -> tuple[str, str | None]:
    """매장에 옮길 주소 — "주소" 칸이 있으면 그대로(층 · 호수가 섞여 있어 상세는 따로 두지 않는다), 비었으면 지번주소 + 상세 주소."""
    address = (lead.address or "").strip()
    if address:
        return address, None
    custom = lead.custom or {}
    lot = str(custom.get(LOT_ADDRESS_KEY) or "").strip()
    detail = str(custom.get(LOT_DETAIL_KEY) or "").strip()
    return lot, (detail or None) if lot else None


def _location_of(location: dict | None) -> dict:
    """화면이 카카오 지도로 찾아 보낸 위치(위도 · 경도 · 시도 · 구군) — 맞는 값만 매장 값으로 쓴다(11-12).

    서버 카카오 주소 검색은 키가 없거나 주소에 층 · 호수가 섞이면 못 찾아 지도가 안 뜨던 것(치르 · 베를린하우스).
    """
    out: dict = {}
    if not isinstance(location, dict):
        return out
    try:
        lat, lng = float(location.get("latitude")), float(location.get("longitude"))
    except (TypeError, ValueError):
        return out
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        return out
    out.update(latitude=lat, longitude=lng)
    for key in ("city", "district"):
        value = location.get(key)
        if isinstance(value, str) and value.strip() and len(value) <= 50:
            out[key] = value.strip()
    return out


CONFIRM_MEMO_MAX_LEN = 2000

# 폐업 — 진행 상태 값. 기록은 남기고 지도 · 매장 찾기에서 뺀다(매장이 있으면 비공개로).
CLOSED_STATUS = "폐업"


def is_closed(lead: CollabLead) -> bool:
    return (lead.status or "").strip() == CLOSED_STATUS


def _hide_closed_store(db: Session, lead: CollabLead) -> bool:
    """폐업한 기록의 매장을 비공개로(커밋은 부르는 쪽에서). 바꿨으면 True."""
    store = lead.store
    if store is None or store.status == "hidden":
        return False
    store.status = "hidden"
    follow_store(lead, store)
    partners_service.sync_media(db, store)
    return True


def close_lead(db: Session, lead_id: str) -> dict:
    """폐업 처리 — 진행 상태를 폐업으로, 매장이 있으면 비공개로. 지도 줄은 지운다(sync_lead_media).
    되돌릴 땐 진행 상태를 바꾸고, 매장은 매장 화면에서 다시 공개로."""
    lead = _get(db, lead_id)
    if is_closed(lead):
        raise HTTPException(status_code=409, detail="이미 폐업 처리한 기록이에요.")
    try:
        lead.status = CLOSED_STATUS
        lead.updated_at = datetime.now(timezone.utc)
        hidden = _hide_closed_store(db, lead)
        sync_lead_media(db, lead)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(lead)
    return {"lead": serialize(lead), "storeHidden": hidden}


def _add_admin_memo(store, memo) -> None:
    """확정 창에 적은 메모를 매장 관리자 메모 끝에 붙인다 — 이미 적힌 메모는 그대로 두고 빈 줄 하나 띄워서."""
    text = (memo or "").strip() if isinstance(memo, str) else ""
    if not text:
        return
    if len(text) > CONFIRM_MEMO_MAX_LEN:
        raise HTTPException(status_code=400, detail=f"메모는 {CONFIRM_MEMO_MAX_LEN}자까지 쓸 수 있어요.")
    old = (store.admin_memo or "").strip()
    store.admin_memo = f"{old}\n\n{text}" if old else text


def confirm_lead(db: Session, lead_id: str, location: dict | None = None, memo: str | None = None) -> dict:
    """협업 확정 — 연결 회원 없이도(130). 매장이 아직 없으면 영업 기록 칸으로 매장(S-XXXX-XXXX)을 만들고 기록과 잇는다.
    매장 등록으로 이미 매장이 있는 기록(거울 줄)은 그 매장을 협업 확정 매장으로 바꾸기만 한다(partnered_at).

    매장 공개 상태는 업체 정보 탭 "공개 상태"(기본 공개, 2026-11-19 사용자 — 예전엔 늘 비공개). 옮기는 칸: 업체명 · 주소(없으면 지번주소 + 상세) · 연결한 제휴사 회원 ·
    매장 사진(088) · 매장 정보(092 — 매장 유형 · 전화번호 · 사장 이름 · 주요 고객층 · 소개 · 규모 · 운영 시간 · 가능 범위). 매장 정보가 비어 있으면
    매장 유형은 업체 유형으로, 전화번호는 매장 담당자 연락처로, 사장 이름은 담당자가 대표/사장일 때 그 이름으로. 영업 기록은 지우지 않고 목록에도 남는다.
    확정한 뒤로 매장 사진은 협업 확정 매장에서 고친다(영업 기록 사진을 고쳐도 매장엔 반영되지 않는다).
    location — 화면이 찾은 위치(없으면 서버가 주소로 찾는다). memo — 확정 창에 적은 메모, 매장 관리자 메모 끝에 붙는다.
    """
    lead = _get(db, lead_id)
    if is_closed(lead):
        raise HTTPException(status_code=409, detail="폐업한 매장이에요. 진행 상태를 먼저 바꿔 주세요.")
    now = datetime.now(timezone.utc)
    if lead.store is not None:
        store = lead.store
        if partners_service.is_partnered(store):
            code = store.store_code or ""
            raise HTTPException(status_code=409, detail=f"이미 협업 확정한 매장이에요{f'({code})' if code else ''}.")
        _add_admin_memo(store, memo)
        store.partnered_at = now
        lead.updated_at = now
        db.commit()
        db.refresh(store)
        return {"lead": serialize(lead), "store": partners_service.serialize(store, admin=True)}
    try:
        _set_location(lead, _location_of(location))
        store = _make_store(db, lead, location)
        _add_admin_memo(store, memo)
        store.partnered_at = now
        sync_lead_media(db, lead)  # 비공개로 확정하면 지도엔 영업 기록이 그대로 뜬다
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(store)
    return {"lead": serialize(lead), "store": partners_service.serialize(store, admin=True)}


def _make_store(db: Session, lead: CollabLead, location: dict | None):
    """영업 기록 칸으로 매장을 만들고 기록과 잇는다(커밋은 부르는 쪽에서) — 확정 버튼 · 회원 연결이 같이 쓴다.
    공개 상태는 업체 정보 탭 "공개 상태"(lead_store_status) — 비공개로 만들어 기록과 이은 뒤에 바꾼다.
    처음부터 공개로 만들면 매장이 새 매체 ID 를 받고 영업 기록 지도 줄은 지워져, 광고주 하트(관심 매장)가 끊긴다(090)."""
    address, address_detail = _store_address_of(lead)
    if not address:
        raise HTTPException(status_code=400, detail="주소가 없어 확정할 수 없어요. 영업 기록에 주소나 지번주소를 먼저 적어 주세요.")
    info = lead.store_info or {}
    phone = (info.get("phone") or lead.contact_phone or "").strip()
    title = lead.contact_title or ""
    data: dict = {
        "name": lead.name,
        "address": address,
        "address_detail": address_detail,
        "store_type_id": _lead_store_type(db, lead),
        "status": "hidden",  # 기록과 이은 뒤 공개 상태로 바꾼다(아래)
        "phone": phone if len(phone) <= STORE_PHONE_MAX else None,
        "owner_name": info.get("ownerName")
        or (lead.contact_name if any(t in title for t in OWNER_TITLES) else None),
        # 매장 정보(092)에서 적은 주요 고객층 · 소개 · 규모 · 운영 시간 · 가능 범위 — 없으면 빈 채로(매장 어필은 없앰, 11-17 사용자).
        "main_customers": info.get("mainCustomers"),
        "intro": info.get("intro"),
        "seats": info.get("seats"),
        "hours": info.get("hours"),
        "scope": info.get("scope") or {},
    }
    # 위치 — 화면이 찾아 보낸 값, 없으면 영업 기록에 있는 위치(090).
    data.update(_location_of(location) or _lead_location(lead))
    if lead.partner and lead.partner.partner_code:
        data["member_codes"] = [lead.partner.partner_code]
        data["member_via"] = "lead"
    # 영업 기록 매장 사진(088)은 매장 사진으로 — 분류 · 대표 · 메모 그대로, 올린 때도 영업 기록에 올린 때로.
    photos = lead.photos or []
    if photos:
        data["images"] = [{"url": p.get("url"), "kind": p.get("kind"), "memo": p.get("memo")} for p in photos]
    store = partners_service.create_store(db, data)
    if photos:
        dates = {p.get("url"): p.get("uploadedAt") for p in photos}
        store.image_dates = {u: dates.get(u) or d for u, d in (store.image_dates or {}).items()}
    lead.store_id = store.id
    lead.store = store
    lead.updated_at = datetime.now(timezone.utc)
    db.flush()
    status = lead_store_status(lead)
    if status != store.status:
        store.status = status
        db.flush()
        partners_service.sync_media(db, store)  # 공개 + 위치면 영업 기록 지도 줄(매체 ID)을 이어받는다
    return store


def cancel_lead(db: Session, lead_id: str) -> dict:
    """협업 취소(2026-11-12 사용자) — 확정의 반대. 확정으로 만든 협업 확정 매장을 지우고 영업 기록을 확정 전으로 되돌린다.

    매장에 콜라보 참여 · 수정 요청 기록이 있으면 막는다(매장을 지우면 그 기록도 함께 지워진다 — 그땐 매장을 비공개로).
    매체 찾기에 보이던 매장이면 그 media 줄도 지운다. 매장 사진 · 금액 · 등급처럼 매장에 넣은 값은 함께 사라진다.
    """
    lead = _get(db, lead_id)
    store = lead.store
    if not store:
        raise HTTPException(status_code=409, detail="협업 확정한 매장이 아니에요.")
    code = store.store_code or ""
    if lead.from_store:
        # 매장 등록으로 생긴 기록 — 매장은 그대로 두고 회원 없이 한 협업 확정만 거둔다(130). 회원이 이어져 있으면 그 연결이 확정이다.
        if store.members:
            raise HTTPException(status_code=409, detail="회원이 연결된 매장이에요. 매장에서 연결 회원을 끊어 주세요.")
        if store.partnered_at is None:
            raise HTTPException(status_code=409, detail="협업 확정한 매장이 아니에요.")
        store.partnered_at = None
        lead.updated_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(lead)
        return {"lead": serialize(lead), "storeCode": code, "storeKept": True}
    what = _store_history(db, store)
    if what:
        raise HTTPException(
            status_code=409,
            detail=f"{code} 매장에 {what} 기록이 있어 협업을 취소할 수 없어요. 협업 확정 매장에서 비공개로 바꿔 주세요.",
        )
    try:
        # 회원 연결 = 협업 확정이라(11-12) 취소하면 연결한 회원도 끊는다 — 남겨 두면 다음 저장 때 다시 확정된다.
        lead.partner_user_id = None
        lead.partner = None
        lead.from_store = False  # 매장이 없어지면 여느 영업 기록 — _delete_store 가 이 줄을 같이 지우지 않게
        lead.updated_at = datetime.now(timezone.utc)
        db.flush()
        # 매장 수정의 "삭제"와 같은 지우기 — 영업 기록과의 연결도 끊고, 지도 자리(매체 ID)는 영업 기록이 이어받는다(090).
        partners_service._delete_store(db, store)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(lead)
    return {"lead": serialize(lead), "storeCode": code}


def delete_lead(db: Session, lead_id: str) -> None:
    lead = _get(db, lead_id)
    if lead.from_store and lead.store is not None:
        # 매장 등록에서 생긴 줄은 매장의 거울 — 줄만 지우면 목록을 열 때 다시 생겨서 매장까지 지운다(줄은 _delete_store 가 같이 지운다).
        store = lead.store
        what = _store_history(db, store)
        if what:
            raise HTTPException(
                status_code=409,
                detail=f"{store.store_code or ''} 매장에 {what} 기록이 있어 지울 수 없어요. 매장에서 비공개로 바꿔 주세요.",
            )
        partners_service._delete_store(db, store)
        db.commit()
        return
    _drop_media(db, lead)  # 지도 줄도(090) — 협업 확정 매장이 이어받은 줄은 매장 것이라 그대로
    db.delete(lead)
    db.commit()


def _store_history(db: Session, store) -> str | None:
    """매장을 지우면 함께 사라지는 기록 — 콜라보 참여 · 수정 요청. 없으면 None."""
    joined = db.query(func.count(CollabParticipant.id)).filter(CollabParticipant.store_id == store.id).scalar() or 0
    requests = db.query(func.count(PartnersStoreRequest.id)).filter(PartnersStoreRequest.store_id == store.id).scalar() or 0
    return " · ".join(t for t, n in (("콜라보 참여", joined), ("수정 요청", requests)) if n) or None


# ── 매장 등록 → 영업 기록(122) ─────────────────────────────────────────
# 매장 관리는 연결 회원으로 나뉜다: 회원이 연결된 매장은 협업 확정 매장 탭, 아닌 매장은 영업 기록 탭.
# 영업 기록 줄이 없는 매장(매장 등록으로 바로 만든 매장)은 매장 값으로 줄을 만든다. 이 줄은 매장을 따라가는 거울이라
# 업체명 · 주소 · 매장 정보는 매장에서 고치고(follow_store), 지도엔 따로 뜨지 않으며(sync_lead_media), 매장을 지우면 같이 지운다.


def lead_from_store(db: Session, store) -> CollabLead:
    """매장 값으로 영업 기록 줄을 만든다(커밋은 부르는 쪽에서). 만든 때 · 고친 때는 매장 것."""
    now = datetime.now(timezone.utc)
    lead = CollabLead(
        id=uuid.uuid4(),
        name=store.name,
        from_store=True,
        biz_type=store.store_type.name if store.store_type else None,
        store_type_id=store.store_type_id,
        sort_order=(db.query(func.max(CollabLead.sort_order)).scalar() or 0) + 1,
        created_at=store.created_at or now,
    )
    lead.store_id = store.id
    lead.store = store
    follow_store(lead, store)
    lead.updated_at = store.updated_at or now
    db.add(lead)
    db.flush()
    return lead


def _stores_without_lead(db: Session) -> list:
    return (
        db.query(PartnersStore)
        .filter(~PartnersStore.members.any(), ~exists().where(CollabLead.store_id == PartnersStore.id))
        .order_by(PartnersStore.created_at)
        .all()
    )


def ensure_store_leads(db: Session) -> int:
    """회원 연결 전인데 영업 기록 줄이 없는 매장에 줄을 만든다 — 매장 등록으로 바로 만든 매장, 연결 회원을 모두 끊은 매장,
    회원 탈퇴로 연결이 사라진 매장이 영업 기록 탭에 보이게. 만든 줄 수를 돌려준다(대개 0 — 그땐 아무것도 쓰지 않는다)."""
    if not _stores_without_lead(db):
        return 0
    # 목록을 동시에 연 요청이 같은 매장에 줄을 두 번 만들지 않게 잠그고 다시 본다.
    db.execute(text("SELECT pg_advisory_xact_lock(122)"))
    stores = _stores_without_lead(db)
    for store in stores:
        lead_from_store(db, store)
    db.commit()
    return len(stores)


# ── 협업 확정 매장 → 영업 기록(2026-11-25 사용자) ─────────────────────
# "수정 요청을 반영하면 협업 확정 매장이랑 영업 기록 둘 다 바뀌게" — 확정한 뒤로는 매장 값이 기준이다.
# 매장을 고치면(어드민 매장 수정 · 수정 요청 처리 완료) 그 영업 기록의 업체명 · 주소 · 위치 · 매장 정보(092)를 매장 값으로 다시 적고,
# 영업 기록 화면에서는 이 칸들을 고치지 않는다(update_lead 가 버린다). 매장 사진은 예전처럼 확정할 때 한 번만 옮긴다.
# 매장이 비공개면 지도엔 영업 기록이 대신 뜨는데(090), 이렇게 맞춰 둬야 옛 이름 · 주소로 뜨지 않는다.

STORE_OWNED_KEYS = ("name", "address", "storeInfo", "location")


def _without_store_owned(lead: CollabLead, data: dict) -> dict:
    """협업 확정한 기록에 저장할 값 — 매장이 가진 칸은 빼고, 추가 항목 안 지번주소 · 상세 주소는 지금 값 그대로."""
    out = {k: v for k, v in data.items() if k not in STORE_OWNED_KEYS}
    if isinstance(out.get("custom"), dict):
        custom = dict(out["custom"])
        now = lead.custom or {}
        for key in (LOT_ADDRESS_KEY, LOT_DETAIL_KEY):
            if key in now:
                custom[key] = now[key]
            else:
                custom.pop(key, None)
        out["custom"] = custom
    return out


def _store_owned_values(lead: CollabLead) -> tuple:
    return (
        lead.name,
        lead.address,
        dict(lead.custom or {}),
        lead.latitude,
        lead.longitude,
        lead.city,
        lead.district,
        dict(lead.store_info or {}),
    )


def follow_store(lead: CollabLead, store) -> bool:
    """매장 값을 영업 기록에 적는다(커밋은 부르는 쪽에서). 바뀐 게 있으면 True — 그때만 수정 시각을 고친다.

    주소는 영업 기록이 쓰던 칸에 — "주소" 칸을 썼으면 주소 + 상세 주소를 그 칸에(확정 때 통째로 옮긴 것과 같은 모양),
    지번주소로 확정했으면 지번주소 · 상세 주소 칸에.
    """
    before = _store_owned_values(lead)
    lead.name = store.name
    address = (store.address or "").strip()
    detail = (store.address_detail or "").strip()
    custom = dict(lead.custom or {})
    if (lead.address or "").strip() or not str(custom.get(LOT_ADDRESS_KEY) or "").strip():
        lead.address = " ".join(t for t in (address, detail) if t)[:300] or None
    else:
        custom[LOT_ADDRESS_KEY] = address
        if detail:
            custom[LOT_DETAIL_KEY] = detail
        else:
            custom.pop(LOT_DETAIL_KEY, None)
        lead.custom = custom
    lead.latitude, lead.longitude = store.latitude, store.longitude
    lead.city, lead.district = store.city, store.district
    info = {
        "status": store.status if store.status in STORE_STATUSES else None,
        "storeTypeId": store.store_type_id,
        "phone": store.phone,
        "ownerName": store.owner_name,
        "mainCustomers": store.main_customers,
        "intro": store.intro,
        "seats": store.seats,
        "hours": copy.deepcopy(store.hours),
        "scope": dict(store.scope or {}),
    }
    lead.store_info = {k: v for k, v in info.items() if v not in (None, "", [], {})}  # 비운 값은 넣지 않는다(092)
    changed = _store_owned_values(lead) != before
    if changed:
        lead.updated_at = datetime.now(timezone.utc)
    return changed


# ── 광고주 지도(090) ────────────────────────────────────────────────────
# 2026-11-13 사용자: "협업 확정과 관련없이 매장 관리 안에 있는 매장이라면 지도에서 다 뜨게" — 영업 기록도 매체 찾기 콜라보 탭 ·
# 광고주 매장 찾기(/partners/find)에 매장처럼 뜬다. 위치는 화면이 카카오 지도로 찾아 보낸다(서버 주소 검색은 키가 없거나 층 · 호수를 못 읽는다).
# 광고주 쪽엔 업체명 · 매장 유형 · 주소 · 위치 · 매장 사진만 — 담당자 · 연락처 · 대화 · 영업 등급 같은 영업 칸은 보내지 않는다.


def _set_location(lead: CollabLead, loc: dict) -> None:
    """_location_of 로 고른 값을 영업 기록 위치로(비어 있으면 그대로 둔다)."""
    if not loc:
        return
    lead.latitude = Decimal(str(loc["latitude"]))
    lead.longitude = Decimal(str(loc["longitude"]))
    lead.city = loc.get("city")
    lead.district = loc.get("district")


def _clear_location(lead: CollabLead) -> None:
    lead.latitude = lead.longitude = lead.city = lead.district = None


def _apply_location(lead: CollabLead, data: dict, prev_address: str | None) -> None:
    """저장할 때 위치 — 화면이 찾아 보낸 값(location)을 쓴다. 못 찾았는데 주소가 바뀌었으면 지운다(옛 자리에 핀이 남지 않게)."""
    loc = _location_of(data.get("location"))
    if loc:
        _set_location(lead, loc)
    elif _store_address_of(lead)[0] != (prev_address or ""):
        _clear_location(lead)


def _lead_location(lead: CollabLead) -> dict:
    """영업 기록 위치 → 매장 값 모양(협업 확정 때 화면이 위치를 못 보냈으면 이걸로)."""
    if lead.latitude is None or lead.longitude is None:
        return {}
    out: dict = {"latitude": float(lead.latitude), "longitude": float(lead.longitude)}
    for key in ("city", "district"):
        if getattr(lead, key):
            out[key] = getattr(lead, key)
    return out


def _public_photos(lead: CollabLead) -> list[dict]:
    """광고주에게 보일 사진 — 어드민 전용 분류(메뉴)는 빼고, 메모는 영업 메모일 수 있어 보내지 않는다."""
    return [
        {**p, "memo": "", "uploadedAt": None}
        for p in photos_of(lead)
        if p["kind"] not in partners_service.ADMIN_ONLY_PHOTO_KINDS
    ]


def _cover_urls(lead: CollabLead) -> list[str]:
    """분류별 대표 사진(분류 순) — 매장의 cover_urls 와 같은 규칙."""
    covers = {p["kind"]: p["url"] for p in _public_photos(lead) if p["cover"]}
    return [covers[k] for k in partners_service.PHOTO_KINDS if k in covers]


def _drop_media(db: Session, lead: CollabLead) -> None:
    m = db.get(Media, lead.media_id) if lead.media_id else None
    lead.media_id = None
    db.flush()
    if m is not None:
        db.delete(m)
        db.flush()


def sync_lead_media(db: Session, lead: CollabLead) -> None:
    """영업 기록을 지도용 media 줄에 맞춘다(커밋은 부르는 쪽에서). 위치가 있고 협업 확정 매장이 지도에 떠 있지 않을 때만 뜬다.

    확정 매장이 지도에 뜨면(공개 + 위치) 매장이 이 줄(매체 ID)을 이어받는다 — partners_service.sync_media.
    """
    lead.store_type_id = _lead_store_type(db, lead)
    if is_closed(lead):
        _drop_media(db, lead)  # 폐업 — 지도에서 뺀다
        return
    store = lead.store
    if lead.from_store and store is not None:
        # 매장 등록에서 생긴 줄 — 지도엔 매장 공개 상태대로만(매장이 비공개면 영업 기록으로도 뜨지 않는다).
        _drop_media(db, lead)
        return
    if store is not None and partners_service.on_map(store):
        if store.media_id is None:
            partners_service.sync_media(db, store)  # 매장이 이 줄을 이어받는다
        _drop_media(db, lead)
        return
    if lead.latitude is None or lead.longitude is None:
        _drop_media(db, lead)
        return
    m = db.get(Media, lead.media_id) if lead.media_id else None
    if m is None:
        m = Media(media_id=ms._next_media_id(db, PARTNERS_MEDIA_CATEGORY))
        db.add(m)
        db.flush()
        lead.media_id = m.media_id
    address, address_detail = _store_address_of(lead)
    partners_service.fill_media(
        db,
        m,
        name=lead.name,
        address=address or None,
        address_detail=address_detail,
        city=lead.city,
        district=lead.district,
        latitude=lead.latitude,
        longitude=lead.longitude,
        description=None,
        image_urls=_cover_urls(lead),
    )


def serialize_public(lead: CollabLead, *, pricing: bool = False) -> dict:
    """지도에 뜬 영업 기록 → 광고주 매장 모양(partners_service.serialize 와 같은 칸). 영업 칸(담당자 · 연락처 · 메모 · 영업 등급)은 넣지 않는다.
    unconfirmed — 협업 확정 전 매장(등급 · 금액이 아직 없어 "금액 협의")."""
    address, address_detail = _store_address_of(lead)
    images = _public_photos(lead)
    out = dict(
        id=str(lead.id),
        storeCode=None,
        mediaId=lead.media_id,
        name=lead.name,
        storeTypeId=lead.store_type_id,
        storeType=lead.store_type.name if lead.store_type else None,
        address=address,
        addressDetail=address_detail,
        city=lead.city,
        district=lead.district,
        latitude=float(lead.latitude) if lead.latitude is not None else None,
        longitude=float(lead.longitude) if lead.longitude is not None else None,
        imageUrls=[p["url"] for p in images],
        images=images,
        phone=None,
        ownerName=None,
        mainCustomers=None,
        intro=None,
        seats=None,
        scope={},
        businessHours=None,
        hours=None,
        status="active",
        unconfirmed=True,
        createdAt=_iso(lead.created_at) or None,
        updatedAt=_iso(lead.updated_at) or None,
    )
    if pricing:
        out.update(collabGrade=None, collabFee=None)
    return out


def list_public(db: Session, *, keyword: str | None = None, city: str | None = None, pricing: bool = False) -> list[dict]:
    """광고주 매장 찾기 목록에 붙일 영업 기록 — 지도에 떠 있는 것만(원본 순서). 검색은 업체명 · 주소 · 구군만."""
    q = db.query(CollabLead).filter(CollabLead.media_id.isnot(None))
    kw = (keyword or "").strip()
    if kw:
        like = f"%{kw}%"
        q = q.filter(or_(CollabLead.name.ilike(like), CollabLead.address.ilike(like), CollabLead.district.ilike(like)))
    if city:
        q = q.filter(CollabLead.city == city)
    return [serialize_public(r, pricing=pricing) for r in q.order_by(CollabLead.sort_order).all()]


def get_public(db: Session, key: str, *, pricing: bool = False) -> dict | None:
    """영업 기록 id(UUID) 또는 지도 매체 ID(CF-0001) — 지도에 떠 있는 것만, 아니면 None."""
    try:
        lead = db.get(CollabLead, uuid.UUID(key))
    except ValueError:
        lead = db.query(CollabLead).filter(CollabLead.media_id == key).first()
    if lead is None or lead.media_id is None:
        return None
    return serialize_public(lead, pricing=pricing)


# ── 원본 영업 앱 파일 가져오기 ──────────────────────────────────────────


def import_source(db: Session, settings_file: dict, records_file: dict) -> dict:
    """sales_settings · sales_records 내보내기(JSON: {table, columns, rows}) → 칸 설정 + 영업 기록.

    같은 원본 id 는 덮어쓴다(다시 가져와도 두 번 생기지 않는다). 원본 행 전체는 source_data 에 그대로 남긴다.
    가져온 뒤 모든 줄을 원본 모양으로 되돌려(to_source) 원본과 칸 하나하나 같은지 확인한 결과를 돌려준다.
    """
    settings_rows = settings_file.get("rows") or []
    if settings_rows:
        data = settings_rows[0].get("data") or {}
        setting = _setting(db) or CollabLeadSetting(id=1)
        setting.columns = list(data.get("columns") or [])
        setting.custom_fields = list(data.get("customFields") or [])
        setting.updated_at = datetime.now(timezone.utc)
        db.add(setting)

    created = updated = 0
    touched: list[CollabLead] = []
    rows = records_file.get("rows") or []
    for index, row in enumerate(rows):
        data = row.get("data") or {}
        source_id = str(data.get("id") or row.get("id") or "").strip()
        if not source_id:
            raise HTTPException(status_code=400, detail=f"{index + 1}번째 줄에 원본 id 가 없어요.")
        lead = db.query(CollabLead).filter(CollabLead.source_id == source_id).one_or_none()
        if lead:
            updated += 1
        else:
            lead = CollabLead(id=uuid.uuid4(), source_id=source_id)
            db.add(lead)
            created += 1
        prev_address = _store_address_of(lead)[0]
        _apply(lead, data, raw=True)
        if _store_address_of(lead)[0] != prev_address:
            _clear_location(lead)  # 주소가 바뀌면 옛 위치는 버린다(090) — 화면에서 다시 저장하면 새로 찾는다
        touched.append(lead)
        lead.sort_order = index + 1
        lead.source_data = row
        lead.created_at = _parse_dt(data.get("createdAt")) or _parse_dt(row.get("created_at")) or datetime.now(timezone.utc)
        lead.updated_at = _parse_dt(data.get("updatedAt")) or _parse_dt(row.get("updated_at")) or lead.created_at
    db.flush()
    for lead in touched:
        sync_lead_media(db, lead)  # 이름 · 주소가 바뀌었으면 지도 줄도
    db.commit()

    mismatches = verify_against_source(db, rows)
    return {"created": created, "updated": updated, "total": len(rows), "mismatches": mismatches}


def verify_against_source(db: Session, rows: list[dict]) -> list[str]:
    """가져온 줄을 원본 data 와 칸마다 비교 — 다른 칸을 "원본id.칸" 으로 돌려준다(비어 있으면 모두 같다)."""
    problems: list[str] = []
    for row in rows:
        data = row.get("data") or {}
        source_id = str(data.get("id") or row.get("id"))
        lead = db.query(CollabLead).filter(CollabLead.source_id == source_id).one_or_none()
        if not lead:
            problems.append(f"{source_id}: 없음")
            continue
        back = to_source(lead)
        for key in sorted(set(data) | set(back)):
            a, b = data.get(key), back.get(key)
            if key in ("createdAt", "updatedAt"):
                same = _parse_dt(a) == _parse_dt(b)
            else:
                same = a == b
            if not same:
                problems.append(f"{source_id}.{key}")
    return problems
