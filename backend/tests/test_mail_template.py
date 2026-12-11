"""메일 템플릿 — 본문은 에디터 문서(JSON), 서버가 메일 HTML · 글 본문으로 그린다."""
import pytest
from fastapi import HTTPException

from src.services import collab_confirm_mail, mail_doc
from src.services import mail_template_service as m
from src.services.mail_doc import BUTTON, doc, h, p, t, ul


def _render(body, values=None, *, link="https://x/l", label="가기", style=None):
    vals = {k: v if isinstance(v, mail_doc.Val) else mail_doc.val(v) for k, v in (values or {}).items()}
    return mail_doc.render(body, vals, link=link, label=label, style=style or mail_doc.STYLE_DEFAULT_SOLID)


@pytest.mark.parametrize("spec", m.SPECS, ids=lambda s: s.key)
def test_default_bodies_are_clean(spec):
    d = m.default(spec.key)
    assert mail_doc.clean(d.body) == d.body
    assert mail_doc.clean_style(d.style) == d.style
    m._check(spec, d)


def test_marks_lists_quote_rule():
    body = doc(
        p([t("굵게", "bold"), t(" "), t("기울임", "italic"), t(" "), t("밑줄", "underline")]),
        p([{"type": "text", "text": "admix", "marks": [{"type": "link", "attrs": {"href": "https://a.b/?x=1&y=2"}}]}]),
        ul("하나", "둘"),
        {"type": "orderedList", "attrs": {"start": 1}, "content": [{"type": "listItem", "content": [p("첫째")]}]},
        {"type": "blockquote", "content": [p("인용")]},
        {"type": "horizontalRule"},
    )
    text, html = _render(body)
    assert "<strong>굵게</strong> <em>기울임</em> <u>밑줄</u>" in html
    assert '<a href="https://a.b/?x=1&amp;y=2"' in html and ">admix</a>" in html
    assert html.count("<li") == 3 and "<ul" in html and "<ol" in html
    assert "border-left:3px solid" in html and "border-top:1px solid" in html
    assert "admix (https://a.b/?x=1&y=2)" in text
    assert "- 하나\n- 둘" in text and "1. 첫째" in text


def test_clean_blocks_unsafe_things():
    bad_link = doc(p([{"type": "text", "text": "x", "marks": [{"type": "link", "attrs": {"href": "javascript:alert(1)"}}]}]))
    with pytest.raises(mail_doc.DocError):
        mail_doc.clean(bad_link)
    with pytest.raises(mail_doc.DocError):
        mail_doc.clean(doc({"type": "image", "attrs": {"src": "https://x"}}))
    with pytest.raises(mail_doc.DocError):
        mail_doc.clean_style({"style": "solid", "color": "red;background:url(x)"})
    # 모르는 꾸밈 · 속성은 조용히 빠진다
    cleaned = mail_doc.clean(doc(p([{"type": "text", "text": "a", "marks": [{"type": "strike"}], "attrs": {"x": 1}}])))
    assert cleaned == doc(p("a"))


def test_html_in_text_and_values_stays_text():
    text, html = _render(doc(p("<b>#{매장명}</b>")), {"매장명": "카페*별*<A>#{브랜드명}"})
    assert "&lt;b&gt;카페*별*&lt;A&gt;#{브랜드명}&lt;/b&gt;" in html
    assert text == "<b>카페*별*<A>#{브랜드명}</b>"


def test_line_with_empty_value_is_dropped():
    text, html = _render(doc(p("위", "상호 : #{상호}", "아래"), ul("상호 : #{상호}")), {"상호": ""})
    assert text == "위\n아래"
    assert "상호" not in html and "<ul" not in html


def test_button_styles_and_no_link():
    body = doc(p("본문"), BUTTON)
    _, grad = _render(body, style=mail_doc.STYLE_DEFAULT_GRADIENT)
    assert "linear-gradient(90deg,#6D8BFF 0%,#B95BEC 50%,#FF5FA2 100%)" in grad and "border-radius:999px" in grad
    solid = mail_doc.clean_style({"style": "solid", "color": "#112233", "shape": "rounded"})
    _, html = _render(body, style=solid)
    assert 'bgcolor="#112233"' in html and "linear-gradient" not in html and "border-radius:8px" in html
    assert "&rarr;" not in html and "padding:12px 24px" in html  # 단색은 화살표 없는 수수한 버튼
    text, html = _render(body, link="")
    assert text == "본문" and "<a " not in html


def test_admin_text_reaches_mail():
    draft = m.MailText(
        subject="[admix] <#{매장명}> 확정해 주세요",
        body=doc(h("<#{매장명}>"), p([t("#{브랜드명}", "bold"), t("에서 요청했어요.")]), BUTTON),
        button="확정하기",
        style=dict(mail_doc.STYLE_DEFAULT_SOLID),
    )
    with m.preview_with("confirm_request", draft):
        subject, text, html = collab_confirm_mail.build_confirm_request_email(
            "카페<A>", "브랜드", "캠페인", m.datetime(2026, 12, 12, 14, 59, tzinfo=m.timezone.utc), base="https://x", collab_id="c"
        )
    assert subject == "[admix] <카페<A>> 확정해 주세요"
    assert "&lt;카페&lt;A&gt;&gt;" in html and "<strong>브랜드</strong>에서 요청했어요." in html
    assert "브랜드에서 요청했어요." in text and "확정하기 : https://x/partners/collabs/c" in text
    assert "linear-gradient" not in html


def test_check_rules():
    spec = m.SPEC["collab_open"]
    d = m.default("collab_open")
    with pytest.raises(HTTPException):
        m._check(spec, m.MailText("새 콜라보", d.body, d.button, d.style, True))  # 광고인데 (광고) 없음
    m._check(spec, m.MailText("새 콜라보", d.body, d.button, d.style, False))  # 안내로 바꾸면 괜찮다
    with pytest.raises(HTTPException):
        m._check(spec, m.MailText(d.subject, doc(p("#{매장명}")), d.button, d.style))  # 이 메일에 없는 변수
    with pytest.raises(HTTPException):
        m._check(spec, m.MailText(d.subject, doc(p("x"), BUTTON), "", d.style))  # 버튼 이름 없음


def test_trailing_empty_lines_are_dropped():
    assert mail_doc.clean(doc(p("a"), {"type": "paragraph"}, {"type": "paragraph"})) == doc(p("a"))


def test_ad_toggle_adds_footer_and_skips_unconsented(monkeypatch):
    """안내 메일도 광고로 바꾸면 수신거부 바닥글이 붙고, 동의하지 않은 주소엔 안 간다."""
    from src.utils import mailer

    d = m.default("notice")
    draft = m.MailText(f"(광고) {d.subject}", d.body, d.button, d.style, True)
    with m.preview_with("notice", draft):
        _, text, _ = collab_confirm_mail.build_confirm_request_email(
            "카페", "브랜드", "캠페인", m.datetime(2026, 12, 12, tzinfo=m.timezone.utc), base="https://x", collab_id="c"
        )
        assert "수신거부" not in text  # 다른 상황은 그대로 안내
        from src.services import collab_notice_mail

        _, text, html = collab_notice_mail.build_notice_email(
            ["카페"], "브랜드", "캠페인", "공지", m.datetime.now(m.timezone.utc), base="https://x", collab_id="c", to="a@b.c"
        )
        assert "광고 메일입니다" in text and "https://x/unsubscribe?t=" in html
        sent: list = []
        monkeypatch.setattr(mailer, "send_email", lambda *a, **k: sent.append(a) or True)
        monkeypatch.setattr(
            "src.services.marketing_unsubscribe.subscribed", lambda db, email: email == "yes@b.c"
        )
        assert m.send("notice", "no@b.c", "s", "t", "h") is False
        assert m.send("notice", "yes@b.c", "s", "t", "h") is True
    assert [a[0] for a in sent] == ["yes@b.c"]


def test_off_mail_is_not_sent(monkeypatch):
    """끈 상황의 메일은 보내지 않는다."""
    from dataclasses import replace

    from src.utils import mailer

    sent: list = []
    monkeypatch.setattr(mailer, "send_email", lambda *a, **k: sent.append(a) or True)
    with m.preview_with("notice", replace(m.default("notice"), enabled=False)):
        assert m.send("notice", "a@b.c", "s", "t", "h") is False
    with m.preview_with("notice", m.default("notice")):
        assert m.send("notice", "a@b.c", "s", "t", "h") is True
    assert [a[0] for a in sent] == ["a@b.c"]


def test_button_link_from_spec():
    """버튼 주소 = 사이트 주소 + "/" + 상황마다 코드에서 정한 뒷부분 — 값은 %xx로, 어드민이 보낸 주소는 무시한다."""
    from src.services import biz_license_mail, collab_confirm_mail

    due = m.datetime(2026, 12, 12, tzinfo=m.timezone.utc)
    _, _, html = collab_confirm_mail.build_confirm_request_email(
        "카페", "브", "캠", due, base="https://x", collab_id="c 1"
    )
    assert 'href="https://x/partners/collabs/c%201"' in html
    _, _, html = collab_confirm_mail.build_confirm_request_email("카", "브", "캠", due, base="", collab_id="c1")
    assert "partners/collabs" not in html  # 사이트 주소가 없는 서버면 버튼이 빠진다
    # 사업자등록증 메일은 광고주(admix 화면)도 받아 사이트 첫 화면이다.
    _, _, html = biz_license_mail.build_biz_result_email("verified", base="https://x", category="partner")
    assert 'href="https://x"' in html
    spec = m._spec("confirm_request")
    d = m.default("confirm_request")
    assert m._draft(spec, {"body": d.body, "linkPath": "https://evil"}) == m._draft(spec, {"body": d.body})


def test_images_clean_and_render():
    """사진 — 올린 사진은 https · /uploads 주소만, 브랜드 사진은 값이 있을 때만 그리고 미리보기면 회색 자리."""
    up = {"type": "mailImage", "attrs": {"kind": "upload", "src": "https://s3.example/mail/a.jpg"}}
    brand = {"type": "mailImage", "attrs": {"kind": "brand", "src": "https://ignored"}}
    body = mail_doc.clean(doc(p("위"), up, brand, p("아래")))
    assert body["content"][2] == {"type": "mailImage", "attrs": {"kind": "brand"}}
    assert mail_doc.has_brand_image(body)
    for bad in ("javascript:alert(1)", "http://x/a.jpg", '/uploads/a".jpg', "", None):
        with pytest.raises(mail_doc.DocError):
            mail_doc.clean(doc(p("글"), {"type": "mailImage", "attrs": {"kind": "upload", "src": bad}}))
    with pytest.raises(mail_doc.DocError):  # 목록 안엔 못 넣는다
        mail_doc.clean(doc({"type": "bulletList", "content": [{"type": "listItem", "content": [up]}]}))
    with pytest.raises(mail_doc.DocError):
        mail_doc.clean(doc(*([up] * (mail_doc.IMAGE_MAX + 1))))

    text, html = _render(body)
    assert html.count("<img ") == 1 and 'src="https://s3.example/mail/a.jpg"' in html
    assert "콜라보 브랜드 사진" not in html and "위\n\n아래" in text
    vals = {}
    _, html = mail_doc.render(
        body, vals, link="", label="", style=mail_doc.STYLE_DEFAULT_SOLID, brand_image="https://s3.example/brand/b.jpg"
    )
    assert 'src="https://s3.example/brand/b.jpg"' in html and html.count("<img ") == 2
    # 브랜드 사진은 로고 크기로 고정, 올린 사진은 본문 폭
    assert 'src="https://s3.example/brand/b.jpg" alt="" width="120" height="120"' in html
    assert 'src="https://s3.example/mail/a.jpg" alt="" width="600"' in html
    _, html = mail_doc.render(body, vals, link="", label="", style=mail_doc.STYLE_DEFAULT_SOLID, placeholder=True)
    assert "콜라보 브랜드 사진" in html


def test_brand_image_only_where_allowed():
    from dataclasses import replace

    from src.services import collab_open_mail

    brand = {"type": "mailImage", "attrs": {"kind": "brand"}}
    open_spec = m._spec("collab_open")
    draft = replace(m.default("collab_open"), body=doc(*m.default("collab_open").body["content"], brand))
    m._check(open_spec, draft)
    with pytest.raises(HTTPException):
        m._check(m._spec("notice"), replace(m.default("notice"), body=draft.body))
    from unittest.mock import patch

    with patch.object(m, "get", lambda key, db=None: draft):
        _, _, html = collab_open_mail.build_collab_open_email(
            "브", "캠", base="https://x", collab_id="c1", brand_image_url="https://s3.example/brand/b.jpg"
        )
        assert 'src="https://s3.example/brand/b.jpg"' in html
        _, _, html = collab_open_mail.build_collab_open_email("브", "캠", base="https://x", collab_id="c1")
        assert "<img src" not in html.split("</td>", 1)[1] and "콜라보 브랜드 사진" not in html


def test_preview_member_version():
    """광고주 · 제휴사가 같이 받는 메일은 미리보기 예시를 유형별로 — 기능 목록이 달라진다."""
    from src.services import biz_license_mail as b

    d = m.default("biz_verified")
    data = {"subject": d.subject, "body": d.body, "button": d.button, "buttonStyle": d.style, "ad": d.ad}
    adv = m.admin_preview(None, "biz_verified", {**data, "previewMember": "advertiser"})["html"]
    par = m.admin_preview(None, "biz_verified", {**data, "previewMember": "partner"})["html"]
    assert b.FEATURES["advertiser"][0][0] in adv and b.FEATURES["partner"][0][0] not in adv
    assert b.FEATURES["partner"][0][0] in par and b.FEATURES["advertiser"][0][0] not in par
    assert m.admin_preview(None, "biz_verified", data)["html"] == adv  # 안 고르면 첫 유형(광고주)
