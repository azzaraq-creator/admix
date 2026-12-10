"""사업자등록증 인증 결과 메일 — 광고주 · 제휴사, 인증 완료 · 반려 두 가지.

제목 · 본문 · 버튼은 어드민 메일 템플릿(biz_verified · biz_rejected) — 기본은 아래 상수로 만든다.
승인 메일은 회원 유형마다 쓸 수 있게 된 기능 목록(#{기능목록}), 반려 메일은 다시 제출하는 방법 ①②③(프로필 버튼 그림 #{프로필버튼} — public/service/profile-email.png,
public/icons/profile.svg 를 PNG로. 메일 앱이 SVG 를 못 그려서). 버튼은 두 메일 모두 admix 바로가기.
"""
from __future__ import annotations

import logging
from html import escape

logger = logging.getLogger(__name__)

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
# 반려 — 다시 제출하는 방법. 카카오톡 기본 문구(kakao_template_service)도 이 문구로 만든다 — 카톡은 어드민 메일 · 카카오톡 메뉴에서 따로 고친다.
RESUBMIT_STEPS = (
    "화면의 프로필 버튼을 누릅니다.",
    "[내 정보]를 고릅니다.",
    "[사업자등록증]에 파일을 다시 올리고 저장합니다.",
)
STEP_MARKS = ("①", "②", "③")
APPROVED_LEAD = (
    "제출해 주신 사업자등록증의 검토가 끝나 인증이 완료되었습니다.",
    "이제 아래 기능을 이용하실 수 있습니다.",
)
APPROVED_TITLE = "[admix] 사업자등록증 인증이 완료되었습니다"
REJECTED_TITLE = "[admix] 사업자등록증 인증이 반려되었습니다"
REJECTED_LEAD = "제출해 주신 사업자등록증을 검토한 결과, 아래 사유로 인증이 반려되었습니다."
NO_REASON = "적힌 사유가 없습니다. 궁금하신 점은 문의하기로 알려 주세요."
PROFILE_WHERE = "프로필 버튼은 PC에선 화면 왼쪽 아래, 휴대폰에선 화면 왼쪽 위에 있습니다."
RESUBMIT_AFTER = "다시 제출해 주시면 3영업일 안에 검토 결과를 알려 드리겠습니다."


def _logo(base: str) -> str:
    if not base:
        return f'admix<span style="color:{PURPLE}">●</span>'
    return (
        f'<img src="{base}/service/admix-logo-email-light.png" alt="admix" '
        'width="105" height="30" style="display:block;border:0;width:105px;height:30px">'
    )


def _profile_icon(base: str) -> str:
    """글 줄 안에 끼우는 프로필 버튼 그림."""
    if not base:
        return ""
    return (
        f'<img src="{base}/service/profile-email.png" alt="프로필" width="20" height="20" '
        'style="display:inline-block;vertical-align:-5px;border:0;width:20px;height:20px;border-radius:5px;margin:0 2px">'
    )


def _features(category: str) -> tuple[str, str]:
    """쓸 수 있는 기능 묶음 — (글, HTML 목록). 이름 아래 한 줄 설명은 옅은 글씨."""
    features = FEATURES.get(category, FEATURES["advertiser"])
    text = "\n".join(f"- {name}\n  {desc}" for name, desc in features)
    items = "".join(
        f'<li style="line-height:24px;margin-top:8px">{escape(name)}<br>'
        f'<span style="font-size:13px;font-weight:400;line-height:20px;color:{MUTED}">{escape(desc)}</span></li>'
        for name, desc in features
    )
    return text, f'<ul style="margin:0;padding-left:24px">{items}</ul>'


def build_biz_result_email(
    status: str,
    *,
    base: str,
    reason: str | None = None,
    business_name: str | None = None,
    category: str = "advertiser",
    to: str = "",
) -> tuple[str, str, str]:
    """(제목, 글 본문, HTML 본문). status 는 verified | rejected, category 는 advertiser | partner.
    글 · 버튼 모양은 어드민 메일 템플릿(biz_verified · biz_rejected). 버튼은 admix 첫 화면."""
    from src.services import mail_template_service
    from src.services.mail_doc import block_val, picture_val

    if status == "verified":
        values = {"기능목록": block_val(*_features(category))}
        return mail_template_service.build("biz_verified", values, base=base, to=to)
    values = {
        "반려사유": (reason or "").strip() or NO_REASON,
        "상호": (business_name or "").strip(),
        "프로필버튼": picture_val(_profile_icon(base)),
    }
    return mail_template_service.build("biz_rejected", values, base=base, to=to)


def queue_biz_result_email(background, user, prev_status: str | None, prev_reason: str | None) -> None:
    """광고주 · 제휴사 회원의 인증 상태가 인증 완료 · 반려로 바뀌었으면 결과 메일을 줄 세운다.

    admix 회원 관리 · 콜라보 광고주 회원 · 제휴사 회원에서 부른다. 같은 상태를 다시 눌러도 다시 보내지 않는다(반려는 사유가 바뀌면 보낸다).
    """
    reg = user.business_registration
    if background is None or reg is None or user.member_category not in MAIL_CATEGORIES:
        return
    if reg.status not in ("verified", "rejected"):
        return
    if reg.status == prev_status and (reg.status == "verified" or (reg.reject_reason or "") == (prev_reason or "")):
        return
    if user.email:
        background.add_task(
            send_biz_result_email, user.email, reg.status, reg.reject_reason, reg.business_name, user.member_category
        )
    # 카카오톡은 마케팅 정보를 카카오톡으로 받는 제휴사에게만(광고주는 메일만).
    try:
        from src.services import partner_kakao

        partner_kakao.queue_biz_result(user, reg.status, reg.reject_reason, reg.business_name)
    except Exception:
        logger.exception("사업자등록증 결과 브랜드메시지를 줄 세우지 못했어요")


def send_biz_result_email(
    email: str,
    status: str,
    reason: str | None = None,
    business_name: str | None = None,
    category: str = "advertiser",
) -> None:
    """인증 결과 메일 보내기(BackgroundTask 로 부른다). SMTP 가 없으면 mailer 가 건너뛴다."""
    from src.config import get_settings
    from src.services import mail_template_service

    subject, text, html = build_biz_result_email(
        status,
        base=get_settings().email_link_base,
        reason=reason,
        business_name=business_name,
        category=category,
        to=email,
    )
    mail_template_service.send("biz_verified" if status == "verified" else "biz_rejected", email, subject, text, html)
