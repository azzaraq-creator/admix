"""제휴사 카카오 브랜드메시지 — 본문(기본 템플릿 = 같은 안내 메일과 같은 말 + 광고 표기)과 받는 사람(마케팅 정보를 카카오톡으로 받는 제휴사).
알림톡으로 바뀐 상황도 알림톡 템플릿이 없을 때의 브랜드메시지 길로 본다(알림톡은 test_partner_alimtalk).
실제 postgres — 임시 광고주 · 의뢰 · 콜라보 · 매장만 만들고 끝나면 지운다."""
from __future__ import annotations

from datetime import date, datetime, timezone
from types import SimpleNamespace

import pytest
from sqlalchemy.orm import Session

from src.models.collab import CollabParticipant
from src.services import collab_notice_mail
from src.services import collab_service as cs
from src.services import kakao_template_service as kt
from src.services import partner_kakao as k
from src.services import partners_service as ps
from tests.test_collab_applicant_pick import _recruiting, stores  # noqa: F401
from tests.test_collab_flow import _store
from tests.test_collab_request_recruit import made  # noqa: F401
from tests.test_collab_requests import _user, db  # noqa: F401

KST_15_40 = datetime(2026, 12, 10, 6, 40, tzinfo=timezone.utc)


@pytest.fixture(autouse=True)
def default_templates(monkeypatch):
    """어드민에서 고친 템플릿과 상관없이 기본 문구로."""
    monkeypatch.setattr(kt, "get", lambda key, db=None: kt.default(key))
    monkeypatch.setattr(kt, "frame", lambda db=None: kt.DEFAULT_FRAME)
    monkeypatch.setattr(kt, "ALIMTALK", {})


def _framed(text: str) -> None:
    """다섯 가지는 기본이 안내 — (광고) · 수신거부 · 문의 줄 없이 본문만."""
    assert not text.startswith("(광고)") and k.OPT_OUT not in text and k.CONTACT not in text


def test_texts_match_mails():
    r = k.notice_text(["카페 A", "카페 B"], "브랜드", "겨울 콜라보", "설치 일정 변경 안내", KST_15_40)
    text, button = r.text, r.button
    _framed(text)
    assert "참여하신 콜라보의 admix 담당자가 매장에 메시지를 보냈습니다." in text
    assert "▶ 매장명 : 카페 A, 카페 B" in text and "▶ 등록 일시 : 12월 10일(목) 15:40" in text
    assert "[확인했어요]" in text and button == "메시지 보기"

    r = k.contract_sign_text("카페", "브랜드", "캠페인", (date(2026, 12, 15), date(2026, 12, 28)))
    text, button = r.text, r.button
    _framed(text)
    assert "▶ 콜라보 기간 : 12월 15일(화) ~ 12월 28일(월)" in text and button == "계약서 서명하러 가기"
    assert "서명은 이 매장에 연결된 계정으로 로그인한 뒤 할 수 있습니다." in text
    assert "콜라보 기간" not in k.contract_sign_text("카페", "브랜드", "캠페인", (None, None)).text

    r = k.confirm_request_text("카페", "브랜드", "캠페인", datetime(2026, 12, 12, 14, 59, 59, tzinfo=timezone.utc))
    text, button = r.text, r.button
    _framed(text)
    assert "▶ 확정 기한 : 12월 12일(토) 23:59까지" in text and "기한이 지나면 미참여로 처리됩니다." in text
    assert button == "콜라보 자세히 보기"

    changes = [(f"항목{i}", "값" * 100, "답") for i in range(7)]
    r = k.store_request_text("카페", changes)
    text, button = r.text, r.button
    _framed(text)
    assert "5. 항목4 : " in text and "항목5" not in text and "\n외 2건" in text
    assert "값" * 100 not in text and "답변" not in text  # 담당자 답은 메일에만
    assert button == "내 매장 보러 가기"

    r, path = k.biz_result_text("verified", None, "상호")
    text = r.text
    _framed(text)
    assert "인증이 완료되었습니다." in text and "▶ 콜라보 참여" in text and "상호" not in text
    assert path == "/partners/collabs"
    r, path = k.biz_result_text("rejected", "흐려요", "카페 상호")
    text, button = r.text, r.button
    _framed(text)
    assert "[반려 사유]\n흐려요" in text and "▶ 상호 : 카페 상호" in text and "① 화면의 프로필 버튼을 누릅니다." in text
    assert button == "사업자등록증 다시 올리기" and path == "/partners/profile#biz-license"
    text = k.biz_result_text("rejected", None, None)[0].text
    assert "[반려 사유]\n적힌 사유가 없습니다." in text and "상호" not in text and "\n\n\n" not in text


def test_default_texts_keep_mail_wording():
    """기본 템플릿 본문은 템플릿 전과 같은 말이고, 안내라 앞뒤로 문의 줄만 붙는다."""
    r = k.biz_result_text("verified", None, None)[0]
    assert r.ad is False
    assert r.text == "\n".join(
        [
            "제출해 주신 사업자등록증의 검토가 끝나 인증이 완료되었습니다.",
            "",
            "이제 아래 기능을 이용하실 수 있습니다.",
            "▶ 콜라보 상세 보기",
            "브랜드가 진행하는 콜라보 내용을 자세히 볼 수 있습니다.",
            "▶ 콜라보 참여",
            "원하는 콜라보에 참여를 신청할 수 있습니다.",
        ]
    )
    text = k.store_request_text("카페", [("영업시간", "10:00 ~ 21:00", None)]).text
    assert "▶ 매장명 : 카페\n▶ 수정 내용\n1. 영업시간 : 10:00 ~ 21:00\n\n바뀐 정보는" in text


def test_admin_template_changes_text_button_ad_and_can_turn_off(monkeypatch):
    t = kt.default("notice")
    custom = kt.Template(
        key="notice", enabled=True, body="공지: #{공지제목}\n매장: #{매장명}", button="공지 보기", image_mode="none", image_url=None
    )
    monkeypatch.setattr(kt, "get", lambda key, db=None: custom)
    r = k.notice_text(["카페"], "브랜드", "캠페인", "제목", KST_15_40)
    assert r.text == "공지: 제목\n매장: 카페" and r.button == "공지 보기" and r.ad is False
    # 광고로 바꾸면 끝에 수신거부 · 문의 줄이 붙는다((광고) 표기는 카카오가 채널 이름에 붙인다).
    monkeypatch.setattr(kt, "get", lambda key, db=None: kt.Template(**{**custom.__dict__, "ad": True}))
    r = k.notice_text(["카페"], "브랜드", "캠페인", "제목", KST_15_40)
    assert r.text == f"공지: 제목\n매장: 카페\n\n{k.OPT_OUT}\n{k.CONTACT}" and r.ad is True
    monkeypatch.setattr(kt, "get", lambda key, db=None: kt.Template(**{**t.__dict__, "enabled": False}))
    assert k.notice_text(["카페"], "브랜드", "캠페인", "제목", KST_15_40) is None


def test_admin_frame_lines(monkeypatch):
    f = kt.Frame(opt_out="수신거부: 채널 차단", contact="문의 02-000-0000")
    monkeypatch.setattr(kt, "frame", lambda db=None: f)
    r = k.confirm_request_text("카페", "브랜드", "캠페인", KST_15_40)
    assert r.text.startswith("참여 신청하신") and "문의 02-000-0000" not in r.text and "채널 차단" not in r.text
    ad = kt.Template(**{**kt.default("confirm_request").__dict__, "ad": True})
    monkeypatch.setattr(kt, "get", lambda key, db=None: ad)
    r = k.confirm_request_text("카페", "브랜드", "캠페인", KST_15_40)
    assert r.text.startswith("참여 신청하신") and r.text.endswith("\n\n수신거부: 채널 차단\n문의 02-000-0000")


@pytest.mark.parametrize(("ad", "scheduled"), [(True, True), (False, False)])
def test_only_ads_wait_for_morning(monkeypatch, ad, scheduled):
    from src.utils import solapi

    sent: list = []
    monkeypatch.setattr(solapi, "send_many", lambda msgs, **kw: sent.append(kw) or {})
    monkeypatch.setattr(k, "send_at", lambda now: datetime(2026, 12, 11, 8, 0, tzinfo=k.KST))
    k.send("notice", [(["01012345678"], "본문", "가기", "https://x/y")], ad=ad)
    assert (sent[0]["scheduled_at"] is not None) is scheduled


def _member(**kw):
    base = dict(member_category="partner", status="active", marketing_consent=True, marketing_sms=True, phone="010-1234-5678")
    return SimpleNamespace(**{**base, **kw})


def test_phone_only_for_partners_who_chose_kakao():
    assert k.phone_of(_member()) == "01012345678"
    assert k.phone_of(_member(member_category="advertiser")) == ""
    assert k.phone_of(_member(marketing_consent=False)) == ""
    assert k.phone_of(_member(marketing_sms=False)) == ""
    assert k.phone_of(_member(status="withdrawn")) == ""
    assert k.phone_of(_member(phone="02-123-4567")) == ""
    assert k.phones_of([_member(), _member(phone="01012345678"), None]) == ["01012345678"]


def test_quiet_hours_move_to_8am():
    kst = lambda h, m: datetime(2026, 12, 10, h, m, tzinfo=k.KST)  # noqa: E731
    assert k.send_at(kst(12, 0)) is None
    assert k.send_at(kst(20, 50)) == datetime(2026, 12, 11, 8, 0, tzinfo=k.KST)
    assert k.send_at(kst(7, 59)) == datetime(2026, 12, 10, 8, 0, tzinfo=k.KST)


def test_message_is_free_text_to_channel_friends():
    msg = k.build_message("01012345678", "본문", button="가기", link="https://x/y", pfid="PF")
    assert msg["type"] == "BMS_FREE" and msg["to"] == "01012345678" and msg["text"] == "본문"
    bms = msg["kakaoOptions"]["bms"]
    assert msg["kakaoOptions"]["pfId"] == "PF" and bms["targeting"] == "I" and bms["chatBubbleType"] == "TEXT"
    assert bms["buttons"] == [{"linkType": "WL", "name": "가기", "linkMobile": "https://x/y", "linkPc": "https://x/y"}]
    assert "buttons" not in k.build_message("010", "본문", button="가기", link="", pfid="PF")["kakaoOptions"]["bms"]
    bms = k.build_message("010", "본문", button="가기", link="https://x/y", pfid="PF", image_id="IMG")["kakaoOptions"]["bms"]
    assert bms["chatBubbleType"] == "IMAGE" and bms["imageId"] == "IMG" and bms["imageLink"] == "https://x/y"


@pytest.fixture
def kakao(monkeypatch):
    calls: list = []
    monkeypatch.setattr(k.solapi, "enabled", lambda: True)
    monkeypatch.setattr(k, "_dispatch", lambda kind, jobs, image_url=None, ad=True: calls.append((kind, jobs)))
    monkeypatch.setattr(collab_notice_mail, "_dispatch", lambda to, info: None)
    return calls


def test_notice_goes_to_members_who_chose_kakao(db: Session, made, stores, kakao):  # noqa: F811
    advertiser, collabs = made
    _, cid = _recruiting(db, advertiser, collabs)
    yes, no = _user(db, "partner"), _user(db, "partner")
    yes.marketing_consent, yes.marketing_sms, yes.phone = True, True, "010-1111-2222"
    no.marketing_consent, no.marketing_sms, no.phone = True, False, "010-3333-4444"
    for u in (yes, no):
        ps.ensure_partner_code(db, u)
    db.commit()
    s1, s2, s3 = _store(db, yes), _store(db, yes), _store(db, no)
    stores.extend([s1, s2, s3])
    try:
        now = datetime.now(timezone.utc)
        db.add_all(
            [
                CollabParticipant(collab_id=cid, store_id=s.id, status="confirmed", applied_at=now, confirmed_at=now)
                for s in (s1, s2, s3)
            ]
        )
        db.commit()

        cs.admin_add_notice(db, cid, {"title": "설치 일정 변경 안내", "body": "설치일이 하루 늦어져요."})
        ((kind, jobs),) = kakao
        ((phones, text, button, link),) = jobs  # 매장 둘인 회원도 한 건, 카톡을 안 고른 회원은 없음
        assert kind == "notice" and phones == ["01011112222"]
        assert s1.name in text and s2.name in text and "▶ 공지 제목 : 설치 일정 변경 안내" in text
        assert button == "메시지 보기" and link.endswith(f"/partners/collabs/{cid}?tab=notices")
    finally:
        db.rollback()
        for u in (yes, no):
            db.delete(u)
        db.commit()


def test_button_path_from_template():
    """버튼 경로 = "/" + 상황마다 코드에서 정한 뒷부분 — 값(콜라보ID 등)은 %xx로."""
    r = k.confirm_request_text("카페", "브랜드", "캠페인", KST_15_40, "c 1")
    assert r.path == "/partners/collabs/c%201"
    assert k.notice_text(["카페"], "브랜드", "캠페인", "제목", KST_15_40, "c1").path == "/partners/collabs/c1?tab=notices"
    assert k.contract_sign_text("카페", "브", "캠", (None, None), "tok").path == "/partners/contract/tok"
    assert k.store_request_text("카페", [("영업시간", "10시", None)]).path == "/partners/stores"
