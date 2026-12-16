"""콜라보 최종 확정 요청 메일 — 매장에 확정 요청이 갔을 때 그 매장 회원에게.

확정 요청이 가는 길: 광고주가 신청 매장에 확정 요청 보내기 · 광고주가 대체 매장 제안 수락 ·
어드민이 대신 보내기(한 곳 · 여러 곳). 모두 저장(commit)이 끝난 뒤 notify_requested 를 부른다.
받는 사람은 그 매장에 연결된 활동 중 제휴사 회원 모두(권한이 같아 누구든 확정할 수 있다). 같은 주소는 한 통.

제목 · 본문 · 버튼(이름 · 색 · 모양)은 어드민 메일 템플릿(confirm_request) — 기본은 아래 상수로 만들고 버튼은 로고 색 알약.
카카오톡(partner_kakao)은 알림톡 — 기본 메일 글은 카카오에 등록한 문구와 같은 말이고, 휴대폰 번호가 있는 회원에게 동의와 상관없이 간다.
"""
from __future__ import annotations

import logging
import threading
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from src.models.collab import CollabParticipant
from src.models.user import User
from src.services import mail_template_service

logger = logging.getLogger(__name__)

KST = timezone(timedelta(hours=9))
_WEEKDAYS = "월화수목금토일"

LEAD = "참여 신청하신 콜라보에 브랜드가 최종 확정을 요청했습니다."
AFTER = (
    "기한 안에 콜라보 내용을 확인하고 최종 확정해 주세요.",
    "참여가 어려우시면 같은 화면에서 거절하실 수 있습니다.",
    "기한이 지나면 미참여로 처리됩니다.",
)
LINK_LABEL = "콜라보 자세히 보기"
# 맨 아래 작은 안내(알림톡 부가 정보와 같은 글).
NOTE = "이 메시지는 admix 콜라보에 참여 신청하신 매장 회원님께 발송됩니다."


def title_of(store_name: str) -> str:
    """제목 · 머리 — 매장명을 넣어 매장 여럿인 회원이 받는 여러 통이 메일 앱에서 한 대화로 묶이지 않게."""
    return f"[admix] <{store_name}> 콜라보 최종 확정 요청이 도착했습니다"


def due_text(due: datetime) -> str:
    """확정 기한 — "12월 12일(토) 23:59까지"(KST)."""
    k = due.astimezone(KST)
    return f"{k.month}월 {k.day}일({_WEEKDAYS[k.weekday()]}) {k:%H:%M}까지"


def build_confirm_request_email(
    store_name: str, brand_name: str, campaign: str, due: datetime, *, base: str, collab_id: str, to: str = ""
) -> tuple[str, str, str]:
    """(제목, 글 본문, HTML 본문) — 글 · 버튼 모양은 어드민 메일 템플릿(confirm_request). to = 받는 주소(광고면 수신거부 링크)."""
    values = {"매장명": store_name, "브랜드명": brand_name, "콜라보명": campaign, "확정기한": due_text(due)}
    link_values = {mail_template_service.V_COLLAB_ID.name: collab_id}
    return mail_template_service.build("confirm_request", values, base=base, link_values=link_values, to=to)


def _users(db: Session, p: CollabParticipant) -> list[User]:
    """그 매장에 연결된 활동 중 제휴사 회원(+ 신청한 회원)."""
    users = [m.user for m in (p.store.members if p.store is not None else [])]
    if p.user_id is not None:
        users.append(db.get(User, p.user_id))
    return [
        u
        for u in users
        if u is not None and u.member_category == "partner" and u.status == "active" and p.collab.open_to(u)
    ]


def _recipients(db: Session, p: CollabParticipant) -> list[str]:
    """받는 회원의 주소 — 같은 주소는 한 번."""
    seen: set[str] = set()
    out: list[str] = []
    for u in _users(db, p):
        email = (u.email or "").strip()
        if email and email.lower() not in seen:
            seen.add(email.lower())
            out.append(email)
    return out


def notify_requested(db: Session, participants: list[CollabParticipant]) -> None:
    """확정 요청을 받은 매장들 — 받는 사람과 내용을 지금 DB에서 정해 백그라운드로 보낸다."""
    from src.services.collab_service import confirm_due_of

    jobs: list[tuple[list[str], tuple]] = []
    kakao: list[tuple[list[User], tuple]] = []
    for p in participants:
        c = p.collab
        if p.status != "requested" or c is None or p.store is None:
            continue
        info = (p.store.name, c.brand_name, c.title, confirm_due_of(c, p), str(c.id))
        emails = _recipients(db, p)
        if emails:
            jobs.append((emails, info))
        kakao.append((_users(db, p), info))
    if jobs:
        _dispatch(jobs)
    try:
        from src.services import partner_kakao

        partner_kakao.queue_confirm_request(kakao)
    except Exception:
        logger.exception("확정 요청 브랜드메시지를 줄 세우지 못했어요")


def _dispatch(jobs: list[tuple[list[str], tuple]]) -> None:
    threading.Thread(target=send_confirm_request_emails, args=(jobs,), name="collab-confirm-mail", daemon=True).start()


def send_confirm_request_emails(jobs: list[tuple[list[str], tuple]]) -> None:
    """받는 사람마다 한 통씩(서로의 주소가 보이지 않게). SMTP 가 없으면 mailer 가 건너뛴다."""
    from src.config import get_settings

    base = get_settings().email_link_base
    for emails, (store_name, brand_name, campaign, due, collab_id) in jobs:
        try:
            for email in emails:
                subject, text, html = build_confirm_request_email(
                    store_name, brand_name, campaign, due, base=base, collab_id=collab_id, to=email
                )
                mail_template_service.send("confirm_request", email, subject, text, html)
        except Exception:
            logger.exception("콜라보 확정 요청 메일 실패 (collab=%s)", collab_id)
