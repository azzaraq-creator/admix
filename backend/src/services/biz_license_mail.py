"""사업자등록증 인증 결과 메일 — 광고주 · 제휴사, 인증 완료 · 반려 두 가지.

모양은 다른 메일(비밀번호 재설정 · 문의 답변)과 같다: 바탕 · 글자색 없이 메일 앱 기본, 로고 PNG, 보라 강조.
승인 메일은 회원 유형마다 쓸 수 있게 된 기능 목록, 반려 메일은 다시 제출하는 방법 ①②③(프로필 버튼 그림 — public/service/profile-email.png,
public/icons/profile.svg 를 PNG로. 메일 앱이 SVG 를 못 그려서). 맨 아래엔 두 메일 모두 admix 바로가기 링크.
"""
from __future__ import annotations

from html import escape

FONT = "'Pretendard',-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif"
PURPLE = "#7a3fe0"
MUTED = "#8b8b95"
LINE = "#e4e4e7"

# 인증되면 쓸 수 있는 기능 — (이름, 한 줄 설명). 옥외광고만 하려는 광고주도 콜라보가 뭔지 알 수 있게 설명을 붙인다.
FEATURES: dict[str, list[tuple[str, str]]] = {
    "advertiser": [
        ("AI 믹시 무제한 사용", "매체를 추천하는 AI와 제한 없이 대화할 수 있습니다."),
        ("매장 콜라보 의뢰", "카페 등 매장과의 브랜드 협업을 의뢰할 수 있습니다."),
    ],
    "partner": [
        ("콜라보 상세 보기", "브랜드가 진행하는 콜라보 내용을 자세히 볼 수 있습니다."),
        ("콜라보 참여", "원하는 콜라보에 참여를 신청할 수 있습니다."),
    ],
}
MAIL_CATEGORIES = tuple(FEATURES)
# 반려 — 다시 제출하는 방법. 알림톡 반려 템플릿과 같은 문구(바꾸면 알림톡도 같이).
RESUBMIT_STEPS = (
    "화면의 프로필 버튼을 누릅니다.",
    "[내 정보]를 고릅니다.",
    "[사업자등록증]에 파일을 다시 올리고 저장합니다.",
)
STEP_MARKS = ("①", "②", "③")
PROFILE_WHERE = "프로필 버튼은 PC에선 화면 왼쪽 아래, 휴대폰에선 화면 왼쪽 위에 있습니다."
RESUBMIT_AFTER = "다시 제출해 주시면 3영업일 안에 검토 결과를 알려 드리겠습니다."


def _logo(base: str) -> str:
    if not base:
        return f'admix<span style="color:{PURPLE}">●</span>'
    return (
        f'<img src="{base}/service/admix-logo-email-light.png" alt="admix" '
        'width="105" height="30" style="display:block;border:0;width:105px;height:30px">'
    )


def _host(base: str) -> str:
    return base.split("://", 1)[-1].rstrip("/")


def _profile_icon(base: str) -> str:
    """글 줄 안에 끼우는 프로필 버튼 그림."""
    if not base:
        return ""
    return (
        f'<img src="{base}/service/profile-email.png" alt="프로필" width="20" height="20" '
        'style="display:inline-block;vertical-align:-5px;border:0;width:20px;height:20px;border-radius:5px;margin:0 2px">'
    )


def build_biz_result_email(
    status: str,
    *,
    base: str,
    reason: str | None = None,
    business_name: str | None = None,
    category: str = "advertiser",
) -> tuple[str, str, str]:
    """(제목, 글 본문, HTML 본문). status 는 verified | rejected, category 는 advertiser | partner."""
    approved = status == "verified"
    title = (
        "[admix] 사업자등록증 인증이 완료되었습니다"
        if approved
        else "[admix] 사업자등록증 인증이 반려되었습니다"
    )
    reason = (reason or "").strip()
    # 승인 메일은 쓸 수 있는 기능 목록만 — 상호 줄은 반려 메일에만.
    name_line = f"상호 : {business_name}" if business_name and not approved else ""
    features: list[tuple[str, str]] = []

    if approved:
        lead_text = [
            "제출해 주신 사업자등록증의 검토가 끝나 인증이 완료되었습니다.",
            "이제 아래 기능을 이용하실 수 있습니다.",
        ]
        features = FEATURES.get(category, FEATURES["advertiser"])
    else:
        lead_text = ["제출해 주신 사업자등록증을 검토한 결과, 아래 사유로 인증이 반려되었습니다."]

    # 글 본문
    text_lines = ["안녕하세요.", *lead_text, ""]
    if not approved:
        text_lines += ["[반려 사유]", reason or "적힌 사유가 없습니다. 궁금하신 점은 문의하기로 알려 주세요.", ""]
    if features:
        for name, desc in features:
            text_lines += [f"- {name}", f"  {desc}"]
        text_lines += [""]
    if name_line:
        text_lines += [f"- {name_line}", ""]
    if not approved:
        text_lines += ["[다시 제출하는 방법]"]
        text_lines += [f"{mark} {step}" for mark, step in zip(STEP_MARKS, RESUBMIT_STEPS)]
        text_lines += [PROFILE_WHERE, "", RESUBMIT_AFTER, ""]
    text_lines += ["감사합니다."]
    if base:
        text_lines += ["", f"admix 바로가기 : {base}"]
    text = "\n".join(text_lines)

    # HTML 본문
    body_style = f"font-family:{FONT};font-size:16px;font-weight:500;line-height:24px"
    reason_html = ""
    if not approved:
        reason_body = (
            escape(reason).replace("\n", "<br>")
            if reason
            else "적힌 사유가 없습니다. 궁금하신 점은 문의하기로 알려 주세요."
        )
        reason_html = f"""
          <tr>
            <td style="padding-bottom:17px">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="border-left:3px solid {PURPLE};padding:2px 0 2px 14px;font-family:{FONT}">
                    <p style="margin:0;font-size:14px;font-weight:600;line-height:20px;color:{PURPLE}">반려 사유</p>
                    <p style="margin:4px 0 0;font-size:16px;font-weight:500;line-height:24px">{reason_body}</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>"""
    items = [
        f'<li style="line-height:24px;margin-top:8px">{escape(name)}<br>'
        f'<span style="font-size:13px;font-weight:400;line-height:20px;color:{MUTED}">{escape(desc)}</span></li>'
        for name, desc in features
    ]
    if name_line:
        items.append(f'<li style="line-height:24px">{escape(name_line)}</li>')
    list_html = (
        f"""
          <tr>
            <td style="padding-bottom:17px;{body_style}">
              <ul style="margin:0;padding-left:24px">
                {"".join(items)}
              </ul>
            </td>
          </tr>"""
        if items
        else ""
    )
    # 반려 — 다시 제출하는 방법(반려 사유 묶음과 달리 본문 모양 + 위 구분선, 1단계에 프로필 버튼 그림).
    resubmit_html = ""
    if not approved:
        icon = _profile_icon(base)
        steps = [escape(step) for step in RESUBMIT_STEPS]
        if icon:
            steps[0] = steps[0].replace("프로필 버튼", f"프로필 버튼{icon}", 1)
        step_rows = "".join(
            f'<p style="margin:4px 0 0;font-size:16px;font-weight:500;line-height:24px">{mark} {step}</p>'
            for mark, step in zip(STEP_MARKS, steps)
        )
        resubmit_html = f"""
          <tr>
            <td style="border-top:1px solid {LINE};padding:20px 0 17px;{body_style}">
              <p style="margin:0;font-weight:600">다시 제출하는 방법</p>
              {step_rows}
              <p style="margin:6px 0 0;font-size:13px;font-weight:400;line-height:20px;color:{MUTED}">{escape(PROFILE_WHERE)}</p>
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:17px;{body_style}">{escape(RESUBMIT_AFTER)}</td>
          </tr>"""
    footer_html = (
        f"""
          <tr>
            <td style="padding-top:32px">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="border-top:1px solid {LINE};padding-top:20px;font-family:{FONT};font-size:14px;font-weight:500;line-height:20px">
                    <a href="{base}" style="color:{PURPLE};text-decoration:none;font-weight:600">admix 바로가기 &rsaquo;</a>
                    <span style="color:#8b8b95">&nbsp;&nbsp;{escape(_host(base))}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>"""
        if base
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
              {title}
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:17px;{body_style}">
              안녕하세요.<br>
              {"<br>".join(lead_text)}
            </td>
          </tr>{reason_html}{list_html}{resubmit_html}
          <tr>
            <td style="{body_style}">
              감사합니다.
            </td>
          </tr>{footer_html}
        </table>
      </td>
    </tr>
  </table>
</div>"""
    return title, text, html


def queue_biz_result_email(background, user, prev_status: str | None, prev_reason: str | None) -> None:
    """광고주 · 제휴사 회원의 인증 상태가 인증 완료 · 반려로 바뀌었으면 결과 메일을 줄 세운다.

    admix 회원 관리 · 콜라보 광고주 회원 · 제휴사 회원에서 부른다. 같은 상태를 다시 눌러도 다시 보내지 않는다(반려는 사유가 바뀌면 보낸다).
    """
    reg = user.business_registration
    if background is None or reg is None or user.member_category not in MAIL_CATEGORIES or not user.email:
        return
    if reg.status not in ("verified", "rejected"):
        return
    if reg.status == prev_status and (reg.status == "verified" or (reg.reject_reason or "") == (prev_reason or "")):
        return
    background.add_task(
        send_biz_result_email, user.email, reg.status, reg.reject_reason, reg.business_name, user.member_category
    )


def send_biz_result_email(
    email: str,
    status: str,
    reason: str | None = None,
    business_name: str | None = None,
    category: str = "advertiser",
) -> None:
    """인증 결과 메일 보내기(BackgroundTask 로 부른다). SMTP 가 없으면 mailer 가 건너뛴다."""
    from src.config import get_settings
    from src.utils.mailer import send_email

    subject, text, html = build_biz_result_email(
        status, base=get_settings().email_link_base, reason=reason, business_name=business_name, category=category
    )
    send_email(email, subject, text, html)
