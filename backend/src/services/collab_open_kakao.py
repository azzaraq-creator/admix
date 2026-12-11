"""새 콜라보 소식 카카오 브랜드메시지 — 어드민이 매장 모집을 시작했을 때, 카카오톡으로 받겠다고 한 제휴사에게.

문구 · 버튼 이름 · 사진 방식은 상황별 템플릿 collab_open(kakao_template_service — 어드민 메일 · 카카오톡 메뉴)에서 가져온다.
광고 메시지라 (광고) · 보낸 곳 · 수신거부 방법을 본문에 직접 적는다(카카오가 붙여 주지 않는다 — 템플릿이 붙인다).
admix 채널 친구에게만 간다(targeting I). 친구가 아니면 솔라피 발송 내역에 실패로 남는다.
광고(기본)는 20:50 ~ 08:00 에 보낼 수 없어, 그 사이에 열리면 다음 08:00 으로 예약한다(어드민에서 안내로 바꾸면 바로).
사진은 기본이 콜라보 브랜드 사진 — 없거나 읽지 못하면 글만 보낸다.
같은 내용의 이메일은 collab_open_mail.
"""
from __future__ import annotations

import logging
import uuid
from datetime import date, datetime, timezone

from sqlalchemy import func
from sqlalchemy import true as sa_true
from sqlalchemy.orm import Session

from src.models.user import User
from src.services import kakao_template_service as kt
from src.services.kakao_template_service import bms_jpeg  # noqa: F401 — 테스트도 씀
from src.services.partner_kakao import KST, Rendered, build_message, send_at  # noqa: F401 — KST 는 테스트도 씀
from src.utils import solapi

logger = logging.getLogger(__name__)

_WEEKDAYS = "월화수목금토일"


def _day(d: date) -> str:
    return f"{d.month}월 {d.day}일({_WEEKDAYS[d.weekday()]})"


def period(start: date | str | None, end: date | str | None) -> str:
    """기간 글 — "12월 15일(화) ~ 12월 22일(화)". 날짜(또는 ISO 글)가 하나라도 없으면 빈 글(그 줄은 빠진다)."""
    if not (start and end):
        return ""
    start, end = (date.fromisoformat(d) if isinstance(d, str) else d for d in (start, end))
    return f"{_day(start)} ~ {_day(end)}"


def values(
    brand_name: str,
    campaign: str,
    recruit_start: date | str | None,
    recruit_end: date | str | None,
    start: date | str | None = None,
    end: date | str | None = None,
) -> dict[str, str]:
    """템플릿에 넣을 값 — 모집 기간 · 콜라보 기간이 없으면 그 줄은 빠진다."""
    return {
        "콜라보명": campaign,
        "브랜드명": brand_name,
        "모집기간": period(recruit_start, recruit_end),
        "콜라보기간": period(start, end),
    }


def _ids(only: list[str]) -> list[uuid.UUID]:
    """테스트 콜라보의 고른 회원 id — 비었으면 아무도 안 맞는 id 하나."""
    return [uuid.UUID(str(x)) for x in only] or [uuid.uuid4()]


def recipients(db: Session, only: list[str] | None = None) -> list[str]:
    """마케팅 정보를 카카오톡으로 받는 활동 중 제휴사 회원의 휴대폰 번호(숫자만, 같은 번호는 한 번).
    only(테스트 콜라보의 고른 회원 id)가 있으면 그 회원들 중에서만.
    """
    rows = (
        db.query(User.phone)
        .filter(
            User.member_category == "partner",
            User.status == "active",
            User.marketing_consent.is_(True),
            User.marketing_sms.is_(True),
            func.coalesce(User.phone, "") != "",
        )
        .filter(User.id.in_(_ids(only)) if only is not None else sa_true())
        .order_by(User.created_at)
        .all()
    )
    out: list[str] = []
    for (phone,) in rows:
        digits = solapi.phone_digits(phone)
        if digits.startswith("01") and digits not in out:
            out.append(digits)
    return out


def build_messages(
    phones: list[str], r: Rendered, *, link: str, image_id: str | None, pfid: str
) -> list[dict]:
    if image_id and not kt.fits_image(r.text):
        image_id = None
    return [build_message(phone, r.text, button=r.button, link=link, pfid=pfid, image_id=image_id) for phone in phones]


def queue_collab_open_kakao(background, db: Session, collab: dict) -> None:
    """모집을 시작한 콜라보(어드민 응답 dict)의 브랜드메시지를 줄 세운다. 키가 없거나(로컬 기본) 어드민에서 꺼 두면 아무것도 안 한다."""
    if background is None or not solapi.enabled():
        return
    from src.config import get_settings

    r = kt.render(
        "collab_open",
        values(
            collab["brandName"],
            collab["title"],
            collab.get("recruitStart"),
            collab.get("recruitEnd"),
            collab.get("startDate"),
            collab.get("endDate"),
        ),
        db,
        link_values={kt.V_COLLAB_ID.name: collab["id"]},
    )
    if r is None:
        return
    test_to = solapi.phone_digits(get_settings().solapi_test_to)
    phones = [test_to] if test_to else recipients(db, collab.get("testUserIds"))  # 테스트 콜라보면 고른 회원만
    if not phones:
        return
    background.add_task(send_collab_open_kakao, phones, r, collab["id"], collab.get("brandImageUrl"))


def send_collab_open_kakao(phones: list[str], r: Rendered, collab_id: str, brand_image_url: str | None) -> None:
    from src.config import get_settings

    from src.services import button_link

    settings = get_settings()
    link = button_link.full(settings.email_link_base, r.path)

    image_url = brand_image_url if r.image_mode == "brand" else r.image_url if r.image_mode == "upload" else None
    image_id = None
    if image_url:
        try:
            image_id = kt.upload_solapi_image(image_url, name=f"collab-{collab_id}.jpg")
        except Exception:  # 사진이 안 되면 글만 보낸다
            logger.exception("새 콜라보 브랜드메시지 사진 올리기 실패 — 글만 보냄 (collab=%s)", collab_id)

    messages = build_messages(phones, r, link=link, image_id=image_id, pfid=settings.solapi_pfid)
    when = send_at(datetime.now(timezone.utc)) if r.ad else None
    try:
        result = solapi.send_many(messages, scheduled_at=when)
        count = (result.get("groupInfo") or {}).get("count") or {}
        logger.info(
            "새 콜라보 브랜드메시지 %d건 접수(%s) collab=%s 그룹=%s 접수 실패=%s",
            len(messages),
            when.isoformat() if when else "바로",
            collab_id,
            (result.get("groupInfo") or {}).get("groupId"),
            count.get("registeredFailed"),
        )
    except Exception:
        logger.exception("새 콜라보 브랜드메시지 보내기 실패 (collab=%s)", collab_id)
