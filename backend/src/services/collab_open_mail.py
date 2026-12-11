"""새 콜라보 소식 메일 — 어드민이 매장 모집을 시작해 콜라보가 열렸을 때 제휴사에게.

카카오 브랜드메시지 "새 콜라보 소식"과 같은 내용(브랜드명 · 콜라보명 · 모집 기간 · 콜라보 기간 — 바꾸면 브랜드메시지도 같이).
광고처럼 들뜬 말 없이 모집 안내로 적는다. 제목 · 본문 · 버튼(이름 · 색 · 모양)은 어드민 메일 템플릿(collab_open) —
기본은 아래 상수로 만들고 버튼은 로고 색 그라데이션 알약.

받는 사람: 마케팅 정보를 이메일로 받겠다고 한 제휴사 회원(활동 중). 카카오톡을 고른 회원은 브랜드메시지로 받는다(admix 채널 친구만).
같은 주소는 한 통만. 받는 사람마다 따로 보낸다(서로의 주소가 보이지 않게 · 수신거부 링크가 주소마다 달라서).

광고 메일이라 정보통신망법대로 제목 첫머리 "(광고)", 바닥에 보낸 곳(명칭 · 주소 · 전화 · 이메일)과 수신거부 링크,
메일 머리에 List-Unsubscribe(메일 앱 "구독 취소" 한 번 누르기)를 붙인다.
"""
from __future__ import annotations

import logging
import uuid

from sqlalchemy import func
from sqlalchemy import true as sa_true
from sqlalchemy.orm import Session

from src.models.user import User
from src.services import mail_template_service, marketing_unsubscribe

logger = logging.getLogger(__name__)

HEADING = "새 콜라보 매장 모집 안내"
LEAD = "admix에서 새 콜라보에 참여할 매장을 모집합니다."
AFTER = (
    "콜라보 내용과 참여 조건은 콜라보 상세에서 확인하실 수 있습니다.",
    "참여를 원하시면 모집 기간 안에 신청해 주세요.",
)
LINK_LABEL = "콜라보 자세히 보기"
OPT_OUT = "마케팅 정보 수신에 동의하신 분께 보내는 광고 메일입니다."
UNSUB_LABEL = "수신거부"
OPT_OUT_HOW = "더 받지 않으시려면 [수신거부]를 누르거나 [내 정보] > [마케팅 정보 수신 동의]에서 바꿀 수 있습니다."
OPT_OUT_HOW_NO_LINK = "더 받지 않으시려면 [내 정보] > [마케팅 정보 수신 동의]에서 바꿀 수 있습니다."
# 수신거부 안내 · 방법은 한글과 영문으로 함께 적어야 한다(정보통신망법 시행령 별표 6).
UNSUB_LABEL_EN = "Unsubscribe"
OPT_OUT_HOW_EN = "If you no longer wish to receive these emails, click [Unsubscribe]."
OPT_OUT_HOW_EN_NO_LINK = "To stop receiving these emails, turn off marketing consent in [My info]."
# 보낸 곳 — 광고 메일 본문에 꼭 넣을 명칭 · 전화번호 · 이메일 · 주소(사업자등록번호는 필수 아님).
# 전화번호는 광고 카카오톡 문의 줄(kakao_template_service.CONTACT)과 같은 번호.
SENDER_LINES = (
    "주식회사 애드믹스 · 02-582-4560 · admix.support@gmail.com",
    "서울특별시 강남구 역삼로 10길 6, 1층(역삼동)",
)


def subject_of(campaign: str) -> str:
    return f"(광고) [admix] <{campaign}> 콜라보 매장 모집 안내"


def build_collab_open_email(
    brand_name: str,
    campaign: str,
    *,
    base: str,
    collab_id: str,
    unsubscribe_link: str = "",
    brand_image_url: str | None = None,
    recruit_period: str = "",
    collab_period: str = "",
) -> tuple[str, str, str]:
    """(제목, 글 본문, HTML 본문). unsubscribe_link — 받는 주소의 수신거부 화면(없으면 [내 정보]만 안내).
    글 · 버튼 모양 · 안내/광고는 어드민 메일 템플릿(collab_open) — 광고면 수신거부 바닥글이 붙는다.
    brand_image_url — 본문에 콜라보 브랜드 사진을 넣었으면 그 자리에(없으면 그 사진 줄은 빠진다).
    recruit_period · collab_period — "12월 15일(화) ~ 12월 22일(화)" 꼴(collab_open_kakao.period), 비면 그 줄이 빠진다."""
    return mail_template_service.build(
        "collab_open",
        {"콜라보명": campaign, "브랜드명": brand_name, "모집기간": recruit_period, "콜라보기간": collab_period},
        base=base,
        link_values={mail_template_service.V_COLLAB_ID.name: collab_id},
        unsubscribe_link=unsubscribe_link,
        brand_image=brand_image_url,
    )


def _ids(only: list[str]) -> list[uuid.UUID]:
    """테스트 콜라보의 고른 회원 id — 비었으면 아무도 안 맞는 id 하나."""
    return [uuid.UUID(str(x)) for x in only] or [uuid.uuid4()]


def recipients(db: Session, only: list[str] | None = None) -> list[str]:
    """마케팅 정보를 이메일로 받는 활동 중 제휴사 회원의 주소(같은 주소는 한 번).
    only(테스트 콜라보의 고른 회원 id)가 있으면 그 회원들 중에서만.
    """
    rows = (
        db.query(User.email)
        .filter(
            User.member_category == "partner",
            User.status == "active",
            User.marketing_consent.is_(True),
            User.marketing_email.is_(True),
            func.coalesce(User.email, "") != "",
        )
        .filter(User.id.in_(_ids(only)) if only is not None else sa_true())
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
    emails = recipients(db, collab.get("testUserIds"))  # 테스트 콜라보면 고른 회원만
    if not emails:
        return
    from src.services.collab_open_kakao import period

    background.add_task(
        send_collab_open_emails,
        emails,
        collab["brandName"],
        collab["title"],
        collab["id"],
        collab.get("brandImageUrl"),
        period(collab.get("recruitStart"), collab.get("recruitEnd")),
        period(collab.get("startDate"), collab.get("endDate")),
    )


def send_collab_open_emails(
    emails: list[str],
    brand_name: str,
    campaign: str,
    collab_id: str,
    brand_image_url: str | None = None,
    recruit_period: str = "",
    collab_period: str = "",
) -> None:
    """받는 사람마다 한 통씩. SMTP 가 없으면 mailer 가 건너뛴다."""
    from src.config import get_settings

    base = get_settings().email_link_base
    sent = 0
    for email in emails:
        subject, text, html = build_collab_open_email(
            brand_name,
            campaign,
            base=base,
            collab_id=collab_id,
            unsubscribe_link=marketing_unsubscribe.page_link(base, email),
            brand_image_url=brand_image_url,
            recruit_period=recruit_period,
            collab_period=collab_period,
        )
        # recipients() 가 마케팅 이메일 동의 회원만 골랐다.
        sent += mail_template_service.send("collab_open", email, subject, text, html, consented=True)
    logger.info("새 콜라보 소식 메일 %d/%d통 (collab=%s)", sent, len(emails), collab_id)
