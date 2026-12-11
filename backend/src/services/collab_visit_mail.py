"""방문 안내 메일 · 카카오톡 — 어드민이 방문 안내 창에서 설치 · 철수 방문(n일 이내)을 보냈을 때 그 매장의 회원에게.

제목 · 본문 · 버튼(이름 · 색 · 모양)은 어드민 메일 템플릿 · 카카오톡 템플릿(install_visit · removal_visit) — 기본은 아래 문구로 같은 말.
버튼은 콜라보 상세(/partners/collabs/<id>) — 매장 화면이 같은 "n일 이내 설치 · 철수 방문 예정"을 보여 준다.

받는 사람: 안내를 보낸 확정 매장에 연결된 활동 중 제휴사 회원(공지 알림과 같은 규칙).
메일은 마케팅 수신 동의와 상관없이, 카카오톡은 그중 마케팅 정보를 카카오톡으로 받는 회원에게 더 간다(안내라 밤에도 바로).
한 사람이 같은 날 수로 매장 여럿을 받았으면 한 통(매장명은 "A, B"). 저장(commit)이 끝난 뒤 notify 를 부른다.
"""
from __future__ import annotations

import logging
import threading
from dataclasses import dataclass
from datetime import datetime

from src.models.collab import Collab, CollabParticipant, collab_open_to
from src.services import mail_template_service

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Copy:
    key: str  # 메일 · 카카오톡 템플릿 상황
    heading: str
    lead: str
    row: str  # 방문 일정 줄 이름
    after: tuple[str, ...]
    link_label: str


COPY = {
    "install": Copy(
        key="install_visit",
        heading="설치 방문 안내",
        lead="참여를 확정하신 콜라보의 설치 방문 일정을 안내드립니다.",
        row="설치 방문",
        after=("방문 일정은 콜라보 상세에서도 확인하실 수 있습니다.",),
        link_label="설치 안내 보기",
    ),
    "removal": Copy(
        key="removal_visit",
        heading="철수 · 회수 방문 안내",
        lead="참여하신 콜라보의 철수 · 회수 방문 일정을 안내드립니다.",
        row="철수 · 회수 방문",
        after=("방문 일정은 콜라보 상세에서도 확인하실 수 있습니다.",),
        link_label="철수 안내 보기",
    ),
}
KEYS = {c.key: kind for kind, c in COPY.items()}


def title_of(kind: str, campaign: str) -> str:
    return f"[admix] <{campaign}> {COPY[kind].heading}"


def schedule_text(days: int, at: datetime) -> str:
    """방문 일정 — "3일 이내, 12월 13일(일)까지"."""
    from src.services.collab_notice_mail import KST
    from src.services.collab_open_kakao import _day

    return f"{days}일 이내, {_day(at.astimezone(KST).date())}까지"


def values(store_names: list[str], c: Collab, days: int, at: datetime) -> dict[str, str]:
    return {
        "매장명": ", ".join(store_names),
        "브랜드명": c.brand_name or "",
        "콜라보명": c.title or "",
        "방문일정": schedule_text(days, at),
    }


def build_email(kind: str, vals: dict[str, str], *, base: str, collab_id: str, to: str = "") -> tuple[str, str, str]:
    """(제목, 글 본문, HTML 본문) — 글 · 버튼 모양은 어드민 메일 템플릿(install_visit · removal_visit)."""
    link_values = {mail_template_service.V_COLLAB_ID.name: collab_id}
    return mail_template_service.build(COPY[kind].key, vals, base=base, link_values=link_values, to=to)


def _visit_at(p: CollabParticipant, kind: str) -> datetime | None:
    return p.install_visit_at if kind == "install" else p.removal_visit_at


def members(kind: str, sent: list[tuple[CollabParticipant, int]]) -> list[tuple[object, list[str], int, datetime]]:
    """(회원, 매장 이름들, 날 수, 기한) — 안내를 보낸 확정 매장에 연결된 활동 중 제휴사 회원. 한 사람 · 같은 날 수는 한 번."""
    out: dict[tuple, tuple[object, list[str], int, datetime]] = {}
    for p, days in sent:
        at = _visit_at(p, kind)
        if p.status != "confirmed" or p.store is None or at is None:
            continue
        for m in p.store.members:
            u = m.user
            if u is None or u.member_category != "partner" or u.status != "active" :
                continue
            _, names, _, _ = out.setdefault((u.id, days), (u, [], days, at))
            if p.store.name not in names:
                names.append(p.store.name)
    return list(out.values())


def notify(c: Collab, kind: str, sent: list[tuple[CollabParticipant, int]]) -> None:
    """보낸 방문 안내 — 받는 사람과 내용을 지금 DB에서 정해 백그라운드로 보낸다. 실패해도 안내는 그대로."""
    try:
        jobs = [
            (u, values(names, c, days, at)) for u, names, days, at in members(kind, sent) if collab_open_to(c, u)
        ]
        if not jobs:
            return
        mails: dict[tuple, tuple[str, dict[str, str]]] = {}
        for u, vals in jobs:
            email = (u.email or "").strip()
            key = (email.lower(), vals["방문일정"])
            if email and key not in mails:
                mails[key] = (email, vals)
        if mails:
            threading.Thread(
                target=send_emails,
                args=(kind, list(mails.values()), str(c.id)),
                name="collab-visit-mail",
                daemon=True,
            ).start()
        _queue_kakao(kind, jobs, str(c.id))
    except Exception:
        logger.exception("방문 안내를 줄 세우지 못했어요 (collab=%s, %s)", c.id, kind)


def send_emails(kind: str, to: list[tuple[str, dict[str, str]]], collab_id: str) -> None:
    """받는 사람마다 한 통씩(서로의 주소가 보이지 않게). SMTP 가 없으면 mailer 가 건너뛴다."""
    from src.config import get_settings

    base = get_settings().email_link_base
    for email, vals in to:
        try:
            subject, text, html = build_email(kind, vals, base=base, collab_id=collab_id, to=email)
            mail_template_service.send(COPY[kind].key, email, subject, text, html)
        except Exception:
            logger.exception("방문 안내 메일 실패 (collab=%s, %s)", collab_id, kind)


def _queue_kakao(kind: str, jobs: list[tuple[object, dict[str, str]]], collab_id: str) -> None:
    """카카오톡 — 같은 번호 · 같은 일정은 한 번. 어드민에서 꺼 두면(render 가 None) 보내지 않는다."""
    from src.config import get_settings
    from src.services import button_link, partner_kakao
    from src.services import kakao_template_service as kt

    key = COPY[kind].key
    base = get_settings().email_link_base
    out: list[partner_kakao.Job] = []
    image, ad = None, False
    seen: set[tuple[str, str]] = set()
    for user, vals in jobs:
        phone = partner_kakao.phone_of(user)
        if not phone or (phone, vals["방문일정"]) in seen:
            continue
        seen.add((phone, vals["방문일정"]))
        r = kt.render(key, vals, link_values={kt.V_COLLAB_ID.name: collab_id})
        if r is None:
            return
        out.append(([phone], r.text, r.button, button_link.full(base, r.path)))
        image, ad = (r.image_url if r.image_mode == "upload" else None), r.ad
    partner_kakao.queue(key, out, image_url=image, ad=ad)
