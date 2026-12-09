"""매장 정보 수정 요청 반영 메일 — 제휴사가 보낸 수정 요청 · 추가 요청을 admix가 처리 완료했을 때.

모양은 사업자등록증 인증 결과 메일과 같다(바탕 · 글자색 없이 메일 앱 기본, 로고 PNG, 보라 강조).
본문은 매장명 · 수정 내용 목록(항목마다 "이름 : 바뀐 값", 담당자 답이 있으면 그 아래 옅은 글씨로).
알림톡 템플릿도 같은 문구(바꾸면 알림톡도 같이).

보내기: 어드민이 하나씩 처리하므로 같은 매장 · 같은 요청 회원의 처리 완료를 마지막 처리 뒤 5분 동안 모아 한 통으로
(슬랙 매장 요청 알림과 같은 방식). 매장 추가 · 매장 연결 · 처리 불가는 보내지 않는다. SMTP 가 없으면 모으지 않는다.
기다리는 묶음은 메모리에만 있어, 서버가 다시 켜지면 최근 처리 기록을 DB에서 다시 읽어 채운다.
"""
from __future__ import annotations

import logging
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from html import escape

from sqlalchemy.orm import Session

from src.models.partners_store import PartnersStore, PartnersStoreRequest
from src.models.user import User
from src.services.biz_license_mail import FONT, LINE, MUTED, PURPLE, _host, _logo

logger = logging.getLogger(__name__)

TITLE = "[admix] 매장 정보 수정 요청이 반영되었습니다"
LEAD = "요청하신 매장 정보 수정이 반영되었습니다."
AFTER = "바뀐 정보는 [내 매장]에서 확인하실 수 있습니다."
STORES_PATH = "/partners/stores"
INQUIRY_LABEL = "추가 요청"
INQUIRY_MAX_LEN = 60
EMPTY_VALUE = "(삭제)"

# (항목 이름, 바뀐 값 · 요청 글, 담당자 답)
Change = tuple[str, str, "str | None"]


def build_store_request_done_email(store_name: str, changes: list[Change], *, base: str) -> tuple[str, str, str]:
    """(제목, 글 본문, HTML 본문). changes 는 (항목 이름, 바뀐 값, 담당자 답) 목록."""
    link = f"{base}{STORES_PATH}" if base else ""

    # 글 본문
    text_lines = ["안녕하세요.", LEAD, "", f"- 매장명 : {store_name}", "- 수정 내용"]
    for label, value, reply in changes:
        text_lines.append(f"  · {label} : {value}")
        if reply:
            text_lines.append(f"    답변 : {' '.join(reply.split())}")
    text_lines += ["", AFTER, "", "감사합니다."]
    if link:
        text_lines += ["", f"내 매장 보기 : {link}"]
    text = "\n".join(text_lines)

    # HTML 본문
    body_style = f"font-family:{FONT};font-size:16px;font-weight:500;line-height:24px"
    change_items = "".join(
        f'<li style="line-height:24px;margin-top:4px">{escape(label)} : {escape(value)}'
        + (
            f'<br><span style="font-size:13px;font-weight:400;line-height:20px;color:{MUTED}">'
            f'답변 : {escape(reply).replace(chr(10), "<br>")}</span>'
            if reply
            else ""
        )
        + "</li>"
        for label, value, reply in changes
    )
    footer_html = (
        f"""
          <tr>
            <td style="padding-top:32px">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="border-top:1px solid {LINE};padding-top:20px;font-family:{FONT};font-size:14px;font-weight:500;line-height:20px">
                    <a href="{link}" style="color:{PURPLE};text-decoration:none;font-weight:600">내 매장 보기 &rsaquo;</a>
                    <span style="color:{MUTED}">&nbsp;&nbsp;{escape(_host(base))}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>"""
        if link
        else ""
    )
    html = f"""\
<div style="margin:0;padding:0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr>
      <td align="center" style="padding:24px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">
          <tr>
            <td style="padding:24px 0;font-family:{FONT};font-size:22px;font-weight:700;letter-spacing:0.5px">
              {_logo(base)}
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:17px;font-family:{FONT};font-size:20px;font-weight:600;line-height:28px;letter-spacing:-0.08px">
              {TITLE}
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:17px;{body_style}">
              안녕하세요.<br>
              {LEAD}
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:17px;{body_style}">
              <ul style="margin:0;padding-left:24px">
                <li style="line-height:24px">매장명 : {escape(store_name)}</li>
                <li style="line-height:24px;margin-top:8px">수정 내용
                  <ul style="margin:0;padding-left:20px;list-style-type:circle">{change_items}</ul>
                </li>
              </ul>
            </td>
          </tr>
          <tr>
            <td style="{body_style}">
              {AFTER}<br><br>
              감사합니다.
            </td>
          </tr>{footer_html}
        </table>
      </td>
    </tr>
  </table>
</div>"""
    return TITLE, text, html


def send_store_request_done_email(email: str, store_name: str, changes: list[Change]) -> None:
    """반영 메일 보내기. SMTP 가 없으면 mailer 가 건너뛴다."""
    from src.config import get_settings
    from src.utils.mailer import send_email

    subject, text, html = build_store_request_done_email(store_name, changes, base=get_settings().email_link_base)
    send_email(email, subject, text, html)


# ── 5분 묶음 ─────────────────────────────────────────────────────────────

QUIET = timedelta(minutes=5)
_TICK_S = 15
# 서버가 다시 켜질 때 이만큼 전 기록까지 다시 읽는다 — 꺼져 있던 사이 5분이 찬 묶음도 놓치지 않게.
_RESTART_MARGIN = timedelta(seconds=60)

# (매장 id, 요청 회원 id) → (이 묶음 첫 처리 시각, 마지막 처리 시각)
_batches: dict[tuple[uuid.UUID, uuid.UUID], tuple[datetime, datetime]] = {}
_batches_lock = threading.Lock()


def enabled() -> bool:
    from src.config import get_settings

    s = get_settings()
    return bool(s.smtp_host and s.smtp_user)


def _labels() -> dict[str, str]:
    from src.services.partners_service import INQUIRY_FIELD, REQUEST_FIELDS

    return {**REQUEST_FIELDS, INQUIRY_FIELD: INQUIRY_LABEL}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _touch(key: tuple[uuid.UUID, uuid.UUID], at: datetime | None) -> None:
    at = at or _now()
    with _batches_lock:
        first, _ = _batches.get(key, (at, at))
        _batches[key] = (min(first, at), at)


def request_done(r: PartnersStoreRequest) -> None:
    """요청 하나를 처리 완료함(저장 뒤에 부른다) — 그 매장 · 요청 회원 묶음에 더하고 5분 기다리기를 다시 시작한다."""
    if enabled() and r.user_id is not None and r.field in _labels():
        _touch((r.store_id, r.user_id), r.handled_at)


def _short(text: str | None, max_len: int) -> str:
    t = " ".join((text or "").split())
    return t if len(t) <= max_len else t[: max_len - 1].rstrip() + "…"


def done_changes(db: Session, store_id: uuid.UUID, user_id: uuid.UUID, since: datetime) -> list[Change]:
    """since 뒤에 처리 완료한 그 회원의 요청 — 메일 수정 내용 목록."""
    from src.services.partners_service import INQUIRY_FIELD

    labels = _labels()
    R = PartnersStoreRequest
    rows = (
        db.query(R)
        .filter(
            R.store_id == store_id,
            R.user_id == user_id,
            R.status == "done",
            R.field.in_(tuple(labels)),
            R.handled_at >= since,
        )
        .order_by(R.handled_at)
        .all()
    )
    out: list[Change] = []
    for r in rows:
        if r.field == INQUIRY_FIELD:
            value = _short(r.content, INQUIRY_MAX_LEN)
        else:
            value = " ".join((r.after_text or "").split()) or EMPTY_VALUE
        out.append((labels[r.field], value, (r.admin_reply or "").strip() or None))
    return out


def _take_due(now: datetime) -> list[tuple[tuple[uuid.UUID, uuid.UUID], datetime]]:
    with _batches_lock:
        due = [(key, first) for key, (first, last) in _batches.items() if now - last >= QUIET]
        for key, _ in due:
            _batches.pop(key, None)
    return due


def flush_batches(db: Session, now: datetime | None = None) -> int:
    """5분 동안 조용한 묶음을 보낸다 — 보낸 메일 수."""
    sent = 0
    for (store_id, user_id), first in _take_due(now or _now()):
        user = db.get(User, user_id)
        store = db.get(PartnersStore, store_id)
        if user is None or store is None or not user.email or user.status == "withdrawn":
            continue
        changes = done_changes(db, store_id, user_id, first)
        if changes:
            send_store_request_done_email(user.email, store.name, changes)
            sent += 1
    return sent


def _reload_recent(db: Session) -> None:
    """다시 켜질 때 — 아직 5분이 차지 않았을 최근 처리 완료를 묶음으로 되살린다."""
    since = _now() - QUIET - _RESTART_MARGIN
    R = PartnersStoreRequest
    rows = (
        db.query(R)
        .filter(R.status == "done", R.field.in_(tuple(_labels())), R.handled_at > since, R.user_id.isnot(None))
        .order_by(R.handled_at)
        .all()
    )
    for r in rows:
        request_done(r)


def start_mail_batch_sender() -> None:
    """5분 묶음 보내기 루프 — SMTP 가 있을 때만."""
    if not enabled():
        return

    def loop() -> None:
        from src.database import SessionLocal

        try:
            with SessionLocal() as db:
                _reload_recent(db)
        except Exception:
            logger.exception("최근 매장 요청 처리 기록을 다시 읽지 못했어요")
        while True:
            time.sleep(_TICK_S)
            try:
                with SessionLocal() as db:
                    flush_batches(db)
            except Exception:
                logger.exception("매장 요청 반영 메일 실패")

    threading.Thread(target=loop, name="store-request-mail", daemon=True).start()
