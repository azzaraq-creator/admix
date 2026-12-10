"""매장 수정 요청 · 추가 요청 처리 완료 메일 — 5분 묶음 · 받는 사람 · 문구.
실제 메일은 보내지 않는다(보내기 함수를 바꿔 끼워 모은다). 실제 postgres — 다른 콜라보 테스트의 준비를 그대로 쓴다."""

from __future__ import annotations

from datetime import timedelta

import pytest
from sqlalchemy.orm import Session

from src.models.user import User
from src.services import partners_service as ps
from src.services import store_request_mail as sm
from tests.test_collab_flow import _store, partner  # noqa: F401
from tests.test_collab_requests import db  # noqa: F401


@pytest.fixture
def mails(monkeypatch: pytest.MonkeyPatch):
    got: list[tuple] = []
    monkeypatch.setattr(sm, "send_store_request_done_email", lambda *a: got.append(a))
    monkeypatch.setattr(sm, "enabled", lambda: True)
    sm._batches.clear()
    yield got
    sm._batches.clear()


def _req(db: Session, user: User, sid: str, field: str) -> str:
    return next(r["id"] for r in ps.list_my_requests(db, user, sid) if r["field"] == field)


def test_done_requests_mail_once_after_five_quiet_minutes(db: Session, partner: User, mails):  # noqa: F811
    ps.ensure_partner_code(db, partner)
    store = _store(db, partner)
    sid = str(store.id)
    key = (store.id, partner.id)
    ps.create_request(db, partner, sid, "owner_name", "김사장")
    ps.create_request(db, partner, sid, "phone", "02-111-2222")
    ps.create_request(db, partner, sid, "inquiry", "사진도\n바꿔 주세요")

    ps.admin_update_request(db, _req(db, partner, sid, "owner_name"), {"status": "done"})
    ps.admin_update_request(
        db, _req(db, partner, sid, "inquiry"), {"admin_reply": "다음 주에 바꿔 드릴게요", "status": "done"}
    )
    # 처리 불가 · 답만 달기는 묶음에 넣지 않는다.
    ps.admin_update_request(db, _req(db, partner, sid, "phone"), {"admin_reply": "번호가 달라요", "status": "rejected"})
    ps.admin_update_request(db, _req(db, partner, sid, "owner_name"), {"admin_reply": "반영했어요"})
    last = sm._batches[key][1]

    assert sm.flush_batches(db, last + timedelta(minutes=4)) == 0
    assert sm.flush_batches(db, last + sm.QUIET) == 1
    assert mails == [
        (
            partner.email,
            store.name,
            [("사장님", "김사장", "반영했어요"), ("추가 요청", "사진도 바꿔 주세요", "다음 주에 바꿔 드릴게요")],
        )
    ]
    assert sm._batches == {}


def test_mail_body():
    subject, text, html = sm.build_store_request_done_email(
        "카페 오늘",
        [("운영 시간", "매일 10:00 ~ 18:00", None), ("추가 요청", "사진 바꿔 주세요", "다음 주에\n바꿔 드릴게요")],
        base="https://admix.test",
    )
    assert subject == "[admix] 매장 정보 수정 요청이 반영되었습니다"
    assert "- 매장명 : 카페 오늘" in text and "  1. 운영 시간 : 매일 10:00 ~ 18:00" in text
    assert "  2. 추가 요청 : 사진 바꿔 주세요\n     답변 : 다음 주에 바꿔 드릴게요" in text
    assert "<ol " in html and "list-style-type:circle" not in html
    assert "매장명 : 카페 오늘" in html and "답변 : 다음 주에<br>바꿔 드릴게요" in html
    assert "https://admix.test/partners/stores" in html
    _, _, html = sm.build_store_request_done_email("가게", [("주소", sm.EMPTY_VALUE, None)], base="")
    assert "내 매장 보기" not in html


def test_long_inquiry_is_shortened(db: Session, partner: User, mails):  # noqa: F811
    ps.ensure_partner_code(db, partner)
    store = _store(db, partner)
    sid = str(store.id)
    ps.create_request(db, partner, sid, "inquiry", "가" * 100)
    ps.admin_update_request(db, _req(db, partner, sid, "inquiry"), {"status": "done"})
    sm.flush_batches(db, sm._batches[(store.id, partner.id)][1] + sm.QUIET)
    value = mails[0][2][0][1]
    assert len(value) == sm.INQUIRY_MAX_LEN and value.endswith("…")
