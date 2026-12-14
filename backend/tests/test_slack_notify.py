"""광고주 · 제휴사 슬랙 알림 — 언제 보내는지 · 문구 · 바로가기 · 5분 묶음(매장 수정 요청 · 문의 · 점검 사진).
실제 슬랙엔 보내지 않는다(send 를 바꿔 끼워 글만 모은다). 실제 postgres — 다른 콜라보 테스트의 준비를 그대로 쓴다."""

from __future__ import annotations

import io
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy.orm import Session
from starlette.datastructures import UploadFile

from src.models.collab import Collab, CollabParticipant
from src.models.collab_contract import CollabContract
from src.models.member_profile import BusinessRegistration
from src.models.partners_store import PartnersStoreRequest
from src.models.signed_document import SignedDocument
from src.models.user import PARTNER_AGREEMENT_VERSION, User
from src.services import advertiser_brand_service as bs
from src.services import collab_contract_service as cc
from src.services import collab_request_service as rs
from src.services import collab_service as cs
from src.services import partners_service as ps
from src.services import slack_notify as sn
from tests.test_collab_applicant_pick import _recruiting, stores  # noqa: F401
from tests.test_collab_contract import PNG
from tests.test_collab_flow import _agree, _collab, _store, partner  # noqa: F401
from tests.test_collab_request_recruit import made  # noqa: F401
from tests.test_collab_requests import _Admin, _payload, _round_content, _user, advertiser, db  # noqa: F401

LINK = "https://admix.test"


def go(path: str) -> str:
    return f" <{LINK}{path}|바로가기>"


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch):
    got: list[tuple[str, str]] = []
    monkeypatch.setattr(sn, "send", lambda channel, text: got.append((channel, text)))
    monkeypatch.setattr(sn, "enabled", lambda channel: True)
    monkeypatch.setattr(sn, "_go", go)
    sn._batches.clear()
    yield got
    sn._batches.clear()


def _last(key: tuple) -> datetime:
    return sn._batches[key][1]


def test_ro():
    assert [sn.ro(w) for w in ("성수카페", "성수점", "을지로", "서울", "매장1", "매장3", "CAFE", "")] == [
        "로",
        "으로",
        "로",
        "로",
        "로",
        "으로",
        "(으)로",
        "(으)로",
    ]
    assert sn.esc("A&B <cafe>") == "A&amp;B &lt;cafe&gt;"


def test_biz_review_goes_to_member_channel(sent):
    users = [User(id=uuid.uuid4(), name="홍길동", login_id="x", member_category=c) for c in ("advertiser", "partner", "general")]
    for u in users:
        sn.biz_review_requested(u)
    assert sent == [
        ("advertiser", f"홍길동님이 사업자등록증 검토를 요청하였습니다.{go(f'/admin/collab/advertisers/{users[0].id}')}"),
        ("partner", f"홍길동님이 사업자등록증 검토를 요청하였습니다.{go(f'/admin/collab/members/{users[1].id}')}"),
    ]


def test_request_resend_and_round(db: Session, advertiser: User, sent):  # noqa: F811
    brand = bs.create(db, advertiser, {"name": "슬랙브랜드", "image_url": None})
    req = rs.create(db, advertiser, _payload(brand["id"]))
    rid = req["id"]
    link = go(f"/admin/collab/collab-requests/{rid}")
    assert sent == [("advertiser", f"슬랙브랜드에서 &lt;겨울 시즌 콜라보&gt; 콜라보 의뢰서를 보냈습니다.{link}")]
    # admix 가 보기 전 통째로 고쳐 다시 보내기.
    req = rs.update(db, advertiser, rid, _payload(brand["id"]))
    assert sent[-1] == ("advertiser", f"슬랙브랜드에서 &lt;겨울 시즌 콜라보&gt; 콜라보 의뢰서를 다시 보냈습니다.{link}")
    # admix 기획안(2차)은 알리지 않고, 광고주가 고쳐 보낸 차수(3차)만.
    one = rs.admin_send_round(db, _Admin(), rid, {"content": _round_content(req, title="admix 안"), "baseRound": 0})
    assert len(sent) == 2
    rs.send_round(db, advertiser, rid, {"content": _round_content(one, summary="다시 고침"), "baseRound": 1})
    assert sent[-1] == ("advertiser", f"슬랙브랜드에서 &lt;admix 안&gt; 콜라보 3차 기획안을 보냈습니다.{link}")
    # admix 4차 → 광고주 5차.
    four = rs.admin_send_round(db, _Admin(), rid, {"content": _round_content(rs.list_mine(db, advertiser)[0], title="admix 둘째 안"), "baseRound": 2})
    rs.send_round(db, advertiser, rid, {"content": _round_content(four, summary="또 고침"), "baseRound": 3})
    assert [t for _, t in sent[2:]] == [
        f"슬랙브랜드에서 &lt;admix 안&gt; 콜라보 3차 기획안을 보냈습니다.{link}",
        f"슬랙브랜드에서 &lt;admix 둘째 안&gt; 콜라보 5차 기획안을 보냈습니다.{link}",
    ]


def test_proceed_and_store_contract(db: Session, made, stores, sent):  # noqa: F811
    adv, collabs = made
    rid, cid = _recruiting(db, adv, collabs)
    owner = _user(db, "partner")
    ps.ensure_partner_code(db, owner)
    db.commit()
    store = _store(db, owner)
    stores.append(store)
    try:
        now = datetime.now(timezone.utc)
        db.add(CollabParticipant(collab_id=cid, store_id=store.id, status="confirmed", applied_at=now, confirmed_at=now))
        db.commit()
        sent.clear()
        collab = db.get(Collab, cid)
        cc.proceed(db, adv, rid)
        assert sent == [
            (
                "advertiser",
                f"{collab.brand_name}에서 &lt;{collab.title}&gt; 콜라보를 함께할 매장을 모두 확정하였습니다."
                f"{go(f'/admin/collab/collabs/{cid}?tab=prepare')}",
            )
        ]
        cc.proceed(db, adv, rid)  # 두 번 눌러도 한 번만
        assert len(sent) == 1

        row = db.query(CollabContract).filter(CollabContract.collab_id == collab.id, CollabContract.party == "store").one()
        cc.public_sign(db, owner, row.token, "홍길동", PNG)
        assert sent[-1] == (
            "partner",
            f"{owner.name}님이 {store.name}{sn.ro(store.name)} &lt;{collab.title}&gt; 콜라보의 계약서를 작성하였습니다."
            f"{go(f'/admin/collab/collabs/{cid}?tab=prepare&contract={row.id}')}",
        )
    finally:
        db.rollback()
        db.delete(db.get(User, owner.id))
        db.query(SignedDocument).filter(SignedDocument.member_id == owner.id).delete(synchronize_session=False)
        db.commit()


def test_agreement_first_and_renew(db: Session, partner: User, sent):  # noqa: F811
    db.add(BusinessRegistration(user_id=partner.id, status="unregistered", business_name="성수카페"))
    db.commit()
    db.refresh(partner)
    _agree(db, partner)
    link = go(f"/admin/collab/members/{partner.id}?pdf=agreement")
    assert sent == [("partner", f"콜라보테스트님이 성수카페로 협약서를 작성하였습니다.{link}")]
    _agree(db, partner)  # 이미 동의했으면 기록도 알림도 그대로
    assert len(sent) == 1
    # 예전 판에 동의한 회원이 새 판으로 다시 작성.
    partner.partner_agreement_version = "0.1"
    db.commit()
    _agree(db, partner)
    assert sent[-1] == (
        "partner",
        f"콜라보테스트님이 성수카페로 협약서(v{PARTNER_AGREEMENT_VERSION})를 다시 작성하였습니다.{link}",
    )


def test_link_request_only_when_store_has_members(db: Session, partner: User, sent):  # noqa: F811
    ps.ensure_partner_code(db, partner)
    taken = _store(db, partner)
    empty = _store(db)
    manager = User(
        login_id=f"collab-test-{uuid.uuid4().hex[:12]}@test.local",
        email="x@test.local",
        password="x",
        name="콜라보매니저",
        member_category="partner",
        partner_agreed_at=datetime.now(timezone.utc),
        partner_agreement_version=PARTNER_AGREEMENT_VERSION,
    )
    db.add(manager)
    db.commit()
    try:
        ps.create_link_request(db, manager, empty.store_code)
        assert sent == []
        ps.create_link_request(db, manager, taken.store_code)
        assert sent == [
            ("partner", f"콜라보매니저님이 {taken.name}에 연결을 요청했습니다.{go(f'/admin/collab/requests?store_id={taken.id}')}")
        ]
    finally:
        db.rollback()
        db.query(PartnersStoreRequest).filter(PartnersStoreRequest.user_id == manager.id).delete(
            synchronize_session=False
        )
        db.delete(db.get(User, manager.id))
        db.commit()


def test_store_edits_wait_five_quiet_minutes(db: Session, partner: User, sent):  # noqa: F811
    ps.ensure_partner_code(db, partner)
    store = _store(db, partner)
    sid = str(store.id)
    key = ("edit", store.id)
    head = f"{store.name}에서 매장 정보 수정을 요청하였습니다.{go(f'/admin/collab/requests?store_id={sid}')}"
    ps.create_request(db, partner, sid, "owner_name", "김사장", "  간판도 바꿨어요 ")
    ps.create_request(db, partner, sid, "phone", "02-111-2222")
    ps.create_request(db, partner, sid, "inquiry", "사진도\n바꿔 주세요")
    last = _last(key)

    assert sn.flush_batches(db, last + timedelta(minutes=4)) == 0
    assert sn.flush_batches(db, last + sn.QUIET) == 1
    assert sent == [
        (
            "partner",
            f"{head}\n• 사장님: (없음) → 김사장 (남긴 말: 간판도 바꿨어요)\n• 매장 번호: (없음) → 02-111-2222"
            "\n• 추가 요청 · 문의: 사진도 바꿔 주세요",
        )
    ]
    assert sn._batches == {}

    # 어드민이 답만 달아도 다시 알리지 않는다.
    phone = next(r for r in ps.list_my_requests(db, partner, sid) if r["field"] == "phone")
    ps.admin_update_request(db, phone["id"], {"admin_reply": "확인했어요"})
    assert sn._batches == {}

    # 같은 항목을 다시 보내면 그 요청만 새 묶음으로 — 지난 묶음의 요청은 빼고.
    ps.create_request(db, partner, sid, "phone", "02-333-4444")
    sn.flush_batches(db, _last(key) + sn.QUIET)
    assert sent[-1] == ("partner", f"{head}\n• 매장 번호: (없음) → 02-333-4444")

    # 문의만 있으면 머리말도 문의로.
    ps.create_request(db, partner, sid, "inquiry", "메뉴판도 봐 주세요")
    sn.flush_batches(db, _last(key) + sn.QUIET)
    assert sent[-1] == (
        "partner",
        f"{store.name}에서 추가 요청 · 문의를 보냈습니다.{go(f'/admin/collab/requests?store_id={sid}')}"
        "\n• 추가 요청 · 문의: 메뉴판도 봐 주세요",
    )

    # 그사이 어드민이 다 처리했으면 보내지 않는다.
    owner = next(r for r in ps.list_my_requests(db, partner, sid) if r["field"] == "owner_name")
    ps.create_request(db, partner, sid, "owner_name", "이사장")
    ps.admin_update_request(db, owner["id"], {"status": "done"})
    assert sn.flush_batches(db, _last(key) + sn.QUIET) == 0


def test_check_photos_wait_five_quiet_minutes(db: Session, partner: User, sent, monkeypatch: pytest.MonkeyPatch):  # noqa: F811
    ps.ensure_partner_code(db, partner)
    _agree(db, partner)
    store = _store(db, partner)
    c = _collab(db)
    cs.admin_add_participant(db, c["id"], store.store_code)
    collab = db.get(Collab, uuid.UUID(c["id"]))
    p = collab.participants[0]
    p.status = "confirmed"
    collab.checks = [{"step": "check1", "date": cs.today_kst().isoformat(), "day": 1}]
    db.commit()
    n = iter(range(100))
    monkeypatch.setattr(cs.ps, "upload_image", lambda *a, **k: f"/uploads/collab/slack-{next(n)}.png")
    sent.clear()

    def upload(**kw):
        files = [UploadFile(io.BytesIO(b"x"), filename="a.png")]
        cs.upload_photo(db, partner, c["id"], str(store.id), "check1", files, **kw)

    key = ("photo", p.id, "check1")
    upload()
    upload()  # 더 올리기
    upload(replace=True)  # 바꾸기
    assert sn.flush_batches(db, _last(key) + timedelta(minutes=4)) == 0
    assert sn.flush_batches(db, _last(key) + sn.QUIET) == 1
    link = go(f"/admin/collab/collabs/{c['id']}?tab=run&participant={p.id}")
    assert sent == [("partner", f"{store.name}에서 &lt;테스트 콜라보&gt; 콜라보의 1차 점검 사진을 업로드했습니다.{link}")]

    # 올렸다가 5분 안에 다 지우면 보내지 않는다.
    upload()
    db.refresh(p)
    for ph in [x for x in p.photos if x.uploaded_by == "cafe"]:
        cs.delete_own_photo(db, partner, c["id"], str(store.id), str(ph.id))
    assert sn.flush_batches(db, _last(key) + sn.QUIET) == 0


def test_round_number_after_many_admix_rounds(db: Session, advertiser: User, sent):  # noqa: F811
    """admix 가 2~5차를 잇달아 보내고 광고주가 고쳐 보내면 6차 — 번호는 광고주 차수를 세지 않고 실제 차수 그대로."""
    brand = bs.create(db, advertiser, {"name": "연속브랜드", "image_url": None})
    req = rs.create(db, advertiser, _payload(brand["id"]))
    rid = req["id"]
    latest = req
    for n in range(4):  # admix 2차 · 3차 · 4차 · 5차
        latest = rs.admin_send_round(
            db, _Admin(), rid, {"content": _round_content(latest, title=f"admix 안 {n}"), "baseRound": n}
        )
    rs.send_round(db, advertiser, rid, {"content": _round_content(latest, summary="광고주가 고침"), "baseRound": 4})
    assert [t.split(" <")[0] for _, t in sent] == [
        "연속브랜드에서 &lt;겨울 시즌 콜라보&gt; 콜라보 의뢰서를 보냈습니다.",
        "연속브랜드에서 &lt;admix 안 3&gt; 콜라보 6차 기획안을 보냈습니다.",
    ]


def test_local_prefix(monkeypatch: pytest.MonkeyPatch):
    """로컬(SLACK_TEST=true)에서 보낸 글은 앞에 [테스트] — 운영 알림과 헷갈리지 않게."""
    from src.config import get_settings

    monkeypatch.setattr(sn, "_webhook", lambda channel: "http://slack.test/hook")
    monkeypatch.setattr(sn, "_ensure_worker", lambda: None)
    while not sn._queue.empty():
        sn._queue.get_nowait()
    monkeypatch.setattr(get_settings(), "slack_test", True)
    sn.send(sn.PARTNER, "성수점에서 매장 정보 수정을 요청하였습니다.")
    monkeypatch.setattr(get_settings(), "slack_test", False)
    sn.send(sn.PARTNER, "운영 알림")
    assert [sn._queue.get_nowait()[1] for _ in range(2)] == [
        "*[테스트]* 성수점에서 매장 정보 수정을 요청하였습니다.",
        "운영 알림",
    ]


def test_plan_confirmed(db: Session, advertiser: User, sent):  # noqa: F811
    """광고주가 기획안을 확정하면 — 확정한 차수의 캠페인명으로, 한 번만. 어드민이 대신 확정하면 알리지 않는다."""
    brand = bs.create(db, advertiser, {"name": "확정브랜드", "image_url": None})
    req = rs.create(db, advertiser, _payload(brand["id"]))
    rid = req["id"]
    rs.admin_send_round(db, _Admin(), rid, {"content": _round_content(req, title="봄 시즌"), "baseRound": 0})
    sent.clear()
    rs.confirm(db, advertiser, rid, {"round": 1})
    rs.confirm(db, advertiser, rid, {"round": 1})  # 이미 확정했으면 그대로
    assert sent == [
        (
            "advertiser",
            "확정브랜드에서 &lt;봄 시즌&gt; 콜라보 기획안을 확정했습니다. 매장 모집을 시작해 주세요."
            f"{go(f'/admin/collab/collab-requests/{rid}')}",
        )
    ]

    other = rs.create(db, advertiser, _payload(brand["id"]))
    rs.admin_send_round(db, _Admin(), other["id"], {"content": _round_content(other, title="여름 시즌"), "baseRound": 0})
    sent.clear()
    rs.admin_confirm(db, _Admin(), other["id"], {"round": 1})
    assert sent == []
