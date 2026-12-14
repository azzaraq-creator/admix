"""회원 탈퇴 30일 유예(128) — 신청 · 로그인 복구 · 가입 때 알려 주기 · 30일 뒤 삭제 · 마케팅 제외 · 관리자 목록.
실제 postgres — 임시 회원만 만들고 끝나면 지운다(탈퇴 기록 줄 포함)."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.config import get_settings
from src.database import SessionLocal
from src.models.inquiry import Inquiry
from src.models.user import MemberWithdrawal, RefreshToken, User
from src.models.user_login_log import UserLoginLog
from src.routers import auth as auth_router
from src.services import auth_service, collab_open_kakao, collab_open_mail, marketing_unsubscribe
from src.services import member_service
from src.services import data_retention
from src.services import member_withdrawal_service as mw
from src.utils.deps import _user_from_token
from src.utils.security import create_access_token, hash_password

PW = "pw-1234!"


@pytest.fixture
def db():
    s = SessionLocal()
    made: list[uuid.UUID] = []
    s.info["made"] = made
    try:
        yield s
    finally:
        s.rollback()
        for uid in made:
            u = s.get(User, uid)
            if u is not None:
                s.delete(u)
            s.query(MemberWithdrawal).filter(MemberWithdrawal.user_id == uid).delete()
            s.query(UserLoginLog).filter(UserLoginLog.user_id == uid).delete()
            s.query(Inquiry).filter((Inquiry.member_id == uid) | (Inquiry.former_member_id == uid)).delete(
                synchronize_session=False
            )
        s.commit()
        s.close()


def _user(db: Session, category: str = "partner", **kw) -> User:
    tag = uuid.uuid4().hex[:10]
    u = User(
        login_id=f"wd-{tag}@test.local",
        email=f"wd-{tag}@test.local",
        password=hash_password(PW),
        name="박미람",
        phone=f"010-{uuid.uuid4().int % 10000:04d}-{uuid.uuid4().int % 10000:04d}",
        member_category=category,
        company_name="탈퇴상회",
        marketing_consent=True,
        marketing_sms=True,
        marketing_email=True,
        **kw,
    )
    db.add(u)
    db.commit()
    db.info["made"].append(u.id)
    return u


def _age(db: Session, u: User, days: int) -> None:
    """신청 시각을 days 일 전으로 — 유예가 끝난 계정 만들기."""
    u.withdraw_requested_at = datetime.now(timezone.utc) - timedelta(days=days)
    db.commit()


def test_request_keeps_account_and_blocks_tokens(db: Session):
    u = _user(db)
    db.add(RefreshToken(user_id=u.id, token=uuid.uuid4().hex, expires_at=datetime.now(timezone.utc) + timedelta(days=1)))
    db.commit()
    due = auth_service.withdraw(db, u)
    db.expire_all()
    u = db.get(User, u.id)
    assert u is not None and u.status == "withdrawing" and u.withdraw_requested_at is not None
    assert (due - u.withdraw_requested_at).days == mw.GRACE_DAYS
    assert all(t.revoked for t in db.query(RefreshToken).filter(RefreshToken.user_id == u.id))
    row = db.query(MemberWithdrawal).filter(MemberWithdrawal.user_id == u.id).one()
    assert row.requested_at and row.completed_at is None and row.restored_at is None
    assert row.name_masked == "박*람" and row.login_id_masked.startswith("wd") and "*" in row.login_id_masked
    # 남아 있는 접근 토큰 · 계정 전환으로는 못 들어온다.
    with pytest.raises(HTTPException) as e:
        _user_from_token(create_access_token({"sub": str(u.id)}, get_settings().jwt_access_secret, 900), db)
    assert e.value.status_code == 403
    with pytest.raises(HTTPException) as e:
        auth_service.ensure_can_sign_in(db, u)
    assert e.value.status_code == 403
    # 두 번 신청해도 그대로.
    assert auth_service.withdraw(db, u) == due
    assert db.query(MemberWithdrawal).filter(MemberWithdrawal.user_id == u.id).count() == 1


def test_login_within_grace_restores(db: Session):
    u = _user(db)
    auth_service.withdraw(db, u)
    # 비밀번호가 틀리면 되살리지 않는다.
    with pytest.raises(HTTPException) as e:
        auth_service.authenticate(db, u.login_id, "wrong")
    assert e.value.status_code == 401
    assert db.get(User, u.id).status == "withdrawing"

    user, restored = auth_service.authenticate(db, u.login_id, PW)
    assert restored is True and user.status == "active" and user.withdraw_requested_at is None
    assert user.marketing_consent and user.marketing_email  # 동의 값은 그대로
    row = db.query(MemberWithdrawal).filter(MemberWithdrawal.user_id == u.id).one()
    assert row.restored_at is not None and row.completed_at is None
    # 다음 로그인은 보통 로그인.
    assert auth_service.authenticate(db, u.login_id, PW)[1] is False


def test_login_after_grace_deletes(db: Session):
    u = _user(db)
    uid = u.id
    auth_service.withdraw(db, u)
    _age(db, u, mw.GRACE_DAYS + 1)
    with pytest.raises(HTTPException) as e:
        auth_service.authenticate(db, u.login_id, PW)
    assert e.value.status_code == 401
    db.expire_all()
    assert db.get(User, uid) is None
    row = db.query(MemberWithdrawal).filter(MemberWithdrawal.user_id == uid).one()
    assert row.completed_at is not None and row.member_category == "partner"
    assert row.phone_masked and "****" in row.phone_masked


def test_finalize_due_only_past_grace(db: Session):
    old, fresh = _user(db), _user(db)
    auth_service.withdraw(db, old)
    auth_service.withdraw(db, fresh)
    _age(db, old, mw.GRACE_DAYS + 1)
    _age(db, fresh, mw.GRACE_DAYS - 1)
    old_id, fresh_id = old.id, fresh.id
    assert mw.finalize_due(db) >= 1
    db.expire_all()
    assert db.get(User, old_id) is None
    assert db.get(User, fresh_id).status == "withdrawing"


def test_records_kept_ten_years(db: Session):
    old, recent, back = _user(db), _user(db), _user(db)
    for u in (old, recent, back):
        auth_service.withdraw(db, u)
    ids = {"old": old.id, "recent": recent.id, "back": back.id}
    mw.finalize(db, old)
    mw.finalize(db, recent)
    mw.restore(db, back)
    long_ago = mw.years_before(datetime.now(timezone.utc), mw.RECORD_KEEP_YEARS) - timedelta(days=1)
    rows = {k: db.query(MemberWithdrawal).filter(MemberWithdrawal.user_id == v).one() for k, v in ids.items()}
    rows["old"].completed_at = long_ago
    rows["back"].restored_at = long_ago
    db.commit()
    assert mw.purge_old_records(db) >= 2
    left = {k for k, v in ids.items() if db.query(MemberWithdrawal).filter(MemberWithdrawal.user_id == v).count()}
    assert left == {"recent"}


def test_signup_tells_about_pending_account(db: Session, monkeypatch):
    u = _user(db)
    auth_service.withdraw(db, u)
    out = auth_router.register_email_available(u.login_id, db)
    assert out["available"] is False
    # 대소문자가 달라도 유예 중 계정은 알려 준다.
    assert auth_router.register_email_available(u.login_id.upper(), db)["withdrawing"] == out["withdrawing"]
    hint = out["withdrawing"]
    assert hint["method"] == "email" and "*" in hint["loginId"] and hint["dueDate"]
    phone = auth_router.register_phone_available(u.phone, db, None)
    assert phone["available"] is False and phone["withdrawing"]["loginId"] == hint["loginId"]
    # 모르는 이메일이면 안내 없음.
    assert auth_router.register_email_available("nobody-wd@test.local", db)["withdrawing"] is None
    # 마지막 검사 — 가입 요청도 409(복구 안내 글). 이메일 · 번호 둘 다.
    monkeypatch.setattr(auth_service, "is_email_verified", lambda *_: True)
    with pytest.raises(HTTPException) as e:
        auth_service.register(db, u.login_id, PW, "새회원")
    assert e.value.status_code == 409 and e.value.detail == auth_service.WITHDRAWING_EMAIL
    with pytest.raises(HTTPException) as e:
        auth_service.register(db, f"new-{uuid.uuid4().hex[:8]}@test.local", PW, "새회원", phone=u.phone)
    assert e.value.status_code == 409 and e.value.detail == auth_service.WITHDRAWING_PHONE


def test_marketing_skips_pending(db: Session):
    u = _user(db)
    only = [str(u.id)]
    digits = "".join(c for c in u.phone if c.isdigit())
    assert collab_open_mail.recipients(db, only) == [u.email]
    assert collab_open_kakao.recipients(db, only) == [digits]
    assert marketing_unsubscribe.subscribed(db, u.email.lower())
    auth_service.withdraw(db, u)
    assert collab_open_mail.recipients(db, only) == []
    assert collab_open_kakao.recipients(db, only) == []
    assert not marketing_unsubscribe.subscribed(db, u.email.lower())


def test_admin_list_and_status_edit(db: Session):
    p, a = _user(db, "partner"), _user(db, "advertiser")
    auth_service.withdraw(db, p)
    auth_service.withdraw(db, a)
    pending = mw.admin_list(db, state="pending", keyword="탈퇴상회", page_size=100)["items"]
    assert {r["userId"] for r in pending} >= {str(p.id), str(a.id)}
    only_partner = mw.admin_list(db, state="pending", category="partner", keyword="탈퇴상회", page_size=100)["items"]
    assert str(a.id) not in {r["userId"] for r in only_partner}
    assert member_service.get_member(db, p.id)["status"] == "withdrawing"

    # 관리자는 탈퇴 신청으로 바꾸지 못하고, 유예 중 회원을 정상으로 바꾸면 되살린 것으로 남는다.
    from src.schemas.member import MemberUpdate

    fresh = _user(db)
    with pytest.raises(HTTPException):
        member_service.update_member(db, fresh.id, MemberUpdate(status="withdrawing"))
    member_service.update_member(db, a.id, MemberUpdate(status="active"))
    db.expire_all()
    assert db.get(User, a.id).withdraw_requested_at is None
    assert db.query(MemberWithdrawal).filter(MemberWithdrawal.user_id == a.id).one().restored_at is not None

    # 30일이 지나 지우면 완료 목록에 가린 정보로.
    _age(db, db.get(User, p.id), mw.GRACE_DAYS + 1)
    pid = p.id
    mw.finalize_due(db)
    done = mw.admin_list(db, state="done", category="partner", keyword="탈퇴상회", page_size=100)["items"]
    row = next(r for r in done if r["id"] == str(db.query(MemberWithdrawal).filter(MemberWithdrawal.user_id == pid).one().id))
    assert row["name"] == "박*람" and row["phone"].startswith("010-****-") and row["completedAt"]
    assert row["companyName"] == "탈퇴상회"


def test_reason_is_kept(db: Session):
    u = _user(db)
    auth_service.withdraw(db, u, reason="  가게를 정리하게 됐어요.  ")
    assert db.query(MemberWithdrawal).filter(MemberWithdrawal.user_id == u.id).one().reason == "가게를 정리하게 됐어요."
    item = next(r for r in mw.admin_list(db, state="pending", page_size=100)["items"] if r["userId"] == str(u.id))
    assert item["reason"] == "가게를 정리하게 됐어요."
    blank = _user(db)
    auth_service.withdraw(db, blank, reason="   ")
    assert db.query(MemberWithdrawal).filter(MemberWithdrawal.user_id == blank.id).one().reason is None


def test_records_survive_deletion(db: Session):
    u = _user(db)
    uid = u.id
    db.add(UserLoginLog(user_id=uid, method="password", ip="203.0.113.7"))
    db.add(Inquiry(member_id=uid, name="박미람", phone=u.phone, company="탈퇴상회", subject="문의", content="내용"))
    db.commit()
    auth_service.withdraw(db, u)
    mw.finalize(db, u)
    db.expire_all()
    out = mw.member_records(db, uid)
    assert [q["subject"] for q in out["inquiries"]] == ["문의"]
    assert [x["ip"] for x in out["logins"]] == ["203.0.113.7"]
    with pytest.raises(HTTPException):
        mw.member_records(db, uid, category="advertiser")


def test_retention_periods(db: Session):
    u = _user(db)
    now = datetime.now(timezone.utc)
    old_log = UserLoginLog(user_id=u.id, method="password", created_at=mw.months_before(now, 3) - timedelta(hours=1))
    new_log = UserLoginLog(user_id=u.id, method="password", created_at=now - timedelta(days=80))
    old_q = Inquiry(
        member_id=u.id, name="박미람", email="abcdef@gmail.com", phone="010-1234-5678", company="탈퇴상회",
        subject="옛 문의", content="내용", created_at=mw.years_before(now, 3) - timedelta(days=1),
    )
    new_q = Inquiry(member_id=u.id, name="박미람", phone="010-1234-5678", company="탈퇴상회", subject="새 문의", content="내용")
    db.add_all([old_log, new_log, old_q, new_q])
    db.commit()
    ids = old_log.id, new_log.id, old_q.id, new_q.id
    data_retention.purge_login_logs(db)
    data_retention.mask_old_inquiries(db)
    db.expire_all()
    assert db.get(UserLoginLog, ids[0]) is None and db.get(UserLoginLog, ids[1]) is not None
    q = db.get(Inquiry, ids[2])
    assert (q.name, q.email, q.phone, q.company) == ("박*람", "ab****@gmail.com", "010-****-5678", "탈퇴상회")
    assert q.masked_at is not None and db.get(Inquiry, ids[3]).name == "박미람"


def test_month_and_year_math():
    t = datetime(2027, 5, 31, tzinfo=timezone.utc)
    assert mw.months_before(t, 3) == datetime(2027, 2, 28, tzinfo=timezone.utc)
    assert mw.years_before(datetime(2028, 2, 29, tzinfo=timezone.utc), 10) == datetime(2018, 2, 28, tzinfo=timezone.utc)


def test_masks():
    assert mw.mask_name("박미람") == "박*람" and mw.mask_name("박미") == "박*" and mw.mask_name(None) is None
    assert mw.mask_email("abcdef@gmail.com") == "ab****@gmail.com"
    assert mw.mask_email("a@x.com") == "a*@x.com"
    assert mw.mask_phone("010-1234-5678") == "010-****-5678"
    assert mw.mask_phone("01012345678") == "010-****-5678"
