"""매장 계약서 서명 요청 메일 — 광고주가 진행을 확정해 확정 매장마다 매장 계약서가 생겼을 때 그 매장 회원에게.

제목 · 본문 · 버튼(이름 · 색 · 모양)은 어드민 메일 템플릿(contract_sign) — 기본은 아래 상수로 만들고 버튼은 단색 보라.
카카오톡(partner_kakao)은 기본 문구만 같고(매장명 · 브랜드명 · 콜라보명 · 콜라보 기간, 버튼 "계약서 서명하러 가기") 어드민 메일 · 카카오톡 메뉴에서 따로 고친다 —
마케팅 정보를 카카오톡으로 받는 회원에게 더 간다. 버튼은 서명 화면(/partners/contract/<token>)으로 바로 간다.

매장마다 한 통 — 매장 여럿이 같은 콜라보에 확정되면 매장 수만큼 따로 가고, 제목에 매장명이 들어간다.
보내기: 매장 계약서 줄이 새로 생길 때마다 한 번(collab_contract_service._ensure_store_rows 가 만든 줄 — 진행 확정,
진행 확정 뒤 새로 확정한 매장, 모집을 다시 열었다 다시 진행 확정해 새로 만든 줄). 저장(commit)이 끝난 뒤 notify_created 를 부른다.
받는 사람은 그 매장에 연결된 활동 중 제휴사 회원 모두 — 서명 화면은 연결 회원만 열린다. 같은 주소는 한 통.
"""
from __future__ import annotations

import logging
import threading
from datetime import date

from sqlalchemy.orm import Session

from src.models.collab import CollabParticipant
from src.models.collab_contract import CollabContract
from src.services import mail_template_service

logger = logging.getLogger(__name__)

_WEEKDAYS = "월화수목금토일"

LEAD = "최종 확정하신 콜라보의 매장 계약서가 도착했습니다."
AFTER = (
    "계약서 내용을 확인하고 전자 서명해 주세요.",
    "서명은 이 매장에 연결된 계정으로 로그인한 뒤 할 수 있습니다.",
)
LINK_LABEL = "계약서 서명하러 가기"


def title_of(store_name: str) -> str:
    """제목 · 머리 — 매장명을 넣어 매장 여럿인 회원이 받는 여러 통이 메일 앱에서 한 대화로 묶이지 않게."""
    return f"[admix] <{store_name}> 매장 계약서가 도착했습니다"


def day_text(d: date) -> str:
    """ "12월 15일(화)"."""
    return f"{d.month}월 {d.day}일({_WEEKDAYS[d.weekday()]})"


def span_text(start: date, end: date) -> str:
    return day_text(start) if start == end else f"{day_text(start)} ~ {day_text(end)}"


def build_contract_sign_email(
    store_name: str,
    brand_name: str,
    campaign: str,
    period: tuple[date, date],
    *,
    base: str,
    token: str,
    to: str = "",
) -> tuple[str, str, str]:
    """(제목, 글 본문, HTML 본문). period = 콜라보 진행 기간. 글 · 버튼 모양은 어드민 메일 템플릿(contract_sign)."""
    values = {"매장명": store_name, "브랜드명": brand_name, "콜라보명": campaign, "콜라보기간": span_text(*period)}
    link_values = {mail_template_service.V_CONTRACT.name: token}
    return mail_template_service.build("contract_sign", values, base=base, link_values=link_values, to=to)


def _users(p: CollabParticipant) -> list:
    """그 매장에 연결된 활동 중 제휴사 회원(테스트 콜라보면 고른 회원만)."""
    users = [m.user for m in (p.store.members if p.store is not None else [])]
    return [
        u
        for u in users
        if u is not None and u.member_category == "partner" and u.status == "active" and p.collab.open_to(u)
    ]


def _recipients(p: CollabParticipant) -> list[str]:
    """받는 회원의 주소 — 같은 주소는 한 번."""
    seen: set[str] = set()
    out: list[str] = []
    for u in _users(p):
        email = (u.email or "").strip()
        if email and email.lower() not in seen:
            seen.add(email.lower())
            out.append(email)
    return out


def notify_created(db: Session, rows: list[CollabContract]) -> None:
    """새로 생긴 매장 계약서 줄들 — 받는 사람과 내용을 지금 DB에서 정해 백그라운드로 보낸다."""
    jobs: list[tuple[list[str], tuple]] = []
    kakao: list[tuple[list, tuple]] = []
    for row in rows or []:
        if row.party != "store" or row.status == "signed" or not row.token:
            continue
        p = db.get(CollabParticipant, row.participant_id)
        c = p.collab if p is not None else None
        if p is None or c is None or p.store is None or p.status != "confirmed" or c.status == "cancelled":
            continue
        info = (p.store.name, c.brand_name, c.title, (c.start_date, c.end_date), row.token)
        emails = _recipients(p)
        if emails:
            jobs.append((emails, info))
        kakao.append((_users(p), info))
    if jobs:
        _dispatch(jobs)
    try:
        from src.services import partner_kakao

        partner_kakao.queue_contract_sign(kakao)
    except Exception:
        logger.exception("매장 계약서 브랜드메시지를 줄 세우지 못했어요")


def _dispatch(jobs: list[tuple[list[str], tuple]]) -> None:
    threading.Thread(target=send_contract_sign_emails, args=(jobs,), name="collab-contract-mail", daemon=True).start()


def send_contract_sign_emails(jobs: list[tuple[list[str], tuple]]) -> None:
    """받는 사람마다 한 통씩(서로의 주소가 보이지 않게). SMTP 가 없으면 mailer 가 건너뛴다."""
    from src.config import get_settings

    base = get_settings().email_link_base
    for emails, (store_name, brand_name, campaign, period, token) in jobs:
        try:
            for email in emails:
                subject, text, html = build_contract_sign_email(
                    store_name, brand_name, campaign, period, base=base, token=token, to=email
                )
                mail_template_service.send("contract_sign", email, subject, text, html)
        except Exception:
            logger.exception("매장 계약서 서명 요청 메일 실패 (store=%s)", store_name)
