"""제휴사 알림톡 — 검수 받은 상황은 브랜드메시지 대신 알림톡(템플릿 ID + 변수)으로, 동의와 상관없이 휴대폰 번호로."""
from __future__ import annotations

from datetime import datetime, timezone
from types import SimpleNamespace

import pytest

from src.services import kakao_template_service as kt
from src.services import mail_template_service as mts
from src.services import partner_kakao as k

TPL = kt.Alimtalk(
    "KA01TP-TEST",
    body="참여 신청하신 콜라보에 브랜드가 최종 확정을 요청했습니다.\n\n▶ 매장명 : #{매장명}\n▶ 확정 기한 : #{확정기한}",
    button="콜라보 확정하기",
    link="https://www.admix.co.kr/partners/collabs/#{콜라보ID}",
)


@pytest.fixture(autouse=True)
def templates(monkeypatch):
    monkeypatch.setattr(kt, "get", lambda key, db=None: kt.default(key))
    monkeypatch.setattr(kt, "frame", lambda db=None: kt.DEFAULT_FRAME)


@pytest.fixture
def tpl(monkeypatch):
    monkeypatch.setitem(kt.ALIMTALK, "confirm_request", TPL)


def _member(**kw):
    base = dict(member_category="partner", status="active", marketing_consent=False, marketing_sms=False, phone="010-1234-5678")
    return SimpleNamespace(**{**base, **kw})


def test_not_ready_without_registered_body(monkeypatch, tpl):
    monkeypatch.setitem(kt.ALIMTALK, "contract_sign", kt.Alimtalk("KA01TP-NOBODY"))  # 등록 문구를 옮겨 적지 않음
    assert kt.alimtalk("contract_sign") is None
    assert kt.alimtalk("confirm_request") is TPL
    assert kt.alimtalk("collab_open") is None


@pytest.mark.parametrize("key", list(kt.ALIMTALK))
def test_registered_templates_get_every_value(key):
    """등록 문구의 변수는 모두 이 상황이 넘기는 값으로 채워진다(예시 값으로 보면 "-"가 없다)."""
    a = kt.alimtalk(key)
    assert a is not None and a.template_id.startswith("KA01TP") and a.link.startswith("https://www.admix.co.kr/")
    r = kt.render_alimtalk(key, a, kt.samples(key))
    assert set(r.variables) == {f"#{{{n}}}" for n in a.names()}
    assert kt.ALIMTALK_EMPTY not in r.variables.values() and "#{" not in r.text


def test_senders_pass_the_registered_names():
    from src.services import biz_license_mail

    r, _ = k.biz_result_text("rejected", "", "카페")
    assert r.variables == {"#{반려사유}": biz_license_mail.NO_REASON}  # 상호는 등록 문구에 없어 안 보낸다
    assert k.biz_result_text("verified", None, None)[0].variables == {}
    r = k.contract_sign_text("카페", "브랜드", "캠페인", (None, None), "tok")
    assert r.variables["#{콜라보기간}"] == kt.ALIMTALK_EMPTY and r.variables["#{계약서코드}"] == "tok"
    r = k.store_request_text("카페", [("영업시간", "10:00 ~ 21:00", None), ("전화", "02-1", None)])
    assert r.variables == {"#{매장명}": "카페", "#{수정내용}": "1. 영업시간 : 10:00 ~ 21:00\n2. 전화 : 02-1"}
    at = datetime(2026, 12, 16, 6, 40, tzinfo=timezone.utc)
    r = k.notice_text(["카페 A", "카페 B"], "브랜드", "캠페인", "설치 일정 변경 안내", at, "c-1")
    assert r.variables == {  # 안내 제목은 등록 문구에 없어 안 보낸다
        "#{매장명}": "카페 A, 카페 B",
        "#{브랜드명}": "브랜드",
        "#{콜라보명}": "캠페인",
        "#{등록일시}": "12월 16일(수) 15:40",
        "#{콜라보ID}": "c-1",
    }


def test_render_fills_only_registered_variables(tpl):
    due = datetime(2026, 12, 12, 14, 59, 59, tzinfo=timezone.utc)
    r = k.confirm_request_text("카페", "브랜드", "캠페인", due, "c-1")
    assert r.alimtalk == "KA01TP-TEST" and r.ad is False and r.image_mode == "none"
    assert r.variables == {"#{매장명}": "카페", "#{확정기한}": "12월 12일(토) 23:59까지", "#{콜라보ID}": "c-1"}
    assert "▶ 매장명 : 카페" in r.text and r.button == "콜라보 확정하기"


def test_empty_value_becomes_dash(tpl):
    r = kt.render_alimtalk("confirm_request", TPL, {"매장명": "  ", "확정기한": "내일"})
    assert r.variables["#{매장명}"] == kt.ALIMTALK_EMPTY and r.variables["#{콜라보ID}"] == kt.ALIMTALK_EMPTY


def test_off_in_admin_sends_nothing(monkeypatch, tpl):
    off = kt.Template("confirm_request", False, "", "", "none", None)
    monkeypatch.setattr(kt, "get", lambda key, db=None: off)
    assert kt.render("confirm_request", {"매장명": "카페"}) is None


def test_alimtalk_needs_no_marketing_consent():
    assert k.phone_of(_member(), "confirm_request") == "01012345678"
    assert k.phone_of(_member(), "collab_open") == ""  # 새 콜라보 소식은 브랜드메시지 — 동의한 회원만
    assert k.phone_of(_member(), None) == ""
    assert k.phone_of(_member(member_category="advertiser"), "confirm_request") == ""
    assert k.phone_of(_member(status="withdrawing"), "confirm_request") == ""
    assert k.phone_of(_member(phone="02-582-4560"), "confirm_request") == ""


@pytest.mark.parametrize(("sender", "disabled"), [("", True), ("02-582-4560", False)])
def test_ata_message_falls_back_to_sms_only_with_sender(monkeypatch, tpl, sender, disabled):
    from src.config import get_settings

    monkeypatch.setattr(get_settings(), "solapi_from", sender)
    r = kt.render_alimtalk("confirm_request", TPL, {"매장명": "카페", "확정기한": "내일", "콜라보ID": "c-1"})
    msg = k.ata_message("01012345678", r)
    assert msg["type"] == "ATA" and msg["to"] == "01012345678" and "text" not in msg
    opts = msg["kakaoOptions"]
    assert opts["templateId"] == "KA01TP-TEST" and opts["variables"]["#{매장명}"] == "카페"
    assert opts["disableSms"] is disabled and (msg.get("from") == "025824560") is (not disabled)


class _NowThread:
    def __init__(self, target, args, **kw):
        self.target, self.args = target, args

    def start(self):
        self.target(*self.args)


def test_queue_rendered_splits_alimtalk_and_brand_message(monkeypatch, tpl):
    sent: list = []
    bms: list = []
    monkeypatch.setattr(k.solapi, "enabled", lambda: True)
    monkeypatch.setattr(k.threading, "Thread", _NowThread)
    monkeypatch.setattr(k.solapi, "send_many", lambda msgs, **kw: sent.append((msgs, kw)) or {})
    monkeypatch.setattr(k, "queue", lambda kind, jobs, **kw: bms.append((kind, jobs, kw)))
    ata = kt.render_alimtalk("confirm_request", TPL, {"매장명": "카페", "확정기한": "내일", "콜라보ID": "c-1"})
    brand = kt.render("collab_open", {"브랜드명": "B", "콜라보명": "C"})
    k.queue_rendered("x", [(["01011112222"], ata), (["01033334444"], brand), ([], ata)])
    (msgs, kw), = sent
    assert [m["to"] for m in msgs] == ["01011112222"] and kw == {}  # 알림톡은 밤에도 바로
    (kind, jobs, _), = bms
    assert kind == "x" and jobs[0][0] == ["01033334444"]


def test_admin_shows_registered_copy(tpl):
    spec = kt.SPEC["confirm_request"]
    out = kt._alimtalk_out(spec)
    assert out["templateId"] == "KA01TP-TEST" and out["variables"] == ["매장명", "확정기한", "콜라보ID"]
    assert "▶ 매장명 : admix 카페 성수점" in out["sample"]
    assert kt._alimtalk_out(kt.SPEC["collab_open"]) is None


@pytest.mark.parametrize("key", list(kt.ALIMTALK))
def test_mail_says_what_alimtalk_says(key):
    """메일 기본 글은 알림톡 등록 문구와 같은 말 — 줄 앞 기호(▶ · •)만 메일 목록으로, 부가 정보는 맨 아래."""
    a = kt.ALIMTALK[key]
    _, text, _ = mts._sample_mail(key, "partner")
    for line in filter(None, (s.strip() for s in a.body.splitlines())):
        line = line.removeprefix("▶ ").removeprefix("• ")
        if kt.VAR_RE.fullmatch(line):
            continue
        want = line.split("#{")[0] if "#{" in line else line
        assert want in text, (key, want)
    assert not a.extra or text.rstrip().endswith(a.extra)
    if key not in ("biz_verified", "biz_rejected"):  # 사업자등록증 메일은 광고주도 받아 버튼이 따로
        assert mts.default(key).button == a.button


@pytest.mark.parametrize("key", [s.key for s in mts.SPECS])
def test_mail_has_no_greeting(key):
    for member in mts._spec(key).members:
        _, text, _ = mts._sample_mail(key, member)
        assert "안녕하세요" not in text and "감사합니다" not in text
