"""메일 상황별 템플릿 — 어드민 메일 · 카카오톡 메뉴에서 제목 · 본문 전체 · 버튼(이름 · 색 · 모양) · 안내/광고를 고친다.

본문은 에디터(Tiptap) 문서 JSON 으로 저장하고 mail_doc 가 메일 HTML · 글 본문으로 그린다.
코드가 붙이는 것은 맨 위 로고와 광고 메일의 수신거부 · 보낸 곳 바닥글뿐이다.
버튼 주소는 앞부분(사이트 주소 + /)이 고정이고 뒷부분만 고친다 — 메일 모듈은 주소에 넣을 값(link_values)만 넘긴다.
고친 적 없는 칸은 메일 모듈 상수로 만든 기본 — 메일 모듈의 build_*_email 은 값만 모아 build(key, 값)을 부른다.
미리보기 · 시험 보내기는 저장 전 글을 preview_with 로 잠깐 끼워 같은 build_*_email 을 부른다.
광고로 두면 build 가 수신거부 바닥글을 붙이고, send 가 마케팅 이메일에 동의하지 않은 주소는 건너뛴다. 꺼 둔 상황은 send 가 건너뛴다.
"""
from __future__ import annotations

import json
import logging
import re
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.models.mail_template import MailTemplate
from src.services import button_link, mail_doc
from src.services.mail_doc import BUTTON, HR, Val, doc, h, p, quote, t, ul, val

logger = logging.getLogger(__name__)

VAR_RE = mail_doc.VAR_RE
SUBJECT_MAX = 120
BUTTON_MAX = 20
AD_MARK = "(광고)"


@dataclass(frozen=True)
class MailText:
    subject: str
    body: dict
    button: str
    style: dict
    # 광고 메일 — 제목이 "(광고)"로 시작해야 하고, 수신거부 바닥글이 붙고, 마케팅 이메일 동의 회원에게만 간다.
    ad: bool = False
    # 끄면 그 상황엔 메일을 보내지 않는다(카카오톡은 따로).
    enabled: bool = True


@dataclass(frozen=True)
class MailVar:
    name: str
    desc: str
    sample: str
    # 묶음 — 문단에 이것 하나만 두면 목록 등으로 그려진다.
    block: bool = False
    # 그림 — 본문에만 넣는다(버튼 주소엔 못 씀).
    picture: bool = False


@dataclass(frozen=True)
class MailSpec:
    key: str
    label: str
    group: str
    when: str
    to: str
    link: str
    variables: tuple[MailVar, ...]
    subject: Callable[[], str]
    body: Callable[[], dict]
    button: Callable[[], str]
    style: dict = field(default_factory=lambda: dict(mail_doc.STYLE_DEFAULT_SOLID))
    # 기본이 광고 메일인지 — 어드민에서 상황마다 바꿀 수 있다(mail_template.ad).
    ad: bool = False
    # 버튼 주소 — 사이트 주소 + "/" 뒤에 오는 부분과 그 주소에만 쓰는 변수. 코드에서만 정한다(어드민은 보기만).
    link_path: str = ""
    link_vars: tuple[MailVar, ...] = ()
    # 받는 회원 유형 — 어드민 목록에 칩으로(advertiser · partner).
    members: tuple[str, ...] = ("partner",)
    # 본문에 콜라보 브랜드 사진을 넣을 수 있는지(보낼 때 그 콜라보의 브랜드 사진 주소를 넘기는 메일만).
    brand_image: bool = False


def _rows(*pairs: tuple[str, str]) -> dict:
    return ul(*(f"{label} : #{{{name}}}" for label, name in pairs))


def _confirm_body() -> dict:
    from src.services import collab_confirm_mail as cf

    return doc(
        h(cf.title_of("#{매장명}")),
        p("안녕하세요.", cf.LEAD),
        _rows(("매장명", "매장명"), ("브랜드명", "브랜드명"), ("콜라보명", "콜라보명"), ("확정 기한", "확정기한")),
        p(*cf.AFTER),
        BUTTON,
        p("감사합니다."),
    )


def _contract_body() -> dict:
    from src.services import collab_contract_mail as ct

    return doc(
        h(ct.title_of("#{매장명}")),
        p("안녕하세요.", ct.LEAD),
        _rows(("매장명", "매장명"), ("브랜드명", "브랜드명"), ("콜라보명", "콜라보명"), ("콜라보 기간", "콜라보기간")),
        p(*ct.AFTER),
        BUTTON,
        p("감사합니다."),
    )


def _notice_body() -> dict:
    from src.services import collab_notice_mail as n

    return doc(
        h(n.title_of("#{콜라보명}")),
        p("안녕하세요.", n.LEAD),
        _rows(
            ("매장명", "매장명"),
            ("브랜드명", "브랜드명"),
            ("콜라보명", "콜라보명"),
            ("공지 제목", "공지제목"),
            ("등록 일시", "등록일시"),
        ),
        p(*n.AFTER),
        BUTTON,
        p("감사합니다."),
    )


def _open_body() -> dict:
    from src.services import collab_open_mail as o

    return doc(
        h(o.HEADING),
        p("안녕하세요.", o.LEAD),
        _rows(("브랜드명", "브랜드명"), ("콜라보명", "콜라보명"), ("모집 기간", "모집기간"), ("콜라보 기간", "콜라보기간")),
        p(*o.AFTER),
        BUTTON,
        p("감사합니다."),
    )


def _cancelled_body() -> dict:
    from src.services import collab_cancel_mail as cc

    return doc(
        h(cc.title_of("#{콜라보명}")),
        p("안녕하세요.", cc.LEAD),
        _rows(
            ("매장명", "매장명"),
            ("브랜드명", "브랜드명"),
            ("콜라보명", "콜라보명"),
            ("콜라보 기간", "콜라보기간"),
            ("취소 일시", "취소일시"),
        ),
        p(*cc.AFTER),
        BUTTON,
        p("감사합니다."),
    )


def _visit_body(kind: str) -> Callable[[], dict]:
    def body() -> dict:
        from src.services import collab_visit_mail as v

        c = v.COPY[kind]
        return doc(
            h(v.title_of(kind, "#{콜라보명}")),
            p("안녕하세요.", c.lead),
            _rows(
                ("매장명", "매장명"),
                ("브랜드명", "브랜드명"),
                ("콜라보명", "콜라보명"),
                (c.row, "방문일정"),
            ),
            p(*c.after),
            BUTTON,
            p("감사합니다."),
        )

    return body


def _visit_spec(kind: str, label: str, when: str) -> MailSpec:
    def subject() -> str:
        from src.services import collab_visit_mail as v

        return v.title_of(kind, "#{콜라보명}")

    def button() -> str:
        from src.services import collab_visit_mail as v

        return v.COPY[kind].link_label

    return MailSpec(
        key=f"{kind}_visit",
        label=label,
        group="콜라보 안내",
        when=when,
        to="안내를 받은 확정 매장의 회원",
        link="그 콜라보 상세",
        variables=(
            MailVar("매장명", "받는 회원의 매장 이름(여럿이면 쉼표로 이어요)", "admix 카페 성수점"),
            V_BRAND,
            V_CAMPAIGN,
            V_VISIT,
        ),
        subject=subject,
        body=_visit_body(kind),
        button=button,
        link_path="partners/collabs/#{콜라보ID}",
        link_vars=(V_COLLAB_ID,),
    )


def _biz_verified_body() -> dict:
    from src.services import biz_license_mail as b

    return doc(h(b.APPROVED_TITLE), p("안녕하세요.", *b.APPROVED_LEAD), p("#{기능목록}"), BUTTON, p("감사합니다."))


def _biz_rejected_body() -> dict:
    from src.services import biz_license_mail as b

    first, *steps = [f"{mark} {step}" for mark, step in zip(b.STEP_MARKS, b.RESUBMIT_STEPS)]
    return doc(
        h(b.REJECTED_TITLE),
        p("안녕하세요.", b.REJECTED_LEAD),
        quote(p(t("반려 사유", "bold"), "#{반려사유}")),
        ul("상호 : #{상호}"),
        HR,
        p(t("다시 제출하는 방법", "bold"), first.replace("프로필 버튼", "프로필 버튼#{프로필버튼}", 1), *steps),
        p(b.PROFILE_WHERE),
        p(b.RESUBMIT_AFTER),
        BUTTON,
        p("감사합니다."),
    )


def _store_edit_body() -> dict:
    from src.services import store_request_mail as sr

    return doc(
        h(sr.TITLE),
        p("안녕하세요.", sr.LEAD),
        ul("매장명 : #{매장명}", [p("수정 내용"), p("#{수정내용}")]),
        p(sr.AFTER),
        BUTTON,
        p("감사합니다."),
    )


def _const(module: str, name: str) -> Callable[[], object]:
    def get():
        import importlib

        return getattr(importlib.import_module(f"src.services.{module}"), name)

    return get


V_STORE = MailVar("매장명", "받는 회원의 매장 이름", "admix 카페 성수점")
V_BRAND = MailVar("브랜드명", "콜라보를 여는 브랜드", "브랜드")
V_CAMPAIGN = MailVar("콜라보명", "콜라보 이름", "겨울 시즌 콜라보")
# 버튼 주소에만 쓰는 값.
V_RECRUIT = MailVar("모집기간", "매장 모집 기간", "12월 15일(화) ~ 12월 22일(화)")
V_PERIOD = MailVar("콜라보기간", "콜라보 진행 기간", "12월 28일(월) ~ 1월 10일(일)")
V_VISIT = MailVar("방문일정", "방문 안내 창에서 정한 날 수와 기한", "3일 이내, 12월 13일(일)까지")
V_COLLAB_ID = MailVar("콜라보ID", "그 콜라보의 ID(주소에만 써요)", "1f3e9c2a")
V_CONTRACT = MailVar("계약서코드", "그 매장 계약서 서명 화면의 코드(주소에만 써요)", "a7kp3x")

SPECS: tuple[MailSpec, ...] = (
    MailSpec(
        key="collab_open",
        label="새 콜라보 소식",
        group="콜라보 소식",
        when="매장 모집을 시작할 때",
        to="이메일을 고른 제휴사 회원",
        link="그 콜라보 상세",
        variables=(V_BRAND, V_CAMPAIGN, V_RECRUIT, V_PERIOD),
        subject=lambda: _const("collab_open_mail", "subject_of")()("#{콜라보명}"),
        body=_open_body,
        button=_const("collab_open_mail", "LINK_LABEL"),
        style=dict(mail_doc.STYLE_DEFAULT_GRADIENT),
        ad=True,
        brand_image=True,
        link_path="partners/collabs/#{콜라보ID}",
        link_vars=(V_COLLAB_ID,),
    ),
    MailSpec(
        key="confirm_request",
        label="콜라보 최종 확정 요청",
        group="콜라보 안내",
        when="매장에 최종 확정 요청을 보낼 때",
        to="그 매장에 연결된 회원",
        link="그 콜라보 상세",
        variables=(V_STORE, V_BRAND, V_CAMPAIGN, MailVar("확정기한", "확정해야 하는 날", "12월 18일(금) 23:59까지")),
        subject=lambda: _const("collab_confirm_mail", "title_of")()("#{매장명}"),
        body=_confirm_body,
        button=_const("collab_confirm_mail", "LINK_LABEL"),
        style=dict(mail_doc.STYLE_DEFAULT_GRADIENT),
        link_path="partners/collabs/#{콜라보ID}",
        link_vars=(V_COLLAB_ID,),
    ),
    MailSpec(
        key="contract_sign",
        label="매장 계약서 서명 요청",
        group="콜라보 안내",
        when="admix가 매장 계약서를 보낼 때",
        to="그 매장에 연결된 회원",
        link="계약서 서명 화면",
        variables=(V_STORE, V_BRAND, V_CAMPAIGN, MailVar("콜라보기간", "콜라보 날짜", "12월 21일(월) ~ 1월 3일(일)")),
        subject=lambda: _const("collab_contract_mail", "title_of")()("#{매장명}"),
        body=_contract_body,
        button=_const("collab_contract_mail", "LINK_LABEL"),
        link_path="partners/contract/#{계약서코드}",
        link_vars=(V_CONTRACT,),
    ),
    MailSpec(
        key="notice",
        label="콜라보 공지",
        group="콜라보 안내",
        when="콜라보에 공지를 올릴 때",
        to="참여 확정한 매장의 회원",
        link="그 콜라보 공지 탭",
        variables=(
            MailVar("매장명", "받는 회원의 매장 이름(여럿이면 쉼표로 이어요)", "admix 카페 성수점"),
            V_BRAND,
            V_CAMPAIGN,
            MailVar("공지제목", "올린 공지 제목", "설치 일정 안내"),
            MailVar("등록일시", "공지를 올린 때", "12월 10일(목) 15:40"),
        ),
        subject=lambda: _const("collab_notice_mail", "title_of")()("#{콜라보명}"),
        body=_notice_body,
        button=_const("collab_notice_mail", "LINK_LABEL"),
        link_path="partners/collabs/#{콜라보ID}?tab=notices",
        link_vars=(V_COLLAB_ID,),
    ),
    MailSpec(
        key="collab_cancelled",
        label="콜라보 취소 안내",
        group="콜라보 안내",
        when="광고주가 콜라보를 취소할 때",
        to="참여 확정한 매장의 회원",
        link="그 콜라보 상세",
        variables=(
            MailVar("매장명", "받는 회원의 매장 이름(여럿이면 쉼표로 이어요)", "admix 카페 성수점"),
            V_BRAND,
            V_CAMPAIGN,
            V_PERIOD,
            MailVar("취소일시", "광고주가 취소한 때", "12월 10일(목) 15:40"),
        ),
        subject=lambda: _const("collab_cancel_mail", "title_of")()("#{콜라보명}"),
        body=_cancelled_body,
        button=_const("collab_cancel_mail", "LINK_LABEL"),
        link_path="partners/collabs/#{콜라보ID}",
        link_vars=(V_COLLAB_ID,),
    ),
    _visit_spec("install", "설치 방문 안내", "관리자가 설치 방문 안내를 보낼 때"),
    _visit_spec("removal", "철수 · 회수 방문 안내", "관리자가 철수 방문 안내를 보낼 때"),
    MailSpec(
        key="biz_verified",
        label="사업자등록증 인증 완료",
        group="회원 · 매장 안내",
        when="사업자등록증을 인증 완료할 때",
        to="광고주 · 제휴사 회원",
        link="admix 첫 화면",
        variables=(MailVar("기능목록", "이제 쓸 수 있는 기능 목록(광고주 · 제휴사마다 달라요)", "", block=True),),
        subject=_const("biz_license_mail", "APPROVED_TITLE"),
        body=_biz_verified_body,
        button=lambda: "admix 바로가기",
        members=("advertiser", "partner"),
    ),
    MailSpec(
        key="biz_rejected",
        label="사업자등록증 반려",
        group="회원 · 매장 안내",
        when="사업자등록증을 반려할 때",
        to="광고주 · 제휴사 회원",
        link="admix 첫 화면",
        variables=(
            MailVar("반려사유", "관리자가 적은 반려 사유", "사진이 흐려 글자를 읽을 수 없습니다."),
            MailVar("상호", "사업자등록증의 상호(없으면 그 줄은 빠져요)", "admix 카페"),
            MailVar("프로필버튼", "프로필 버튼 그림(글 본문엔 안 보여요)", "", picture=True),
        ),
        subject=_const("biz_license_mail", "REJECTED_TITLE"),
        body=_biz_rejected_body,
        button=lambda: "admix 바로가기",
        members=("advertiser", "partner"),
    ),
    MailSpec(
        key="store_edit",
        label="매장 정보 수정 반영",
        group="회원 · 매장 안내",
        when="매장 정보 수정을 반영할 때",
        to="요청한 회원",
        link="내 매장",
        variables=(
            V_STORE,
            MailVar("수정내용", "반영한 항목 · 바뀐 값 · 담당자 답 목록", "", block=True),
        ),
        subject=_const("store_request_mail", "TITLE"),
        body=_store_edit_body,
        button=lambda: "내 매장 보기",
        link_path="partners/stores",
    ),
)
SPEC = {s.key: s for s in SPECS}

# 미리보기 · 시험 보내기 — 저장 전 글을 이 요청 안에서만 끼운다.
_preview: ContextVar[dict[str, MailText] | None] = ContextVar("mail_template_preview", default=None)


def _spec(key: str) -> MailSpec:
    spec = SPEC.get(key)
    if spec is None:
        raise HTTPException(status_code=404, detail="없는 메일이에요.")
    return spec


def default(key: str) -> MailText:
    spec = _spec(key)
    return MailText(spec.subject(), spec.body(), spec.button(), dict(spec.style), spec.ad)


def _effective(spec: MailSpec, row: MailTemplate | None) -> MailText:
    d = default(spec.key)
    if row is None:
        return d
    return MailText(
        subject=row.subject or d.subject,
        body=row.body or d.body,
        button=row.button or d.button,
        style={**d.style, **(row.button_style or {})},
        ad=d.ad if row.ad is None else row.ad,
        enabled=row.enabled is not False,
    )


def get(key: str, db: Session | None = None) -> MailText:
    """지금 쓰는 글(고친 값 또는 기본). 미리보기 중이면 저장 전 글."""
    draft = (_preview.get() or {}).get(key)
    if draft is not None:
        return draft
    row = db.get(MailTemplate, key) if db is not None else _stored(key)
    return _effective(_spec(key), row)


def _stored(key: str) -> MailTemplate | None:
    """고친 글 — 읽지 못하면(표가 아직 없는 서버 등) 기본으로 보낸다. 메일은 글 때문에 멈추지 않는다."""
    from src.database import SessionLocal

    try:
        with SessionLocal() as s:
            return s.get(MailTemplate, key)
    except Exception:
        logger.exception("메일 템플릿을 읽지 못해 기본 문구로 보냄 (key=%s)", key)
        return None


def _line(text: str, values: dict[str, Val]) -> str:
    """한 줄 글(제목 · 버튼 이름) — 한 번에 바꾸고, 없는 값은 빈 글."""
    return " ".join(VAR_RE.sub(lambda m: (values.get(m.group(1)) or val("")).text, text).split())


def ad_footer(unsubscribe_link: str) -> tuple[str, str]:
    """광고 메일 바닥글 — (HTML 표 줄, 글). 수신거부 안내 · 보낸 곳. 어드민에서 고치지 않는다(정보통신망법)."""
    from html import escape

    from src.services.biz_license_mail import FONT, LINE, MUTED
    from src.services.collab_open_mail import (
        OPT_OUT,
        OPT_OUT_HOW,
        OPT_OUT_HOW_EN,
        OPT_OUT_HOW_EN_NO_LINK,
        OPT_OUT_HOW_NO_LINK,
        SENDER_LINES,
        UNSUB_LABEL,
        UNSUB_LABEL_EN,
    )

    lines = [OPT_OUT]
    if unsubscribe_link:
        lines += [OPT_OUT_HOW, OPT_OUT_HOW_EN, f"{UNSUB_LABEL} {UNSUB_LABEL_EN} : {unsubscribe_link}"]

        def linked(sentence: str, label: str) -> str:
            anchor = (
                f'<a href="{escape(unsubscribe_link)}" style="color:{MUTED};text-decoration:underline">'
                f"{label}</a>"
            )
            return escape(sentence).replace(f"[{label}]", f"[{anchor}]")

        how_html = f"{linked(OPT_OUT_HOW, UNSUB_LABEL)}<br>{linked(OPT_OUT_HOW_EN, UNSUB_LABEL_EN)}"
    else:
        lines += [OPT_OUT_HOW_NO_LINK, OPT_OUT_HOW_EN_NO_LINK]
        how_html = f"{escape(OPT_OUT_HOW_NO_LINK)}<br>{escape(OPT_OUT_HOW_EN_NO_LINK)}"
    text = "\n".join([*lines, "", *SENDER_LINES])
    sender_html = "<br>".join(escape(line) for line in SENDER_LINES)
    html = f"""
          <tr>
            <td style="padding-top:15px">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="border-top:1px solid {LINE};padding-top:20px;font-family:{FONT};font-size:13px;font-weight:400;line-height:20px;color:{MUTED};word-break:keep-all">
                    {escape(OPT_OUT)}<br>
                    {how_html}<br><br>
                    {sender_html}
                  </td>
                </tr>
              </table>
            </td>
          </tr>"""
    return html, text


def build(
    key: str,
    values: dict[str, Val | str],
    *,
    base: str,
    link_values: dict[str, str] | None = None,
    to: str = "",
    unsubscribe_link: str | None = None,
    brand_image: str | None = None,
) -> tuple[str, str, str]:
    """(제목, 글 본문, HTML 본문). 맨 위 로고 + 본문 + (광고면) 수신거부 바닥글.
    버튼 주소는 사이트 주소 + "/" + 템플릿 뒷부분에 값(values + 주소 전용 link_values)을 넣어 만든다. 사이트 주소(base)가 없으면 버튼은 빠진다.
    to — 받는 주소(광고 메일의 수신거부 링크를 만든다). unsubscribe_link 를 주면 그걸 쓴다."""
    from src.services import marketing_unsubscribe
    from src.services.biz_license_mail import FONT, _logo

    tpl = get(key)
    vals = {k: v if isinstance(v, Val) else val(v) for k, v in values.items()}
    spec = _spec(key)
    link_vals = {**{k: v.text for k, v in vals.items()}, **(link_values or {})}
    link = button_link.full(base, button_link.path(spec.link_path, link_vals))
    text, rows = mail_doc.render(
        tpl.body,
        vals,
        link=link,
        label=_line(tpl.button, vals),
        style=tpl.style,
        brand_image=brand_image,
        placeholder=_preview.get() is not None,
    )
    footer_html = ""
    if tpl.ad:
        if unsubscribe_link is None:
            unsubscribe_link = marketing_unsubscribe.page_link(base, to) if base and to else ""
            if not unsubscribe_link and base and _preview.get():
                unsubscribe_link = f"{base}/unsubscribe?t=sample"
        footer_html, footer_text = ad_footer(unsubscribe_link)
        text = f"{text}\n\n{footer_text}"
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
          </tr>{rows}{footer_html}
        </table>
      </td>
    </tr>
  </table>
</div>"""
    return _line(tpl.subject, vals), text, html


def send(key: str, email: str, subject: str, text: str, html: str, *, consented: bool = False) -> bool:
    """메일 한 통 — 광고 메일이면 마케팅 이메일에 동의한 주소에만, 메일 앱 "구독 취소" 머리도 붙인다.
    consented — 받는 사람을 이미 동의한 회원으로 골랐으면 다시 보지 않는다."""
    from src.config import get_settings
    from src.services import marketing_unsubscribe
    from src.utils.mailer import send_email

    tpl = get(key)
    if not tpl.enabled:
        logger.info("mail %s is off — skip %s", key, email)
        return False
    headers = None
    if tpl.ad:
        if not consented:
            from src.database import SessionLocal

            with SessionLocal() as s:
                if not marketing_unsubscribe.subscribed(s, email.strip().lower()):
                    return False
        one_click = marketing_unsubscribe.one_click_link(get_settings().email_link_base, email)
        if one_click:
            headers = {"List-Unsubscribe": f"<{one_click}>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"}
    return send_email(email, subject, text, html, headers=headers)


@contextmanager
def preview_with(key: str, draft: MailText) -> Iterator[None]:
    token = _preview.set({**(_preview.get() or {}), key: draft})
    try:
        yield
    finally:
        _preview.reset(token)


# ── 어드민 ────────────────────────────────────────────────────────────────


def _out(tpl: MailText) -> dict:
    return {
        "enabled": tpl.enabled,
        "subject": tpl.subject,
        "body": tpl.body,
        "button": tpl.button,
        "buttonStyle": tpl.style,
        "ad": tpl.ad,
    }


def _same(a, b) -> bool:
    return json.dumps(a, sort_keys=True, ensure_ascii=False) == json.dumps(b, sort_keys=True, ensure_ascii=False)


def _row_out(spec: MailSpec, row: MailTemplate | None, names: dict) -> dict:
    cur = _effective(spec, row)
    return {
        "key": spec.key,
        "label": spec.label,
        "group": spec.group,
        "when": spec.when,
        "to": spec.to,
        "link": spec.link,
        "linkUrl": button_link.root_text() + spec.link_path,
        "members": list(spec.members),
        "brandImage": spec.brand_image,
        "variables": [{"name": v.name, "desc": v.desc, "sample": v.sample, "block": v.block} for v in spec.variables],
        "current": _out(cur),
        "default": _out(default(spec.key)),
        "customized": row is not None
        and any(v is not None for v in (row.subject, row.body, row.button, row.button_style, row.ad)),
        "updatedAt": row.updated_at.isoformat() if row else None,
        "updatedBy": names.get(row.updated_by) if row else None,
    }


def admin_list(db: Session) -> dict:
    from src.models.admin import Admin

    rows = {r.key: r for r in db.query(MailTemplate).all()}
    ids = {r.updated_by for r in rows.values() if r.updated_by}
    names = {a.id: (a.name or a.email) for a in db.query(Admin).filter(Admin.id.in_(ids)).all()} if ids else {}
    return {
        "templates": [_row_out(spec, rows.get(spec.key), names) for spec in SPECS],
        "limits": {
            "subject": SUBJECT_MAX,
            "button": BUTTON_MAX,
            "text": mail_doc.TEXT_MAX,
        },
    }


def _draft(spec: MailSpec, data: dict) -> MailText:
    try:
        body = mail_doc.clean(data.get("body"))
        style = mail_doc.clean_style(data.get("buttonStyle"))
    except mail_doc.DocError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return MailText(
        subject=" ".join((data.get("subject") or "").split()),
        body=body,
        button=" ".join((data.get("button") or "").split()),
        style=style,
        ad=bool(data.get("ad", spec.ad)),
        enabled=bool(data.get("enabled", True)),
    )


def _check(spec: MailSpec, tpl: MailText) -> None:
    known = {v.name for v in spec.variables}
    for name, values in (("제목", [tpl.subject]), ("본문", mail_doc.texts(tpl.body)), ("버튼 이름", [tpl.button])):
        unknown = [n for n in dict.fromkeys(n for v in values for n in VAR_RE.findall(v)) if n not in known]
        if unknown:
            names = ", ".join(f"#{{{n}}}" for n in unknown)
            raise HTTPException(status_code=400, detail=f"{name}에 이 메일에서 쓸 수 없는 변수가 있어요: {names}")
    if not tpl.subject:
        raise HTTPException(status_code=400, detail="메일 제목을 적어 주세요.")
    if len(tpl.subject) > SUBJECT_MAX:
        raise HTTPException(status_code=400, detail=f"제목은 {SUBJECT_MAX}자까지예요.")
    if tpl.ad and not tpl.subject.startswith(AD_MARK):
        raise HTTPException(status_code=400, detail='광고 메일이라 제목은 "(광고)"로 시작해야 해요.')
    if not mail_doc.has_text(tpl.body):
        raise HTTPException(status_code=400, detail="본문을 적어 주세요.")
    if mail_doc.has_brand_image(tpl.body) and not spec.brand_image:
        raise HTTPException(status_code=400, detail="이 메일엔 콜라보 브랜드 사진을 넣을 수 없어요.")
    if mail_doc.has_button(tpl.body) and not tpl.button:
        raise HTTPException(status_code=400, detail="버튼 이름을 적어 주세요.")
    if len(tpl.button) > BUTTON_MAX:
        raise HTTPException(status_code=400, detail=f"버튼 이름은 {BUTTON_MAX}자까지예요.")


def admin_save(db: Session, key: str, data: dict, admin_id) -> dict:
    """저장 — 기본과 같은 칸은 비워 둬서(NULL) 메일 모듈 상수가 바뀌면 같이 따라가게 한다."""
    row = db.get(MailTemplate, key)
    spec = _spec(key)
    tpl = _draft(spec, data)
    _check(spec, tpl)
    d = default(key)
    values = {
        "subject": None if tpl.subject == d.subject else tpl.subject,
        "body": None if _same(tpl.body, d.body) else tpl.body,
        "button": None if tpl.button == d.button else tpl.button,
        "button_style": None if _same(tpl.style, d.style) else tpl.style,
        "ad": None if tpl.ad == d.ad else tpl.ad,
    }
    row = row or MailTemplate(key=key)
    for name, value in values.items():
        setattr(row, name, value)
    row.enabled = tpl.enabled
    row.updated_by = admin_id
    row.updated_at = datetime.now(timezone.utc)
    db.add(row)
    db.commit()
    return admin_list(db)


def _sample_mail(key: str, member: str | None = None) -> tuple[str, str, str]:
    """예시 값으로 그 메일을 만든다 — (제목, 글 본문, HTML). member — 광고주 · 제휴사가 같이 받는 메일의 예시 유형."""
    from src.config import get_settings
    from src.services import (
        biz_license_mail,
        collab_confirm_mail,
        collab_contract_mail,
        collab_notice_mail,
        collab_open_mail,
        store_request_mail,
    )

    base = get_settings().email_link_base or button_link.SITE_BASE
    s = {v.name: v.sample for v in _spec(key).variables}
    store, brand, campaign = V_STORE.sample, V_BRAND.sample, V_CAMPAIGN.sample
    now = datetime.now(timezone.utc)
    if key == "collab_open":
        return collab_open_mail.build_collab_open_email(
            brand,
            campaign,
            base=base,
            collab_id=V_COLLAB_ID.sample,
            unsubscribe_link=f"{base}/unsubscribe?t=sample",
            recruit_period=V_RECRUIT.sample,
            collab_period=V_PERIOD.sample,
        )
    if key == "confirm_request":
        due = (now + timedelta(days=3)).replace(hour=14, minute=59, second=59)
        return collab_confirm_mail.build_confirm_request_email(
            store, brand, campaign, due, base=base, collab_id=V_COLLAB_ID.sample
        )
    if key == "contract_sign":
        start = (now + timedelta(days=10)).date()
        return collab_contract_mail.build_contract_sign_email(
            store, brand, campaign, (start, start + timedelta(days=13)), base=base, token=V_CONTRACT.sample
        )
    if key == "notice":
        return collab_notice_mail.build_notice_email(
            [store], brand, campaign, s["공지제목"], now, base=base, collab_id=V_COLLAB_ID.sample
        )
    if key == "collab_cancelled":
        from src.services import collab_cancel_mail

        return collab_cancel_mail.build_cancelled_email(s, base=base, collab_id=V_COLLAB_ID.sample)
    if key in ("install_visit", "removal_visit"):
        from src.services import collab_visit_mail

        kind = collab_visit_mail.KEYS[key]
        return collab_visit_mail.build_email(kind, s, base=base, collab_id=V_COLLAB_ID.sample)
    category = member if member in _spec(key).members else _spec(key).members[0]
    if key == "biz_verified":
        return biz_license_mail.build_biz_result_email("verified", base=base, category=category)
    if key == "biz_rejected":
        return biz_license_mail.build_biz_result_email(
            "rejected", base=base, reason=s["반려사유"], business_name=s["상호"], category=category
        )
    return store_request_mail.build_store_request_done_email(
        store, [("영업시간", "10:00 ~ 21:00", None), ("전화번호", "02-123-4567", "번호를 바꿨어요.")], base=base
    )


def _draft_mail(db: Session, key: str, data: dict) -> tuple[str, str, str]:
    """저장 전 글로 만든 메일(예시 값) — 변수 · 길이는 저장할 때처럼 확인한다."""
    spec = _spec(key)
    tpl = _draft(spec, data)
    _check(spec, tpl)
    with preview_with(key, tpl):
        return _sample_mail(key, data.get("previewMember"))


def admin_preview(db: Session, key: str, data: dict) -> dict:
    subject, _, html = _draft_mail(db, key, data)
    return {"subject": subject, "html": html}


def admin_test_send(db: Session, key: str, data: dict) -> dict:
    from src.utils import mailer

    to = " ".join((data.get("email") or "").split())
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", to):
        raise HTTPException(status_code=400, detail="이메일 주소를 확인해 주세요.")
    subject, text, html = _draft_mail(db, key, data)
    if not mailer.send_email(to, subject, text, html):
        raise HTTPException(status_code=502, detail="보내지 못했어요. 이 서버의 메일 설정을 확인해 주세요.")
    return {"ok": True}
