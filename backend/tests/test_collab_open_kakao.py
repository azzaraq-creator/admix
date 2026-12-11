"""새 콜라보 소식 브랜드메시지 — 본문 · 보낼 시간 · 이미지 규격 · 메시지 모양 · 받는 사람.
받는 사람은 실제 postgres — 임시 회원만 만들고 끝나면 지운다. 솔라피에는 보내지 않는다(가짜로 바꿔 끼움)."""
from __future__ import annotations

import random
import uuid
from datetime import date, datetime, timezone
from io import BytesIO

import pytest
from sqlalchemy.orm import Session

from src.models.user import User
from src.services import collab_open_kakao as k
from src.services import kakao_template_service as kt
from tests.test_collab_requests import db  # noqa: F401


@pytest.fixture(autouse=True)
def default_templates(monkeypatch):
    """어드민에서 고친 템플릿과 상관없이 기본 문구로."""
    monkeypatch.setattr(kt, "get", lambda key, db=None: kt.default(key))
    monkeypatch.setattr(kt, "frame", lambda db=None: kt.DEFAULT_FRAME)


def _render(*args, collab_id: str = "c-1") -> kt.Rendered:
    return kt.render("collab_open", k.values(*args), link_values={kt.V_COLLAB_ID.name: collab_id})


def test_text_has_ad_label_and_opt_out():
    r = _render("브랜드", "겨울 콜라보", date(2026, 12, 15), date(2026, 12, 22), "2026-12-28", "2027-01-10")
    text = r.text
    assert r.button == "콜라보 자세히 보기" and r.image_mode == "brand"
    lines = text.split("\n")
    assert lines[0] == "(광고) admix"
    assert "▶ 콜라보명 : 겨울 콜라보" in lines and "▶ 브랜드명 : 브랜드" in lines
    assert "▶ 모집 기간 : 12월 15일(화) ~ 12월 22일(화)" in lines
    assert "▶ 콜라보 기간 : 12월 28일(월) ~ 1월 10일(일)" in lines
    assert "!" not in text
    assert "[내 정보] > [마케팅 정보 수신 동의]" in text and "채널을 차단" in text
    assert lines[-2] == kt.OPT_OUT and lines[-1] == "문의 : 02-582-4560"
    # 이미지형 본문 400자 · 줄바꿈 29회 안.
    assert len(text) <= 400 and text.count("\n") <= 29
    bare = _render("브랜드", "캠페인", None, None).text
    assert "▶ 모집 기간" not in bare and "▶ 콜라보 기간" not in bare


@pytest.mark.parametrize(
    ("kst", "expected"),
    [
        ("2026-12-10T08:00:00", None),
        ("2026-12-10T20:49:59", None),
        ("2026-12-10T20:50:00", "2026-12-11T08:00:00+09:00"),
        ("2026-12-10T23:30:00", "2026-12-11T08:00:00+09:00"),
        ("2026-12-11T00:10:00", "2026-12-11T08:00:00+09:00"),
        ("2026-12-11T07:59:00", "2026-12-11T08:00:00+09:00"),
    ],
)
def test_send_at_waits_for_morning(kst, expected):
    now = datetime.fromisoformat(kst).replace(tzinfo=k.KST).astimezone(timezone.utc)
    got = k.send_at(now)
    assert (got.isoformat() if got else None) == expected


def _png(w: int, h: int) -> bytes:
    from PIL import Image

    out = BytesIO()
    Image.new("RGBA", (w, h), (200, 100, 50, 255)).save(out, format="PNG")
    return out.getvalue()


@pytest.mark.parametrize(
    ("size", "expected"),
    [
        ((3000, 500), (800, 400)),
        ((600, 1800), (600, 800)),
        ((1200, 1200), (800, 800)),
        ((400, 300), (800, 400)),
        ((210, 210), (800, 400)),
        ((100, 600), (800, 400)),
    ],
)
def test_bms_jpeg_fits_ratio_and_width(size, expected):
    from PIL import Image

    out = k.bms_jpeg(_png(*size))
    with Image.open(BytesIO(out)) as img:
        assert img.format == "JPEG" and img.size == expected


def test_bms_jpeg_small_image_on_white_canvas():
    """가로 500 미만은 늘리지 않고(최대 2배) 흰 바탕 가운데에 — 투명한 곳도 흰색."""
    from PIL import Image

    src = BytesIO()
    Image.new("RGBA", (210, 210), (0, 0, 0, 0)).save(src, format="PNG")
    with Image.open(BytesIO(k.bms_jpeg(src.getvalue()))) as img:
        assert img.size == (800, 400)
        assert all(c > 245 for c in img.getpixel((400, 200)))
        assert all(c > 245 for c in img.getpixel((5, 5)))


def test_messages_image_and_text():
    link = "https://www.admix.co.kr/partners/collabs/c-1"
    r = kt.Rendered(text="본문", button="콜라보 보러 가기", image_mode="brand", image_url=None)
    (msg,) = k.build_messages(["01012345678"], r, link=link, image_id="F1", pfid="PF")
    assert msg["to"] == "01012345678" and msg["type"] == "BMS_FREE" and msg["text"] == "본문"
    assert msg["kakaoOptions"] == {
        "pfId": "PF",
        "bms": {
            "targeting": "I",
            "chatBubbleType": "IMAGE",
            "imageId": "F1",
            "imageLink": link,
            "buttons": [{"linkType": "WL", "name": "콜라보 보러 가기", "linkMobile": link, "linkPc": link}],
        },
    }
    (msg,) = k.build_messages(["01012345678"], r, link="", image_id=None, pfid="PF")
    assert msg["kakaoOptions"]["bms"] == {"targeting": "I", "chatBubbleType": "TEXT"}
    # 이미지형 글 한도(400자)를 넘으면 글만.
    long = kt.Rendered(text="가" * 401, button="b", image_mode="brand", image_url=None)
    (msg,) = k.build_messages(["01012345678"], long, link=link, image_id="F1", pfid="PF")
    assert msg["kakaoOptions"]["bms"]["chatBubbleType"] == "TEXT"


def test_send_uploads_image_and_schedules(monkeypatch):
    from src.config import get_settings
    from src.utils import solapi

    monkeypatch.setattr(get_settings(), "web_base_url", "https://www.admix.co.kr")
    monkeypatch.setattr(kt, "image_bytes", lambda url: _png(1600, 800) if url else None)
    uploads: list[bytes] = []
    monkeypatch.setattr(solapi, "upload_image", lambda content, **kw: uploads.append(content) or "FILE1")
    sent: list[tuple] = []
    monkeypatch.setattr(solapi, "send_many", lambda msgs, **kw: sent.append((msgs, kw)) or {})
    monkeypatch.setattr(k, "send_at", lambda now: datetime(2026, 12, 11, 8, 0, tzinfo=k.KST))

    r = _render("브랜드", "캠페인", date(2026, 12, 15), date(2026, 12, 22))
    k.send_collab_open_kakao(["01011112222", "01033334444"], r, "c-1", "https://img/x.png")
    assert len(uploads) == 1
    (msgs, kw), = sent
    assert [m["to"] for m in msgs] == ["01011112222", "01033334444"]
    assert msgs[0]["kakaoOptions"]["bms"]["imageId"] == "FILE1"
    assert msgs[0]["kakaoOptions"]["bms"]["buttons"][0]["linkMobile"] == "https://www.admix.co.kr/partners/collabs/c-1"
    assert kw["scheduled_at"] == datetime(2026, 12, 11, 8, 0, tzinfo=k.KST)

    # 사진을 못 올리면 글만.
    def boom(content, **kw):
        raise RuntimeError("upload")

    monkeypatch.setattr(solapi, "upload_image", boom)
    sent.clear()
    k.send_collab_open_kakao(["01011112222"], r, "c-1", "https://img/x.png")
    (msgs, _), = sent
    assert msgs[0]["kakaoOptions"]["bms"]["chatBubbleType"] == "TEXT"

    # 어드민에서 "글만"으로 바꾸면 브랜드 사진이 있어도 올리지 않는다.
    monkeypatch.setattr(solapi, "upload_image", lambda content, **kw: uploads.append(content) or "FILE2")
    uploads.clear()
    sent.clear()
    k.send_collab_open_kakao(["01011112222"], kt.Rendered(**{**r.__dict__, "image_mode": "none"}), "c-1", "https://img/x.png")
    (msgs, _), = sent
    assert uploads == [] and msgs[0]["kakaoOptions"]["bms"]["chatBubbleType"] == "TEXT"


@pytest.fixture
def people(db: Session):  # noqa: F811
    made: list[User] = []

    def add(category: str = "partner", consent=True, by_kakao=True, status="active", phone: str | None = None) -> str:
        phone = phone or f"019-{random.randint(1000, 9999)}-{random.randint(1000, 9999)}"
        u = User(
            login_id=f"open-kakao-{uuid.uuid4().hex[:12]}@test.local",
            email=f"open-kakao-{uuid.uuid4().hex[:8]}@test.local",
            password="x",
            phone=phone,
            member_category=category,
            marketing_consent=consent,
            marketing_sms=by_kakao,
            marketing_email=not by_kakao,
            status=status,
        )
        db.add(u)
        made.append(u)
        return phone.replace("-", "")

    yield add
    db.rollback()
    for u in made:
        if db.get(User, u.id) is not None:
            db.delete(u)
    db.commit()


def test_recipients_are_partners_who_chose_kakao(db: Session, people):  # noqa: F811
    yes = people()
    mine = {
        yes,
        people(by_kakao=False),  # 이메일만 고른 제휴사
        people(consent=False),
        people(category="advertiser"),
        people(status="withdrawn"),
    }
    db.commit()
    assert [p for p in k.recipients(db) if p in mine] == [yes]


def test_queue_skips_without_keys_and_uses_test_number(db: Session, people, monkeypatch):  # noqa: F811
    from src.config import get_settings

    people()
    db.commit()

    class _Bg:
        def __init__(self) -> None:
            self.tasks: list[tuple] = []

        def add_task(self, fn, *args) -> None:
            self.tasks.append((fn, *args))

    collab = {"id": "c-9", "brandName": "브랜드", "title": "캠페인", "brandImageUrl": None, "recruitStart": None, "recruitEnd": None}
    settings = get_settings()
    monkeypatch.setattr(settings, "solapi_api_key", "")
    bg = _Bg()
    k.queue_collab_open_kakao(bg, db, collab)
    assert bg.tasks == []  # 키가 없으면 아무것도 안 한다

    monkeypatch.setattr(settings, "solapi_api_key", "KEY")
    monkeypatch.setattr(settings, "solapi_api_secret", "SECRET")
    monkeypatch.setattr(settings, "solapi_test_to", "010-0000-1111")
    k.queue_collab_open_kakao(bg, db, collab)
    (fn, phones, r, cid, image), = bg.tasks
    assert fn is k.send_collab_open_kakao and phones == ["01000001111"]
    assert "▶ 콜라보명 : 캠페인" in r.text and (cid, image) == ("c-9", None)

    # 어드민에서 꺼 두면 줄 세우지 않는다.
    off = kt.Template(**{**kt.default("collab_open").__dict__, "enabled": False})
    monkeypatch.setattr(kt, "get", lambda key, db=None: off)
    bg.tasks.clear()
    k.queue_collab_open_kakao(bg, db, collab)
    assert bg.tasks == []


@pytest.mark.parametrize(
    ("head", "contact"),
    [("(광고)", kt.CONTACT), ("admix", kt.CONTACT), ("(광고) admix", ""), ("(광고) admix", "문의 : 카카오톡")],
)
def test_frame_needs_ad_mark_name_and_contact_phone(head, contact):
    from fastapi import HTTPException

    with pytest.raises(HTTPException):
        kt.admin_save_frame(None, {"head": head, "optOut": kt.OPT_OUT, "contact": contact}, None)
