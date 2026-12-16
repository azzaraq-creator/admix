"""제휴사 카카오톡(브랜드메시지) 상황별 템플릿 — 어드민 메일 · 카카오톡 메뉴에서 본문 · 버튼 이름 · 사진을 고친다.

보내기는 지금처럼 자유형(BMS_FREE)이라 솔라피에 템플릿을 등록하지 않는다. 상황마다 #{변수}가 든 본문을 DB(kakao_template)에 두고,
보낼 때 값을 채운다. 고친 적 없는 상황은 기본 문구 — 같은 안내 메일의 상수에서 만들어, 메일 문구를 고치면 기본 문구도 따라간다.
상황마다 광고 / 안내를 고른다(정보통신망법 — 광고성 정보만 표기 · 야간 제한 대상).
- 광고: 끝에 수신거부 줄 · 문의 줄이 붙고, 20:50 ~ 08:00 엔 다음 08:00 에 보낸다.
  광고 표기 · 보낸 곳은 카카오가 말풍선 위 채널 이름에 "(광고) admix"로 붙여 주므로 본문엔 넣지 않는다.
- 안내(확정 요청 · 공지 같은 순수 정보성): 본문만, 밤에도 바로 보낸다. 이벤트 · 쿠폰 · 할인 문구가 한 줄이라도 있으면 광고다.
수신거부 · 문의 줄은 광고에 똑같이 붙는 공통 칸(kakao_setting) — 고칠 때 비지 않았는지를 본다.
값이 빈 변수가 있는 줄은 통째로 빠진다(상호 · 콜라보 기간 같은 선택 줄).
버튼 주소는 앞부분(사이트 주소 + /)이 고정이고 뒷부분만 고친다 — 보내는 쪽은 주소에 넣을 값(link_values)만 넘긴다.

알림톡(ALIMTALK) — 카카오 검수를 받은 상황은 브랜드메시지 대신 알림톡으로 보낸다. 문구 · 버튼은 카카오에 등록한 그대로만
나가므로 어드민에선 켜고 끄기만 하고, 보낼 땐 템플릿 ID 와 변수 값만 넘긴다(솔라피가 등록 문구에 채운다).
정보성이라 마케팅 동의 · 채널 친구가 아니어도 받고, 밤에도 바로 간다.
"""
from __future__ import annotations

import re
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path

import httpx
from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session

from src.models.kakao_template import KakaoSetting, KakaoTemplate
from src.services import button_link

# 광고 공통 줄의 기본값(어드민에서 고치지 않았을 때) — 끝의 수신거부 · 문의.
OPT_OUT = "더 받지 않으시려면 [내 정보] > [마케팅 정보 수신 동의]를 끄거나 채널을 차단해 주세요."
CONTACT = "문의 : 02-582-4560"
PHONE_RE = re.compile(r"\d{2,4}-?\d{3,4}-?\d{4}")
OPT_OUT_MAX = 200
OPT_OUT_LINES_MAX = 3
CONTACT_MAX = 60
FRAME_KEYS = ("opt_out", "contact")

VAR_RE = re.compile(r"#\{([^{}\s]+)\}")
# 솔라피 브랜드메시지 자유형 규격 — 텍스트형 1,300자 · 줄바꿈 99회, 이미지형 400자 · 줄바꿈 29회, 버튼 이름 14자.
TEXT_MAX, TEXT_BREAKS_MAX = 1300, 99
IMAGE_TEXT_MAX, IMAGE_BREAKS_MAX = 400, 29
BUTTON_MAX = 14
BODY_MAX = 1200

IMAGE_MODES = ("none", "brand", "upload")
# 이미지형 사진 — 가로:세로 2:1 ~ 3:4, 가로 500 이상, jpg/png 5MB 이하(권장 800×400).
IMAGE_WIDTH = 800
IMAGE_MIN_WIDTH = 500
RATIO_MAX = 2.0
RATIO_MIN = 0.75
# 가로 500 미만(브랜드 로고 등) — 늘리면 흐려지니 800×400 흰 바탕 가운데에 얹는다.
CANVAS_SIZE = (800, 400)
CANVAS_PAD = 60
CANVAS_UPSCALE_MAX = 2.0
_UPLOAD_EXTS = (".jpg", ".jpeg", ".png", ".webp")
_UPLOAD_MAX_BYTES = 10 * 1024 * 1024


@dataclass(frozen=True)
class Var:
    name: str
    desc: str
    sample: str
    # 여러 줄 값 — 버튼 주소엔 못 쓴다.
    block: bool = False


@dataclass(frozen=True)
class Spec:
    key: str
    label: str
    group: str
    when: str
    to: str
    link: str
    variables: tuple[Var, ...]
    body: Callable[[], str]
    button: Callable[[], str]
    image: str = "none"
    ad: bool = False
    # 콜라보 브랜드 사진을 붙일 수 있는 상황(보낼 때 콜라보를 알고 있음).
    brand_image: bool = False
    notes: tuple[str, ...] = field(default_factory=tuple)
    # 버튼 주소 — 사이트 주소 + "/" 뒤에 오는 부분과 그 주소에만 쓰는 변수. 코드에서만 정한다(어드민은 보기만).
    link_path: str = ""
    link_vars: tuple[Var, ...] = ()


def _lines(*parts) -> str:
    out: list[str] = []
    for p in parts:
        out.extend(p if isinstance(p, (list, tuple)) else [p])
    return "\n".join(out)


def _rows(*rows: tuple[str, str]) -> list[str]:
    return [f"▶ {label} : #{{{var}}}" for label, var in rows]


# ── 기본 문구 — 같은 안내 메일과 같은 말 ──────────────────────────────────────


def _collab_open_body() -> str:
    from src.services import collab_open_mail as o

    rows = _rows(("브랜드명", "브랜드명"), ("콜라보명", "콜라보명"), ("모집 기간", "모집기간"), ("콜라보 기간", "콜라보기간"))
    return _lines(o.LEAD, "", rows, "", o.AFTER)


def _confirm_body() -> str:
    from src.services import collab_confirm_mail as cf

    rows = _rows(("매장명", "매장명"), ("브랜드명", "브랜드명"), ("콜라보명", "콜라보명"), ("확정 기한", "확정기한"))
    return _lines(cf.LEAD, "", rows, "", cf.AFTER)


def _contract_body() -> str:
    from src.services import collab_contract_mail as ct

    rows = _rows(("매장명", "매장명"), ("브랜드명", "브랜드명"), ("콜라보명", "콜라보명"), ("콜라보 기간", "콜라보기간"))
    return _lines(ct.LEAD, "", rows, "", ct.AFTER, ct.NOTE)


def _notice_body() -> str:
    from src.services import collab_notice_mail as n

    rows = _rows(
        ("매장명", "매장명"),
        ("브랜드명", "브랜드명"),
        ("콜라보명", "콜라보명"),
        ("공지 제목", "공지제목"),
        ("등록 일시", "등록일시"),
    )
    return _lines(n.LEAD, "", rows, "", n.AFTER)


def _cancelled_body() -> str:
    from src.services import collab_cancel_mail as cc

    rows = _rows(
        ("매장명", "매장명"),
        ("브랜드명", "브랜드명"),
        ("콜라보명", "콜라보명"),
        ("콜라보 기간", "콜라보기간"),
        ("취소 일시", "취소일시"),
    )
    return _lines(cc.LEAD, "", rows, "", cc.AFTER)


def _visit_body(kind: str) -> Callable[[], str]:
    def body() -> str:
        from src.services import collab_visit_mail as v

        c = v.COPY[kind]
        rows = _rows(
            ("매장명", "매장명"),
            ("브랜드명", "브랜드명"),
            ("콜라보명", "콜라보명"),
            (c.row, "방문일정"),
        )
        return _lines(c.lead, "", rows, "", c.after)

    return body


def _visit_label(kind: str) -> Callable[[], str]:
    def get() -> str:
        from src.services import collab_visit_mail as v

        return v.COPY[kind].link_label

    return get


def _visit_spec(kind: str, label: str, when: str) -> Spec:
    return Spec(
        key=f"{kind}_visit",
        label=label,
        group="콜라보 안내",
        when=when,
        to="안내를 받은 확정 매장의 회원",
        link="그 콜라보 상세",
        variables=(
            V_STORE,
            V_BRAND,
            V_CAMPAIGN,
            Var("방문일정", "방문 안내 창에서 정한 날 수와 기한", "3일 이내, 12월 13일(일)까지"),
        ),
        body=_visit_body(kind),
        button=_visit_label(kind),
        link_path="partners/collabs/#{콜라보ID}",
        link_vars=(V_COLLAB_ID,),
    )


def _biz_verified_body() -> str:
    from src.services import biz_license_mail as b

    lead, intro = b.APPROVED_LEAD
    features = [line for name, desc in b.FEATURES["partner"] for line in (f"▶ {name}", desc)]
    return _lines(lead, "", intro, features)


def _biz_rejected_body() -> str:
    from src.services import biz_license_mail as b

    steps = [f"{mark} {step}" for mark, step in zip(b.STEP_MARKS, b.RESUBMIT_STEPS)]
    return _lines(
        b.REJECTED_LEAD,
        "",
        "[반려 사유]",
        "#{반려사유}",
        "",
        "▶ 상호 : #{상호}",
        "",
        "[다시 제출하는 방법]",
        steps,
        b.PROFILE_WHERE,
        "",
        b.RESUBMIT_AFTER,
    )


def _store_edit_body() -> str:
    from src.services import store_request_mail as sr

    return _lines(sr.LEAD, "", "▶ 매장명 : #{매장명}", "▶ 수정 내용", "#{수정내용}", "", sr.AFTER)


def _label(module: str) -> Callable[[], str]:
    def get() -> str:
        import importlib

        return importlib.import_module(f"src.services.{module}").LINK_LABEL

    return get


V_STORE = Var("매장명", "받는 회원의 매장 이름(매장이 여럿이면 쉼표로 이어요)", "admix 카페 성수점")
V_BRAND = Var("브랜드명", "콜라보를 여는 브랜드", "브랜드")
V_CAMPAIGN = Var("콜라보명", "콜라보 이름", "겨울 시즌 콜라보")
# 버튼 주소에만 쓰는 값.
V_COLLAB_ID = Var("콜라보ID", "그 콜라보의 ID(주소에만 써요)", "1f3e9c2a")
V_CONTRACT = Var("계약서코드", "그 매장 계약서 서명 화면의 코드(주소에만 써요)", "a7kp3x")

SPECS: tuple[Spec, ...] = (
    Spec(
        key="collab_open",
        label="새 콜라보 소식",
        group="콜라보 소식",
        when="매장 모집을 시작할 때",
        to="카카오톡을 고른 채널 친구",
        link="그 콜라보 상세",
        variables=(
            V_BRAND,
            V_CAMPAIGN,
            Var("모집기간", "매장 모집 기간", "12월 15일(화) ~ 12월 22일(화)"),
            Var("콜라보기간", "콜라보 진행 기간", "12월 28일(월) ~ 1월 10일(일)"),
        ),
        body=_collab_open_body,
        button=_label("collab_open_mail"),
        image="brand",
        ad=True,
        brand_image=True,
        link_path="partners/collabs/#{콜라보ID}",
        link_vars=(V_COLLAB_ID,),
    ),
    Spec(
        key="confirm_request",
        label="콜라보 최종 확정 요청",
        group="콜라보 안내",
        when="매장에 최종 확정 요청을 보낼 때",
        to="그 매장에 연결된 회원",
        link="그 콜라보 상세",
        variables=(V_STORE, V_BRAND, V_CAMPAIGN, Var("확정기한", "이 날 밤 12시까지 확정해야 해요", "12월 18일(금) 23:59까지")),
        body=_confirm_body,
        button=_label("collab_confirm_mail"),
        link_path="partners/collabs/#{콜라보ID}",
        link_vars=(V_COLLAB_ID,),
    ),
    Spec(
        key="contract_sign",
        label="매장 계약서 서명 요청",
        group="콜라보 안내",
        when="admix가 매장 계약서를 보낼 때",
        to="그 매장에 연결된 회원",
        link="계약서 서명 화면",
        variables=(
            V_STORE,
            V_BRAND,
            V_CAMPAIGN,
            Var("콜라보기간", "콜라보 날짜(정해지지 않았으면 그 줄은 빠져요)", "12월 21일(월) ~ 1월 3일(일)"),
        ),
        body=_contract_body,
        button=_label("collab_contract_mail"),
        link_path="partners/contract/#{계약서코드}",
        link_vars=(V_CONTRACT,),
    ),
    Spec(
        key="notice",
        label="콜라보 진행 안내",
        group="콜라보 안내",
        when="콜라보에 진행 안내를 올릴 때",
        to="참여 확정한 매장의 회원",
        link="그 콜라보 진행 안내 탭",
        variables=(
            V_STORE,
            V_BRAND,
            V_CAMPAIGN,
            Var("공지제목", "올린 공지 제목", "설치 일정 안내"),
            Var("등록일시", "공지를 올린 때", "12월 10일(목) 15:40"),
        ),
        body=_notice_body,
        button=_label("collab_notice_mail"),
        link_path="partners/collabs/#{콜라보ID}?tab=notices",
        link_vars=(V_COLLAB_ID,),
    ),
    Spec(
        key="collab_cancelled",
        label="콜라보 취소 안내",
        group="콜라보 안내",
        when="광고주가 콜라보를 취소할 때",
        to="참여 확정한 매장의 회원",
        link="그 콜라보 상세",
        variables=(
            V_STORE,
            V_BRAND,
            V_CAMPAIGN,
            Var("콜라보기간", "콜라보 진행 기간", "12월 28일(월) ~ 1월 10일(일)"),
            Var("취소일시", "광고주가 취소한 때", "12월 10일(목) 15:40"),
        ),
        body=_cancelled_body,
        button=_label("collab_cancel_mail"),
        link_path="partners/collabs/#{콜라보ID}",
        link_vars=(V_COLLAB_ID,),
    ),
    _visit_spec("install", "설치 방문 안내", "관리자가 설치 방문 안내를 보낼 때"),
    _visit_spec("removal", "철수 · 회수 방문 안내", "관리자가 철수 방문 안내를 보낼 때"),
    Spec(
        key="biz_verified",
        label="사업자등록증 인증 완료",
        group="회원 · 매장 안내",
        when="사업자등록증을 인증 완료할 때",
        to="제휴사 회원",
        link="콜라보 참여",
        variables=(),
        body=_biz_verified_body,
        button=lambda: "콜라보 보러 가기",
        link_path="partners/collabs",
    ),
    Spec(
        key="biz_rejected",
        label="사업자등록증 반려",
        group="회원 · 매장 안내",
        when="사업자등록증을 반려할 때",
        to="제휴사 회원",
        link="내 정보 사업자등록증 칸",
        variables=(
            Var("반려사유", "적은 반려 사유(300자까지, 비면 기본 안내)", "사진이 흐려 글자를 읽을 수 없습니다."),
            Var("상호", "사업자등록증의 상호(없으면 그 줄은 빠져요)", "admix 카페"),
        ),
        body=_biz_rejected_body,
        button=lambda: "사업자등록증 다시 올리기",
        link_path="partners/profile#biz-license",
    ),
    Spec(
        key="store_edit",
        label="매장 정보 수정 반영",
        group="회원 · 매장 안내",
        when="매장 정보 수정을 반영할 때",
        to="요청한 회원",
        link="내 매장",
        variables=(
            V_STORE,
            Var(
                "수정내용",
                "바뀐 항목 — 한 줄에 하나씩 번호를 붙여 5개까지(넘으면 \"외 N건\")",
                "1. 영업시간 : 10:00 ~ 21:00\n2. 전화번호 : 02-123-4567",
                block=True,
            ),
        ),
        body=_store_edit_body,
        button=lambda: "내 매장 보러 가기",
        link_path="partners/stores",
    ),
)
SPEC = {s.key: s for s in SPECS}


@dataclass(frozen=True)
class Alimtalk:
    """카카오 검수를 받은 알림톡 템플릿 — body · button · link 는 솔라피에 등록한 글과 똑같아야 한다(미리보기 · 보낼 변수 이름)."""

    template_id: str
    body: str = ""
    button: str = ""
    # 버튼 주소 전체(등록한 그대로) — #{변수}가 있으면 그 값도 보낸다.
    link: str = ""
    title: str = ""
    # 부가 정보(본문 아래 작은 글, 고정)
    extra: str = ""

    @property
    def ready(self) -> bool:
        """등록 문구를 옮겨 적은 것만 알림톡으로 — 비어 있으면 브랜드메시지 그대로."""
        return bool(self.template_id and self.body)

    def names(self) -> list[str]:
        return list(dict.fromkeys(VAR_RE.findall(f"{self.title}\n{self.body}\n{self.link}")))


# 알림톡에서 값이 빈 변수(상호 · 콜라보 기간 등) — 등록 문구라 줄을 뺄 수 없어 이 글자를 넣는다.
ALIMTALK_EMPTY = "-"

ALIMTALK: dict[str, Alimtalk] = {
    "biz_verified": Alimtalk(
        "KA01TP261211035402545RG5ydl3sVUb",
        body=(
            "제출해 주신 사업자등록증의 검토가 끝나 인증이 완료되었습니다.\n"
            "\n"
            "이제 아래 기능을 이용하실 수 있습니다.\n"
            "▶ 콜라보 상세 보기\n"
            "브랜드가 진행하는 콜라보 내용을 자세히 볼 수 있습니다.\n"
            "▶ 콜라보 참여\n"
            "원하는 콜라보에 참여를 신청할 수 있습니다."
        ),
        button="콜라보 보러 가기",
        link="https://www.admix.co.kr/partners/collabs",
    ),
    "biz_rejected": Alimtalk(
        "KA01TP2612110402329251cDhANE889y",
        body=(
            "제출해 주신 사업자등록증을 검토한 결과, 아래 사유로 인증이 반려되었습니다.\n"
            "▶ 반려 사유\n"
            "#{반려사유}\n"
            "\n"
            "▶ 다시 제출하는 방법\n"
            "① 화면의 프로필 버튼을 누릅니다.\n"
            "② [내 정보]를 고릅니다.\n"
            "③ [사업자등록증]에 파일을 다시 올리고 저장합니다.\n"
            "(프로필 버튼은 PC에선 화면 왼쪽 아래, 휴대폰에선 화면 왼쪽 위에 있습니다.)\n"
            "\n"
            "다시 제출해 주시면 3영업일 안에 검토 결과를 알려 드리겠습니다."
        ),
        button="사업자등록증 다시 올리기",
        link="https://www.admix.co.kr/partners/profile#biz-license",
    ),
    "store_edit": Alimtalk(
        "KA01TP261211044642887DWSj9AQpGSM",
        body=(
            "요청하신 매장 정보 수정이 반영되었습니다.\n"
            "\n"
            "▶ 매장명 : #{매장명}\n"
            "▶ 수정 내용\n"
            "#{수정내용}\n"
            "\n"
            "바뀐 정보는 [내 매장]에서 확인하실 수 있습니다."
        ),
        button="내 매장 보러 가기",
        link="https://www.admix.co.kr/partners/stores",
    ),
    "confirm_request": Alimtalk(
        "KA01TP261211051038993FAot88vBNOr",
        body=(
            "참여 신청하신 콜라보에 브랜드가 최종 확정을 요청했습니다.\n"
            "\n"
            "▶ 매장명 : #{매장명}\n"
            "▶ 브랜드명 : #{브랜드명}\n"
            "▶ 콜라보명 : #{콜라보명}\n"
            "▶ 확정 기한 : #{확정기한}\n"
            "\n"
            "• 기한 안에 콜라보 내용을 확인하고 최종 확정해 주세요.\n"
            "• 참여가 어려우시면 같은 화면에서 거절하실 수 있습니다.\n"
            "• 기한이 지나면 미참여로 처리됩니다."
        ),
        button="콜라보 자세히 보기",
        link="https://www.admix.co.kr/partners/collabs/#{콜라보ID}",
        extra="이 메시지는 admix 콜라보에 참여 신청하신 매장 회원님께 발송됩니다.",
    ),
    "contract_sign": Alimtalk(
        "KA01TP261211052448927KF2gVhsnt1R",
        body=(
            "최종 확정하신 콜라보의 매장 계약서가 도착했습니다.\n"
            "\n"
            "▶ 매장명 : #{매장명}\n"
            "▶ 브랜드명 : #{브랜드명}\n"
            "▶ 콜라보명 : #{콜라보명}\n"
            "▶ 콜라보 기간 : #{콜라보기간}\n"
            "\n"
            "계약서 내용을 확인하고 전자 서명해 주세요."
        ),
        button="계약서 서명하러 가기",
        link="https://www.admix.co.kr/partners/contract/#{계약서코드}",
        extra="서명은 이 매장에 연결된 계정으로 로그인한 뒤 할 수 있습니다.",
    ),
    # 진행 안내 — 안내 제목(자유 글)은 알림톡 등록 문구에 넣을 수 없어 도착만 알린다(제목은 메일 · 콜라보 화면에).
    "notice": Alimtalk(
        "KA01TP261211053653214Rgx3hplC2Hc",
        body=(
            "참여하신 콜라보의 admix 담당자가 매장에 메시지를 보냈습니다.\n"
            "\n"
            "▶ 매장명 : #{매장명}\n"
            "▶ 브랜드명 : #{브랜드명}\n"
            "▶ 콜라보명 : #{콜라보명}\n"
            "▶ 보낸 일시 : #{등록일시}\n"
            "\n"
            "메시지는 콜라보 화면에서 보실 수 있습니다. 읽으신 뒤 [확인했어요]를 눌러 주세요."
        ),
        button="메시지 보기",
        link="https://www.admix.co.kr/partners/collabs/#{콜라보ID}?tab=notices",
    ),
    "collab_cancelled": Alimtalk(
        "KA01TP261211054456104t4PRp0f0DUO",
        body=(
            "참여하신 콜라보가 브랜드 사정으로 취소되었습니다.\n"
            "\n"
            "▶ 매장명 : #{매장명}\n"
            "▶ 브랜드명 : #{브랜드명}\n"
            "▶ 콜라보명 : #{콜라보명}\n"
            "▶ 취소 일시 : #{취소일시}\n"
            "\n"
            "궁금하신 점은 admix로 문의해 주세요."
        ),
        button="콜라보 보러 가기",
        link="https://www.admix.co.kr/partners/collabs/#{콜라보ID}",
    ),
    "install_visit": Alimtalk(
        "KA01TP2612110548012826SRouvmGNzh",
        body=(
            "참여하신 콜라보의 설치 방문 일정을 안내드립니다.\n"
            "\n"
            "▶ 매장명 : #{매장명}\n"
            "▶ 브랜드명 : #{브랜드명}\n"
            "▶ 콜라보명 : #{콜라보명}\n"
            "▶ 설치 방문 : #{방문일정}\n"
            "\n"
            "방문 일정은 콜라보 상세에서도 확인하실 수 있습니다."
        ),
        button="설치 안내 보기",
        link="https://www.admix.co.kr/partners/collabs/#{콜라보ID}",
    ),
    "removal_visit": Alimtalk(
        "KA01TP261211055004661c7gl0GJziA0",
        body=(
            "참여하신 콜라보의 철수·회수 방문 일정을 안내드립니다.\n"
            "\n"
            "▶ 매장명 : #{매장명}\n"
            "▶ 브랜드명 : #{브랜드명}\n"
            "▶ 콜라보명 : #{콜라보명}\n"
            "▶ 철수 방문 : #{방문일정}\n"
            "\n"
            "방문 일정은 콜라보 상세에서도 확인하실 수 있습니다."
        ),
        button="철수·회수 안내 보기",
        link="https://www.admix.co.kr/partners/collabs/#{콜라보ID}",
    ),
}


def alimtalk(key: str) -> Alimtalk | None:
    """그 상황을 알림톡으로 보내면 템플릿, 아니면 None(브랜드메시지)."""
    a = ALIMTALK.get(key)
    return a if a is not None and a.ready else None


@dataclass(frozen=True)
class Template:
    """지금 쓰는 템플릿(고친 값 또는 기본)."""

    key: str
    enabled: bool
    body: str
    button: str
    image_mode: str
    image_url: str | None
    ad: bool = False


@dataclass(frozen=True)
class Frame:
    """광고 끝에 똑같이 붙는 줄 — 수신거부 · 문의."""

    opt_out: str = OPT_OUT
    contact: str = CONTACT


DEFAULT_FRAME = Frame()


@dataclass(frozen=True)
class Rendered:
    text: str
    button: str
    image_mode: str
    image_url: str | None
    # 광고면 밤(20:50 ~ 08:00)엔 08:00 에 보낸다.
    ad: bool = True
    # 버튼 주소의 사이트 안 경로(/partners/…) — 보낼 때 사이트 주소를 붙인다(button_link.full).
    path: str = ""
    # 알림톡 템플릿 ID — 있으면 알림톡으로 보내고 text 는 미리보기 · 기록용(솔라피가 등록 문구에 variables 를 채운다).
    alimtalk: str = ""
    variables: dict[str, str] = field(default_factory=dict)


def _spec(key: str) -> Spec:
    spec = SPEC.get(key)
    if spec is None:
        raise HTTPException(status_code=404, detail="없는 카카오톡이에요.")
    return spec


def _effective(spec: Spec, row: KakaoTemplate | None) -> Template:
    mode = (row.image_mode if row else None) or spec.image
    url = row.image_url if row else None
    if mode == "upload" and not url:
        mode = "none"
    return Template(
        key=spec.key,
        enabled=row.enabled if row else True,
        body=(row.body if row and row.body is not None else spec.body()),
        button=(row.button if row and row.button else spec.button()),
        image_mode=mode,
        image_url=url if mode == "upload" else None,
        ad=row.ad if row is not None and row.ad is not None else spec.ad,
    )


def default(key: str) -> Template:
    """고친 적 없을 때의 기본 템플릿."""
    return _effective(_spec(key), None)


def get(key: str, db: Session | None = None) -> Template:
    """지금 쓰는 템플릿. db 가 없으면 잠깐 세션을 연다(메일 모듈 · 백그라운드에서 부를 때)."""
    if db is not None:
        row = db.get(KakaoTemplate, key)
        return _effective(_spec(key), row)
    from src.database import SessionLocal

    with SessionLocal() as s:
        row = s.get(KakaoTemplate, key)
        return _effective(_spec(key), row)


def _frame_of(db: Session) -> Frame:
    rows = {r.key: r.value for r in db.query(KakaoSetting).filter(KakaoSetting.key.in_(FRAME_KEYS)).all()}
    return Frame(
        opt_out=rows.get("opt_out") or DEFAULT_FRAME.opt_out,
        contact=rows.get("contact") or DEFAULT_FRAME.contact,
    )


def frame(db: Session | None = None) -> Frame:
    """지금 쓰는 맺음말."""
    if db is not None:
        return _frame_of(db)
    from src.database import SessionLocal

    with SessionLocal() as s:
        return _frame_of(s)


def fill(body: str, values: dict[str, str]) -> str:
    """#{변수}를 채운다 — 값이 빈 변수가 든 줄은 빼고, 빈 줄이 겹치면 하나로."""
    out: list[str] = []
    for line in body.replace("\r\n", "\n").split("\n"):
        names = VAR_RE.findall(line)
        if any(not (values.get(n) or "").strip() for n in names):
            continue
        filled = VAR_RE.sub(lambda m: values[m.group(1)], line)
        if not filled.strip() and (not out or not out[-1].strip()):
            continue
        out.append(filled.rstrip())
    while out and not out[-1].strip():
        out.pop()
    return "\n".join(out)


def compose(body_text: str, f: Frame | None = None, ad: bool = True) -> str:
    f = f or DEFAULT_FRAME
    if ad:
        return "\n".join([body_text, "", f.opt_out, f.contact])
    return body_text


def render_template(
    t: Template, values: dict[str, str], f: Frame | None = None, link_values: dict[str, str] | None = None
) -> Rendered:
    spec = _spec(t.key)
    return Rendered(
        text=compose(fill(t.body, values), f, t.ad),
        button=t.button,
        image_mode=t.image_mode,
        image_url=t.image_url,
        ad=t.ad,
        path=button_link.path(spec.link_path, {**values, **(link_values or {})}),
    )


def render(
    key: str, values: dict[str, str], db: Session | None = None, *, link_values: dict[str, str] | None = None
) -> Rendered | None:
    """보낼 글 · 버튼 · 사진 방식 · 버튼 경로. 어드민에서 꺼 둔 상황이면 None(보내지 않는다).
    link_values — 버튼 주소에만 쓰는 값(콜라보ID 등)."""
    t = get(key, db)
    if not t.enabled:
        return None
    a = alimtalk(key)
    if a is not None:
        return render_alimtalk(key, a, {**values, **(link_values or {})})
    return render_template(t, values, frame(db), link_values)


def render_alimtalk(key: str, a: Alimtalk, values: dict[str, str]) -> Rendered:
    """알림톡 — 등록 문구의 변수만 채워 보낸다. 값이 빈 변수는 ALIMTALK_EMPTY."""
    vals = {n: (values.get(n) or "").strip() or ALIMTALK_EMPTY for n in a.names()}
    return Rendered(
        text=VAR_RE.sub(lambda m: vals.get(m.group(1), m.group(0)), a.body),
        button=a.button,
        image_mode="none",
        image_url=None,
        ad=False,
        path=button_link.path(_spec(key).link_path, values),
        alimtalk=a.template_id,
        variables={f"#{{{n}}}": v for n, v in vals.items()},
    )


def samples(key: str, spec: Spec | None = None) -> dict[str, str]:
    spec = spec or _spec(key)
    return {v.name: v.sample for v in (*spec.variables, *spec.link_vars)}


def fits_image(text: str) -> bool:
    return len(text) <= IMAGE_TEXT_MAX and text.count("\n") <= IMAGE_BREAKS_MAX


# ── 사진 ──────────────────────────────────────────────────────────────────


def _rgb_on_white(img):
    """투명한 곳은 흰색으로(그냥 RGB 로 바꾸면 검게 된다)."""
    from PIL import Image

    if img.mode in ("RGBA", "LA", "P", "PA"):
        img = img.convert("RGBA")
        bg = Image.new("RGB", img.size, "white")
        bg.paste(img, mask=img.getchannel("A"))
        return bg
    return img.convert("RGB")


def _on_canvas(img):
    from PIL import Image

    cw, ch = CANVAS_SIZE
    w, h = img.size
    scale = min((cw - 2 * CANVAS_PAD) / w, (ch - 2 * CANVAS_PAD) / h, CANVAS_UPSCALE_MAX)
    img = img.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", CANVAS_SIZE, "white")
    canvas.paste(img, ((cw - img.width) // 2, (ch - img.height) // 2))
    return canvas


def bms_jpeg(content: bytes) -> bytes:
    """브랜드메시지 이미지 규격으로 — 비율이 2:1 ~ 3:4 를 벗어나면 가운데를 잘라 맞추고, 가로 800 이하 JPEG.
    가로 500 미만은 솔라피가 받지 않아 800×400 흰 바탕 가운데에 얹는다."""
    from PIL import Image, ImageOps

    with Image.open(BytesIO(content)) as src:
        img = _rgb_on_white(ImageOps.exif_transpose(src))
    w, h = img.size
    if w < IMAGE_MIN_WIDTH:
        out = BytesIO()
        _on_canvas(img).save(out, format="JPEG", quality=90, optimize=True)
        return out.getvalue()
    if w / h > RATIO_MAX:
        nw = int(h * RATIO_MAX)
        img = img.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
    elif w / h < RATIO_MIN:
        nh = int(w / RATIO_MIN)
        img = img.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
    if img.width > IMAGE_WIDTH:
        img = img.resize((IMAGE_WIDTH, round(img.height * IMAGE_WIDTH / img.width)), Image.Resampling.LANCZOS)
    out = BytesIO()
    img.save(out, format="JPEG", quality=85, optimize=True)
    return out.getvalue()


def image_bytes(url: str | None) -> bytes | None:
    """사진 — 로컬 저장(/uploads/…)이면 파일, 아니면 주소에서 받는다."""
    if not url:
        return None
    if url.startswith("/uploads/"):
        from src.config import get_settings

        p = Path(get_settings().upload_dir) / url.removeprefix("/uploads/")
        return p.read_bytes() if p.is_file() else None
    if url.startswith(("http://", "https://")):
        res = httpx.get(url, timeout=15.0, follow_redirects=True)
        res.raise_for_status()
        return res.content
    return None


def upload_solapi_image(url: str | None, *, name: str) -> str | None:
    """사진을 솔라피에 올려 imageId — 사진이 없으면 None. 실패는 부른 쪽이 잡는다."""
    from src.utils import solapi

    content = image_bytes(url)
    if not content:
        return None
    return solapi.upload_image(bms_jpeg(content), name=name)


def save_upload(file: UploadFile) -> str:
    """어드민이 올린 사진을 브랜드메시지 규격으로 맞춰 저장하고 주소를 돌려준다(로컬은 upload_dir, 운영은 S3)."""
    from src.config import get_settings
    from src.services import media_service as ms

    ext = Path(file.filename or "").suffix.lower()
    if ext not in _UPLOAD_EXTS:
        raise HTTPException(status_code=400, detail="JPG · PNG · WEBP 사진만 올릴 수 있어요.")
    content = file.file.read(_UPLOAD_MAX_BYTES + 1)
    if len(content) > _UPLOAD_MAX_BYTES:
        raise HTTPException(status_code=400, detail="사진은 10MB 이하만 올릴 수 있어요.")
    try:
        content = bms_jpeg(content)
    except Exception as e:
        raise HTTPException(status_code=400, detail="사진을 읽지 못했어요. 다른 파일로 올려 주세요.") from e
    settings = get_settings()
    key = f"kakao/{uuid.uuid4().hex}.jpg"
    if settings.media_image_storage == "local":
        dest = Path(settings.upload_dir) / key
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(content)
        return f"/uploads/{key}"
    ms._s3_client().put_object(Bucket=settings.s3_bucket, Key=key, Body=content, ContentType="image/jpeg")
    return ms._s3_public_url(settings.s3_bucket, settings.aws_region, key)


# ── 어드민 ────────────────────────────────────────────────────────────────


def _out(t: Template) -> dict:
    return {
        "enabled": t.enabled,
        "body": t.body,
        "button": t.button,
        "imageMode": t.image_mode,
        "imageUrl": t.image_url,
        "ad": t.ad,
    }


def _row_out(spec: Spec, row: KakaoTemplate | None, names: dict) -> dict:
    t = _effective(spec, row)
    customized = bool(row) and (
        row.body is not None
        or bool(row.button)
        or row.image_mode is not None
        or row.ad is not None
    )
    return {
        "key": spec.key,
        "label": spec.label,
        "group": spec.group,
        "when": spec.when,
        "to": spec.to,
        "link": spec.link,
        "linkUrl": button_link.root_text() + spec.link_path,
        "variables": [{"name": v.name, "desc": v.desc, "sample": v.sample} for v in spec.variables],
        "imageModes": [m for m in IMAGE_MODES if m != "brand" or spec.brand_image],
        "current": _out(t),
        "default": _out(_effective(spec, None)),
        "customized": customized,
        "updatedAt": row.updated_at.isoformat() if row and customized else None,
        "updatedBy": names.get(row.updated_by) if row and customized else None,
        "alimtalk": _alimtalk_out(spec),
    }


def _alimtalk_out(spec: Spec) -> dict | None:
    a = alimtalk(spec.key)
    if a is None:
        return None
    return {
        "templateId": a.template_id,
        "title": a.title,
        "body": a.body,
        "button": a.button,
        "link": a.link,
        "extra": a.extra,
        "variables": a.names(),
        "sample": render_alimtalk(spec.key, a, samples(spec.key, spec)).text,
    }


def admin_list(db: Session) -> dict:
    from src.models.admin import Admin
    from src.utils import solapi

    rows = {r.key: r for r in db.query(KakaoTemplate).all()}
    settings = {r.key: r for r in db.query(KakaoSetting).filter(KakaoSetting.key.in_(FRAME_KEYS)).all()}
    ids = {r.updated_by for r in [*rows.values(), *settings.values()] if r.updated_by}
    names = {a.id: (a.name or a.email) for a in db.query(Admin).filter(Admin.id.in_(ids)).all()} if ids else {}
    f = _frame_of(db)
    last = max(settings.values(), key=lambda r: r.updated_at, default=None)
    return {
        "templates": [_row_out(s, rows.get(s.key), names) for s in SPECS],
        "frame": {
            "optOut": f.opt_out,
            "contact": f.contact,
            "defaultOptOut": DEFAULT_FRAME.opt_out,
            "defaultContact": DEFAULT_FRAME.contact,
            "customized": bool(settings),
            "updatedAt": last.updated_at.isoformat() if last else None,
            "updatedBy": names.get(last.updated_by) if last else None,
        },
        "limits": {
            "text": TEXT_MAX,
            "textBreaks": TEXT_BREAKS_MAX,
            "imageText": IMAGE_TEXT_MAX,
            "imageBreaks": IMAGE_BREAKS_MAX,
            "button": BUTTON_MAX,
            "optOut": OPT_OUT_MAX,
            "contact": CONTACT_MAX,
        },
        "sending": solapi.enabled(),
    }


def _check(spec: Spec, body: str, button: str, image_mode: str, image_url: str | None, f: Frame, ad: bool) -> None:
    if not body.strip():
        raise HTTPException(status_code=400, detail="본문을 적어 주세요.")
    if len(body) > BODY_MAX:
        raise HTTPException(status_code=400, detail=f"본문은 {BODY_MAX}자까지 적을 수 있어요.")
    known = {v.name for v in spec.variables}
    unknown = [n for n in dict.fromkeys(VAR_RE.findall(body)) if n not in known]
    if unknown:
        names = ", ".join(f"#{{{n}}}" for n in unknown)
        raise HTTPException(status_code=400, detail=f"이 상황에서 쓸 수 없는 변수예요: {names}")
    if not button.strip():
        raise HTTPException(status_code=400, detail="버튼 이름을 적어 주세요.")
    if len(button) > BUTTON_MAX:
        raise HTTPException(status_code=400, detail=f"버튼 이름은 {BUTTON_MAX}자까지예요.")
    if image_mode not in IMAGE_MODES or (image_mode == "brand" and not spec.brand_image):
        raise HTTPException(status_code=400, detail="고를 수 없는 사진 방식이에요.")
    if image_mode == "upload" and not image_url:
        raise HTTPException(status_code=400, detail="보낼 사진을 올려 주세요.")
    _check_length(spec, body, image_mode, f, ad)


def _check_length(spec: Spec, body: str, image_mode: str, f: Frame, ad: bool, *, who: str = "") -> None:
    text = compose(fill(body, samples(spec.key, spec)), f, ad)
    if len(text) > TEXT_MAX or text.count("\n") > TEXT_BREAKS_MAX:
        raise HTTPException(status_code=400, detail=f"{who}글이 너무 길어요. {TEXT_MAX}자 · 줄바꿈 {TEXT_BREAKS_MAX}번까지예요.")
    if image_mode != "none" and not fits_image(text):
        raise HTTPException(
            status_code=400,
            detail=f"{who}사진을 붙이면 글은 {IMAGE_TEXT_MAX}자 · 줄바꿈 {IMAGE_BREAKS_MAX}번까지예요. 글을 줄이거나 사진을 빼 주세요.",
        )


def _draft(spec: Spec, data: dict) -> Template:
    mode = data.get("imageMode") or "none"
    return Template(
        key=spec.key,
        enabled=bool(data.get("enabled", True)),
        body=(data.get("body") or "").replace("\r\n", "\n").rstrip(),
        button=(data.get("button") or "").strip(),
        image_mode=mode,
        image_url=(data.get("imageUrl") or None) if mode == "upload" else None,
        ad=bool(data.get("ad", spec.ad)),
    )


def admin_save(db: Session, key: str, data: dict, admin_id) -> dict:
    """저장 — 기본과 같은 칸은 비워 둬서(NULL) 메일 문구가 바뀌면 같이 따라가게 한다."""
    row = db.get(KakaoTemplate, key)
    spec = _spec(key)
    if alimtalk(key) is not None:
        # 알림톡은 등록 문구 그대로라 켜고 끄기만 저장한다.
        row = row or KakaoTemplate(key=key)
        row.enabled = bool(data.get("enabled", True))
        row.updated_by = admin_id
        row.updated_at = datetime.now(timezone.utc)
        db.add(row)
        db.commit()
        return admin_list(db)
    t = _draft(spec, data)
    _check(spec, t.body, t.button, t.image_mode, t.image_url, _frame_of(db), t.ad)
    default = _effective(spec, None)
    row = row or KakaoTemplate(key=key)
    row.enabled = t.enabled
    row.body = None if t.body == default.body else t.body
    row.button = None if t.button == default.button else t.button
    row.image_mode = None if t.image_mode == default.image_mode else t.image_mode
    row.image_url = t.image_url
    row.ad = None if t.ad == default.ad else t.ad
    row.updated_by = admin_id
    row.updated_at = datetime.now(timezone.utc)
    db.add(row)
    db.commit()
    return admin_list(db)


def admin_save_frame(db: Session, data: dict, admin_id) -> dict:
    """공통 줄 저장 — 수신거부 · 문의 전화번호가 빠지지 않게 보고, 길어져 한도를 넘는 상황이 없는지도 본다."""
    opt_out = "\n".join(x.strip() for x in (data.get("optOut") or "").replace("\r\n", "\n").strip().split("\n"))
    contact = " ".join((data.get("contact") or "").split())
    if not opt_out:
        raise HTTPException(status_code=400, detail="수신거부 방법을 적어 주세요.")
    if len(opt_out) > OPT_OUT_MAX or opt_out.count("\n") + 1 > OPT_OUT_LINES_MAX:
        raise HTTPException(status_code=400, detail=f"수신거부는 {OPT_OUT_MAX}자 · {OPT_OUT_LINES_MAX}줄까지예요.")
    if not PHONE_RE.search(contact):
        raise HTTPException(status_code=400, detail=f"문의 전화번호를 적어 주세요. 예: {CONTACT}")
    if len(contact) > CONTACT_MAX:
        raise HTTPException(status_code=400, detail=f"문의는 {CONTACT_MAX}자까지예요.")
    f = Frame(opt_out=opt_out, contact=contact)
    rows = {r.key: r for r in db.query(KakaoTemplate).all()}
    for spec in SPECS:
        if alimtalk(spec.key) is not None:
            continue
        t = _effective(spec, rows.get(spec.key))
        _check_length(spec, t.body, t.image_mode, f, t.ad, who=f"'{spec.label}' 카카오톡 — ")
    for key, value in (("opt_out", opt_out), ("contact", contact)):
        row = db.get(KakaoSetting, key)
        if value == getattr(DEFAULT_FRAME, key):
            if row is not None:
                db.delete(row)
            continue
        row = row or KakaoSetting(key=key)
        row.value = value
        row.updated_by = admin_id
        row.updated_at = datetime.now(timezone.utc)
        db.add(row)
    db.commit()
    return admin_list(db)


def admin_reset_frame(db: Session) -> dict:
    db.query(KakaoSetting).filter(KakaoSetting.key.in_(FRAME_KEYS)).delete(synchronize_session=False)
    db.commit()
    return admin_list(db)


def _sample_brand_image(db: Session) -> str | None:
    """시험 보내기 — 브랜드 사진은 가장 최근 콜라보 것을 빌린다."""
    from src.models.collab import Collab

    row = (
        db.query(Collab.brand_image_url)
        .filter(Collab.brand_image_url.isnot(None), Collab.brand_image_url != "")
        .order_by(Collab.created_at.desc())
        .first()
    )
    return row[0] if row else None


def admin_test_send(db: Session, key: str, data: dict) -> dict:
    """화면에 적힌(저장 전) 문구를 예시 값으로 채워 번호 하나에 보낸다. 밤(20:50 ~ 08:00)이면 다음 08:00 예약."""
    from src.config import get_settings
    from src.services import partner_kakao
    from src.utils import solapi

    spec = _spec(key)
    phone = solapi.phone_digits(data.get("phone"))
    if not phone.startswith("01") or len(phone) not in (10, 11):
        raise HTTPException(status_code=400, detail="휴대폰 번호를 확인해 주세요.")
    if not solapi.enabled():
        raise HTTPException(status_code=400, detail="이 서버엔 솔라피 키가 없어 보낼 수 없어요.")
    a = alimtalk(key)
    if a is not None:
        r = render_alimtalk(key, a, samples(key, spec))
        try:
            result = solapi.send_many([partner_kakao.ata_message(phone, r)])
        except Exception as e:
            raise HTTPException(status_code=502, detail=f"보내지 못했어요. {e}") from e
        if ((result.get("groupInfo") or {}).get("count") or {}).get("registeredFailed"):
            raise HTTPException(status_code=502, detail="솔라피가 받지 않았어요. 솔라피 발송 내역을 확인해 주세요.")
        return {"scheduledAt": None, "image": False}
    t = _draft(spec, data)
    f = _frame_of(db)
    _check(spec, t.body, t.button, t.image_mode, t.image_url, f, t.ad)
    r = render_template(t, samples(key, spec), f)
    image_url = r.image_url if r.image_mode == "upload" else _sample_brand_image(db) if r.image_mode == "brand" else None
    settings = get_settings()
    when = partner_kakao.send_at(datetime.now(timezone.utc)) if r.ad else None
    try:
        image_id = upload_solapi_image(image_url, name=f"test-{key}.jpg") if image_url else None
        link = button_link.full(settings.email_link_base or button_link.SITE_BASE, r.path)
        msg = partner_kakao.build_message(
            phone, r.text, button=r.button, link=link, pfid=settings.solapi_pfid, image_id=image_id
        )
        result = solapi.send_many([msg], scheduled_at=when)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"보내지 못했어요. {e}") from e
    failed = ((result.get("groupInfo") or {}).get("count") or {}).get("registeredFailed") or 0
    if failed:
        raise HTTPException(status_code=502, detail="솔라피가 받지 않았어요. 솔라피 발송 내역을 확인해 주세요.")
    return {"scheduledAt": when.isoformat() if when else None, "image": bool(image_id)}

