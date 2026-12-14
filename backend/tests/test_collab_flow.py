"""콜라보 서버 흐름(069) — 고유번호 · 협약 조건(사업자등록증 / 임시 승인) · 매장 연결 · 수정 요청 · 신청 → 확정 요청 → 확정.
실제 postgres — 임시 회원 · 매장 · 콜라보만 만들고 끝나면 지운다."""
from __future__ import annotations

import re
import shutil
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from src.config import get_settings
from src.database import SessionLocal
from src.models.collab import Collab
from src.models.member_profile import BusinessRegistration
from src.models.media_master import Media
from src.models.partners_store import PartnersStore, PartnersStoreRequest
from src.models.signed_document import SignedDocument
from src.models.user import PARTNER_AGREEMENT_VERSION, MemberWithdrawal, User
from src.services import collab_contract_service as cc
from src.services import collab_service as cs
from src.services import member_service
from src.services import partners_service as ps


@pytest.fixture
def db() -> Session:
    s = SessionLocal()
    try:
        yield s
    finally:
        s.close()


@pytest.fixture
def partner(db: Session):
    u = User(
        login_id=f"collab-test-{uuid.uuid4().hex[:12]}@test.local",
        email="x@test.local",
        password="x",
        name="콜라보테스트",
        member_category="partner",
    )
    db.add(u)
    db.commit()
    yield u
    db.rollback()
    for s in db.query(PartnersStore).filter(PartnersStore.name.like("테스트매장-%")).all():
        ps._delete_store(db, s)  # 매체 찾기 media 줄(CF-…)도 같이
    for c in db.query(Collab).filter(Collab.brand_name == "테스트브랜드").all():
        db.delete(c)
    if db.get(User, u.id) is not None:
        db.delete(u)
    # 보관 문서(129) · 탈퇴 기록(128)은 회원 · 콜라보와 이어지지 않아 따로 지운다.
    db.query(MemberWithdrawal).filter(MemberWithdrawal.user_id == u.id).delete(synchronize_session=False)
    db.query(SignedDocument).filter(
        or_(SignedDocument.member_id == u.id, SignedDocument.brand_name == "테스트브랜드")
    ).delete(synchronize_session=False)
    db.commit()
    shutil.rmtree(Path(get_settings().upload_dir) / "partner-signature" / str(u.id), ignore_errors=True)


def _store(db: Session, owner: User | None = None) -> PartnersStore:
    out = ps.admin_create(
        db,
        {
            "name": f"테스트매장-{uuid.uuid4().hex[:6]}",
            "address": "서울 성동구 성수동1가 1",
            "latitude": 37.54,
            "longitude": 127.05,
            "images": [{"url": "/uploads/cafe/a.jpg", "kind": "exterior"}, {"url": "/uploads/cafe/b.jpg", "kind": "x"}],
            # 연결 회원은 고유번호 목록(094 — 매장 하나에 회원 여럿)
            **({"member_codes": [owner.partner_code]} if owner else {}),
        },
    )
    return db.get(PartnersStore, uuid.UUID(out["id"]))


def _collab(db: Session, *, offset: int = 0, target: int = 1) -> dict:
    today = cs.today_kst()
    return cs.admin_create(
        db,
        {
            "brand_name": "테스트브랜드",
            "title": "테스트 콜라보",
            "collab_type": "ready",
            "recruit_start": (today - timedelta(days=1)).isoformat(),
            "recruit_end": (today + timedelta(days=3)).isoformat(),
            "start_date": (today + timedelta(days=10 + offset)).isoformat(),
            "end_date": (today + timedelta(days=20 + offset)).isoformat(),
            "items": [{"label": "샘플링", "note": "1인 1개"}],
            "target_stores": target,
            "status": "published",
        },
    )


def test_partner_code_and_store_link(db: Session, partner: User):
    code = ps.ensure_partner_code(db, partner)
    # 회원 고유번호도 매장 ID 처럼 P-XXXX-XXXX 무작위, 첫 글자는 P 가 아니다.
    assert re.fullmatch(r"P-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}", code)
    assert code[2] != "P"
    assert ps.partner_by_code(db, code.lower().replace("-", "")).id == partner.id
    assert ps.partner_by_code(db, code[2:]).id == partner.id
    assert ps.normalize_partner_code("p1") == "P-0001"
    store = _store(db, partner)
    # 매장 ID(094) — S-XXXX-XXXX, 0 · O · 1 · I · L 없는 무작위 8자, 첫 글자는 S 가 아니다.
    assert re.fullmatch(r"S-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}", store.store_code)
    assert store.store_code[2] != "S"
    assert ps.normalize_store_code(store.store_code.lower().replace("-", "")) == store.store_code
    assert [m.user_id for m in store.members] == [partner.id]
    out = ps.serialize(store)
    assert [i["kind"] for i in out["images"]] == ["exterior", "etc"]
    # 한 회원이 매장 여러 곳
    _store(db, partner)
    assert len(ps.list_mine(db, partner)) == 2


def test_summary_agreed_stores(db: Session, partner: User):
    """대시보드 "협약 매장" — 지금 유효한 협약을 한 회원이 연결된 매장 수(회원 하나에 여러 곳, 해지 · 예전 판은 빼고)."""
    ps.ensure_partner_code(db, partner)
    base = cs.admin_summary(db)["members"]["agreedStores"]
    _store(db, partner)
    _store(db, partner)
    assert cs.admin_summary(db)["members"]["agreedStores"] == base  # 협약 전
    partner.partner_agreed_at = datetime.now(timezone.utc)
    partner.partner_agreement_version = PARTNER_AGREEMENT_VERSION
    db.commit()
    assert cs.admin_summary(db)["members"]["agreedStores"] == base + 2
    partner.partner_termination_effective_on = cs.today_kst()  # 해지해 오늘부터 끝남
    db.commit()
    assert cs.admin_summary(db)["members"]["agreedStores"] == base


def test_menu_photos_admin_only(db: Session, partner: User):
    """메뉴 사진은 어드민에서만 — 광고주 · 제휴사 화면과 매체 찾기에는 나가지 않는다(2026-11-12 사용자)."""
    ps.ensure_partner_code(db, partner)
    out = ps.admin_create(
        db,
        {
            "name": f"테스트매장-{uuid.uuid4().hex[:6]}",
            "address": "서울 성동구 성수동1가 1",
            "latitude": 37.54,
            "longitude": 127.05,
            "images": [
                {"url": "/uploads/cafe/menu.jpg", "kind": "menu"},
                {"url": "/uploads/cafe/promo.jpg", "kind": "promo_space"},
                {"url": "/uploads/cafe/dp.jpg", "kind": "dp_space"},
                {"url": "/uploads/cafe/menu2.jpg", "kind": "menu"},
            ],
            "member_codes": [partner.partner_code],
        },
    )
    store = db.get(PartnersStore, uuid.UUID(out["id"]))
    # 어드민 — 메뉴까지 전부, 분류 순(DP 가능 공간 → 프로모션 공간 → 메뉴).
    assert [i["kind"] for i in out["images"]] == ["dp_space", "promo_space", "menu", "menu"]
    assert len(out["imageUrls"]) == 4
    # 광고주 · 제휴사 — 메뉴는 빠진다(imageUrls 도).
    for view in (ps.serialize(store), ps.get_public(db, str(store.id), partner), ps.list_mine(db, partner)[0]):
        assert [i["kind"] for i in view["images"]] == ["dp_space", "promo_space"]
        assert view["imageUrls"] == ["/uploads/cafe/dp.jpg", "/uploads/cafe/promo.jpg"]
    # 매체 찾기 — 대표 사진에도 메뉴가 없다.
    assert ps.cover_urls(store) == ["/uploads/cafe/dp.jpg", "/uploads/cafe/promo.jpg"]
    db.refresh(store)
    media = db.get(Media, store.media_id)
    assert media.thumbnail_url == "/uploads/cafe/dp.jpg"
    assert sorted(img.image_url for img in media.images) == ["/uploads/cafe/dp.jpg", "/uploads/cafe/promo.jpg"]


# 1×1 투명 PNG — 손 서명 대신.
_SIGNATURE = (
    "data:image/png;base64,"
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
)


def _agree(db: Session, partner: User) -> dict:
    return ps.agree(db, partner, PARTNER_AGREEMENT_VERSION, "홍길동", "representative", _SIGNATURE, ip="10.0.0.1")


def _legacy_provisional(db: Session, partner: User) -> None:
    """예전 어드민 "임시 승인"(11-18에 없앰)으로 남은 회원 — 상태만 그대로 만든다."""
    reg = partner.business_registration or BusinessRegistration(user_id=partner.id, status="unregistered")
    reg.status = "provisional"
    reg.provisional_at = datetime.now(timezone.utc)
    partner.business_registration = reg
    db.add(reg)
    db.commit()
    db.refresh(partner)


def test_agreement_no_random_and_started_at(db: Session, partner: User):
    """문서번호는 ADMIX-COLLAB-날짜(KST)-무작위 6자리(098), 겹치면 다시 뽑는다. 작성일시는 진행 상태 첫 저장 시각."""
    signed = datetime(2099, 1, 1, 15, 0, tzinfo=timezone.utc)  # KST 2099-01-02 00:00
    no = ps._next_agreement_no(db, signed)
    assert re.fullmatch(r"ADMIX-COLLAB-20990102-[1-9]\d{5}", no)
    # 이미 쓴 번호가 나오면 다시 뽑는다.
    partner.partner_agreement_no = no
    db.flush()
    seq = iter([int(no.rsplit("-", 1)[1]) - 100_000, 1])
    orig = ps.secrets.randbelow
    ps.secrets.randbelow = lambda n: next(seq)
    try:
        assert ps._next_agreement_no(db, signed) == "ADMIX-COLLAB-20990102-100001"
    finally:
        ps.secrets.randbelow = orig
    partner.partner_agreement_no = None
    db.commit()

    # 진행 상태를 처음 저장하면 작성일시가 생기고, 다시 저장해도 그대로다.
    assert partner.partner_agreement_started_at is None
    ps.save_agreement_progress(db, partner, {"stage": "topics"})
    first = partner.partner_agreement_started_at
    assert first is not None
    ps.save_agreement_progress(db, partner, {"stage": "annex"})
    assert partner.partner_agreement_started_at == first


def test_agreement_without_biz_license(db: Session, partner: User):
    """사업자등록증은 선택(11-18) — 올리지 않아도 협약할 수 있고, 어드민 임시 승인은 없앴다."""
    ps.ensure_partner_code(db, partner)
    with pytest.raises(HTTPException) as e:
        ps.admin_biz_action(db, str(partner.id), "provisional")
    assert e.value.status_code == 400
    sig_dir = Path(get_settings().upload_dir) / "partner-signature" / str(partner.id)
    try:
        # 서명 — 이름 · 구분 · PNG 그림이 있어야 한다(078).
        for name, role, sig in [
            (" ", "representative", _SIGNATURE),
            ("홍길동", "owner", _SIGNATURE),
            ("홍길동", "representative", "data:image/png;base64,bm90IGEgcG5n"),
            ("홍길동", "representative", "data:image/jpeg;base64,AAAA"),
        ]:
            with pytest.raises(HTTPException):
                ps.agree(db, partner, PARTNER_AGREEMENT_VERSION, name, role, sig)
        assert partner.partner_agreed_at is None
        out = _agree(db, partner)
        assert out["version"] == PARTNER_AGREEMENT_VERSION
        assert out["signerName"] == "홍길동" and out["signerRole"] == "representative"
        # 문서번호 — ADMIX-COLLAB-서명 날짜(KST)-무작위 6자리(098). 작성일시는 서명 시각보다 늦지 않다.
        kst_day = partner.partner_agreed_at.astimezone(timezone(timedelta(hours=9))).strftime("%Y%m%d")
        assert re.fullmatch(rf"ADMIX-COLLAB-{kst_day}-\d{{6}}", out["agreementNo"])
        assert out["startedAt"] and partner.partner_agreement_started_at <= partner.partner_agreed_at
        # 요청일시 — 처음 협약이라 가입 시각.
        assert partner.partner_agreement_requested_at == partner.created_at
        # 협약 이력(099) — 서명 한 번에 한 줄.
        records = ps.agreement_records(db, partner)
        assert len(records) == 1 and records[0]["agreementNo"] == out["agreementNo"]
        # 서명 IP 는 어드민에서만 — 제휴사 이력엔 없다.
        assert records[0]["signerName"] == "홍길동" and "signedIp" not in records[0]
        assert out["signatureUrl"].startswith(f"/uploads/partner-signature/{partner.id}/")
        assert (sig_dir / out["signatureUrl"].rsplit("/", 1)[1]).is_file()
        assert partner.partner_signed_ip == "10.0.0.1"
        # 다시 눌러도 처음 기록 그대로
        again = ps.agree(db, partner, "1.4", "김철수", "delegate", _SIGNATURE)
        assert again == out
        member = ps._member_summary(partner, [])
        assert member["signatureUrl"] == out["signatureUrl"] and member["signedIp"] == "10.0.0.1"
    finally:
        shutil.rmtree(sig_dir, ignore_errors=True)


def test_store_request(db: Session, partner: User):
    ps.ensure_partner_code(db, partner)
    store = _store(db, partner)
    sid = str(store.id)
    hours = {"slots": [{"days": "weekday", "open": "9:00", "close": "21:00"}], "closed": ["sun"]}
    r = ps.create_request(db, partner, sid, "hours", hours, "  간판도 바꿨어요 ")
    assert r["status"] == "pending" and r["field"] == "hours" and r["memo"] == "간판도 바꿨어요"
    assert r["after"] == "평일 09:00 ~ 21:00 (일요일 휴무)" and r["before"] is None
    # 같은 항목을 다시 보내면 확인 중인 요청을 바꾼다(쌓이지 않게).
    hours["slots"][0]["close"] = "22:00"
    again = ps.create_request(db, partner, sid, "hours", hours)
    assert again["id"] == r["id"] and again["after"] == "평일 09:00 ~ 22:00 (일요일 휴무)"
    with pytest.raises(HTTPException):  # 지금과 같은 값
        ps.create_request(db, partner, sid, "name", store.name)
    with pytest.raises(HTTPException):  # 매장명은 비울 수 없다
        ps.create_request(db, partner, sid, "name", "  ")
    with pytest.raises(HTTPException):  # 모르는 항목
        ps.create_request(db, partner, sid, "collab_fee", 1)

    # 처리 완료 = 매장에 반영
    done = ps.admin_update_request(db, r["id"], {"status": "done"})
    assert done["status"] == "done" and done["handledAt"]
    db.refresh(store)
    assert store.business_hours == "평일 09:00 ~ 22:00 (일요일 휴무)"
    with pytest.raises(HTTPException):  # 반영한 요청은 되돌리지 않는다
        ps.admin_update_request(db, r["id"], {"status": "pending"})

    with pytest.raises(HTTPException):  # 없앤 항목(매장 어필, 11-17)은 새로 보낼 수 없다
        ps.create_request(db, partner, sid, "tags", ["뷰맛집"])

    # 처리 불가는 사유가 있어야 하고, 제휴사 기록에 사유가 보인다.
    t = ps.create_request(db, partner, sid, "owner_name", "  김사장 ")
    assert t["after"] == "김사장"
    with pytest.raises(HTTPException):
        ps.admin_update_request(db, t["id"], {"status": "rejected"})
    ps.admin_update_request(db, t["id"], {"status": "rejected", "admin_reply": "사진으로 확인이 안 돼요"})
    mine = {x["id"]: x for x in ps.list_my_requests(db, partner, sid)}
    assert mine[t["id"]]["status"] == "rejected" and mine[t["id"]]["adminReply"] == "사진으로 확인이 안 돼요"
    db.refresh(store)
    assert store.owner_name is None  # 처리 불가는 반영하지 않는다

    other = _store(db)  # 남의 매장
    with pytest.raises(HTTPException):
        ps.create_request(db, partner, str(other.id), "phone", "010-1111-2222")


def test_card_photo_kinds(db: Session, partner: User):
    """매체 찾기 · 광고주 매장 카드 — 사진마다 분류가 붙고, 어드민 전용 분류(메뉴)는 빠진다."""
    from src.models.partners_store import PARTNERS_MEDIA_CATEGORY
    from src.services import media_service as ms

    store = _store(db)
    assert store.media_id
    items = ms.attach_partners(db, [{"id": store.media_id, "categoryLarge": PARTNERS_MEDIA_CATEGORY}])
    # 모르는 분류("x")는 기타로 본다.
    assert items[0]["partners"]["photoKinds"] == {"/uploads/cafe/a.jpg": "exterior", "/uploads/cafe/b.jpg": "etc"}
    assert ps.photo_kind_map(["a", "b", "c"], {"a": "menu", "b": "seat"}) == {"b": "interior", "c": "etc"}


def test_store_inquiry(db: Session, partner: User):
    """추가 요청 · 문의 — 글로 보내고, 보낼 때마다 따로 쌓이며, 처리 완료해도 매장은 그대로다."""
    ps.ensure_partner_code(db, partner)
    store = _store(db, partner)
    sid = str(store.id)
    q = ps.create_request(db, partner, sid, "inquiry", "  사진을 새로 찍어 주세요.\n다음 주 화요일 괜찮아요. ")
    assert q["field"] == "inquiry" and q["fieldLabel"] == "추가 요청 · 문의" and q["status"] == "pending"
    assert q["after"] == "사진을 새로 찍어 주세요.\n다음 주 화요일 괜찮아요." and q["memo"] is None and q["before"] is None
    q2 = ps.create_request(db, partner, sid, "inquiry", "정산은 언제 되나요?")
    assert q2["id"] != q["id"]  # 확인 중이어도 새로 쌓인다
    with pytest.raises(HTTPException):  # 빈 글
        ps.create_request(db, partner, sid, "inquiry", "   ")
    with pytest.raises(HTTPException):  # 너무 긴 글
        ps.create_request(db, partner, sid, "inquiry", "가" * (ps.INQUIRY_MAX_LEN + 1))

    name = store.name
    done = ps.admin_update_request(db, q2["id"], {"status": "done", "admin_reply": "매달 10일에 정산돼요."})
    assert done["status"] == "done" and done["adminReply"] == "매달 10일에 정산돼요."
    db.refresh(store)
    assert store.name == name
    mine = {x["id"]: x for x in ps.list_my_requests(db, partner, sid)}
    assert mine[q2["id"]]["adminReply"] == "매달 10일에 정산돼요." and mine[q["id"]]["status"] == "pending"


def test_store_add_request(db: Session, partner: User):
    """매장 추가 요청(11-16) — 매장명으로 보내고, 같은 이름 · 이미 연결된 매장은 막는다. 처리 완료해도 매장은 그대로,
    어드민이 새 매장을 등록해 같은 회원에게 연결하면 내 매장이 두 곳이 된다."""
    ps.ensure_partner_code(db, partner)
    store = _store(db, partner)
    sid = str(store.id)
    r = ps.create_request(db, partner, sid, "add_store", "  성수 2호점  ")
    assert r["field"] == "add_store" and r["fieldLabel"] == "매장 추가" and r["status"] == "pending"
    assert r["after"] == "성수 2호점" and r["before"] is None and r["memo"] is None
    with pytest.raises(HTTPException):  # 같은 이름을 확인 중에 또
        ps.create_request(db, partner, sid, "add_store", "성수 2호점")
    with pytest.raises(HTTPException):  # 빈 이름
        ps.create_request(db, partner, sid, "add_store", "   ")
    with pytest.raises(HTTPException):  # 이미 연결된 매장
        ps.create_request(db, partner, sid, "add_store", store.name)

    second = _store(db, partner)  # 어드민이 등록하면서 이 회원에게 연결
    done = ps.admin_update_request(db, r["id"], {"status": "done"})
    assert done["status"] == "done"
    mine = {s["id"] for s in ps.list_mine(db, partner)}
    assert {sid, str(second.id)} <= mine
    hist = {x["id"]: x for x in ps.list_my_requests(db, partner, sid)}
    assert hist[r["id"]]["status"] == "done" and hist[r["id"]]["fieldLabel"] == "매장 추가"


def test_store_link_request(db: Session, partner: User):
    """매장 하나에 회원 여럿(094, 11-17) — 매장 ID로 매장을 미리 보고 연결을 요청, 어드민이 승인하면 같은 매장의 연결 회원.
    매장 ID는 소문자 · 하이픈 없이 쳐도 같은 매장. 협약 전 · 이미 연결 · 겹친 요청은 막는다. 권한은 모두 같다."""
    ps.ensure_partner_code(db, partner)
    store = _store(db, partner)
    code = store.store_code
    manager = User(
        login_id=f"collab-test-{uuid.uuid4().hex[:12]}@test.local",
        email="x@test.local",
        password="x",
        name="콜라보매니저",
        member_category="partner",
    )
    db.add(manager)
    db.commit()
    try:
        ps.ensure_partner_code(db, manager)
        with pytest.raises(HTTPException):  # 기본협약 전
            ps.lookup_link_store(db, manager, code)
        manager.partner_agreed_at = datetime.now(timezone.utc)
        manager.partner_agreement_version = PARTNER_AGREEMENT_VERSION
        db.commit()

        raw = code.lower().replace("-", "")
        seen = ps.lookup_link_store(db, manager, raw)
        assert seen["storeCode"] == code and seen["name"] == store.name
        assert not seen["linked"] and not seen["pending"]
        with pytest.raises(HTTPException) as e:  # 없는 매장 ID
            ps.lookup_link_store(db, manager, "S-ZZZZ-ZZZY" if code != "S-ZZZZ-ZZZY" else "S-ZZZZ-ZZZX")
        assert e.value.status_code == 404

        r = ps.create_link_request(db, manager, raw)
        assert r["status"] == "pending" and r["storeName"] == store.name and r["storeCode"] == code
        assert ps.lookup_link_store(db, manager, code)["pending"]
        with pytest.raises(HTTPException):  # 확인 중인 요청이 있으면 또 못 보낸다
            ps.create_link_request(db, manager, code)
        with pytest.raises(HTTPException):  # 이미 연결된 회원
            ps.create_link_request(db, partner, code)
        # 연결 요청은 매장 수정 기록에 안 보이고, 어드민 요청함 "매장 연결" 묶음에 있다.
        assert all(x["id"] != r["id"] for x in ps.list_my_requests(db, partner, str(store.id)))
        total, items = ps.admin_list_requests(db, kind="link", user_id=str(manager.id))
        assert total == 1 and items[0]["id"] == r["id"]
        assert ps.admin_list_requests(db, kind="field", user_id=str(manager.id))[0] == 0

        ps.admin_update_request(db, r["id"], {"status": "done"})  # 연결 승인
        db.refresh(store)
        assert [m.user_id for m in store.members] == [partner.id, manager.id]
        mine = ps.list_mine(db, manager)
        assert [s["id"] for s in mine] == [str(store.id)]
        assert [(m["name"], m["isMe"]) for m in mine[0]["linkedMembers"]] == [
            ("콜라보테스트", False),
            ("콜라보매니저", True),
        ]
        assert ps.get_public(db, str(store.id), manager)["isMine"]
        assert ps.list_link_requests(db, manager)[0]["status"] == "done"
        assert ps.lookup_link_store(db, manager, code)["linked"]
    finally:
        db.rollback()
        db.query(PartnersStoreRequest).filter(PartnersStoreRequest.user_id == manager.id).delete(
            synchronize_session=False
        )
        db.delete(db.get(User, manager.id))
        db.commit()


def test_apply_request_confirm_and_block(db: Session, partner: User):
    ps.ensure_partner_code(db, partner)
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)
    _agree(db, partner)
    store = _store(db, partner)
    sid = str(store.id)
    a = _collab(db, target=1)
    b = _collab(db, offset=5)  # 기간이 a와 겹친다

    view = cs.apply(db, partner, a["id"], sid)
    assert view["standing"] == "candidate" and view["slotNo"] == 1 and view["appliedStores"] == 1
    with pytest.raises(HTTPException):
        cs.apply(db, partner, a["id"], sid)  # 두 번 신청 막기

    detail = cs.admin_get(db, a["id"])
    pid = detail["participants"][0]["id"]
    cs.admin_update_participant(db, pid, {"status": "requested"})
    items = {i["id"]: i for i in cs.list_for_store(db, partner, sid)["items"]}
    assert items[a["id"]]["standing"] == "requested"
    # 확정 요청을 받은 콜라보와 기간이 겹치면 신청 불가
    assert items[b["id"]]["standing"] == "blocked"
    with pytest.raises(HTTPException):
        cs.apply(db, partner, b["id"], sid)

    # 공지는 확정한 매장에만(11-27) — 확정 요청 단계에선 안 보인다.
    cs.admin_add_notice(db, a["id"], {"title": "설치 안내", "body": "내일 설치해요"})
    items = {i["id"]: i for i in cs.list_for_store(db, partner, sid)["items"]}
    assert items[a["id"]]["notices"] == []

    view = cs.confirm(db, partner, a["id"], sid, "홍길동", 7)
    assert view["standing"] == "confirmed" and view["confirmNo"].startswith("CF-")

    # 확정하면 보이고, 읽음 기록
    items = {i["id"]: i for i in cs.list_for_store(db, partner, sid)["items"]}
    notice = items[a["id"]]["notices"][0]
    cs.read_notice(db, partner, a["id"], sid, notice["id"])
    items = {i["id"]: i for i in cs.list_for_store(db, partner, sid)["items"]}
    assert notice["id"] in items[a["id"]]["readNoticeIds"]

    # 콜라보를 취소하면 매장 입장도 취소
    cc.admin_cancel(db, a["id"])
    items = {i["id"]: i for i in cs.list_for_store(db, partner, sid)["items"]}
    assert items[a["id"]]["standing"] == "cancelled"
    assert items[b["id"]]["standing"] == "none"


def test_provisional_cannot_apply_or_confirm(db: Session, partner: User):
    """임시 승인으로 들어온 회원은 목록만 — 어드민이 인증 완료할 때까지 신청 · 확정을 막는다(2026-11-16 사용자)."""
    ps.ensure_partner_code(db, partner)
    _legacy_provisional(db, partner)
    _agree(db, partner)
    store = _store(db, partner)
    sid = str(store.id)
    c = _collab(db)
    assert any(i["id"] == c["id"] for i in cs.list_for_store(db, partner, sid)["items"])
    with pytest.raises(HTTPException) as e:
        cs.apply(db, partner, c["id"], sid)
    assert e.value.status_code == 403 and "임시 승인" in e.value.detail

    # 등록증을 올려 검토 대기가 돼도 그대로 막힌다.
    member_service.save_license_file(db, partner.id, f"/uploads/business/{partner.id}/x.pdf", "x.pdf")
    db.refresh(partner)
    assert partner.business_registration.status == "reviewing"
    with pytest.raises(HTTPException) as e:
        cs.apply(db, partner, c["id"], sid)
    assert e.value.status_code == 403 and "인증을 마치면" in e.value.detail
    # 반려돼도 막힌다.
    ps.admin_biz_action(db, str(partner.id), "reject", "글자가 안 보여요")
    db.refresh(partner)
    with pytest.raises(HTTPException) as e:
        cs.apply(db, partner, c["id"], sid)
    assert "반려" in e.value.detail

    # 어드민이 인증 완료하면 된다.
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)
    assert cs.apply(db, partner, c["id"], sid)["standing"] == "candidate"

    # 확정 요청을 받은 뒤 인증이 반려되면 확정도 막힌다(임시 승인 시각이 남아 있다).
    pid = cs.admin_get(db, c["id"])["participants"][0]["id"]
    cs.admin_update_participant(db, pid, {"status": "requested"})
    ps.admin_biz_action(db, str(partner.id), "reject")
    db.refresh(partner)
    with pytest.raises(HTTPException) as e:
        cs.confirm(db, partner, c["id"], sid, "홍길동", 7)
    assert e.value.status_code == 403


def test_reviewing_from_signup_waits_for_verify(db: Session, partner: User):
    """처음부터 등록증을 올린 회원(검토 대기)도 인증 전엔 신청할 수 없다(11-18 사용자: "검토 중인 제휴사도 승인 전까지 막아줘")."""
    ps.ensure_partner_code(db, partner)
    member_service.save_license_file(db, partner.id, f"/uploads/business/{partner.id}/x.pdf", "x.pdf")
    db.refresh(partner)
    _agree(db, partner)
    store = _store(db, partner)
    c = _collab(db)
    with pytest.raises(HTTPException) as e:
        cs.apply(db, partner, c["id"], str(store.id))
    assert e.value.status_code == 403
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)
    assert cs.apply(db, partner, c["id"], str(store.id))["standing"] == "candidate"


def test_over_target_still_applies_and_withdraw(db: Session, partner: User):
    """목표 매장 수를 넘어도 예비가 아니라 신청함 — 신청 순서만 매긴다(11-26 선착순 · 예비 없앰)."""
    ps.ensure_partner_code(db, partner)
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)
    _agree(db, partner)
    s1, s2 = _store(db, partner), _store(db, partner)
    c = _collab(db, target=1)
    cs.apply(db, partner, c["id"], str(s1.id))
    view = cs.apply(db, partner, c["id"], str(s2.id))
    assert view["standing"] == "candidate" and view["slotNo"] == 2
    cs.withdraw(db, partner, c["id"], str(s1.id))
    view = next(i for i in cs.list_for_store(db, partner, str(s2.id))["items"] if i["id"] == c["id"])
    assert view["standing"] == "candidate" and view["slotNo"] == 1


def test_admin_calendar(db: Session, partner: User):
    """대시보드 콜라보 일정 달력 — 기간과 겹치는 콜라보만, 취소는 빼고, 확정 마감은 한국 날짜(비면 기본값)."""
    c = _collab(db)
    collab = db.get(Collab, uuid.UUID(c["id"]))
    start, end = collab.recruit_start, collab.removal_date
    found = [x for x in cs.admin_calendar(db, start, start) if x["id"] == c["id"]]
    assert len(found) == 1
    item = found[0]
    assert item["recruitStart"] == start.isoformat() and item["removalDate"] == end.isoformat()
    assert item["confirmDue"] == cs._default_confirm_due(collab).date().isoformat()
    # 철수 다음 날부터는 겹치지 않는다.
    after = end + timedelta(days=1)
    assert all(x["id"] != c["id"] for x in cs.admin_calendar(db, after, after + timedelta(days=30)))
    # 취소한 콜라보는 뺀다.
    collab.status = "cancelled"
    db.commit()
    assert all(x["id"] != c["id"] for x in cs.admin_calendar(db, start, end))
    with pytest.raises(HTTPException):
        cs.admin_calendar(db, end, start)


def test_admin_progress_and_item_prep(db: Session, partner: User):
    """콜라보 진행 — 진행 항목 준비 주체(prep)는 어드민에만, 끝나지 않은 콜라보만 다음 일정과 함께."""
    ps.ensure_partner_code(db, partner)
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)
    _agree(db, partner)
    store = _store(db, partner)
    c = _collab(db)
    cs.admin_update(
        db,
        c["id"],
        {"items": [{"label": "샘플링", "note": "", "prep": "admix"}, {"label": "포스터", "prep": "nope"}]},
    )
    detail = cs.admin_get(db, c["id"])
    assert detail["items"] == [{"label": "샘플링", "note": "", "prep": "admix"}, {"label": "포스터", "note": ""}]

    cs.apply(db, partner, c["id"], str(store.id))
    view = next(i for i in cs.list_for_store(db, partner, str(store.id))["items"] if i["id"] == c["id"])
    assert all("prep" not in it for it in view["items"])  # 매장 화면엔 빼고

    row = next(x for x in cs.admin_progress(db) if x["id"] == c["id"])
    collab = db.get(Collab, uuid.UUID(c["id"]))
    # 모집 중 — 다음 일정은 모집 마감
    assert row["phase"] == "recruiting"
    assert row["progress"]["nextDate"] == collab.recruit_end.isoformat()
    assert row["progress"]["nextLabel"] == "모집 마감"
    assert row["counts"]["applied"] == 1
    assert row["progress"]["installed"] == 0 and row["progress"]["restock"] == 0

    assert all(x["id"] != c["id"] for x in cs.admin_list(db, phase="ended", keyword="테스트 콜라보", page_size=100)[1])

    # 끝난 · 취소한 콜라보는 빠지고 콜라보 결과(ended = 완료 · 취소)로 간다.
    cc.admin_cancel(db, c["id"])
    assert all(x["id"] != c["id"] for x in cs.admin_progress(db))
    assert any(x["id"] == c["id"] for x in cs.admin_list(db, phase="ended", keyword="테스트 콜라보", page_size=100)[1])


def test_report_files(db: Session, partner: User):
    """결과 보고서 파일(086) — 올리기 · 목록 수 · 받기 · 지우기, 허용 안 된 형식 · 빈 파일은 막는다."""
    import io

    from starlette.datastructures import UploadFile as StarletteUpload

    c = _collab(db)
    detail = cs.admin_upload_report(db, c["id"], StarletteUpload(io.BytesIO(b"%PDF-1.4 test"), filename="결과 보고서.pdf"), "관리자")
    assert [f["name"] for f in detail["reportFiles"]] == ["결과 보고서.pdf"]
    f = detail["reportFiles"][0]
    assert f["size"] == 13 and f["uploadedBy"] == "관리자"
    path, name = cs.admin_report_file(db, f["id"])
    assert name == "결과 보고서.pdf" and path.read_bytes() == b"%PDF-1.4 test"

    row = next(x for x in cs.admin_list(db, keyword="테스트 콜라보", page_size=100)[1] if x["id"] == c["id"])
    assert row["reportFileCount"] == 1

    with pytest.raises(HTTPException):
        cs.admin_upload_report(db, c["id"], StarletteUpload(io.BytesIO(b"x"), filename="a.exe"), None)
    with pytest.raises(HTTPException):
        cs.admin_upload_report(db, c["id"], StarletteUpload(io.BytesIO(b""), filename="a.pdf"), None)

    detail = cs.admin_delete_report(db, f["id"])
    assert detail["reportFiles"] == [] and not path.exists()


def test_store_responses(db: Session, partner: User):
    """참여 / 미참여 응답(11-12) — 미참여로 답했다가 참여로, 참여 취소는 미참여로. 모집이 끝나도 답이 없으면 무응답."""
    from datetime import datetime, timezone

    ps.ensure_partner_code(db, partner)
    ps.admin_biz_action(db, str(partner.id), "verify")
    db.refresh(partner)
    _agree(db, partner)
    store = _store(db, partner)
    sid = str(store.id)
    # 한 달 전부터 답할 수 있던 매장으로.
    month_ago = datetime.now(timezone.utc) - timedelta(days=30)
    partner.partner_agreed_at = month_ago
    store.created_at = month_ago
    db.commit()

    a = _collab(db)  # 모집 중
    b = _collab(db, offset=40)  # 모집 중(기간 안 겹침)
    today = cs.today_kst()
    ended = cs.admin_create(
        db,
        {
            "brand_name": "테스트브랜드",
            "title": "테스트 콜라보 지난 모집",
            "recruit_start": (today - timedelta(days=10)).isoformat(),
            "recruit_end": (today - timedelta(days=5)).isoformat(),
            "start_date": (today + timedelta(days=60)).isoformat(),
            "end_date": (today + timedelta(days=70)).isoformat(),
            "status": "published",
        },
    )

    def standing(cid):
        return next(i for i in cs.list_for_store(db, partner, sid)["items"] if i["id"] == cid)["standing"]

    assert cs.pass_collab(db, partner, a["id"], sid)["standing"] == "passed"
    counts = cs.admin_store_collabs(db, sid)["counts"]
    assert counts == {"joined": 0, "passed": 1, "silent": 1, "waiting": 1}

    # 미참여 → 참여(선착순 순서는 다시 누른 때)
    view = cs.apply(db, partner, a["id"], sid)
    assert view["standing"] == "candidate" and view["slotNo"] == 1
    # 참여 취소 → 미참여로 남는다
    cs.withdraw(db, partner, a["id"], sid)
    assert standing(a["id"]) == "passed"
    cs.apply(db, partner, a["id"], sid)
    cs.pass_collab(db, partner, b["id"], sid)

    out = cs.admin_store_collabs(db, sid)
    assert out["counts"] == {"joined": 1, "passed": 1, "silent": 1, "waiting": 0}
    by = {i["collabId"]: i for i in out["items"]}
    assert by[a["id"]]["response"] == "joined" and by[a["id"]]["status"] == "applied"
    assert by[b["id"]]["response"] == "passed" and by[b["id"]]["answeredAt"]
    assert by[ended["id"]]["response"] == "silent"

    # 목록 줄 · 진행 화면에도 같은 수
    items = [{"id": sid}]
    cs.attach_store_responses(db, items)
    assert items[0]["collabResponses"]["joined"] == 1
    # 응답 = 참여 · 미참여로 답한 것 전부, 참여 = 확정된 것만 — 아직 신청만 했으니 참여 0
    assert items[0]["collabResponses"]["answered"] == 2 and items[0]["collabResponses"]["participated"] == 0
    row = next(x for x in cs.admin_progress(db) if x["id"] == a["id"])
    assert row["progress"]["responses"]["joined"] >= 1

    # 확정 요청을 받은 뒤에는 미참여로 못 바꾼다 · 모집이 끝난 콜라보엔 답할 수 없다
    pid = next(p["id"] for p in cs.admin_get(db, a["id"])["participants"] if p["storeId"] == sid)
    cs.admin_update_participant(db, pid, {"status": "requested"})
    with pytest.raises(HTTPException):
        cs.pass_collab(db, partner, a["id"], sid)
    with pytest.raises(HTTPException):
        cs.pass_collab(db, partner, ended["id"], sid)


def test_not_agreed_cannot_apply(db: Session, partner: User):
    ps.ensure_partner_code(db, partner)
    store = _store(db, partner)
    c = _collab(db)
    assert any(i["id"] == c["id"] for i in cs.list_recruiting(db, partner)["items"])
    with pytest.raises(HTTPException):
        cs.apply(db, partner, c["id"], str(store.id))


def test_store_types(db: Session, partner: User):
    """매장 항목(070) — 유형 만들기 · 값 정리 · 이름 겹침 · 매장에 유형 붙이기 · 유형 지우면 미지정."""
    name = f"테스트유형-{uuid.uuid4().hex[:6]}"
    # 매장 유형은 이름만(11-17 — 유형별 칩 · 조건은 매장 어필과 함께 없앴다).
    t = ps.create_store_type(db, {"name": f"  {name} "})
    try:
        assert t["name"] == name
        with pytest.raises(HTTPException):
            ps.create_store_type(db, {"name": name})
        with pytest.raises(HTTPException):
            ps.update_store_type(db, t["id"], {"name": "가" * (ps.STORE_TYPE_NAME_MAX + 1)})
        db.rollback()

        store = ps.admin_create(
            db, {"name": f"테스트매장-{uuid.uuid4().hex[:6]}", "address": "서울 성동구 성수동1가 1",
                 "latitude": 37.54, "longitude": 127.05, "store_type_id": t["id"]}
        )
        assert store["storeTypeId"] == t["id"] and store["storeType"] == name
        with pytest.raises(HTTPException):
            ps.admin_update(db, store["id"], {"store_type_id": 999_999})
        db.rollback()

        listed = {x["id"]: x for x in ps.list_store_types(db)}
        assert listed[t["id"]]["storeCount"] == 1

        ps.delete_store_type(db, t["id"])
        assert ps.admin_get(db, store["id"])["storeTypeId"] is None
    finally:
        db.rollback()
        left = db.get(ps.PartnersStoreType, t["id"])
        if left is not None:
            db.delete(left)
            db.commit()
