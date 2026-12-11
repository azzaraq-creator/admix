"""콜라보 취소 안내 — 광고주가 콜라보를 취소했을 때 그 콜라보에 참여를 확정한 매장의 회원에게 메일 · 카카오톡.

제목 · 본문 · 버튼(이름 · 색 · 모양)은 어드민 메일 템플릿 · 카카오톡 템플릿(collab_cancelled) — 기본은 아래 상수로 같은 말.
버튼은 콜라보 상세(/partners/collabs/<id>) — 매장 화면은 콜라보 상태로 "취소"를 그린다.

받는 사람: 취소할 때 확정(confirmed)이던 매장에 연결된 활동 중 제휴사 회원(공지 알림과 같은 규칙).
메일은 마케팅 수신 동의와 상관없이, 카카오톡은 그중 마케팅 정보를 카카오톡으로 받는 회원에게 더 간다(안내라 밤에도 바로).
한 사람이 같은 콜라보에 매장 여럿으로 확정했으면 한 통(매장명은 "A, B"). 저장(commit)이 끝난 뒤 notify_cancelled 를 부른다.
"""
from __future__ import annotations

import logging
import threading
from datetime import datetime

from src.models.collab import Collab, collab_open_to
from src.services import mail_template_service

logger = logging.getLogger(__name__)

LEAD = "참여를 확정하신 콜라보가 브랜드 사정으로 취소되었습니다."
AFTER = ("궁금하신 점은 admix로 문의해 주세요.",)
LINK_LABEL = "콜라보 보러 가기"


def title_of(campaign: str) -> str:
    return f"[admix] <{campaign}> 콜라보가 취소되었습니다"


def values(store_names: list[str], c: Collab, cancelled_at: datetime) -> dict[str, str]:
    """템플릿에 넣을 값 — 콜라보 기간이 없으면 그 줄은 빠진다."""
    from src.services.collab_notice_mail import when_text
    from src.services.collab_open_kakao import period

    return {
        "매장명": ", ".join(store_names),
        "브랜드명": c.brand_name or "",
        "콜라보명": c.title or "",
        "콜라보기간": period(c.start_date, c.end_date),
        "취소일시": when_text(cancelled_at),
    }


def build_cancelled_email(vals: dict[str, str], *, base: str, collab_id: str, to: str = "") -> tuple[str, str, str]:
    """(제목, 글 본문, HTML 본문) — 글 · 버튼 모양은 어드민 메일 템플릿(collab_cancelled)."""
    link_values = {mail_template_service.V_COLLAB_ID.name: collab_id}
    return mail_template_service.build("collab_cancelled", vals, base=base, link_values=link_values, to=to)


def members(c: Collab) -> list[tuple[object, list[str]]]:
    """(회원, 그 회원의 확정 매장 이름들) — 확정 매장에 연결된 활동 중 제휴사 회원, 한 사람은 한 번."""
    stores_of: dict[object, tuple[object, list[str]]] = {}
    for p in c.participants:
        if p.status != "confirmed" or p.store is None:
            continue
        for m in p.store.members:
            u = m.user
            if u is None or u.member_category != "partner" or u.status != "active" or not collab_open_to(c, u):
                continue
            _, names = stores_of.setdefault(u.id, (u, []))
            if p.store.name not in names:
                names.append(p.store.name)
    return list(stores_of.values())


def notify_cancelled(c: Collab, cancelled_at: datetime) -> None:
    """취소한 콜라보 하나 — 받는 사람과 내용을 지금 DB에서 정해 백그라운드로 보낸다. 실패해도 취소는 그대로."""
    try:
        people = members(c)
        if not people:
            return
        jobs = [(u, values(names, c, cancelled_at)) for u, names in people]
        mails: dict[str, tuple[str, dict[str, str]]] = {}
        for u, vals in jobs:
            email = (u.email or "").strip()
            if email and email.lower() not in mails:
                mails[email.lower()] = (email, vals)
        if mails:
            threading.Thread(
                target=send_cancelled_emails,
                args=(list(mails.values()), str(c.id)),
                name="collab-cancel-mail",
                daemon=True,
            ).start()
        _queue_kakao(jobs, str(c.id))
    except Exception:
        logger.exception("콜라보 취소 안내를 줄 세우지 못했어요 (collab=%s)", c.id)


def send_cancelled_emails(to: list[tuple[str, dict[str, str]]], collab_id: str) -> None:
    """받는 사람마다 한 통씩(서로의 주소가 보이지 않게). SMTP 가 없으면 mailer 가 건너뛴다."""
    from src.config import get_settings

    base = get_settings().email_link_base
    for email, vals in to:
        try:
            subject, text, html = build_cancelled_email(vals, base=base, collab_id=collab_id, to=email)
            mail_template_service.send("collab_cancelled", email, subject, text, html)
        except Exception:
            logger.exception("콜라보 취소 안내 메일 실패 (collab=%s)", collab_id)


def _queue_kakao(jobs: list[tuple[object, dict[str, str]]], collab_id: str) -> None:
    """카카오톡 — 같은 번호는 한 번. 어드민에서 꺼 두면(render 가 None) 보내지 않는다."""
    from src.config import get_settings
    from src.services import button_link, partner_kakao
    from src.services import kakao_template_service as kt

    base = get_settings().email_link_base
    out: list[partner_kakao.Job] = []
    image, ad = None, False
    seen: set[str] = set()
    for user, vals in jobs:
        phone = partner_kakao.phone_of(user)
        if not phone or phone in seen:
            continue
        seen.add(phone)
        r = kt.render("collab_cancelled", vals, link_values={kt.V_COLLAB_ID.name: collab_id})
        if r is None:
            return
        out.append(([phone], r.text, r.button, button_link.full(base, r.path)))
        image, ad = (r.image_url if r.image_mode == "upload" else None), r.ad
    partner_kakao.queue("collab_cancelled", out, image_url=image, ad=ad)
