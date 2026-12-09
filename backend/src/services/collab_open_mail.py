"""새 콜라보 소식 메일 — 어드민이 매장 모집을 시작해 콜라보가 열렸을 때 제휴사에게.

알림톡 "새로운 콜라보 소식"과 같은 문구(#{브랜드명} · #{캠페인명}, 버튼 "admix 콜라보 참여하기" — 바꾸면 알림톡도 같이).
모양은 사업자등록증 인증 결과 메일과 같다(바탕 · 글자색 없이 메일 앱 기본, 로고 PNG). 참여하기는 로고 색 그라데이션 알약 버튼(왼쪽).

받는 사람: 마케팅 정보를 이메일로 받겠다고 한 제휴사 회원(활동 중). 알림톡을 고른 회원은 알림톡으로 받는다.
같은 주소는 한 통만. 받는 사람마다 따로 보낸다(서로의 주소가 보이지 않게).
"""
from __future__ import annotations

import logging
from html import escape

from sqlalchemy import func
from sqlalchemy.orm import Session

from src.models.user import User
from src.services.biz_license_mail import FONT, LINE, MUTED, PURPLE, _logo

logger = logging.getLogger(__name__)

HEADING = "✨ 새로운 콜라보 소식"
AFTER = "지금 바로 확인해 보세요!"
LINK_LABEL = "admix 콜라보 참여하기"
# admix 로고 색(파랑 → 보라 → 분홍, public/service/admix-logo.svg).
BUTTON_GRADIENT = "linear-gradient(90deg,#6D8BFF 0%,#B95BEC 50%,#FF5FA2 100%)"
OPT_OUT = "마케팅 정보 수신에 동의하신 분께 보내는 메일입니다. 받지 않으시려면 [내 정보]에서 바꿀 수 있습니다."


def _subject(campaign: str) -> str:
    return f"[admix] <{campaign}> 콜라보가 오픈되었습니다"


def build_collab_open_email(brand_name: str, campaign: str, *, base: str, collab_id: str) -> tuple[str, str, str]:
    """(제목, 글 본문, HTML 본문)."""
    link = f"{base}/partners/collabs/{collab_id}" if base else ""
    opened = f"<{campaign}> 콜라보가 오픈되었습니다."

    # 글 본문
    text_lines = ["안녕하세요.", "", f"▶ 브랜드명 : {brand_name}", opened, "", AFTER]
    if link:
        text_lines += ["", f"{LINK_LABEL} : {link}"]
    text_lines += ["", "감사합니다.", "", OPT_OUT]
    text = "\n".join(text_lines)

    # HTML 본문
    body_style = f"font-family:{FONT};font-size:16px;font-weight:500;line-height:24px"
    # 왼쪽에 붙은 글자만큼 폭의 알약 버튼 — 로고 색 그라데이션 · 은은한 그림자 · 화살표.
    # 그라데이션 · 그림자를 못 그리는 메일 앱(Outlook 등)은 bgcolor 단색 보라로 보인다.
    button_html = (
        f"""
          <tr>
            <td style="padding:4px 0 28px">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center" bgcolor="{PURPLE}" style="border-radius:999px;background-color:{PURPLE};background-image:{BUTTON_GRADIENT};box-shadow:0 6px 16px rgba(185,91,236,0.28)">
                    <a href="{escape(link)}" style="display:block;padding:13px 28px;font-family:{FONT};font-size:15px;font-weight:700;line-height:22px;letter-spacing:-0.2px;color:#ffffff;text-decoration:none;text-align:center;border-radius:999px">{LINK_LABEL}&nbsp;&nbsp;&rarr;</a>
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
              {HEADING}
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:17px;{body_style}">
              안녕하세요.
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:17px;{body_style}">
              ▶ 브랜드명 : {escape(brand_name)}<br>
              {escape(opened)}
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:20px;{body_style}">
              {AFTER}
            </td>
          </tr>{button_html}
          <tr>
            <td style="{body_style}">
              감사합니다.
            </td>
          </tr>
          <tr>
            <td style="padding-top:32px">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="border-top:1px solid {LINE};padding-top:20px;font-family:{FONT};font-size:13px;font-weight:400;line-height:20px;color:{MUTED}">
                    {escape(OPT_OUT)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</div>"""
    return _subject(campaign), text, html


def recipients(db: Session) -> list[str]:
    """마케팅 정보를 이메일로 받는 활동 중 제휴사 회원의 주소(같은 주소는 한 번)."""
    rows = (
        db.query(User.email)
        .filter(
            User.member_category == "partner",
            User.status == "active",
            User.marketing_consent.is_(True),
            User.marketing_email.is_(True),
            func.coalesce(User.email, "") != "",
        )
        .order_by(User.created_at)
        .all()
    )
    seen: set[str] = set()
    out: list[str] = []
    for (email,) in rows:
        key = email.strip().lower()
        if key and key not in seen:
            seen.add(key)
            out.append(email.strip())
    return out


def queue_collab_open_email(background, db: Session, collab: dict) -> None:
    """모집을 시작한 콜라보(어드민 응답 dict)의 소식 메일을 줄 세운다. 받는 사람은 지금 DB에서 정해 넘긴다
    (백그라운드 작업이 돌 때는 요청의 DB 세션이 닫혀 있다)."""
    if background is None:
        return
    emails = recipients(db)
    if not emails:
        return
    background.add_task(send_collab_open_emails, emails, collab["brandName"], collab["title"], collab["id"])


def send_collab_open_emails(emails: list[str], brand_name: str, campaign: str, collab_id: str) -> None:
    """받는 사람마다 한 통씩. SMTP 가 없으면 mailer 가 건너뛴다."""
    from src.config import get_settings
    from src.utils.mailer import send_email

    subject, text, html = build_collab_open_email(
        brand_name, campaign, base=get_settings().email_link_base, collab_id=collab_id
    )
    sent = sum(1 for email in emails if send_email(email, subject, text, html))
    logger.info("새 콜라보 소식 메일 %d/%d통 (collab=%s)", sent, len(emails), collab_id)
