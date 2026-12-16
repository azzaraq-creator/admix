"""제휴사 카카오톡(브랜드메시지 · 알림톡) — 공용 규칙과 콜라보 · 매장 안내.

안내: 사업자등록증 인증 결과 · 매장 정보 수정 반영 · 콜라보 최종 확정 요청 · 매장 계약서 서명 요청 · 콜라보 진행 안내(공지).
문구는 상황별 템플릿(kakao_template_service)에서 가져온다 — 기본 문구는 같은 안내 메일과 같은 말이고, 어드민 메일 · 카카오톡 메뉴에서 고치거나 끌 수 있다.
여기서는 템플릿에 넣을 값(긴 값 줄이기 포함) · 받는 사람 · 버튼 주소 · 보내기를 맡는다.
새 콜라보 소식(collab_open_kakao)도 send_at · build_message 를 여기서 쓴다.

다섯 가지는 기본이 "안내"(순수 정보성) — 본문만 보내고 밤에도 바로 보낸다.
어드민에서 "광고"로 바꾸면 끝에 수신거부 · 문의 줄이 붙고 20:50 ~ 08:00 엔 다음 08:00 으로 예약한다.
받는 사람: 마케팅 정보를 카카오톡으로 받겠다고 한(marketing_consent · marketing_sms) 활동 중 제휴사 회원 — 메일은 동의와 상관없이 가고,
카톡은 그중 동의한 회원에게 더 간다. admix 채널 친구에게만 간다(targeting I) — 친구가 아니면 솔라피 발송 내역에 실패로 남고 문자로 대신 보내지 않는다.
솔라피 키가 없으면(로컬 기본) 아무것도 안 한다.

알림톡(kakao_template_service.ALIMTALK)으로 바뀐 상황은 정보성이라 동의 · 채널 친구와 상관없이 휴대폰 번호가 있는
활동 중 제휴사 회원에게 가고, 밤에도 바로 간다. 알림톡이 안 가면 발신번호(SOLAPI_FROM)가 있을 때만 문자로 대신 보낸다.
"""
from __future__ import annotations

import logging
import threading
from collections.abc import Iterable
from datetime import date, datetime, time, timedelta, timezone

from src.services import kakao_template_service as kt
from src.services.kakao_template_service import CONTACT, OPT_OUT, Rendered  # noqa: F401 — 다른 모듈 · 테스트도 여기서 씀
from src.utils import solapi

logger = logging.getLogger(__name__)

KST = timezone(timedelta(hours=9))
QUIET_FROM = time(20, 50)
QUIET_UNTIL = time(8, 0)

# 글자 수 한도가 있어 긴 값만 줄인다(매장 수정 내용 · 반려 사유).
VALUE_MAX_LEN = 60
REASON_MAX_LEN = 300
MAX_CHANGES = 5

# (받을 번호들, 본문, 버튼 이름, 버튼 주소)
Job = tuple[list[str], str, str, str]


def send_at(now: datetime) -> datetime | None:
    """광고를 보낼 수 없는 시간(20:50 ~ 08:00)이면 다음 08:00(KST), 아니면 None(바로)."""
    k = now.astimezone(KST)
    if QUIET_UNTIL <= k.time() < QUIET_FROM:
        return None
    day = k.date() if k.time() < QUIET_UNTIL else k.date() + timedelta(days=1)
    return datetime.combine(day, QUIET_UNTIL, tzinfo=KST)


def phone_of(user, key: str | None = None) -> str:
    """카톡으로 받을 번호(숫자만) — 활동 중 제휴사 회원의 휴대폰. 브랜드메시지는 마케팅 정보를 카카오톡으로 받는 회원만,
    알림톡으로 보내는 상황(key)은 동의와 상관없이."""
    if user is None or user.member_category != "partner" or user.status != "active":
        return ""
    if not (key and kt.alimtalk(key)) and not (user.marketing_consent and user.marketing_sms):
        return ""
    digits = solapi.phone_digits(user.phone)
    return digits if digits.startswith("01") else ""


def phones_of(users: Iterable, key: str | None = None) -> list[str]:
    out: list[str] = []
    for u in users:
        phone = phone_of(u, key)
        if phone and phone not in out:
            out.append(phone)
    return out


def _short(text: str | None, max_len: int) -> str:
    t = " ".join((text or "").split())
    return t if len(t) <= max_len else t[: max_len - 1].rstrip() + "…"


def _link(path: str) -> str:
    from src.config import get_settings
    from src.services import button_link

    return button_link.full(get_settings().email_link_base, path)


# ── 안내 본문 — 템플릿에 값을 채운다. 꺼 둔 상황이면 None ─────────────────────


def biz_result_text(status: str, reason: str | None, business_name: str | None) -> tuple[Rendered | None, str]:
    """(글, 버튼 주소 경로) — 제휴사 사업자등록증 인증 완료 · 반려. 경로는 어드민 템플릿의 버튼 주소."""
    from src.services import biz_license_mail as b

    if status == "verified":
        r = kt.render("biz_verified", {})
    else:
        values = {"반려사유": _short(reason, REASON_MAX_LEN) or b.NO_REASON, "상호": business_name or ""}
        r = kt.render("biz_rejected", values)
    return r, (r.path if r else "")


def store_request_text(store_name: str, changes: list[tuple[str, str, str | None]]) -> Rendered | None:
    """매장 정보 수정 요청 반영 — 수정 내용은 앞 다섯 개까지, 담당자 답은 메일에만."""
    lines = [
        f"{i}. {label} : {_short(value, VALUE_MAX_LEN)}" for i, (label, value, _) in enumerate(changes[:MAX_CHANGES], 1)
    ]
    if len(changes) > MAX_CHANGES:
        lines.append(f"외 {len(changes) - MAX_CHANGES}건")
    return kt.render("store_edit", {"매장명": store_name, "수정내용": "\n".join(lines)})


def confirm_request_text(
    store_name: str, brand_name: str, campaign: str, due: datetime, collab_id: str = ""
) -> Rendered | None:
    """콜라보 최종 확정 요청."""
    from src.services import collab_confirm_mail as cf

    values = {"매장명": store_name, "브랜드명": brand_name, "콜라보명": campaign, "확정기한": cf.due_text(due)}
    return kt.render("confirm_request", values, link_values={kt.V_COLLAB_ID.name: collab_id})


def contract_sign_text(
    store_name: str, brand_name: str, campaign: str, period: tuple[date | None, date | None], token: str = ""
) -> Rendered | None:
    """매장 계약서 서명 요청 — 콜라보 기간이 없으면 그 줄은 빠진다."""
    from src.services import collab_contract_mail as ct

    start, end = period
    values = {
        "매장명": store_name,
        "브랜드명": brand_name,
        "콜라보명": campaign,
        "콜라보기간": ct.span_text(start, end) if start and end else "",
    }
    return kt.render("contract_sign", values, link_values={kt.V_CONTRACT.name: token})


def notice_text(
    store_names: list[str], brand_name: str, campaign: str, notice_title: str, created_at: datetime, collab_id: str = ""
) -> Rendered | None:
    """콜라보 공지."""
    from src.services import collab_notice_mail as n

    values = {
        "매장명": ", ".join(store_names),
        "브랜드명": brand_name,
        "콜라보명": campaign,
        "공지제목": notice_title,
        "등록일시": n.when_text(created_at),
    }
    return kt.render("notice", values, link_values={kt.V_COLLAB_ID.name: collab_id})


# ── 줄 세우기 — 메일 모듈이 저장 뒤 받는 사람을 정할 때 부른다 ───────────────────


def _image(r: Rendered) -> str | None:
    return r.image_url if r.image_mode == "upload" else None


def queue_biz_result(user, status: str, reason: str | None, business_name: str | None) -> None:
    phones = phones_of([user], "biz_verified" if status == "verified" else "biz_rejected")
    if not phones:
        return
    r, _ = biz_result_text(status, reason, business_name)
    if r is not None:
        queue_rendered("biz-result", [(phones, r)])


def queue_store_request(user, store_name: str, changes: list[tuple[str, str, str | None]]) -> None:
    phones = phones_of([user], "store_edit")
    if not (phones and changes):
        return
    r = store_request_text(store_name, changes)
    if r is not None:
        queue_rendered("store-request", [(phones, r)])


def queue_confirm_request(jobs: list[tuple[list, tuple]]) -> None:
    """jobs: (받을 회원들, (매장명, 브랜드명, 콜라보명, 확정 기한, 콜라보 id))."""
    out: list[tuple[list[str], Rendered]] = []
    for users, (store_name, brand_name, campaign, due, collab_id) in jobs:
        phones = phones_of(users, "confirm_request")
        r = confirm_request_text(store_name, brand_name, campaign, due, collab_id) if phones else None
        if r is not None:
            out.append((phones, r))
    queue_rendered("confirm-request", out)


def queue_contract_sign(jobs: list[tuple[list, tuple]]) -> None:
    """jobs: (받을 회원들, (매장명, 브랜드명, 콜라보명, (시작일, 종료일), 서명 토큰))."""
    out: list[tuple[list[str], Rendered]] = []
    for users, (store_name, brand_name, campaign, period, token) in jobs:
        phones = phones_of(users, "contract_sign")
        r = contract_sign_text(store_name, brand_name, campaign, period, token) if phones else None
        if r is not None:
            out.append((phones, r))
    queue_rendered("contract-sign", out)


def queue_notice(
    stores_of: list[tuple[object, list[str]]], info: tuple[str, str, str, datetime, str]
) -> None:
    """stores_of: (회원, 그 회원의 확정 매장 이름들) — 같은 번호는 한 번. info: (브랜드명, 콜라보명, 공지 제목, 등록 일시, 콜라보 id)."""
    brand_name, campaign, notice_title, created_at, collab_id = info
    out: list[tuple[list[str], Rendered]] = []
    seen: set[str] = set()
    for user, store_names in stores_of:
        phone = phone_of(user, "notice")
        if not phone or phone in seen:
            continue
        seen.add(phone)
        r = notice_text(store_names, brand_name, campaign, notice_title, created_at, collab_id)
        if r is None:
            return
        out.append(([phone], r))
    queue_rendered("notice", out)


# ── 보내기 ────────────────────────────────────────────────────────────────


def build_message(phone: str, text: str, *, button: str, link: str, pfid: str, image_id: str | None = None) -> dict:
    """브랜드메시지 자유형 한 건 — 사진이 있으면 이미지형(사진을 눌러도 버튼 주소로), 버튼은 웹 링크 하나."""
    bms: dict = {"targeting": "I", "chatBubbleType": "IMAGE" if image_id else "TEXT"}
    if image_id:
        bms["imageId"] = image_id
        if link:
            bms["imageLink"] = link
    if link:
        bms["buttons"] = [{"linkType": "WL", "name": button, "linkMobile": link, "linkPc": link}]
    return {"to": phone, "type": "BMS_FREE", "text": text, "kakaoOptions": {"pfId": pfid, "bms": bms}}


def ata_message(phone: str, r: Rendered) -> dict:
    """알림톡 한 건 — 등록 템플릿에 변수만 채운다. 발신번호가 있으면 알림톡이 안 갈 때 문자로 대신 보낸다."""
    from src.config import get_settings

    settings = get_settings()
    sender = solapi.phone_digits(settings.solapi_from)
    opts = {"pfId": settings.solapi_pfid, "templateId": r.alimtalk, "variables": r.variables, "disableSms": not sender}
    msg: dict = {"to": phone, "type": "ATA", "kakaoOptions": opts}
    if sender:
        msg["from"] = sender
    return msg


def queue_rendered(kind: str, items: list[tuple[list[str], Rendered]]) -> None:
    """(받을 번호들, 채운 글) — 알림톡 템플릿이 있는 글은 알림톡으로, 나머지는 브랜드메시지로 백그라운드에서 보낸다."""
    items = [(phones, r) for phones, r in items if phones]
    ata = [(phones, r) for phones, r in items if r.alimtalk]
    bms = [(phones, r) for phones, r in items if not r.alimtalk]
    if ata and solapi.enabled():
        threading.Thread(target=send_alimtalk, args=(kind, ata), name=f"alimtalk-{kind}", daemon=True).start()
    if bms:
        last = bms[-1][1]
        jobs = [(phones, r.text, r.button, _link(r.path)) for phones, r in bms]
        queue(kind, jobs, image_url=_image(last), ad=last.ad)


def send_alimtalk(kind: str, items: list[tuple[list[str], Rendered]]) -> None:
    from src.config import get_settings

    test_to = solapi.phone_digits(get_settings().solapi_test_to)
    messages = [ata_message(phone, r) for phones, r in items for phone in ([test_to] if test_to else phones)]
    try:
        result = solapi.send_many(messages)
        group = result.get("groupInfo") or {}
        logger.info(
            "알림톡(%s) %d건 접수 그룹=%s 접수 실패=%s",
            kind,
            len(messages),
            group.get("groupId"),
            (group.get("count") or {}).get("registeredFailed"),
        )
    except Exception:
        logger.exception("알림톡(%s) 보내기 실패", kind)


def queue(kind: str, jobs: list[Job], *, image_url: str | None = None, ad: bool = True) -> None:
    """백그라운드로 보낸다. 키가 없거나 받을 번호가 없으면 아무것도 안 한다."""
    jobs = [j for j in jobs if j[0]]
    if jobs and solapi.enabled():
        _dispatch(kind, jobs, image_url, ad)


def _dispatch(kind: str, jobs: list[Job], image_url: str | None = None, ad: bool = True) -> None:
    threading.Thread(target=send, args=(kind, jobs, image_url, ad), name=f"kakao-{kind}", daemon=True).start()


def send(kind: str, jobs: list[Job], image_url: str | None = None, ad: bool = True) -> None:
    """광고면 밤(20:50 ~ 08:00)엔 08:00 으로 예약, 안내면 바로."""
    from src.config import get_settings

    settings = get_settings()
    image_id = None
    if image_url:
        try:
            image_id = kt.upload_solapi_image(image_url, name=f"{kind}.jpg")
        except Exception:  # 사진이 안 되면 글만 보낸다
            logger.exception("브랜드메시지(%s) 사진 올리기 실패 — 글만 보냄", kind)
    test_to = solapi.phone_digits(settings.solapi_test_to)
    messages = [
        build_message(
            phone,
            text,
            button=button,
            link=link,
            pfid=settings.solapi_pfid,
            # 이미지형은 글이 짧아야 해서(400자 · 줄바꿈 29번) 값이 길어 넘친 건은 글만.
            image_id=image_id if image_id and kt.fits_image(text) else None,
        )
        for phones, text, button, link in jobs
        for phone in ([test_to] if test_to else phones)
    ]
    when = send_at(datetime.now(timezone.utc)) if ad else None
    try:
        result = solapi.send_many(messages, scheduled_at=when)
        group = result.get("groupInfo") or {}
        logger.info(
            "브랜드메시지(%s) %d건 접수(%s) 그룹=%s 접수 실패=%s",
            kind,
            len(messages),
            when.isoformat() if when else "바로",
            group.get("groupId"),
            (group.get("count") or {}).get("registeredFailed"),
        )
    except Exception:
        logger.exception("브랜드메시지(%s) 보내기 실패", kind)
