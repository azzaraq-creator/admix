"""콜라보 공지 알림 메일 — 어드민이 콜라보 공지를 올렸을 때 그 콜라보에 확정한 매장의 회원에게.

제목 · 본문 · 버튼(이름 · 색 · 모양)은 어드민 메일 템플릿(notice) — 기본은 아래 상수로 만들고 버튼은 단색 보라.
카카오톡(partner_kakao)은 알림톡 — 카카오에 등록한 문구(매장명 · 브랜드명 · 콜라보명 · 보낸 일시, 버튼 "메시지 보기")라 공지 제목은 들어가지 않는다.
공지 내용은 넣지 않는다 — 화면에서 읽고 "확인했어요"를 눌러야 어드민이 확인을 본다.
버튼은 콜라보 상세 진행 안내함의 공지 탭(/partners/collabs/<id>?tab=notices).

받는 사람: 그 콜라보에 확정(confirmed)한 매장에 연결된 활동 중 제휴사 회원. 메일 · 알림톡 모두 마케팅 수신 동의와 상관없이
(알림톡은 휴대폰 번호가 있는 회원).
한 사람이 같은 콜라보에 매장 여럿으로 확정했으면 공지 하나에 한 통(매장명은 "A, B"). 저장(commit)이 끝난 뒤 notify_notice 를 부른다.
"""
from __future__ import annotations

import logging
import threading
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from src.models.collab import CollabNotice
from src.services import mail_template_service

logger = logging.getLogger(__name__)

KST = timezone(timedelta(hours=9))
_WEEKDAYS = "월화수목금토일"

LEAD = "참여하신 콜라보의 admix 담당자가 매장에 메시지를 보냈습니다."
AFTER = ("메시지는 콜라보 화면에서 보실 수 있습니다. 읽으신 뒤 [확인했어요]를 눌러 주세요.",)
LINK_LABEL = "메시지 보기"


def title_of(campaign: str) -> str:
    return f"[admix] <{campaign}> 콜라보 진행 안내가 등록되었습니다"


def when_text(at: datetime) -> str:
    """등록 일시 — "12월 10일(목) 15:40"(KST)."""
    k = at.astimezone(KST)
    return f"{k.month}월 {k.day}일({_WEEKDAYS[k.weekday()]}) {k:%H:%M}"


def build_notice_email(
    store_names: list[str],
    brand_name: str,
    campaign: str,
    notice_title: str,
    created_at: datetime,
    *,
    base: str,
    collab_id: str,
    to: str = "",
) -> tuple[str, str, str]:
    """(제목, 글 본문, HTML 본문) — 글 · 버튼 모양은 어드민 메일 템플릿(notice)."""
    values = {
        "매장명": ", ".join(store_names),
        "브랜드명": brand_name,
        "콜라보명": campaign,
        "공지제목": notice_title,
        "등록일시": when_text(created_at),
    }
    link_values = {mail_template_service.V_COLLAB_ID.name: collab_id}
    return mail_template_service.build("notice", values, base=base, link_values=link_values, to=to)


def members(notice: CollabNotice) -> list[tuple[object, list[str]]]:
    """(회원, 그 회원의 확정 매장 이름들) — 확정 매장에 연결된 활동 중 제휴사 회원, 한 사람은 한 번."""
    stores_of: dict[object, tuple[object, list[str]]] = {}
    for p in notice.collab.participants:
        if p.status != "confirmed" or p.store is None:
            continue
        for m in p.store.members:
            u = m.user
            if u is None or u.member_category != "partner" or u.status != "active" or not notice.collab.open_to(u):
                continue
            _, names = stores_of.setdefault(u.id, (u, []))
            if p.store.name not in names:
                names.append(p.store.name)
    return list(stores_of.values())


def recipients(notice: CollabNotice) -> list[tuple[str, list[str]]]:
    """(주소, 그 회원의 확정 매장 이름들) — 같은 주소는 한 번."""
    by_email: dict[str, tuple[str, list[str]]] = {}
    for u, store_names in members(notice):
        email = (u.email or "").strip()
        if not email:
            continue
        _, names = by_email.setdefault(email.lower(), (email, []))
        names.extend(n for n in store_names if n not in names)
    return list(by_email.values())


def notify_notice(db: Session, notice: CollabNotice) -> None:
    """올린 공지 하나 — 받는 사람과 내용을 지금 DB에서 정해 백그라운드로 보낸다."""
    c = notice.collab
    if c is None or c.status == "cancelled":
        return
    info = (c.brand_name, c.title, notice.title, notice.created_at, str(c.id))
    to = recipients(notice)
    if to:
        _dispatch(to, info)
    try:
        from src.services import partner_kakao

        partner_kakao.queue_notice(members(notice), info)
    except Exception:
        logger.exception("콜라보 진행 안내 카카오톡을 줄 세우지 못했어요")


def _dispatch(to: list[tuple[str, list[str]]], info: tuple) -> None:
    threading.Thread(target=send_notice_emails, args=(to, info), name="collab-notice-mail", daemon=True).start()


def send_notice_emails(to: list[tuple[str, list[str]]], info: tuple) -> None:
    """받는 사람마다 한 통씩(서로의 주소가 보이지 않게). SMTP 가 없으면 mailer 가 건너뛴다."""
    from src.config import get_settings

    brand_name, campaign, notice_title, created_at, collab_id = info
    base = get_settings().email_link_base
    for email, store_names in to:
        try:
            subject, text, html = build_notice_email(
                store_names, brand_name, campaign, notice_title, created_at, base=base, collab_id=collab_id, to=email
            )
            mail_template_service.send("notice", email, subject, text, html)
        except Exception:
            logger.exception("콜라보 공지 메일 실패 (collab=%s)", collab_id)
