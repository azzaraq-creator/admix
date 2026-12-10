"""매장 계약서 서명 요청 메일 — 본문(알림톡과 같은 문구)과 보내는 때(매장 계약서 줄이 새로 생길 때 한 번).
실제 postgres — 임시 광고주 · 의뢰 · 콜라보 · 매장만 만들고 끝나면 지운다."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy.orm import Session

from src.models.collab import Collab, CollabParticipant
from src.models.collab_contract import CollabContract
from src.services import collab_contract_mail as m
from src.services import collab_contract_service as cc
from src.services import partners_service as ps
from tests.test_collab_applicant_pick import _recruiting, stores  # noqa: F401
from tests.test_collab_flow import _store
from tests.test_collab_request_recruit import made  # noqa: F401
from tests.test_collab_requests import _user, db  # noqa: F401


def test_body_matches_alimtalk():
    subject, text, html = m.build_contract_sign_email(
        "카페<A>", "브랜드", "겨울 & 콜라보", (date(2026, 12, 15), date(2026, 12, 28)),
        base="https://www.admix.co.kr", token="tok",
    )
    assert subject == "[admix] <카페<A>> 매장 계약서가 도착했습니다"
    assert "[admix] &lt;카페&lt;A&gt;&gt; 매장 계약서가 도착했습니다" in html
    assert "최종 확정하신 콜라보의 매장 계약서가 도착했습니다." in text
    assert "- 매장명 : 카페<A>" in text and "- 콜라보명 : 겨울 & 콜라보" in text
    assert "- 콜라보 기간 : 12월 15일(화) ~ 12월 28일(월)" in text
    assert "카페&lt;A&gt;" in html and "겨울 &amp; 콜라보" in html and "<A>" not in html
    assert "설치" not in text and "바꿀 수 없습니다" not in text
    assert "서명은 이 매장에 연결된 계정으로 로그인한 뒤 할 수 있습니다." in html
    # 버튼은 서명 화면으로 바로 — 단색 보라(그라데이션 없음).
    assert 'href="https://www.admix.co.kr/partners/contract/tok"' in html and "계약서 서명하러 가기" in html
    assert "linear-gradient" not in html
    _, text, html = m.build_contract_sign_email("카페", "브랜드", "캠페인", (date(2026, 12, 15),) * 2, base="", token="t")
    assert "href" not in html and "서명하러 가기" not in text and "12월 15일(화)\n" in text + "\n"


@pytest.fixture
def sent(monkeypatch):
    jobs: list = []
    monkeypatch.setattr(m, "_dispatch", lambda js: jobs.extend(js))
    return jobs


def test_sent_once_when_store_contract_is_created(db: Session, made, stores, sent):  # noqa: F811
    advertiser, collabs = made
    rid, cid = _recruiting(db, advertiser, collabs)
    owner = _user(db, "partner")
    ps.ensure_partner_code(db, owner)
    db.commit()
    s1, s2 = _store(db, owner), _store(db, owner)
    stores.extend([s1, s2])
    try:
        now = datetime.now(timezone.utc)
        db.add(CollabParticipant(collab_id=cid, store_id=s1.id, status="confirmed", applied_at=now, confirmed_at=now))
        collab = db.get(Collab, cid)
        collab.confirm_due = now + timedelta(days=1)
        db.commit()

        # 진행 확정 — 확정 매장마다 계약서 줄이 생기고, 그 매장 연결 회원에게 한 통.
        cc.proceed(db, advertiser, rid)
        row1 = db.query(CollabContract).filter(CollabContract.collab_id == cid, CollabContract.party == "store").one()
        assert len(sent) == 1
        emails, (store_name, brand, campaign, period, token) = sent[0]
        assert emails == [owner.email] and store_name == s1.name and token == row1.token
        assert (brand, campaign) == (collab.brand_name, collab.title) and period == (collab.start_date, collab.end_date)

        # 다시 눌러도 · 화면을 다시 봐도 새 줄이 없으면 보내지 않는다.
        cc.proceed(db, advertiser, rid)
        cc.admin_proceed(db, cid)
        cc.admin_get(db, cid)
        cc.store_get(db, owner, cid, str(s1.id))
        assert len(sent) == 1

        # 진행 확정 뒤 새로 확정한 매장 — 계약서 줄이 생길 때(화면을 볼 때) 그 매장 몫 한 통.
        db.add(CollabParticipant(collab_id=cid, store_id=s2.id, status="confirmed", applied_at=now, confirmed_at=now))
        db.commit()
        cc.admin_get(db, cid)
        assert len(sent) == 2 and sent[1][1][0] == s2.name
        cc.store_get(db, owner, cid, str(s2.id))
        assert len(sent) == 2
    finally:
        db.rollback()
        db.delete(owner)
        db.commit()


def test_no_mail_without_active_partner_member(db: Session, made, stores, sent):  # noqa: F811
    advertiser, collabs = made
    rid, cid = _recruiting(db, advertiser, collabs)
    s1 = _store(db)  # 연결 회원 없음
    stores.append(s1)
    now = datetime.now(timezone.utc)
    db.add(CollabParticipant(collab_id=cid, store_id=s1.id, status="confirmed", applied_at=now, confirmed_at=now))
    db.commit()
    cc.proceed(db, advertiser, rid)
    assert sent == []
