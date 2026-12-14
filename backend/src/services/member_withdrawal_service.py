"""회원 탈퇴 30일 유예(128).

탈퇴 신청(사유) → status=withdrawing(로그인 · 토큰 막힘, 마케팅 발송 제외) → 30일 안에 로그인하면 되살림,
지나면 계정을 지운다(확정, 예전 바로 탈퇴와 같은 삭제). 신청 · 복구 · 확정은 member_withdrawal 한 줄에 남기고,
확정 뒤엔 이름 · 연락처를 가린 기록만 관리자 "탈퇴 회원"에 보이며 10년 뒤 지운다(개인정보 처리방침 제3조).
그 회원의 문의 · 접속 기록도 보관 기간까지 남아 관리자가 본다(기간 정리는 data_retention).
가입할 때 유예 중인 계정의 이메일 · 전화번호면 어느 계정인지 가려서 알려 주고, 복구는 그 계정으로 로그인해서만 한다
(이메일 · 번호만 안다고 남의 계정을 되살리지 못하게).
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from src.models.inquiry import Inquiry
from src.models.proposal import Proposal
from src.models.user import MemberWithdrawal, RefreshToken, User
from src.services import login_log_service
from src.services import signed_document_service as sds

logger = logging.getLogger(__name__)

GRACE_DAYS = 30
# 탈퇴 기록을 남기는 햇수 — 처리방침 "탈퇴 기록" 보유 기간과 같게.
RECORD_KEEP_YEARS = 10
WITHDRAWING = "withdrawing"
# 탈퇴 사유 최대 글자 수(적는 건 선택)
REASON_MAX = 500
KST = timezone(timedelta(hours=9))


def _now() -> datetime:
    return datetime.now(timezone.utc)


def due_at(requested_at: datetime) -> datetime:
    """계정을 지우는 때 — 신청하고 30일 뒤."""
    return requested_at + timedelta(days=GRACE_DAYS)


def years_before(dt: datetime, years: int) -> datetime:
    try:
        return dt.replace(year=dt.year - years)
    except ValueError:  # 2월 29일
        return dt.replace(year=dt.year - years, day=28)


def months_before(dt: datetime, months: int) -> datetime:
    y, m = divmod(dt.year * 12 + dt.month - 1 - months, 12)
    day = dt.day
    while True:
        try:
            return dt.replace(year=y, month=m + 1, day=day)
        except ValueError:  # 그 달에 없는 날(31일 등)
            day -= 1


def is_due(user: User, now: datetime | None = None) -> bool:
    return (
        user.status == WITHDRAWING
        and user.withdraw_requested_at is not None
        and due_at(user.withdraw_requested_at) <= (now or _now())
    )


# ── 가리기 ─────────────────────────────────────────────────────────────


def mask_name(name: str | None) -> str | None:
    """박미람 → 박*람, 박미 → 박*."""
    name = (name or "").strip()
    if not name:
        return None
    if len(name) <= 2:
        return name[0] + "*"
    return name[0] + "*" * (len(name) - 2) + name[-1]


def mask_email(email: str | None) -> str | None:
    """abcdef@gmail.com → ab****@gmail.com."""
    email = (email or "").strip()
    if not email:
        return None
    local, at, domain = email.partition("@")
    keep = local[:2] if len(local) > 2 else local[:1]
    return f"{keep}{'*' * max(len(local) - len(keep), 1)}{at}{domain}"


def mask_phone(phone: str | None) -> str | None:
    """010-1234-5678 → 010-****-5678(숫자만 있으면 같은 모양으로)."""
    digits = "".join(c for c in (phone or "") if c.isdigit())
    if len(digits) < 7:
        return None
    return f"{digits[:3]}-****-{digits[-4:]}"


def login_method(user: User) -> str:
    return user.sns_provider or "email"


def _login_id(user: User) -> str | None:
    """화면에 보이는 아이디 — 이메일 가입은 로그인 아이디, 소셜 가입은 연락 이메일(로그인 아이디는 내부 값)."""
    return user.login_id if login_method(user) == "email" else user.email


def _snapshot(row: MemberWithdrawal, user: User) -> None:
    """확정 뒤에 남길 값 — 이름 · 연락처는 가리고 회원 유형 · 회사명은 그대로."""
    row.member_category = user.member_category
    row.name_masked = mask_name(user.name)
    row.login_id_masked = mask_email(_login_id(user))
    row.phone_masked = mask_phone(user.phone)
    row.company_name = user.company_name


def _clean_reason(reason: str | None) -> str | None:
    return (reason or "").strip()[:REASON_MAX] or None


def _open_row(db: Session, user: User) -> MemberWithdrawal | None:
    return (
        db.query(MemberWithdrawal)
        .filter(
            MemberWithdrawal.user_id == user.id,
            MemberWithdrawal.restored_at.is_(None),
            MemberWithdrawal.completed_at.is_(None),
        )
        .order_by(MemberWithdrawal.requested_at.desc())
        .first()
    )


# ── 신청 · 복구 · 삭제 ───────────────────────────────────────────────────


def ensure_can_withdraw(user: User) -> None:
    """제휴사 회원은 협약이 유지 중이면 탈퇴할 수 없다 — 관리자가 협약을 해지해 끝난 뒤에. 해지했으면 끝나는 날을 알려 준다."""
    if not user.partner_agreement_in_force:
        return
    ends = user.partner_termination_effective_on
    if ends is not None:
        detail = f"협약이 {ends.month}월 {ends.day}일에 종료됩니다. 종료일부터 탈퇴하실 수 있습니다."
    else:
        detail = "유지 중인 협약이 있습니다. 관리자에게 문의해 협약을 해지한 뒤 탈퇴해 주시기 바랍니다."
    raise HTTPException(status_code=409, detail=detail)


def request(db: Session, user: User, *, reason: str | None = None) -> datetime:
    """탈퇴 신청 — 지우지 않고 유예 상태로. 로그인 유지 토큰은 모두 끊는다. 지우는 때를 돌려준다."""
    reason = _clean_reason(reason)
    if user.status == WITHDRAWING and user.withdraw_requested_at is not None:
        return due_at(user.withdraw_requested_at)
    ensure_can_withdraw(user)
    now = _now()
    user.status = WITHDRAWING
    user.withdraw_requested_at = now
    db.query(RefreshToken).filter(
        RefreshToken.user_id == user.id, RefreshToken.revoked == False  # noqa: E712
    ).update({"revoked": True})
    row = MemberWithdrawal(user_id=user.id, requested_at=now, reason=reason)
    _snapshot(row, user)
    db.add(row)
    db.commit()
    return due_at(now)


def restore(db: Session, user: User) -> None:
    """유예 중인 계정을 되살린다 — 탈퇴 전 그대로(마케팅 동의 · 매장 · 기획안 모두)."""
    user.status = "active"
    user.withdraw_requested_at = None
    row = _open_row(db, user)
    if row is not None:
        row.restored_at = _now()
    db.commit()


def finalize(db: Session, user: User) -> None:
    """유예가 끝난 계정을 지운다(확정) — 기록 줄엔 가린 정보만 남긴다. 지우는 방식은 예전 바로 탈퇴와 같다
    (담기만 한 새 기획안은 지우고, 나머지 연결은 외래 키 규칙대로 같이 지우거나 비운다).
    문의는 member_id 가 비워져도 former_member_id 로 찾고, 접속 기록은 외래 키가 없어 그대로 남는다."""
    row = _open_row(db, user)
    if row is None:
        row = MemberWithdrawal(user_id=user.id, requested_at=user.withdraw_requested_at or _now())
        db.add(row)
    _snapshot(row, user)
    if user.withdraw_requested_at is not None:
        row.requested_at = user.withdraw_requested_at
    row.completed_at = _now()
    db.query(Proposal).filter(Proposal.member_id == user.id, Proposal.status == "new").delete(
        synchronize_session=False
    )
    db.query(Inquiry).filter(Inquiry.member_id == user.id).update(
        {"former_member_id": user.id}, synchronize_session=False
    )
    # 협약서 · 계약서는 보관 문서라 그대로 남는다 — 아직 끝나지 않은 협약서만 지금 끝난 것으로(10년을 센다).
    sds.close_member(db, user.id)
    db.flush()
    db.delete(user)
    db.commit()


def finalize_due(db: Session) -> int:
    """유예가 끝난 계정을 모두 지운다. 여러 프로세스가 같이 돌아도 한 계정은 한 번만(skip locked). 지운 수."""
    cutoff = _now() - timedelta(days=GRACE_DAYS)
    ids = [
        uid
        for (uid,) in db.query(User.id)
        .filter(User.status == WITHDRAWING, User.withdraw_requested_at <= cutoff)
        .all()
    ]
    done = 0
    for uid in ids:
        try:
            user = (
                db.query(User)
                .filter(User.id == uid, User.status == WITHDRAWING)
                .with_for_update(skip_locked=True)
                .first()
            )
            if user is None or not is_due(user):
                db.rollback()
                continue
            finalize(db, user)
            done += 1
        except Exception:
            db.rollback()
            logger.exception("탈퇴 유예가 끝난 계정을 지우지 못했어요: %s", uid)
    return done


def purge_old_records(db: Session) -> int:
    """확정 · 복구하고 10년 지난 기록 줄을 지운다. 확정 기록이면 남아 있던 그 회원의 문의도 같이. 지운 줄 수."""
    cutoff = years_before(_now(), RECORD_KEEP_YEARS)
    rows = (
        db.query(MemberWithdrawal)
        .filter(or_(MemberWithdrawal.completed_at < cutoff, MemberWithdrawal.restored_at < cutoff))
        .all()
    )
    gone = [r.user_id for r in rows if r.completed_at is not None]
    if gone:
        db.query(Inquiry).filter(Inquiry.member_id.is_(None), Inquiry.former_member_id.in_(gone)).delete(
            synchronize_session=False
        )
    for r in rows:
        db.delete(r)
    db.commit()
    return len(rows)


def on_login(db: Session, user: User) -> bool:
    """로그인(비밀번호 · 소셜)이 맞은 뒤 — 유예 중이면 되살리고 True. 유예가 이미 끝났으면 지우고 401."""
    if user.status != WITHDRAWING:
        return False
    if is_due(user):
        finalize(db, user)
        raise HTTPException(status_code=401, detail="이메일 또는 비밀번호가 올바르지 않습니다.")
    restore(db, user)
    return True


# ── 가입할 때 — 유예 중인 계정 알려 주기 ─────────────────────────────────


def _hint(user: User) -> dict:
    due = due_at(user.withdraw_requested_at or _now())
    return {
        "method": login_method(user),
        "loginId": mask_email(_login_id(user)),
        "dueDate": due.astimezone(KST).date().isoformat(),
    }


def find_pending(db: Session, *, email: str | None = None, phone: str | None = None) -> dict | None:
    """이 이메일(로그인 아이디 · 연락 이메일) 또는 전화번호를 쓰는 유예 중 계정 — 있으면 가린 안내, 없으면 None.
    유예가 이미 끝난 계정은 이 자리에서 지우고 없는 것으로 본다."""
    conds = []
    key = (email or "").strip().lower()
    if key:
        conds += [func.lower(User.login_id) == key, func.lower(func.trim(User.email)) == key]
    if phone:
        conds.append(User.phone == phone)
    if not conds:
        return None
    for user in (
        db.query(User)
        .filter(User.status == WITHDRAWING, or_(*conds))
        .order_by(User.withdraw_requested_at.desc())
        .all()
    ):
        if is_due(user):
            finalize(db, user)
            continue
        return _hint(user)
    return None


# ── 관리자 목록 ────────────────────────────────────────────────────────


def _iso(v: datetime | None) -> str | None:
    return v.isoformat() if v else None


def admin_list(
    db: Session,
    *,
    state: str,
    category: str | None = None,
    keyword: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> dict:
    """탈퇴 회원 — state pending(탈퇴 중, 계정이 아직 있어 정보를 그대로) · done(탈퇴 확정, 이름 · 연락처를 가린 기록).
    category 를 주면 그 회원 유형만(콜라보 관리자는 partner). 탈퇴 중은 확정이 가까운 순, 확정은 최근 순."""
    if state not in ("pending", "done"):
        raise HTTPException(status_code=400, detail="상태를 확인해 주세요.")
    kw = (keyword or "").strip()
    like = f"%{kw}%"
    page = max(page, 1)
    if state == "pending":
        q = db.query(User).filter(User.status == WITHDRAWING)
        if category:
            q = q.filter(User.member_category == category)
        if kw:
            digits = "".join(c for c in kw if c.isdigit())
            q = q.filter(
                or_(
                    User.name.ilike(like),
                    User.company_name.ilike(like),
                    *([func.replace(User.phone, "-", "").ilike(f"%{digits}%")] if digits else []),
                )
            )
        total = q.count()
        users = (
            q.order_by(User.withdraw_requested_at.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
            .all()
        )
        open_rows = {
            r.user_id: r
            for r in db.query(MemberWithdrawal)
            .filter(
                MemberWithdrawal.user_id.in_([u.id for u in users]),
                MemberWithdrawal.restored_at.is_(None),
                MemberWithdrawal.completed_at.is_(None),
            )
            .all()
        } if users else {}
        items = []
        for u in users:
            row = open_rows.get(u.id)
            items.append(
                {
                    "id": str(u.id),
                    "userId": str(u.id),
                    "memberCategory": u.member_category,
                    "name": u.name,
                    "phone": u.phone,
                    "companyName": u.company_name,
                    "requestedAt": _iso(u.withdraw_requested_at),
                    "dueAt": _iso(due_at(u.withdraw_requested_at)) if u.withdraw_requested_at else None,
                    "completedAt": None,
                    "reason": row.reason if row else None,
                }
            )
        return {"total": total, "items": items}

    q = db.query(MemberWithdrawal).filter(MemberWithdrawal.completed_at.isnot(None))
    if category:
        q = q.filter(MemberWithdrawal.member_category == category)
    if kw:
        q = q.filter(
            or_(
                MemberWithdrawal.company_name.ilike(like),
                MemberWithdrawal.reason.ilike(like),
            )
        )
    total = q.count()
    rows = (
        q.order_by(MemberWithdrawal.completed_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    items = [
        {
            "id": str(r.id),
            "userId": str(r.user_id),
            "memberCategory": r.member_category,
            "name": r.name_masked,
            "phone": r.phone_masked,
            "companyName": r.company_name,
            "requestedAt": _iso(r.requested_at),
            "dueAt": None,
            "completedAt": _iso(r.completed_at),
            "reason": r.reason,
        }
        for r in rows
    ]
    return {"total": total, "items": items}


def member_records(db: Session, user_id, *, category: str | None = None) -> dict:
    """탈퇴 회원 한 명의 문의 · 접속 기록 — 보관 기간이 지난 것은 이미 지워졌거나(접속 3개월) 가려져 있다(문의 3년).
    탈퇴 기록이 있는 회원만(그 밖의 회원은 회원 상세에서 본다). category 를 주면 그 유형만(콜라보는 partner)."""
    row = (
        db.query(MemberWithdrawal)
        .filter(MemberWithdrawal.user_id == user_id)
        .order_by(MemberWithdrawal.requested_at.desc())
        .first()
    )
    if row is None or (category and row.member_category != category):
        raise HTTPException(status_code=404, detail="탈퇴 회원을 찾을 수 없어요.")
    user = db.get(User, user_id)
    inquiries = (
        db.query(Inquiry)
        .filter(or_(Inquiry.member_id == user_id, Inquiry.former_member_id == user_id))
        .order_by(Inquiry.created_at.desc())
        .limit(100)
        .all()
    )
    logins = login_log_service.recent(
        db, user_id, page=1, size=100, joined_at=user.created_at if user else None
    )
    return {
        "inquiries": [
            {
                "id": str(q.id),
                "subject": q.subject,
                "status": q.status,
                "name": q.name,
                "phone": q.phone,
                "email": q.email,
                "company": q.company,
                "createdAt": _iso(q.created_at),
                "answeredAt": _iso(q.answered_at),
                "masked": q.masked_at is not None,
            }
            for q in inquiries
        ],
        "logins": logins["items"],
    }


def admin_counts(db: Session, category: str | None = None) -> dict:
    pending = db.query(func.count(User.id)).filter(User.status == WITHDRAWING)
    done = db.query(func.count(MemberWithdrawal.id)).filter(MemberWithdrawal.completed_at.isnot(None))
    if category:
        pending = pending.filter(User.member_category == category)
        done = done.filter(MemberWithdrawal.member_category == category)
    return {"pending": pending.scalar() or 0, "done": done.scalar() or 0}
