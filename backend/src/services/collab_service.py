"""콜라보 모집 · 참여 · 진행(069) — 제휴사 /partners 화면과 어드민 "콜라보 → 콜라보 관리".

매장 화면이 보는 한 줄(serialize_for_store)은 예전 예시 데이터(frontend lib/partnersPreview.ts PreviewCollab)와 같은 모양이다.
매장의 입장(standing)은 참여 기록에서 계산한다.
  none 신청 전 · blocked 기간이 겹쳐 신청 불가 · candidate 신청함(slotNo = 신청 순서)
  · requested 확정 요청 받음 · confirmed 최종 확정 · declined 미참여 · cancelled 취소
2026-11-26 사용자: 선착순 선정 · 예비(대기 신청)를 뺐다 — 신청 순서대로 광고주에게 보이고 광고주가 직접 고른다
(목표 매장 수를 넘어도 신청을 받는다). 예전 reserve 입장은 더 만들지 않는다.
날짜는 한국 시간(KST) 기준.
"""
from __future__ import annotations

import logging
import math
import os
import uuid
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path

from fastapi import HTTPException, UploadFile
from sqlalchemy import func, or_
from sqlalchemy.orm import Session, joinedload, selectinload

from src.config import get_settings
from src.models.collab import (
    Collab,
    CollabNotice,
    CollabNoticeRead,
    CollabParticipant,
    CollabParticipantLog,
    CollabPhoto,
    CollabReportFile,
    CollabStoreChange,
)
from src.models.collab_lead import CollabLead
from src.models.member_profile import BusinessRegistration
from src.models.partners_store import PartnersStore, PartnersStoreMember, PartnersStoreRequest
from src.models.user import PARTNER_AGREEMENT_VERSION, User
from src.services import collab_confirm_mail, collab_request_service
from src.services import partners_service as ps
from src.services import slack_notify

logger = logging.getLogger(__name__)
KST = timezone(timedelta(hours=9))
PHOTO_STEPS = ("install", "check1", "check2", "check3")
CHECK_STEPS = ("check1", "check2", "check3")
# 점검(사진 보고)은 진행 기간 50% 날 한 번(2026-11-26 사용자: "점검일은 50%일 때만 해. 일단은." — 예전 25 · 60 · 90%).
# 광고주 일정의 중간 보고(advertiserPreview CHECK_POINTS)와 같은 날. check2 · check3 은 예전 콜라보 사진 때문에 남겨 둔다.
CHECK_PCTS = (0.5,)
# 신청 순서를 셀 때 같이 세는 참여(확정 요청 · 확정한 매장도 순서를 지킨다).
ACTIVE = ("applied", "requested", "confirmed")
# 기간이 겹치면 다른 콜라보에 신청할 수 없게 하는 참여.
HOLDING = ("requested", "confirmed")
# passed — 매장이 모집 기간에 "미참여"로 답함(2026-11-12 사용자). declined 는 신청한 뒤 확정 요청 전에 빠진 것(어드민 처리).
PARTICIPANT_STATUSES = ("applied", "requested", "confirmed", "declined", "cancelled", "passed")
COLLAB_STATUSES = ("draft", "published", "cancelled")
COLLAB_TYPES = ("ready", "made")
COLLAB_PHOTO_MAX_SIDE = 1600
# 단계마다 올릴 수 있는 사진 수(107, 11-30 사용자 "설치, 점검별로 사진 여러 장").
COLLAB_PHOTO_MAX_PER_STEP = 10
# 진행 항목의 준비 주체(2026-11-12 사용자 "콜라보 진행" — admix가 제작할 것을 모아 본다).
# 광고주 의뢰서 items.prep 과 같은 값: ready 브랜드가 가진 것 · made 브랜드가 만든다 · admix admix가 만든다.
ITEM_PREPS = ("ready", "made", "admix")
# 콜라보 진행(끝나지 않은 콜라보) · 콜라보 결과(끝난 콜라보) 단계.
PROGRESS_PHASES = ("draft", "scheduled", "recruiting", "selecting", "preparing", "running")
# 결과 보고서 파일(086) — 콜라보 결과에서 올려 모아 둔다. 사진이 든 PDF 를 생각해 50MB(nginx 100m 안).
REPORT_FILE_MAX = 50 * 1024 * 1024
REPORT_FILE_EXTS = {
    ".pdf", ".ppt", ".pptx", ".key", ".doc", ".docx", ".hwp", ".hwpx", ".xls", ".xlsx", ".zip",
    ".jpg", ".jpeg", ".png", ".webp",
}
ADMIX_CONFIRMER = "admix 대리 확정"


def today_kst() -> date:
    return datetime.now(KST).date()


def chosen_at(at: datetime | None, label: str) -> datetime:
    """실제로 한 때 — 어드민이 고른 시각(입금 확인 · 계약서 확인 · 제작 · 철수 기록). 비면 지금.
    앞으로의 시각은 막는다(기기 시계 차이로 몇 분은 봐준다). 시간대가 없으면 한국 시각으로 본다."""
    now = datetime.now(timezone.utc)
    if at is None:
        return now
    if at.tzinfo is None:
        at = at.replace(tzinfo=KST)
    if at > now + timedelta(minutes=5):
        raise HTTPException(status_code=400, detail=f"{label} 때는 지금보다 뒤일 수 없어요.")
    return at


def _d(v: date | None) -> str | None:
    return v.isoformat() if v else None


def _iso(v: datetime | None) -> str | None:
    return v.isoformat() if v else None


def make_checks(start: date, end: date, chosen: list | None = None) -> list[dict]:
    """점검일 — 진행 기간의 50% 날(몇 일차인지와 함께). 화면 checkpoints(Math.round)와 같게 반올림한다.
    chosen — 기획안에서 고른 중간 보고 날(2026-11-27 사용자: "중간 보고를 추가할 수도 있게"). 기간 안의 날만 날짜순으로
    check1 · check2 · check3 에 담고(최대 3번), 하나도 없으면 50% 날."""
    days = (end - start).days + 1
    picked = sorted({d for d in (_check_date(x) for x in chosen or []) if d is not None and start <= d <= end})
    if picked:
        return [
            {"step": step, "date": d.isoformat(), "day": (d - start).days + 1}
            for step, d in zip(CHECK_STEPS, picked)
        ]
    out = []
    for step, pct in zip(CHECK_STEPS, CHECK_PCTS):
        # round() 는 .5 를 짝수로 보내(2.5 → 2) 화면 Math.round(2.5 → 3)와 어긋난다 — floor(x + 0.5).
        day = min(days, max(1, math.floor(days * pct + 0.5)))
        out.append({"step": step, "date": (start + timedelta(days=day - 1)).isoformat(), "day": day})
    return out


def _check_date(v) -> date | None:
    if isinstance(v, date):
        return v
    try:
        return date.fromisoformat(str(v)[:10])
    except ValueError:
        return None


def confirm_due_at(day: date) -> datetime:
    """매장 확정 기한은 날짜만 정한다 — 그날 밤 12시(23:59:59 KST)까지."""
    return datetime.combine(day, time(23, 59, 59), tzinfo=KST)


def _default_confirm_due(c: Collab) -> datetime:
    """최종 확정 기한이 비어 있으면 — 모집 마감 4일 뒤(설치 전날을 넘지 않게) 밤 12시."""
    due = min(c.recruit_end + timedelta(days=4), c.install_date - timedelta(days=1))
    due = max(due, c.recruit_end)
    return confirm_due_at(due)


def confirm_closed(c: Collab) -> bool:
    """확정 마감(121) — 어드민이 마감했으면 기한이 남아도 확정을 더 받지 않는다."""
    return c.confirm_closed_at is not None


def confirm_due_of(c: Collab, p: CollabParticipant | None = None) -> datetime:
    """확정 기한 — 매장별 기한(117, 진행 확정 뒤 대체 매장 확정 요청)이 있으면 그것, 없으면 콜라보 기한.
    확정을 마감했으면 콜라보 기한은 마감한 때까지(더 빨랐으면 원래 기한)."""
    if p is not None and p.confirm_due is not None:
        return p.confirm_due
    due = c.confirm_due or _default_confirm_due(c)
    if c.confirm_closed_at is not None:
        return min(due, c.confirm_closed_at)
    return due


def _held_span(c: Collab, p: CollabParticipant | None) -> tuple[date, date]:
    """매장이 콜라보에 잡혀 있는 기간 — 설치 방문일(없으면 설치일) ~ 철수 방문일(없으면 철수일).
    그보다 먼저 철수를 기록했으면 기록한 날까지. 방문 안내 · 철수 기록으로 날짜가 바뀌면 따라간다(매장 화면 heldSpanOf)."""
    start = p.install_visit_at.astimezone(KST).date() if p is not None and p.install_visit_at else c.install_date
    end = p.removal_visit_at.astimezone(KST).date() if p is not None and p.removal_visit_at else c.removal_date
    if p is not None and p.removed_at is not None:
        end = min(end, p.removed_at.astimezone(KST).date())
    return min(start, end), end


def _overlaps(a: Collab, held: Collab, p: CollabParticipant | None = None) -> bool:
    """새 콜라보 a 의 설치 ~ 철수가 매장이 잡혀 있는 콜라보(held, 그 매장 참여 p)의 기간과 겹치는지."""
    start, end = _held_span(held, p)
    return a.install_date <= end and start <= a.removal_date


def _get_collab(db: Session, collab_id: str) -> Collab:
    try:
        c = db.get(Collab, uuid.UUID(str(collab_id)))
    except ValueError:
        c = None
    if c is None:
        raise HTTPException(status_code=404, detail="콜라보를 찾을 수 없어요.")
    return c


def _partner_collab(db: Session, user: User, collab_id: str) -> Collab:
    """제휴사 화면에서 부르는 콜라보 — 테스트 콜라보는 고른 회원이 아니면 없는 것처럼(404)."""
    c = _get_collab(db, collab_id)
    if not c.open_to(user):
        raise HTTPException(status_code=404, detail="콜라보를 찾을 수 없어요.")
    return c


def _ranks(db: Session, collab_ids: list) -> tuple[dict, dict]:
    """콜라보별 자리 차지 순번(참여 id → 순번)과 신청 매장 수."""
    rank: dict = {}
    count: dict = {}
    if not collab_ids:
        return rank, count
    rows = (
        db.query(CollabParticipant.id, CollabParticipant.collab_id)
        .filter(CollabParticipant.collab_id.in_(collab_ids), CollabParticipant.status.in_(ACTIVE))
        .order_by(CollabParticipant.applied_at, CollabParticipant.id)
        .all()
    )
    for pid, cid in rows:
        count[cid] = count.get(cid, 0) + 1
        rank[pid] = count[cid]
    return rank, count


# ── 매장 화면 ───────────────────────────────────────────────────────────


def _standing(c: Collab, p: CollabParticipant | None, rank: int | None, blocked: bool) -> tuple[str, int | None]:
    if p is None:
        return ("blocked" if blocked else "none"), None
    if c.status == "cancelled" and p.status in ACTIVE:
        return "cancelled", None
    if p.status == "applied":
        return "candidate", rank or None
    return p.status, None


def _visit(p: CollabParticipant, kind: str) -> dict | None:
    """방문 안내(118) — 보낸 적 없으면 None. at 은 방문 기한, days 는 매장에 알린 "n일 이내"(보낸 날 ~ 기한)."""
    at = p.install_visit_at if kind == "install" else p.removal_visit_at
    if at is None:
        return None
    sent = p.install_visit_sent_at if kind == "install" else p.removal_visit_sent_at
    return dict(at=_iso(at), sentAt=_iso(sent), days=visit_days(at, sent))


def visit_days(at: datetime, sent: datetime | None) -> int:
    """보낸 날부터 방문 기한까지 날 수(한국 날짜, 최소 1)."""
    if sent is None:
        return 1
    return max(1, (at.astimezone(KST).date() - sent.astimezone(KST).date()).days)


def _last_at(p: CollabParticipant) -> datetime | None:
    times = [p.applied_at, p.requested_at, p.confirmed_at, p.closed_at, p.picked_at, *(lg.created_at for lg in p.logs)]
    return max((t for t in times if t is not None), default=None)


def member_name(u: User | None) -> str | None:
    """매장 동작을 한 회원 이름(126) — 다른 회원 화면에 "누가"로 보인다."""
    return ((u.name or "").strip() or None) if u is not None else None


# 매장 동작 이력 종류 → 다른 회원에게 보이는 말.
STORE_ACT_VERB = {
    "applied": "참여했어요",
    "passed": "미참여로 답했어요",
    "withdrawn": "참여를 취소했어요",
    "confirmed": "확정했어요",
    "declined": "거절했어요",
}
# 지금 상태를 만든 매장 동작 — 상태마다 어떤 이력 줄을 보나.
_STATUS_ACTS = {
    "applied": ("applied",),
    "requested": ("applied",),
    "passed": ("passed", "withdrawn"),
    "confirmed": ("confirmed",),
    "declined": ("declined",),
}
# 관리자가 매장 대신 한 신청 · 신청 취소 이력 → 같은 매장 동작. 매장 화면엔 "admix가 대신 …"으로 보인다.
# 대체 매장 수락(117)도 "added"를 남기지만 곧 확정 요청으로 바뀌어 신청 · 미참여 상태에서만 대리로 본다.
PROXY_ACTS = {"added": "applied", "withdrawn": "withdrawn"}
_PROXY_STATUSES = ("applied", "passed")


def _store_act(p: CollabParticipant | None, kinds: tuple[str, ...]) -> CollabParticipantLog | None:
    """kinds 중 마지막 매장 동작 — 신청 · 미참여 상태면 관리자가 대신 한 신청 · 신청 취소도."""
    if p is None:
        return None
    proxy = p.status in _PROXY_STATUSES
    for lg in reversed(p.logs):
        if lg.actor == "store" and lg.kind in kinds:
            return lg
        if proxy and lg.actor == "admix" and PROXY_ACTS.get(lg.kind) in kinds:
            return lg
    return None


def act_kind(lg: CollabParticipantLog) -> str:
    """이력 줄의 매장 동작 이름 — 대리 동작은 같은 매장 동작으로."""
    return PROXY_ACTS.get(lg.kind, lg.kind) if lg.actor == "admix" else lg.kind


def kst_stamp(at: datetime) -> str:
    return f"{at.astimezone(KST):%m.%d %H:%M}"


def already_done(p: CollabParticipant | None, kinds: tuple[str, ...], fallback: str) -> HTTPException:
    """같은 매장의 다른 회원이 먼저 한 동작 — "이미 조진호님이 12.11 15:30에 확정했어요." 누군지 모르면 fallback."""
    lg = _store_act(p, kinds)
    if lg is not None and lg.actor == "admix":
        return HTTPException(
            status_code=409, detail=f"이미 admix가 {kst_stamp(lg.created_at)}에 대신 {STORE_ACT_VERB[act_kind(lg)]}."
        )
    name = member_name(lg.user) if lg is not None else None
    if lg is None or name is None:
        return HTTPException(status_code=409, detail=fallback)
    return HTTPException(
        status_code=409, detail=f"이미 {name}님이 {kst_stamp(lg.created_at)}에 {STORE_ACT_VERB[lg.kind]}."
    )


def serialize_for_store(
    c: Collab,
    p: CollabParticipant | None,
    *,
    rank: int | None = None,
    applied: int = 0,
    blocked: bool = False,
    closed: bool = False,
) -> dict:
    standing, slot = _standing(c, p, rank, blocked)
    # 공지는 확정한 매장에만(2026-11-27 사용자 — 예전엔 확정 요청 단계부터 보였음).
    show_notices = p is not None and p.status == "confirmed"
    out = dict(
        id=str(c.id),
        brand=c.brand_name,
        brandImage=c.brand_image_url,
        title=c.title,
        summary=c.summary or "",
        type=c.collab_type,
        recruitStart=_d(c.recruit_start),
        recruitEnd=_d(c.recruit_end),
        confirmDue=_iso(confirm_due_of(c, p)),
        installDate=_d(c.install_date),
        startDate=_d(c.start_date),
        endDate=_d(c.end_date),
        removalDate=_d(c.removal_date),
        checks=list(c.checks or make_checks(c.start_date, c.end_date)),
        task=c.task or "",
        # 준비 주체(prep)는 어드민 콜라보 진행용이라 매장 화면엔 빼고 보낸다.
        items=[dict(label=it.get("label", ""), note=it.get("note", "")) for it in (c.items or [])],
        space=c.space or "",
        quantity=c.quantity or 0,
        benefit=c.benefit or "",
        benefitWhen=c.benefit_when or "",
        checkPhoto=c.check_photo or "",
        staffScript=c.staff_script or "",
        targetStores=c.target_stores,
        appliedStores=applied,
        # 모집 마감(진행 확정 · 어드민) — 모집 기간이 남아도 매장 화면은 모집 마감(신청 · 신청 취소 · 미참여 답 없음).
        recruitClosed=closed,
        # 매장 고르기 끝남(진행 확정 · 확정 마감) — 신청만 한 매장은 미선정. 모집 마감만으론 아니다(확정 기한까지 고른다).
        selectionClosed=selection_closed(c),
        standing=standing,
        notices=[
            dict(id=str(n.id), title=n.title, body=n.body, author=n.author, at=_iso(n.created_at))
            for n in c.notices
        ]
        if show_notices
        else [],
        # 단계마다 여러 장(107) — 매장이 올린 사진을 앞에(바꿔 올리면 그게 보이게). 매장 사진은 검토 대기여도 보이고,
        # admix 사진은 광고주에게 올린 것만(118). published: admix가 확인해 광고주에게 올림 — 그 단계는 매장이 볼 수만 있다.
        photos=[
            dict(
                id=str(ph.id),
                step=ph.step,
                at=_iso(ph.created_at),
                by=ph.uploaded_by,
                thumb=ph.image_url,
                published=ph.published_at is not None,
                byName=member_name(ph.user) if ph.uploaded_by == "cafe" else None,
            )
            for ph in sorted(p.photos if p is not None else [], key=lambda ph: (ph.uploaded_by != "cafe", ph.created_at))
            if ph.uploaded_by == "cafe" or ph.published_at is not None
        ],
        # 방문 안내(118) — 확정 매장만.
        installVisit=_visit(p, "install") if p is not None and p.status == "confirmed" else None,
        removalVisit=_visit(p, "removal") if p is not None and p.status == "confirmed" else None,
        # 철수 완료(119) — 있으면 매장 화면은 이 콜라보를 완료로 본다.
        removedAt=_iso(p.removed_at) if p is not None and p.status == "confirmed" else None,
        restockRequested=bool(p is not None and p.restock_requested_at),
        readNoticeIds=list(p.read_notice_ids or []) if p is not None else [],
        # 이 매장 기록이 마지막으로 바뀐 때 — 참여 이력이 같은 시작 월 안에서 최신순으로 쓴다.
        lastAt=_iso(_last_at(p)) if p is not None else None,
    )
    # 누가 · 언제(126) — 매장 하나에 회원이 여럿이라 한 회원이 한 동작을 다른 회원도 본다.
    # 어드민 · 광고주가 미참여로 닫은 줄은 매장 동작이 아니다.
    by_store = p is not None and (p.status != "declined" or p.declined_by == "store")
    act = _store_act(p, _STATUS_ACTS.get(p.status, ())) if by_store else None
    out["storeAct"] = (
        dict(
            kind=act_kind(act),
            at=_iso(act.created_at),
            by=member_name(act.user),
            # 관리자가 매장 대신 한 동작 — 매장 화면은 "admix가 대신 …".
            byAdmix=act.actor == "admix",
        )
        if act is not None
        else None
    )
    if p is not None and p.restock_requested_at is not None:
        out.update(restockAt=_iso(p.restock_requested_at), restockBy=member_name(p.restock_user))
    if show_notices:
        out["noticeReads"] = {
            str(r.notice_id): dict(at=_iso(r.read_at), by=member_name(r.user))
            for n in c.notices
            for r in n.reads
            if r.participant_id == p.id
        }
    # 매장이 최종 확정 요청을 거절했으면(105) — 지금 상황 문구가 "거절했어요"로 바뀐다.
    if p is not None and p.status == "declined" and p.declined_by == "store":
        out.update(declinedByStore=True, declineReason=p.decline_reason)
    # 콜라보 취소 (광고주 · admix) — 언제 · 누가. 최근 활동 · 알림 · 참여 이력이 쓴다(12-01).
    if standing == "cancelled" and p is not None:
        last = next((lg for lg in reversed(p.logs) if lg.kind == "collab_cancelled"), None)
        if last is not None:
            out.update(collabCancelledAt=_iso(last.created_at), collabCancelledBy=last.actor)
        # 콜라보는 그대로인데 이 매장 참여만 취소 — request: 광고주가 대체 매장 확정 요청을 거둠, store: admix가 참여를 취소(매장 변동 등).
        if c.status != "cancelled":
            cut = next((lg for lg in reversed(p.logs) if lg.kind == "cancelled"), None)
            kind = "request" if cut is not None and cut.detail == REPLACEMENT_WITHDRAWN else "store"
            out["cancelKind"] = kind
            at = cut.created_at if cut is not None else p.closed_at
            if at is not None:
                out["cancelledAt"] = _iso(at)
            # 매장 변동으로 진행 불가 처리된 매장은 어드민이 적은 사유를 매장 화면에도 보인다.
            change = next((x for x in c.store_changes if x.participant_id == p.id), None) if kind == "store" else None
            if change is not None and change.reason:
                out["cancelReason"] = change.reason
    if slot is not None:
        out["slotNo"] = slot
    if p is not None and p.confirm_no:
        out.update(
            confirmNo=p.confirm_no,
            confirmedAt=_iso(p.confirmed_at),
            confirmer=p.confirmer,
            checkedItems=p.checked_items,
        )
    return out


def _ensure_agreed(user: User) -> None:
    # 해지해 끝난 협약(096)도 막는다 — 다시 협약하면 참여할 수 있다. 이미 확정된 콜라보는 그대로(협약서).
    if user.partner_agreement_ended:
        raise HTTPException(status_code=403, detail="협약이 끝났어요. 협약서를 다시 작성하면 콜라보에 참여할 수 있어요.")
    if user.partner_agreement_outdated:  # 협약서가 바뀌었다 — 새 판에 다시 동의해야(2026-11-18 사용자)
        raise HTTPException(status_code=403, detail="협약서가 바뀌었어요. 새 협약서에 다시 동의하면 콜라보에 참여할 수 있어요.")
    if user.partner_agreed_at is None:
        raise HTTPException(status_code=403, detail="협약서를 작성하면 콜라보에 참여할 수 있어요.")


def _ensure_not_provisional(user: User, action: str) -> None:
    """사업자 인증을 마친(verified) 제휴사만 콜라보를 신청 · 확정한다 — 그 전엔 목록만 본다.
    처음엔 임시 승인(069)으로 들어온 회원만 막았는데(2026-11-16), 검토 중인 제휴사도 승인 전까지 막는다(2026-11-18 사용자).
    임시 승인 · 검토 중 · 반려 · 미등록(올린 것 취소 · 사업자 정보 없음) 모두. 화면은 상세부터 막는다(ProvisionalGate)."""
    reg = user.business_registration
    if reg is not None and reg.status == "verified":
        return
    if reg is None or (reg.status == "unregistered" and reg.provisional_at is None):
        detail = f"사업자등록증을 올리고 관리자가 승인하면 {action}할 수 있어요. 내 정보에서 올려 주세요."
    elif reg.status == "reviewing":
        detail = f"담당자가 사업자등록증 인증을 마치면 {action}할 수 있어요."
    elif reg.status == "rejected":
        detail = f"사업자등록증이 반려돼 {action}할 수 없어요. 내 정보에서 다시 올려 주세요."
    else:
        detail = f"사업자등록증이 임시 승인 상태라 {action}할 수 없어요. 내 정보에서 올려 주세요."
    raise HTTPException(status_code=403, detail=detail)


def _is_recruiting(c: Collab, today: date) -> bool:
    return c.status == "published" and c.recruit_start <= today <= c.recruit_end


# 모집 마감은 콜라보 칸 recruit_closed_at(111) — 진행 확정 때 채우고, 어드민이 마감 · 다시 열기를 바꾼다
# (다시 열면 진행 확정도 되돌린다). 차 있으면 모집 기간이 남아도 새 매장에 안 보이고 신청 · 미참여 답 · 신청 취소를 막는다.
# 답하지 않은 매장은 무응답. 모집 마감만 했으면 신청한 매장 중에서 확정 기한까지 고르고 확정할 수 있다.
# 매장 고르기가 끝나는 건 진행 확정(광고주 계약서 줄) · 확정 마감(121) — 그 뒤 신청만 한 매장은 미선정.
# 진행 확정 뒤엔 광고주 · 어드민도 매장을 더 고르거나 확정할 수 없다(참여 취소 · 매장 변동만) — 모집을 다시 열면 풀린다.
RECRUIT_CLOSED_DETAIL = "모집을 마감한 콜라보라 새 신청을 받을 수 없어요. 신청한 매장 중에서만 고를 수 있어요."
PROCEEDED_DETAIL = "진행을 확정한 콜라보라 매장을 더 고르거나 확정할 수 없어요. 모집을 다시 열거나 참여 취소만 할 수 있어요."
CONFIRM_CLOSED_DETAIL = "확정을 마감한 콜라보라 확정 요청을 보내거나 확정할 수 없어요. 확정을 다시 받은 뒤 해 주세요."


def recruit_closed(c: Collab) -> bool:
    """모집을 마감했나(진행 확정 · 어드민 마감) — 모집 기간이 남아 있어도. 새 신청만 막는다."""
    return c.recruit_closed_at is not None


def proceeded(c: Collab) -> bool:
    """진행을 확정했나 — 광고주 계약서 줄이 있으면(모집을 다시 열면 지운다). 그 뒤엔 매장을 더 고르지 않는다."""
    return c.brand_contract is not None


def selection_closed(c: Collab) -> bool:
    """매장 고르기가 끝났나 — 진행 확정 · 확정 마감. 모집 마감만으론 아니다."""
    return proceeded(c) or confirm_closed(c)


# 다시 신청할 수 있는 참여 줄 — 미참여로 답했거나(11-12) 어드민이 참여를 취소한 매장(11-30 사용자 "재신청 가능하게").
REOPENABLE = ("passed", "cancelled")


def _reopen(p: CollabParticipant) -> None:
    """미참여 · 취소 줄을 새 신청으로 — 신청 순서는 지금부터, 지난 확정 요청 · 고름 · 확정 · 거절 칸은 비운다(이력 106엔 남음)."""
    p.status = "applied"
    p.applied_at = datetime.now(timezone.utc)
    p.closed_at = p.requested_at = p.picked_at = None
    p.confirmed_at = p.confirm_no = p.confirmer = p.checked_items = None
    p.decline_reason = p.declined_by = None
    p.confirm_due = None


def list_for_store(db: Session, user: User, store_id: str) -> dict:
    """이 매장이 보는 콜라보 — 지금 모집 중인 공고 + 이 매장이 참여한(했던) 콜라보."""
    from src.services import collab_contract_service  # 서로 부르는 모듈이라 함수 안에서

    store = ps.own_store(db, user, store_id)
    today = today_kst()
    mine = (
        db.query(CollabParticipant)
        .options(selectinload(CollabParticipant.photos))
        .filter(CollabParticipant.store_id == store.id)
        .all()
    )
    by_collab = {p.collab_id: p for p in mine}
    q = (
        db.query(Collab)
        .options(selectinload(Collab.notices))
        .filter(
            Collab.status != "draft",
            or_(
                (Collab.status == "published")
                & (Collab.recruit_start <= today)
                & (Collab.recruit_end >= today),
                Collab.id.in_(list(by_collab.keys()) or [uuid.uuid4()]),
            ),
        )
    )
    collabs = [c for c in q.all() if c.open_to(user)]
    rank, count = _ranks(db, [c.id for c in collabs])
    closed = {c.id for c in collabs if recruit_closed(c)}
    holding = [
        (c, p) for c in collabs if (p := by_collab.get(c.id)) and p.status in HOLDING and c.status != "cancelled"
    ]
    items = []
    for c in collabs:
        p = by_collab.get(c.id)
        # 어드민이 참여를 취소한 매장은 모집 기간 안이면 새 공고처럼 다시 보이고 신청할 수 있다(11-30 사용자).
        if p is not None and p.status == "cancelled" and _is_recruiting(c, today) and c.id not in closed:
            p = None
        # 진행 확정으로 모집이 끝난 콜라보는 답하지 않은 매장에 안 보인다.
        if p is None and (c.status == "cancelled" or c.id in closed):
            continue
        blocked = p is None and any(_overlaps(c, h, hp) for h, hp in holding)
        row = serialize_for_store(
            c, p, rank=rank.get(p.id) if p else None, applied=count.get(c.id, 0), blocked=blocked, closed=c.id in closed
        )
        # 매장 계약서(110) — 확정 매장 · 광고주 진행 확정 뒤에만(대시보드 할 일 · 상세 서명 줄 · 단계 표시).
        row["contract"] = collab_contract_service.store_brief(db, c, p)
        items.append(row)
    return {"today": today.isoformat(), "items": items}


def list_recruiting(db: Session, user: User) -> dict:
    """모집 중인 콜라보 — 협약 전이거나 아직 매장이 연결되지 않은 제휴사에게 보여 주는 목록(신청 정보 없음)."""
    ps.ensure_partner(user)
    today = today_kst()
    collabs = (
        db.query(Collab)
        .filter(Collab.status == "published", Collab.recruit_start <= today, Collab.recruit_end >= today)
        .order_by(Collab.recruit_end)
        .all()
    )
    collabs = [c for c in collabs if not recruit_closed(c) and c.open_to(user)]  # 마감한 모집(진행 확정 · 어드민 마감)
    _, count = _ranks(db, [c.id for c in collabs])
    return {
        "today": today.isoformat(),
        "items": [serialize_for_store(c, None, applied=count.get(c.id, 0)) for c in collabs],
    }


def _participant(db: Session, collab: Collab, store: PartnersStore) -> CollabParticipant | None:
    return (
        db.query(CollabParticipant)
        .filter(CollabParticipant.collab_id == collab.id, CollabParticipant.store_id == store.id)
        .first()
    )


def _store_view(db: Session, user: User, store: PartnersStore, collab: Collab) -> dict:
    """한 콜라보를 이 매장 입장으로 다시 그린다(동작 뒤 응답)."""
    for it in list_for_store(db, user, str(store.id))["items"]:
        if it["id"] == str(collab.id):
            return it
    return {"id": str(collab.id)}


def apply(db: Session, user: User, collab_id: str, store_id: str) -> dict:
    """참여 신청 — 신청 순서대로 광고주에게 보이고 광고주가 고른다(목표를 넘어도 받는다, 11-26)."""
    _ensure_agreed(user)
    _ensure_not_provisional(user, "신청")
    store = ps.own_store(db, user, store_id)
    collab = _partner_collab(db, user, collab_id)
    today = today_kst()
    if collab.status != "published" or not (collab.recruit_start <= today <= collab.recruit_end) or recruit_closed(collab):
        raise HTTPException(status_code=400, detail="지금은 신청할 수 없는 콜라보예요.")
    if store.status != "active":
        # 매장이 숨김인 건 매장에 알리지 않는다.
        raise HTTPException(status_code=400, detail="현재 신청할 수 없습니다. 담당자에게 문의해 주세요.")
    existing = _participant(db, collab, store)
    # "미참여"로 답했거나 어드민이 참여를 취소했어도 모집 기간 안이면 다시 신청할 수 있다 — 신청 순서는 다시 누른 때로.
    if existing is not None and existing.status not in REOPENABLE:
        raise already_done(existing, ("applied",), "이미 신청한 콜라보예요.")
    holding = (
        db.query(Collab, CollabParticipant)
        .join(CollabParticipant, CollabParticipant.collab_id == Collab.id)
        .filter(
            CollabParticipant.store_id == store.id,
            CollabParticipant.status.in_(HOLDING),
            Collab.status != "cancelled",
        )
        .all()
    )
    if any(_overlaps(collab, h, hp) for h, hp in holding):
        raise HTTPException(status_code=400, detail="진행 중인 콜라보와 기간이 겹쳐 신청할 수 없어요.")
    if existing is not None:
        _reopen(existing)
        existing.user_id = user.id
        _log(existing, "applied", "store", user=user)
    else:
        p = CollabParticipant(collab_id=collab.id, store_id=store.id, user_id=user.id, status="applied")
        _log(p, "applied", "store", user=user)
        db.add(p)
    db.commit()
    return _store_view(db, user, store, collab)


def withdraw(db: Session, user: User, collab_id: str, store_id: str) -> dict:
    """참여(신청) 취소 — 확정 요청 전, 모집 기간 안에만. 11-12부터 줄을 지우지 않고 "미참여"(passed)로 남긴다."""
    store = ps.own_store(db, user, store_id)
    collab = _partner_collab(db, user, collab_id)
    p = _participant(db, collab, store)
    if p is not None and p.status == "passed":
        raise already_done(p, ("withdrawn", "passed"), "취소할 신청이 없어요.")
    if p is None or p.status != "applied":
        raise HTTPException(status_code=400, detail="취소할 신청이 없어요.")
    if today_kst() > collab.recruit_end or recruit_closed(collab):
        raise HTTPException(status_code=400, detail="모집이 끝나 신청을 취소할 수 없어요. 담당자에게 알려 주세요.")
    p.status = "passed"
    p.closed_at = datetime.now(timezone.utc)
    _log(p, "withdrawn", "store", user=user)
    db.commit()
    return _store_view(db, user, store, collab)


def pass_collab(db: Session, user: User, collab_id: str, store_id: str) -> dict:
    """미참여로 답하기(2026-11-12 사용자) — 새로 열린 콜라보마다 매장이 참여 / 미참여를 고른다.
    모집 기간 안에만, 참여(신청)해 둔 것도 확정 요청 전이면 미참여로 바꾼다. 모집이 끝날 때까지 답이 없으면 무응답."""
    _ensure_agreed(user)
    store = ps.own_store(db, user, store_id)
    collab = _partner_collab(db, user, collab_id)
    today = today_kst()
    if collab.status != "published" or not (collab.recruit_start <= today <= collab.recruit_end) or recruit_closed(collab):
        raise HTTPException(status_code=400, detail="지금은 답할 수 없는 콜라보예요.")
    p = _participant(db, collab, store)
    now = datetime.now(timezone.utc)
    if p is None:
        p = CollabParticipant(collab_id=collab.id, store_id=store.id, user_id=user.id, status="passed", closed_at=now)
        _log(p, "passed", "store", user=user)
        db.add(p)
    elif p.status == "applied":
        p.status, p.closed_at = "passed", now
        _log(p, "passed", "store", user=user)
    elif p.status == "cancelled":
        # 어드민이 참여를 취소해 새 공고처럼 다시 보이는 줄(11-30) — 미참여 답으로 바꾼다(지난 칸은 비우고, 이력 106엔 남음).
        _reopen(p)
        p.status, p.closed_at, p.user_id = "passed", now, user.id
        _log(p, "passed", "store", user=user)
    elif p.status != "passed":
        raise HTTPException(status_code=400, detail="확정 요청을 받은 콜라보는 담당자에게 알려 주세요.")
    db.commit()
    return _store_view(db, user, store, collab)


def unpass(db: Session, user: User, collab_id: str, store_id: str) -> dict:
    """미참여 취소(2026-11-30 사용자) — "미참여"로 답한 것을 지워 아직 답하지 않은 상태로 되돌린다(참여 · 미참여를 다시 고른다).
    모집 기간 안에만. 줄째 지우므로 신청했다 미참여로 바꾼 매장도 처음 상태가 된다(무응답 집계도 다시 "기다림").
    어드민이 취소했던 줄(이력에 "cancelled")은 지우지 않고 취소로 되돌린다 — 이력(106)은 이어서 남기고(사용자 "안 지워지고,
    로그로 이어서"), 모집 중이면 list_for_store 가 새 공고처럼 그려 매장 화면은 똑같이 "아직 답 안 함"이 된다."""
    store = ps.own_store(db, user, store_id)
    collab = _partner_collab(db, user, collab_id)
    today = today_kst()
    if collab.status != "published" or not (collab.recruit_start <= today <= collab.recruit_end) or recruit_closed(collab):
        raise HTTPException(status_code=400, detail="모집이 끝나 미참여를 취소할 수 없어요.")
    p = _participant(db, collab, store)
    if p is None or p.status != "passed":
        raise HTTPException(status_code=400, detail="취소할 미참여 답이 없어요.")
    if any(lg.kind == "cancelled" for lg in p.logs):
        p.status = "cancelled"
        p.closed_at = datetime.now(timezone.utc)
        _log(p, "cancelled", "store", "미참여 취소", user=user)
    else:
        db.delete(p)
    db.commit()
    return _store_view(db, user, store, collab)


def _next_confirm_no(db: Session) -> str:
    prefix = f"CF-{today_kst():%Y%m%d}-"
    n = (
        db.query(func.count(CollabParticipant.id))
        .filter(CollabParticipant.confirm_no.like(f"{prefix}%"))
        .scalar()
    )
    return f"{prefix}{n + 1:04d}"


def _log(
    p: CollabParticipant, kind: str, actor: str | None, detail: str | None = None, user: User | None = None
) -> None:
    """참여 이력(106) 한 줄 — 지우지 않고 쌓는다. 새 참여 줄(아직 db.add 전)에도 붙일 수 있게 관계에 바로 단다.
    user — 매장 동작을 한 회원(126). 매장 하나에 회원이 여럿이라 다른 회원 화면에 누가 했는지 보인다."""
    p.logs.append(
        CollabParticipantLog(
            kind=kind,
            actor=actor,
            detail=detail,
            user_id=user.id if user is not None else None,
            created_at=datetime.now(timezone.utc),
        )
    )


def log_collab_cancelled(c: Collab, actor: str) -> None:
    """콜라보 자체를 취소할 때(광고주 취소 · 관리자가 광고주 대신 취소 모두 brand) — 참여 중인 매장마다 이력 한 줄.
    참여 줄 상태는 그대로 두고(확정했던 매장임을 남긴다) 매장 화면은 콜라보 상태로 "취소"를 그린다.
    매장 최근 활동 · 알림 · 참여 이력이 이 줄의 일시 · 누가를 쓴다(12-01 사용자 "제휴사 대시보드의 최근 활동과 참여이력과 알림에 남게")."""
    for p in c.participants:
        if p.status in ACTIVE:
            _log(p, "collab_cancelled", actor)


def _mark_confirmed(
    db: Session,
    p: CollabParticipant,
    confirmer: str,
    checked: int | None,
    actor: str = "admix",
    user: User | None = None,
) -> None:
    p.status = "confirmed"
    p.confirmed_at = datetime.now(timezone.utc)
    p.confirmer = confirmer[:100]
    p.checked_items = checked
    if not p.confirm_no:
        p.confirm_no = _next_confirm_no(db)
    _log(p, "confirmed", actor, f"{p.confirm_no} · {p.confirmer}", user=user)


def confirm(
    db: Session, user: User, collab_id: str, store_id: str, confirmer: str | None, checked: int | None
) -> dict:
    """최종 확정 — 확정 요청을 받은 매장이 진행 항목을 모두 확인하고 확정한다(확정서 번호가 생긴다)."""
    _ensure_not_provisional(user, "확정")
    store = ps.own_store(db, user, store_id)
    collab = _partner_collab(db, user, collab_id)
    p = _participant(db, collab, store)
    if p is not None and p.status in ("confirmed", "declined") and collab.status != "cancelled":
        raise already_done(p, ("confirmed", "declined"), "확정할 수 있는 상태가 아니에요.")
    if p is None or p.status != "requested" or collab.status == "cancelled":
        raise HTTPException(status_code=400, detail="확정할 수 있는 상태가 아니에요.")
    due = confirm_due_of(collab, p)
    if datetime.now(timezone.utc) > due:
        raise HTTPException(status_code=400, detail="확정 기한이 지났어요. 담당자에게 문의해 주세요.")
    name = (confirmer or "").strip() or (user.name or "").strip() or "매장 담당자"
    _mark_confirmed(db, p, name, checked, actor="store", user=user)
    db.commit()
    return _store_view(db, user, store, collab)


def decline_request(db: Session, user: User, collab_id: str, store_id: str, reason: str | None) -> dict:
    """최종 확정 요청 거절(2026-11-30 사용자 "거절하는 버튼도 추가해 줘 … 선택 입력으로 사유") — 확정 요청을 받은 매장이
    확정 대신 거절한다. 미참여(declined)로 닫고 사유(선택) · declined_by='store'를 남긴다. 확정 기한 안에만."""
    store = ps.own_store(db, user, store_id)
    collab = _partner_collab(db, user, collab_id)
    p = _participant(db, collab, store)
    if p is not None and p.status in ("confirmed", "declined") and collab.status != "cancelled":
        raise already_done(p, ("confirmed", "declined"), "거절할 수 있는 상태가 아니에요.")
    if p is None or p.status != "requested" or collab.status == "cancelled":
        raise HTTPException(status_code=400, detail="거절할 수 있는 상태가 아니에요.")
    due = confirm_due_of(collab, p)
    if datetime.now(timezone.utc) > due:
        raise HTTPException(status_code=400, detail="확정 기한이 지났어요. 담당자에게 문의해 주세요.")
    _set_status(db, p, "declined", actor="store", detail=(reason or "").strip()[:500] or None, user=user)
    p.picked_at = None
    p.decline_reason = (reason or "").strip()[:500] or None
    p.declined_by = "store"
    db.commit()
    return _store_view(db, user, store, collab)


def _confirmed_participant(db: Session, user: User, collab_id: str, store_id: str):
    store = ps.own_store(db, user, store_id)
    collab = _partner_collab(db, user, collab_id)
    p = _participant(db, collab, store)
    if p is None or p.status != "confirmed" or collab.status == "cancelled":
        raise HTTPException(status_code=400, detail="확정한 콜라보에서만 할 수 있어요.")
    return store, collab, p


def _check_photo_room(db: Session, p: CollabParticipant, step: str) -> None:
    n = db.query(CollabPhoto).filter(CollabPhoto.participant_id == p.id, CollabPhoto.step == step).count()
    if n >= COLLAB_PHOTO_MAX_PER_STEP:
        raise HTTPException(
            status_code=400, detail=f"한 단계에 사진은 {COLLAB_PHOTO_MAX_PER_STEP}장까지 올릴 수 있어요."
        )


def _save_photo(db: Session, p: CollabParticipant, step: str, url: str, by: str, user: User | None = None) -> None:
    """한 장 더한다. 어드민(admix) 사진은 바로 광고주에게 올리고(118), 매장(cafe) 사진은 어드민이 검토해 올릴 때까지
    광고주에겐 안 보인다."""
    published = datetime.now(timezone.utc) if by == "admix" else None
    db.add(
        CollabPhoto(
            participant_id=p.id,
            step=step,
            image_url=url,
            uploaded_by=by,
            published_at=published,
            user_id=user.id if user is not None else None,
        )
    )


# 매장이 한 점검 단계에 올릴 수 있는 사진 수.
STORE_PHOTOS_PER_STEP = 10


def upload_photo(
    db: Session, user: User, collab_id: str, store_id: str, step: str, files: list[UploadFile], replace: bool = False
) -> dict:
    """점검 사진(1~3차) 여러 장 — 점검일 당일에만 매장이 올린다(더 올리기 포함, 새 사진은 검토 대기).
    replace(올렸던 사진을 이것들로 바꾸기)는 admix가 확인해 광고주에게 올리기 전까지만."""
    if not files:
        raise HTTPException(status_code=400, detail="올릴 사진을 골라 주세요.")
    store, collab, p = _confirmed_participant(db, user, collab_id, store_id)
    check = next((k for k in (collab.checks or []) if k.get("step") == step), None)
    if check is None:
        raise HTTPException(status_code=400, detail="올릴 수 있는 사진 단계가 아니에요.")
    if check["date"] > today_kst().isoformat():
        raise HTTPException(status_code=400, detail="점검일이 되면 올릴 수 있어요.")
    if check["date"] < today_kst().isoformat():
        raise HTTPException(status_code=400, detail="점검일이 지나 사진을 올릴 수 없어요.")
    # admix가 확인해 광고주에게 올렸거나 admix가 대신 올린 단계는 바꿀 수 없다(118) — 더 올리기만.
    if replace and any(ph.step == step and ph.published_at is not None for ph in p.photos):
        raise HTTPException(status_code=409, detail="admix가 확인한 사진이라 바꿀 수 없어요.")
    own = [ph for ph in p.photos if ph.step == step and ph.uploaded_by == "cafe"]
    if len(files) + (0 if replace else len(own)) > STORE_PHOTOS_PER_STEP:
        raise HTTPException(
            status_code=400, detail=f"한 번 점검에 사진은 {STORE_PHOTOS_PER_STEP}장까지 올릴 수 있어요."
        )
    urls = [ps.upload_image(f, folder="collab", max_side=COLLAB_PHOTO_MAX_SIDE) for f in files]
    if replace:
        for ph in own:
            db.delete(ph)
    saved_from = datetime.now(timezone.utc)
    for url in urls:
        _save_photo(db, p, step, url, "cafe", user)
    db.commit()
    slack_notify.check_photos_uploaded(p.id, step, saved_from)
    return _store_view(db, user, store, collab)


def delete_own_photo(db: Session, user: User, collab_id: str, store_id: str, photo_id: str) -> dict:
    """매장이 올린 점검 사진 지우기 — admix가 확인해 광고주에게 올리기 전까지만."""
    store, collab, p = _confirmed_participant(db, user, collab_id, store_id)
    ph = next((x for x in p.photos if str(x.id) == str(photo_id)), None)
    if ph is None or ph.uploaded_by != "cafe":
        raise HTTPException(status_code=404, detail="사진을 찾을 수 없어요.")
    if ph.published_at is not None:
        raise HTTPException(status_code=409, detail="admix가 확인한 사진이라 지울 수 없어요.")
    db.delete(ph)
    db.commit()
    return _store_view(db, user, store, collab)


def restock(db: Session, user: User, collab_id: str, store_id: str) -> dict:
    store, collab, p = _confirmed_participant(db, user, collab_id, store_id)
    if p.restock_requested_at is None:
        p.restock_requested_at = datetime.now(timezone.utc)
        p.restock_user_id = user.id
        db.commit()
    return _store_view(db, user, store, collab)


def read_notice(db: Session, user: User, collab_id: str, store_id: str, notice_id: str) -> dict:
    store = ps.own_store(db, user, store_id)
    collab = _partner_collab(db, user, collab_id)
    p = _participant(db, collab, store)
    if p is not None and notice_id not in (p.read_notice_ids or []):
        p.read_notice_ids = [*(p.read_notice_ids or []), notice_id]
        # 어드민 공지 칸에서 누가 언제 확인했는지 보게(108).
        n = next((x for x in collab.notices if str(x.id) == notice_id), None)
        if n is not None:
            db.add(
                CollabNoticeRead(
                    notice_id=n.id, participant_id=p.id, read_at=datetime.now(timezone.utc), user_id=user.id
                )
            )
        db.commit()
    return {"ok": True}


# ── 어드민 ─────────────────────────────────────────────────────────────


def phase_of(c: Collab, today: date | None = None) -> str:
    """어드민 목록 단계 — draft 비공개 · scheduled 모집 전 · recruiting 모집 중 · selecting 마감~진행 확정
    · preparing 진행 확정~설치 전 · running 설치~철수 · done 완료 · cancelled 취소.
    완료는 철수 기록(119)으로 — 확정 매장이 모두 철수하면 철수일 전이어도 완료, 철수 안 한 확정 매장이 남으면
    철수일이 지나도 진행 중. 확정 매장이 없으면 철수일로."""
    today = today or today_kst()
    if c.status == "draft":
        return "draft"
    if c.status == "cancelled":
        return "cancelled"
    # 모집을 마감했으면(진행 확정 · 어드민) 기간이 남아도 모집 전 · 모집 중이 아니다.
    closed = recruit_closed(c)
    if today < c.recruit_start and not closed:
        return "scheduled"
    if today <= c.recruit_end and not closed:
        return "recruiting"
    if today < c.install_date:
        return "preparing" if c.brand_contract is not None else "selecting"
    confirmed = [p for p in c.participants if p.status == "confirmed"]
    if confirmed:
        return "done" if all(p.removed_at is not None for p in confirmed) else "running"
    return "running" if today <= c.removal_date else "done"


def _counts(db: Session, collab_ids: list) -> dict:
    out: dict = {}
    if not collab_ids:
        return out
    for cid, status, n in (
        db.query(CollabParticipant.collab_id, CollabParticipant.status, func.count(CollabParticipant.id))
        .filter(CollabParticipant.collab_id.in_(collab_ids))
        .group_by(CollabParticipant.collab_id, CollabParticipant.status)
    ):
        out.setdefault(cid, {s: 0 for s in PARTICIPANT_STATUSES})[status] = n
    return out


def admin_serialize(c: Collab, counts: dict | None = None) -> dict:
    counts = counts or {s: 0 for s in PARTICIPANT_STATUSES}
    return dict(
        id=str(c.id),
        brandName=c.brand_name,
        brandImageUrl=c.brand_image_url,
        title=c.title,
        summary=c.summary,
        type=c.collab_type,
        recruitStart=_d(c.recruit_start),
        recruitEnd=_d(c.recruit_end),
        # 모집 마감 시각(111) — 진행 확정 · 어드민 마감. 비면 모집 기간대로.
        recruitClosedAt=_iso(c.recruit_closed_at),
        # 진행 확정한 때 — 광고주 계약서 줄을 만든 때. 진행 확정 전이거나 모집을 다시 열어 되돌렸으면 None.
        proceededAt=_iso(c.brand_contract.created_at) if c.brand_contract is not None else None,
        confirmDue=_iso(c.confirm_due),
        # 확정 마감 시각(121) — 비면 매장 확정 기한까지 받는다.
        confirmClosedAt=_iso(c.confirm_closed_at),
        installDate=_d(c.install_date),
        startDate=_d(c.start_date),
        endDate=_d(c.end_date),
        removalDate=_d(c.removal_date),
        checks=list(c.checks or []),
        task=c.task,
        items=list(c.items or []),
        space=c.space,
        quantity=c.quantity,
        benefit=c.benefit,
        benefitWhen=c.benefit_when,
        checkPhoto=c.check_photo,
        staffScript=c.staff_script,
        targetStores=c.target_stores,
        minStores=c.min_stores,
        status=c.status,
        phase=phase_of(c),
        # 테스트 콜라보(125) — 고른 제휴사 회원 id. 보통 콜라보는 None.
        testUserIds=list(c.test_user_ids) if c.test_user_ids is not None else None,
        adminMemo=c.admin_memo,
        counts=counts,
        createdAt=_iso(c.created_at),
        updatedAt=_iso(c.updated_at),
    )


def admin_list(
    db: Session, *, phase: str | None = None, keyword: str | None = None, page: int = 1, page_size: int = 20
) -> tuple[int, list[dict]]:
    q = db.query(Collab)
    kw = (keyword or "").strip()
    if kw:
        like = f"%{kw}%"
        q = q.filter(or_(Collab.brand_name.ilike(like), Collab.title.ilike(like)))
    rows = q.order_by(Collab.recruit_start.desc(), Collab.created_at.desc()).all()
    if phase:
        today = today_kst()
        # ended — 콜라보 결과(완료 · 취소)를 한 번에.
        wanted = ("done", "cancelled") if phase == "ended" else (phase,)
        rows = [c for c in rows if phase_of(c, today) in wanted]
    total = len(rows)
    rows = rows[(max(page, 1) - 1) * page_size : max(page, 1) * page_size]
    ids = [c.id for c in rows]
    counts = _counts(db, ids)
    # 결과 보고서 파일 수(086) — 콜라보 결과 목록 칸.
    files = dict(
        db.query(CollabReportFile.collab_id, func.count(CollabReportFile.id))
        .filter(CollabReportFile.collab_id.in_(ids))
        .group_by(CollabReportFile.collab_id)
        .all()
    ) if ids else {}
    out = []
    for c in rows:
        row = admin_serialize(c, counts.get(c.id))
        row["reportFileCount"] = files.get(c.id, 0)
        out.append(row)
    return total, out


def admin_results(
    db: Session, *, phase: str | None = None, keyword: str | None = None, page: int = 1, page_size: int = 20
) -> tuple[int, list[dict]]:
    """콜라보 진행 결과 탭 — 끝난 콜라보(완료 · 취소)와 모집 전에 취소한 의뢰를 한 목록에.
    의뢰는 매장 모집을 열기 전에 취소하면 콜라보가 없어서, 의뢰 줄로 따로 넣는다(kind="request").
    phase — done(완료) · cancelled(취소, 의뢰 취소 포함) · 비우면 둘 다. 끝난 때(완료는 철수, 취소는 취소한 때)가 늦은 것부터."""
    from src.models.advertiser_collab_request import AdvertiserCollabRequest
    from src.models.collab_contract import CollabDeal

    if phase not in (None, "", "done", "cancelled"):
        raise HTTPException(status_code=400, detail="단계를 확인해 주세요.")
    today = today_kst()
    kw = (keyword or "").strip()
    like = f"%{kw}%"

    q = db.query(Collab)
    if kw:
        q = q.filter(or_(Collab.brand_name.ilike(like), Collab.title.ilike(like)))
    wanted = (phase,) if phase else ("done", "cancelled")
    collabs = [c for c in q.all() if phase_of(c, today) in wanted]
    deals = (
        {d.collab_id: d for d in db.query(CollabDeal).filter(CollabDeal.collab_id.in_([c.id for c in collabs])).all()}
        if collabs
        else {}
    )

    rows: list[tuple[date, datetime, Collab | AdvertiserCollabRequest]] = []
    for c in collabs:
        deal = deals.get(c.id)
        if c.status == "cancelled":
            at = (deal.cancelled_at if deal else None) or c.updated_at
            rows.append((at.astimezone(KST).date(), at, c))
        else:
            # 완료는 마지막 매장 철수 기록(119) — 확정 매장이 없으면 철수일.
            removed = [p.removed_at for p in c.participants if p.status == "confirmed" and p.removed_at is not None]
            at = max(removed) if removed else datetime.combine(c.removal_date, time.max, tzinfo=KST)
            rows.append((at.astimezone(KST).date(), at, c))
    if phase != "done":
        rq = db.query(AdvertiserCollabRequest).filter(
            AdvertiserCollabRequest.status == "cancelled", AdvertiserCollabRequest.collab_id.is_(None)
        )
        reqs = rq.all()
        if kw:
            # 캠페인 이름은 마지막 차수 값 — 차수에서 바꿨을 수 있어 Python 에서 거른다.
            low = kw.lower()
            reqs = [
                r
                for r in reqs
                if low in (r.brand_name or "").lower()
                or low in (collab_request_service._latest_content(r).get("title") or "").lower()
            ]
        for r in reqs:
            at = r.cancelled_at or r.updated_at
            rows.append((at.astimezone(KST).date(), at, r))
    rows.sort(key=lambda x: (x[0], x[1]), reverse=True)
    total = len(rows)
    rows = rows[(max(page, 1) - 1) * page_size : max(page, 1) * page_size]

    ids = [x.id for _, _, x in rows if isinstance(x, Collab)]
    counts = _counts(db, ids)
    files = (
        dict(
            db.query(CollabReportFile.collab_id, func.count(CollabReportFile.id))
            .filter(CollabReportFile.collab_id.in_(ids))
            .group_by(CollabReportFile.collab_id)
            .all()
        )
        if ids
        else {}
    )
    out = []
    for _, at, x in rows:
        if isinstance(x, Collab):
            deal = deals.get(x.id)
            cancelled = x.status == "cancelled"
            # 취소한 쪽 — 127 전 광고주 취소는 cancelled_by 가 비어 있고, 거래 줄 없이 취소된 건 예전 어드민 수정 화면.
            by = None
            if cancelled:
                by = (deal.cancelled_by if deal else None) or (
                    "advertiser" if deal is not None and deal.cancelled_at is not None else "admix"
                )
            out.append(
                dict(
                    kind="collab",
                    id=str(x.id),
                    phase=phase_of(x, today),
                    title=x.title,
                    brandName=x.brand_name,
                    brandImageUrl=x.brand_image_url,
                    type=x.collab_type,
                    startDate=_d(x.start_date),
                    endDate=_d(x.end_date),
                    removalDate=_d(x.removal_date),
                    confirmedStores=(counts.get(x.id) or {}).get("confirmed", 0),
                    targetStores=x.target_stores,
                    reportFileCount=files.get(x.id, 0),
                    cancelledAt=_iso(at) if cancelled else None,
                    cancelledBy=by,
                )
            )
        else:
            content = collab_request_service._latest_content(x)
            out.append(
                dict(
                    kind="request",
                    id=str(x.id),
                    phase="cancelled",
                    title=content.get("title") or x.title,
                    brandName=x.brand_name,
                    brandImageUrl=collab_request_service.brand_image(x),
                    type=None,
                    startDate=content.get("startDate"),
                    endDate=content.get("endDate"),
                    removalDate=None,
                    confirmedStores=0,
                    targetStores=content.get("targetStores"),
                    reportFileCount=0,
                    cancelledAt=_iso(at),
                    cancelledBy=x.cancelled_by or "advertiser",
                    # 확정한 뒤 모집 전에 취소했나 — 확정 전이면 의뢰 단계에서 취소.
                    confirmedBefore=x.confirmed_at is not None,
                )
            )
    return total, out


# 대시보드 콜라보 일정 달력 — 한 번에 볼 수 있는 기간(달력 한 장은 6주, 앞뒤 여유).
CALENDAR_MAX_DAYS = 100


def admin_calendar(db: Session, start: date, end: date) -> list[dict]:
    """콜라보 일정 달력(어드민 대시보드) — 모집 시작 ~ 철수일이 [start, end] 와 겹치는 콜라보.
    취소는 뺀다. 확정 마감(confirm_due, 시각)은 한국 날짜로 바꿔 준다 — 비었으면 다른 화면과 같은 기본값(_default_confirm_due).
    실제로 일어난 날도 함께 — 모집 마감한 날(recruitClosedOn) · 진행 확정한 날(proceededOn, 광고주 계약서 줄을 만든 때).
    달력은 이 날로 모집 · 검토 막대를 앞당긴다. 모집 시작 순."""
    if end < start:
        raise HTTPException(status_code=400, detail="기간을 확인해 주세요.")
    if (end - start).days > CALENDAR_MAX_DAYS:
        raise HTTPException(status_code=400, detail=f"한 번에 {CALENDAR_MAX_DAYS}일까지 볼 수 있어요.")
    # 방문 안내가 철수일 뒤로 잡혀도 그 달에 보이게 — 기간 안에 방문이 있는 콜라보도 함께.
    start_at = datetime.combine(start, time.min, tzinfo=KST)
    visited = db.query(CollabParticipant.collab_id).filter(
        CollabParticipant.status == "confirmed",
        or_(CollabParticipant.install_visit_at >= start_at, CollabParticipant.removal_visit_at >= start_at),
    )
    rows = (
        db.query(Collab)
        .options(selectinload(Collab.participants).joinedload(CollabParticipant.store))
        .filter(
            Collab.status != "cancelled",
            Collab.recruit_start <= end,
            or_(Collab.removal_date >= start, Collab.id.in_(visited)),
        )
        .order_by(Collab.recruit_start, Collab.created_at)
        .all()
    )
    from src.models.collab_contract import CollabContract

    today = today_kst()
    proceeded = (
        dict(
            db.query(CollabContract.collab_id, CollabContract.created_at)
            .filter(CollabContract.collab_id.in_([c.id for c in rows]), CollabContract.party == "brand")
            .all()
        )
        if rows
        else {}
    )

    def kst_day(t: datetime | None) -> str | None:
        return _d(t.astimezone(KST).date()) if t else None

    return [
        dict(
            id=str(c.id),
            brandName=c.brand_name,
            title=c.title,
            status=c.status,
            phase=phase_of(c, today),
            recruitStart=_d(c.recruit_start),
            recruitEnd=_d(c.recruit_end),
            recruitClosedOn=kst_day(c.recruit_closed_at),
            proceededOn=kst_day(proceeded.get(c.id)),
            confirmDue=_d(confirm_due_of(c).astimezone(KST).date()),
            installDate=_d(c.install_date),
            startDate=_d(c.start_date),
            endDate=_d(c.end_date),
            removalDate=_d(c.removal_date),
            # 확정 매장마다 보낸 설치 · 철수 방문(118) — 모두 보냈으면 달력이 콜라보 설치일 · 철수일 대신 방문일을 쓴다.
            confirmedStores=sum(p.status == "confirmed" for p in c.participants),
            visits=[
                dict(
                    kind=kind,
                    at=_iso(at),
                    storeName=p.store.name if p.store else None,
                )
                for p in c.participants
                if p.status == "confirmed"
                for kind, at in (("install", p.install_visit_at), ("removal", p.removal_visit_at))
                if at is not None
            ],
        )
        for c in rows
    ]


_CHECK_NO = {"check1": 1, "check2": 2, "check3": 3}


def _milestones(c: Collab) -> list[tuple[date, str]]:
    """콜라보 일정 — (날짜, 이름) 날짜순. 확정 기한이 비었으면 다른 화면과 같은 기본값.
    이미 지난 일은 뺀다 — 모집을 마감했으면 모집 시작 · 마감, 진행을 확정했으면 최종 확정 기한까지."""
    due = confirm_due_of(c).astimezone(KST).date()
    out = []
    if not recruit_closed(c):
        out += [(c.recruit_start, "모집 시작"), (c.recruit_end, "모집 마감")]
    if c.brand_contract is None:
        out.append((due, "최종 확정 기한"))
    out += [(c.install_date, "설치"), (c.start_date, "콜라보 시작")]
    for k in c.checks or make_checks(c.start_date, c.end_date):
        out.append((date.fromisoformat(k["date"]), f"{_CHECK_NO.get(k['step'], '')}차 점검 사진"))
    out += [(c.end_date, "콜라보 끝"), (c.removal_date, "철수")]
    return sorted(out, key=lambda x: x[0])


def admin_progress(db: Session) -> list[dict]:
    """콜라보 진행(어드민 "콜라보 관리 → 콜라보 진행", 2026-11-12 사용자) — 끝나지 않은 콜라보(비공개 ~ 진행 중)마다
    다음 일정과 확정 매장의 설치 사진 · 늦은 점검 사진 · 재입고 요청 수. 준비할 것(진행 항목 prep)은 items 에 있다.
    다음 일정이 가까운 순, 비공개는 맨 뒤."""
    today = today_kst()
    rows = [
        c
        for c in db.query(Collab).filter(Collab.status != "cancelled").all()
        if phase_of(c, today) in PROGRESS_PHASES
    ]
    if not rows:
        return []
    ids = [c.id for c in rows]
    counts = _counts(db, ids)
    confirmed: dict = {}
    for p in (
        db.query(CollabParticipant)
        .options(selectinload(CollabParticipant.photos))
        .filter(CollabParticipant.collab_id.in_(ids), CollabParticipant.status == "confirmed")
    ):
        confirmed.setdefault(p.collab_id, []).append(p)
    # 매장 응답(참여 · 미참여 · 아직) — 답할 수 있는 매장 전부 기준(11-12 사용자).
    stores = db.query(PartnersStore).options(selectinload(PartnersStore.members).joinedload(PartnersStoreMember.user)).all()
    tally: dict = {}
    for store_rows in _store_responses(db, stores).values():
        for rc, kind, _ in store_rows:
            if rc.id in ids:
                tally.setdefault(rc.id, {k: 0 for k in RESPONSE_KINDS})[kind] += 1
    out = []
    for c in rows:
        due_steps = [
            k["step"] for k in (c.checks or make_checks(c.start_date, c.end_date)) if k["date"] <= today.isoformat()
        ]
        installed = photo_due = restock = removal_due = 0
        for p in confirmed.get(c.id, []):
            done = {ph.step for ph in p.photos}
            installed += "install" in done
            photo_due += any(step not in done for step in due_steps)
            restock += p.restock_requested_at is not None
            # 철수 기록(119) — 철수 방문일(없으면 콜라보 철수일)이 됐는데 아직 철수 완료를 안 적은 매장.
            removal_day = p.removal_visit_at.astimezone(KST).date() if p.removal_visit_at else c.removal_date
            removal_due += p.removed_at is None and today >= removal_day
        nxt = next(((d, label) for d, label in _milestones(c) if d >= today), None)
        row = admin_serialize(c, counts.get(c.id))
        row["progress"] = dict(
            nextDate=_d(nxt[0]) if nxt else None,
            nextLabel=nxt[1] if nxt else None,
            installed=installed,
            photoDue=photo_due,
            restock=restock,
            removalDue=removal_due,
            responses=tally.get(c.id, {k: 0 for k in RESPONSE_KINDS}),
        )
        out.append((c.status == "draft", nxt[0] if nxt else date.max, row))
    out.sort(key=lambda x: (x[0], x[1]))
    return [row for _, _, row in out]


# ── 매장별 콜라보 응답(2026-11-12 사용자) ────────────────────────────────
# 새로 열린 콜라보마다 매장이 참여 / 미참여로 답한다. 모집 기간이 끝날 때까지 답이 없으면 무응답.
#   joined 참여(신청한 적 있음 — 그 뒤 확정 · 미선정 · 취소여도) · passed 미참여(미참여 답 · 확정 요청 거절 · 관리자 미참여 처리)
#   · silent 무응답 · waiting 아직 모집 중이라 답 기다림
# 묻지 않은 콜라보는 세지 않는다: 비공개 · 취소, 매장이 답할 수 있게 되기 전(매장 등록 · 회원 협약 중 늦은 날)에 모집이 끝남,
# 기간이 겹치는 다른 콜라보를 확정 요청 · 확정해 둬서 신청할 수 없었음(blocked).
RESPONSE_KINDS = ("joined", "passed", "silent", "waiting")


def _answerable_since(store: PartnersStore) -> date | None:
    """이 매장이 콜라보 참여 여부를 답할 수 있게 된 날(KST). 협약한 연결 회원이 없으면 None.
    예전 연결은 연결한 때가 남지 않아 매장 등록일 · 협약일 중 늦은 날로 보고, 연결 회원이 여럿이면(094) 가장 이른 날."""
    days = [
        max(u.partner_agreed_at, store.created_at).astimezone(KST).date()
        for u in store.member_users
        if u.partner_agreed_at is not None
    ]
    return min(days) if days else None


def _store_responses(db: Session, stores: list[PartnersStore]) -> dict:
    """매장마다 [(콜라보, 응답, 참여 줄)] — 응답은 RESPONSE_KINDS. 모집 시작이 늦은 콜라보부터."""
    out: dict = {s.id: [] for s in stores}
    if not stores:
        return out
    today = today_kst()
    collabs = (
        db.query(Collab)
        .filter(Collab.status != "draft")
        .order_by(Collab.recruit_start.desc(), Collab.created_at.desc())
        .all()
    )
    by_id = {c.id: c for c in collabs}
    parts = db.query(CollabParticipant).filter(CollabParticipant.store_id.in_([s.id for s in stores])).all()
    mine = {(p.store_id, p.collab_id): p for p in parts}
    holding: dict = {}
    for p in parts:
        c = by_id.get(p.collab_id)
        if c is not None and p.status in HOLDING and c.status != "cancelled":
            holding.setdefault(p.store_id, []).append((c, p))
    for s in stores:
        since = _answerable_since(s)
        for c in collabs:
            p = mine.get((s.id, c.id))
            if p is not None:
                out[s.id].append((c, "passed" if p.status in ("passed", "declined") else "joined", p))
                continue
            if c.status != "published" or since is None or since > c.recruit_end or today < c.recruit_start:
                continue
            if not c.open_to_store(s):
                continue
            if any(h.id != c.id and _overlaps(c, h, hp) for h, hp in holding.get(s.id, [])):
                continue
            # 모집을 마감했으면(진행 확정 · 어드민) 기다리지 않고 무응답.
            out[s.id].append((c, "waiting" if today <= c.recruit_end and not recruit_closed(c) else "silent", None))
    return out


def _response_counts(rows: list) -> dict:
    counts = {k: 0 for k in RESPONSE_KINDS}
    for _, kind, _ in rows:
        counts[kind] += 1
    return counts


def _list_counts(rows: list) -> dict:
    """어드민 매장 목록 "콜라보 응답" — 매장 상세와 같은 기준으로 참여 수를 더한다.
    participated 참여 = 확정까지 된 것(확정 뒤 콜라보가 취소돼도 센다). 신청만 하고 확정 전에 끝난 것은 빼고."""
    counts = _response_counts(rows)
    counts["participated"] = sum(1 for _, kind, p in rows if kind == "joined" and p is not None and p.status == "confirmed")
    return counts


def attach_store_responses(db: Session, items: list[dict]) -> None:
    """어드민 매장 목록 줄마다 collabResponses{joined, passed, silent, waiting, participated}를 붙인다."""
    ids = []
    for it in items:
        try:
            ids.append(uuid.UUID(str(it["id"])))
        except (KeyError, ValueError):
            pass
    stores = (
        db.query(PartnersStore).options(selectinload(PartnersStore.members).joinedload(PartnersStoreMember.user)).filter(PartnersStore.id.in_(ids)).all()
        if ids
        else []
    )
    responses = _store_responses(db, stores)
    for it in items:
        try:
            sid = uuid.UUID(str(it["id"]))
        except (KeyError, ValueError):
            continue
        it["collabResponses"] = _list_counts(responses.get(sid, []))


def admin_store_collabs(db: Session, store_id: str) -> dict:
    """어드민 매장 상세 "콜라보 참여" — 참여 · 미참여 · 무응답 수와 콜라보별 기록(참여한 것은 결과까지)."""
    try:
        store = (
            db.query(PartnersStore)
            .options(selectinload(PartnersStore.members).joinedload(PartnersStoreMember.user))
            .filter(PartnersStore.id == uuid.UUID(str(store_id)))
            .first()
        )
    except ValueError:
        store = None
    if store is None:
        raise HTTPException(status_code=404, detail="매장을 찾을 수 없어요.")
    rows = _store_responses(db, [store])[store.id]
    today = today_kst()
    items = []
    for c, kind, p in rows:
        items.append(
            dict(
                collabId=str(c.id),
                brandName=c.brand_name,
                title=c.title,
                phase=phase_of(c, today),
                recruitStart=_d(c.recruit_start),
                recruitEnd=_d(c.recruit_end),
                startDate=_d(c.start_date),
                endDate=_d(c.end_date),
                response=kind,
                status=p.status if p else None,
                appliedAt=_iso(p.applied_at) if p and kind == "joined" else None,
                answeredAt=_iso(p.closed_at) if p and kind == "passed" else None,
                # 미참여(declined) 중 매장이 확정 요청을 거절한 것 — 나머지는 관리자 미참여 처리 · 확정 마감.
                declinedByStore=bool(p and p.status == "declined" and p.declined_by == "store"),
                confirmNo=p.confirm_no if p else None,
            )
        )
    since = _answerable_since(store)
    return dict(counts=_response_counts(rows), since=_d(since) if since else None, items=items)


def _parse_date(v, label: str) -> date:
    if isinstance(v, date):
        return v
    try:
        return date.fromisoformat(str(v)[:10])
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail=f"{label} 날짜를 확인해 주세요.") from None


def _clean_items(items) -> list[dict]:
    out = []
    for it in items or []:
        label = str((it or {}).get("label") or "").strip()[:40]
        note = str((it or {}).get("note") or "").strip()[:200]
        prep = (it or {}).get("prep")
        if label:
            row = {"label": label, "note": note}
            # 누가 준비하나(광고주 의뢰서와 같은 값) — admix 면 콜라보 진행 화면 "admix 제작"에 모인다.
            if prep in ITEM_PREPS:
                row["prep"] = prep
            out.append(row)
    return out


def _txt(v, n: int | None = None) -> str | None:
    v = str(v or "").strip()
    return (v[:n] if n else v) or None


def _apply_collab(c: Collab, data: dict) -> None:
    # 기획안에서 고른 점검일(중간 보고)은 콜라보를 고쳐도 남긴다 — 기간이 바뀌면 그 안에 남는 날만. 기본(50% 날)이던
    # 점검일은 고른 게 아니라 바뀐 기간으로 다시 센다.
    was_checks = [k.get("date") for k in (c.checks or [])]
    if c.start_date and c.end_date and was_checks == [k["date"] for k in make_checks(c.start_date, c.end_date)]:
        was_checks = []
    for key, label, n in (("brand_name", "브랜드", 100), ("title", "콜라보 이름", 200)):
        if key in data:
            v = _txt(data[key], n)
            if not v:
                raise HTTPException(status_code=400, detail=f"{label}을(를) 적어 주세요.")
            setattr(c, key, v)
    for key, n in (
        ("brand_image_url", 500),
        ("space", 200),
        ("benefit", 200),
        ("benefit_when", 100),
        ("check_photo", 200),
    ):
        if key in data:
            setattr(c, key, _txt(data[key], n))
    for key in ("summary", "task", "staff_script", "admin_memo"):
        if key in data:
            setattr(c, key, _txt(data[key]))
    if "test_user_ids" in data:
        ids = data["test_user_ids"]
        c.test_user_ids = [str(x) for x in ids] if ids is not None else None
    if "collab_type" in data:
        if data["collab_type"] not in COLLAB_TYPES:
            raise HTTPException(status_code=400, detail="준비형 · 제작형 중에서 골라 주세요.")
        c.collab_type = data["collab_type"]
    if "status" in data:
        if data["status"] not in COLLAB_STATUSES:
            raise HTTPException(status_code=400, detail="상태를 다시 골라 주세요.")
        # 취소는 상세의 "취소하기"(광고주 대신 취소 · 매장 알림)로만 — 수정으로 취소하거나 취소를 되돌리지 않는다.
        if data["status"] != c.status and "cancelled" in (data["status"], c.status):
            raise HTTPException(
                status_code=400,
                detail="취소한 콜라보는 상태를 바꿀 수 없어요."
                if c.status == "cancelled"
                else "취소는 콜라보 상세의 '취소하기'로 해 주세요.",
            )
        c.status = data["status"]
    if "items" in data:
        c.items = _clean_items(data["items"])
    if "quantity" in data:
        q = data["quantity"]
        c.quantity = int(q) if q not in (None, "") else None
    if "target_stores" in data:
        n = int(data["target_stores"] or 0)
        if n < 1:
            raise HTTPException(status_code=400, detail="목표 매장 수는 1곳 이상이어야 해요.")
        c.target_stores = n
    # 최소 매장 수(109, 12-01) — 비우면 정하지 않음. 목표보다 많을 수 없다.
    if "min_stores" in data:
        m = data["min_stores"]
        m = int(m) if m not in (None, "") else None
        if m is not None and m < 1:
            raise HTTPException(status_code=400, detail="최소 매장 수는 1곳 이상이어야 해요.")
        c.min_stores = m
    if c.min_stores is not None and c.min_stores > c.target_stores:
        raise HTTPException(status_code=400, detail="최소 매장 수는 목표 매장 수보다 많을 수 없어요.")
    labels = {
        "recruit_start": "모집 시작",
        "recruit_end": "모집 마감",
        "start_date": "콜라보 시작",
        "end_date": "콜라보 종료",
        "install_date": "설치",
        "removal_date": "철수",
    }
    for key, label in labels.items():
        if key in data and data[key] not in (None, ""):
            setattr(c, key, _parse_date(data[key], label))
    for key in ("recruit_start", "recruit_end", "start_date", "end_date"):
        if getattr(c, key) is None:
            raise HTTPException(status_code=400, detail=f"{labels[key]} 날짜를 적어 주세요.")
    # 설치는 시작 전날, 철수는 종료 다음 날이 기본.
    if c.install_date is None or ("start_date" in data and not data.get("install_date")):
        c.install_date = c.start_date - timedelta(days=1)
    if c.removal_date is None or ("end_date" in data and not data.get("removal_date")):
        c.removal_date = c.end_date + timedelta(days=1)
    if c.recruit_start > c.recruit_end:
        raise HTTPException(status_code=400, detail="모집 마감이 모집 시작보다 빨라요.")
    if c.start_date > c.end_date:
        raise HTTPException(status_code=400, detail="콜라보 종료가 시작보다 빨라요.")
    if c.install_date > c.start_date or c.removal_date < c.end_date:
        raise HTTPException(status_code=400, detail="설치는 시작일까지, 철수는 종료일 뒤로 잡아 주세요.")
    if c.recruit_end >= c.install_date:
        raise HTTPException(status_code=400, detail="모집 마감은 설치일보다 앞이어야 해요.")
    if "confirm_due" in data:
        v = data["confirm_due"]
        if v in (None, ""):
            c.confirm_due = None
        else:
            try:
                dt = v if isinstance(v, datetime) else datetime.fromisoformat(str(v))
            except ValueError:
                raise HTTPException(status_code=400, detail="최종 확정 기한을 확인해 주세요.") from None
            # 날짜만 본다 — 시각을 보내도 그날 밤 12시까지.
            dt = dt if dt.tzinfo else dt.replace(tzinfo=KST)
            c.confirm_due = confirm_due_at(dt.astimezone(KST).date())
    # 모집 마감 · 다시 열기 — 다시 열면 오늘이 모집 기간 안이어야 매장이 답할 수 있다.
    if "recruit_closed" in data and data["recruit_closed"] is not None:
        from sqlalchemy.orm import object_session

        from src.services import collab_contract_service as ccs

        db = object_session(c)
        period = f"모집 {c.recruit_start:%m.%d} ~ {c.recruit_end:%m.%d}"
        if data["recruit_closed"]:
            if c.recruit_closed_at is None:
                ccs.add_event(db, c, "recruit_closed", "admix", period)
            c.recruit_closed_at = c.recruit_closed_at or datetime.now(timezone.utc)
        else:
            if c.recruit_closed_at is not None and today_kst() > c.recruit_end:
                raise HTTPException(status_code=400, detail="모집을 다시 열려면 모집 마감일을 오늘 이후로 늘려 주세요.")
            if c.recruit_closed_at is not None:
                # 다시 열면 진행 확정도 되돌린다 — 다시 진행 확정할 때까지 계약 · 입금은 진행 전.
                reset = ccs.reset_proceed(db, c)
                ccs.add_event(db, c, "recruit_reopened", "admix", f"{period} · 진행 확정 취소" if reset else period)
            c.recruit_closed_at = None
    if c.confirm_due is not None and c.confirm_due.astimezone(KST).date() < c.recruit_end:
        raise HTTPException(status_code=400, detail="매장 확정 기한은 모집 마감일보다 빠를 수 없어요.")
    # 확정 마감 · 다시 받기(121) — 모집과 따로. 마감하면 답하지 않은 확정 요청은 미참여, 다시 받으려면 기한이 오늘 이후여야.
    if "confirm_closed" in data and data["confirm_closed"] is not None:
        from sqlalchemy.orm import object_session

        from src.services import collab_contract_service as ccs

        db = object_session(c)
        if data["confirm_closed"]:
            if c.confirm_closed_at is None:
                n = _decline_waiting(db, c)
                c.confirm_closed_at = datetime.now(timezone.utc)
                ccs.add_event(db, c, "confirm_closed", "admix", f"{n}곳 미참여" if n else None)
        elif c.confirm_closed_at is not None:
            due = c.confirm_due or _default_confirm_due(c)
            if datetime.now(timezone.utc) > due:
                raise HTTPException(
                    status_code=400, detail="확정을 다시 받으려면 매장 확정 기한을 오늘 이후로 늘려 주세요."
                )
            c.confirm_closed_at = None
            ccs.add_event(db, c, "confirm_reopened", "admix", f"기한 {due.astimezone(KST):%m.%d}")
    # 점검일 — 기획안에서 고른 중간 보고 날(check_dates, 모집 시작 때 넘어온다)이 있으면 그날들, 없으면 지금 점검일 중
    # 기간 안에 남는 날, 그것도 없으면 50% 날.
    chosen = data["check_dates"] if "check_dates" in data else was_checks
    c.checks = make_checks(c.start_date, c.end_date, chosen)


def _test_users(db: Session, c: Collab) -> list[dict] | None:
    """테스트 콜라보의 고른 회원(이름 · 고유번호 · 이메일) — 어드민 상세 표시용. 보통 콜라보는 None."""
    if c.test_user_ids is None:
        return None
    ids = [uuid.UUID(x) for x in c.test_user_ids]
    users = {str(u.id): u for u in db.query(User).filter(User.id.in_(ids or [uuid.uuid4()])).all()}
    out = []
    for x in c.test_user_ids:
        u = users.get(x)
        if u is not None:
            out.append(dict(id=x, name=u.name, partnerCode=u.partner_code, email=u.email))
    return out


def _detail(db: Session, c: Collab) -> dict:
    out = admin_serialize(c, _counts(db, [c.id]).get(c.id))
    rank, _ = _ranks(db, [c.id])
    parts = (
        db.query(CollabParticipant)
        .options(
            joinedload(CollabParticipant.store)
            .selectinload(PartnersStore.members)
            .joinedload(PartnersStoreMember.user),
            selectinload(CollabParticipant.photos),
            selectinload(CollabParticipant.logs),
        )
        .filter(CollabParticipant.collab_id == c.id)
        .order_by(CollabParticipant.applied_at, CollabParticipant.id)
        .all()
    )
    out["participants"] = [_admin_participant(c, p, rank.get(p.id)) for p in parts]
    out["testUsers"] = _test_users(db, c)
    # reads = 확인한 매장(참여 줄 id · 때, 108) — 받는 매장(확정)과 견줘 어드민이 확인 · 안 확인을 본다.
    out["notices"] = [
        dict(
            id=str(n.id),
            title=n.title,
            body=n.body,
            author=n.author,
            createdAt=_iso(n.created_at),
            reads=[dict(participantId=str(r.participant_id), at=_iso(r.read_at)) for r in n.reads],
        )
        for n in c.notices
    ]
    out["reportFiles"] = [_report_file(f) for f in c.report_files]
    out["reportNote"] = c.report_note
    out["advertiserLog"] = _advertiser_log(db, c, parts)
    out["storeChanges"] = _store_changes(db, c)
    # 이 콜라보를 연 의뢰 — 상세 "의뢰서" 탭이 그 의뢰서 · 기획안 차수를 읽는다(어드민이 바로 만든 콜라보는 없음).
    from src.models.advertiser_collab_request import AdvertiserCollabRequest

    req = (
        db.query(AdvertiserCollabRequest.id, AdvertiserCollabRequest.code)
        .filter(AdvertiserCollabRequest.collab_id == c.id)
        .first()
    )
    out["requestId"] = str(req.id) if req else None
    out["requestCode"] = req.code if req else None
    # 검토 대기 점검 사진 수(118) — 참여 매장 탭 숫자.
    out["photoReview"] = collab_photo_review_count(c)
    return out


# 광고주 기록(12-01 사용자 "광고주의 로그를 찍어줘. 상태 변경, 확정, 등등") — 서버에 남는 광고주 행동만 시간순.
# 이어진 의뢰: 의뢰서 보냄(광고주가 쓴 것만) · 광고주가 고쳐 보낸 기획안 차수 · 기획안 확정(admix 대리 확정도 표시) · 광고주 취소.
# 매장: 참여 이력(106) 중 actor brand — 확정 요청 보내기(requested) · 빼기(unpicked) · 예전 제외(declined) · 예전 고름(picked)
# · 확정 요청 취소(unrequested, 매장은 신청으로 돌아감).
# 계약 · 입금(110, admix-9f): 진행 여부 답 · 진행 확정 · 광고주 계약서 올림/원본 직접 전달 · 광고주 취소 · 입금 확인(admix).
_BRAND_STORE_KINDS = ("requested", "unpicked", "declined", "picked", "unrequested")


def _advertiser_log(db: Session, c: Collab, parts: list[CollabParticipant]) -> list[dict]:
    from src.models.advertiser_collab_request import AdvertiserCollabRequest

    out: list[dict] = []
    req = db.query(AdvertiserCollabRequest).filter(AdvertiserCollabRequest.collab_id == c.id).first()
    if req is not None:
        if req.created_by_admin_id is None:
            out.append(dict(at=_iso(req.created_at), kind="submitted", actor="brand", detail=req.code))
        for r in req.rounds or []:
            if r.author == "advertiser":
                # 화면 차수 번호는 1차 의뢰서부터라 round_no + 1.
                out.append(dict(at=_iso(r.created_at), kind="round", actor="brand", detail=f"{r.round_no + 1}차"))
        if req.confirmed_at is not None:
            by = req.confirmed_by or ("admix" if req.user_id is None else "advertiser")
            out.append(
                dict(at=_iso(req.confirmed_at), kind="confirmed", actor="admix" if by == "admix" else "brand")
            )
        if req.cancelled_at is not None and (req.cancelled_by or "advertiser") == "advertiser":
            out.append(dict(at=_iso(req.cancelled_at), kind="cancelled", actor="brand"))
    out.extend(_deal_log(db, c, req))
    out.extend(_event_log(db, c))
    for p in parts:
        s = p.store
        for g in p.logs:
            if g.actor == "brand" and g.kind in _BRAND_STORE_KINDS:
                out.append(
                    dict(
                        at=_iso(g.created_at),
                        kind=f"store_{g.kind}",
                        actor="brand",
                        storeCode=s.store_code if s else None,
                        storeName=s.name if s else None,
                    )
                )
    out.sort(key=lambda e: e["at"] or "")
    return out


def _event_log(db: Session, c: Collab) -> list[dict]:
    """콜라보 기록(113) — 모집 마감 · 다시 열기와, 다시 열 때 옮겨 둔 지난 진행 확정 기록."""
    from src.models.collab_contract import CollabEvent

    rows = db.query(CollabEvent).filter(CollabEvent.collab_id == c.id).all()
    return [dict(at=_iso(e.created_at), kind=e.kind, actor=e.actor, detail=e.detail) for e in rows]


def _deal_log(db: Session, c: Collab, req) -> list[dict]:
    """계약 · 입금(110) 중 광고주 쪽 일 — 표가 없거나 아직 없으면 빈 목록."""
    from src.models.collab_contract import CollabContract, CollabDeal

    out: list[dict] = []
    brand = (
        db.query(CollabContract)
        .filter(CollabContract.collab_id == c.id, CollabContract.party == "brand")
        .first()
    )
    deal = db.get(CollabDeal, c.id)
    if deal is not None and deal.decided_at is not None:
        out.append(dict(at=_iso(deal.decided_at), kind="decision", actor="brand"))
    if brand is not None:
        # 누가 진행 확정했나(110 proceeded_by) — 예전 줄(값 없음)은 회원 아닌 광고주 의뢰(어드민이 대신 씀)만 admix 대리로 본다.
        by = deal.proceeded_by if deal is not None else None
        if by is None:
            by = "admix" if req is None or req.user_id is None else "advertiser"
        out.append(
            dict(at=_iso(brand.created_at), kind="proceeded", actor="admix" if by == "admix" else "brand")
        )
        if brand.submitted_at is not None and brand.received_via in ("upload", "direct"):
            out.append(dict(at=_iso(brand.submitted_at), kind=f"contract_{brand.received_via}", actor="brand"))
    if deal is not None and deal.cancelled_at is not None:
        after = brand is not None and brand.created_at <= deal.cancelled_at
        out.append(
            dict(
                at=_iso(deal.cancelled_at),
                kind="collab_cancelled" if after else "campaign_cancelled",
                actor="admix" if deal.cancelled_by == "admix" else "brand",
            )
        )
    if deal is not None and deal.paid_at is not None:
        out.append(dict(at=_iso(deal.paid_at), kind="paid", actor="admix"))
    return out


def _admin_participant(c: Collab, p: CollabParticipant, rank: int | None) -> dict:
    # 연락할 회원 — 신청한 회원, 없으면(어드민이 넣음) 먼저 연결한 회원(094 매장 연결 회원 여럿).
    s = p.store
    owner = next((u for u in s.member_users if u.id == p.user_id), None) if s else None
    if owner is None and s and s.member_users:
        owner = s.member_users[0]
    standing, slot = _standing(c, p, rank, False)
    change_ids = {g.id: str(ch_id) for ch_id, g in _change_log_lines(c, p).items()}
    return dict(
        id=str(p.id),
        storeId=str(p.store_id),
        # 관리자가 대신 신청 취소할 수 있나 — 신청 · 확정 요청(대체 매장 확정 요청은 매장 변동에서).
        withdrawable=p.status in WITHDRAWABLE and p.confirm_due is None and c.status != "cancelled",
        storeCode=s.store_code if s else None,
        storeName=s.name if s else None,
        storeAddress=s.address if s else None,
        ownerName=owner.name if owner else None,
        ownerLoginId=owner.login_id if owner else None,
        partnerCode=owner.partner_code if owner else None,
        ownerPhone=owner.phone if owner else None,
        status=p.status,
        standing=standing,
        slotNo=slot,
        rank=rank,
        appliedAt=_iso(p.applied_at),
        requestedAt=_iso(p.requested_at),
        confirmedAt=_iso(p.confirmed_at),
        confirmNo=p.confirm_no,
        confirmer=p.confirmer,
        checkedItems=p.checked_items,
        closedAt=_iso(p.closed_at),
        restockRequestedAt=_iso(p.restock_requested_at),
        # 광고주가 고른 때(104) — 어드민은 고른 매장에 확정 요청을 보낸다.
        pickedAt=_iso(p.picked_at),
        # 매장이 최종 확정 요청을 거절했는지 · 사유(105) — 미참여(declined)일 때만.
        declinedByStore=p.status == "declined" and p.declined_by == "store",
        declineReason=p.decline_reason if p.status == "declined" else None,
        adminMemo=p.admin_memo,
        # 참여 이력(106) — 오래된 것부터. 예전 줄은 마이그레이션 때 남은 일시로 채웠다.
        # 진행 불가 처리 줄엔 그 매장 변동 id(changeId) — 어드민이 사유를 고칠 수 있다.
        log=[
            dict(
                at=_iso(g.created_at),
                kind=g.kind,
                actor=g.actor,
                detail=g.detail,
                changeId=change_ids.get(g.id),
                # 매장 동작을 한 회원(126) — 예전 기록 · 어드민 · 광고주는 비어 있다.
                by=member_name(g.user) if g.actor == "store" else None,
            )
            for g in sorted(p.logs, key=lambda g: g.created_at)
        ],
        # publishedAt — 광고주에게 올린 때(118). 비면 매장이 올린 검토 대기 사진.
        photos=[
            dict(
                id=str(ph.id),
                step=ph.step,
                url=ph.image_url,
                by=ph.uploaded_by,
                at=_iso(ph.created_at),
                publishedAt=_iso(ph.published_at),
            )
            for ph in p.photos
        ],
        photoReview=photo_review_count(p),
        installVisit=_visit(p, "install"),
        removalVisit=_visit(p, "removal"),
        removedAt=_iso(p.removed_at),
    )


def admin_get(db: Session, collab_id: str) -> dict:
    return _detail(db, _get_collab(db, collab_id))


def admin_create(db: Session, data: dict) -> dict:
    c = Collab(status="draft", items=[], checks=[], target_stores=1)
    _apply_collab(c, data)
    db.add(c)
    db.commit()
    db.refresh(c)
    return _detail(db, c)


def admin_update(db: Session, collab_id: str, data: dict, admin_id=None) -> dict:
    """고치기 — 확정한 의뢰로 연 콜라보면 바뀐 기획안 항목을 admix n+1차로 쌓아 확정 기획안도 같이 바꾼다(planRound)."""
    from src.services import collab_request_service

    c = _get_collab(db, collab_id)
    _apply_collab(c, data)
    db.flush()
    round_no = collab_request_service.sync_confirmed_plan(db, c, admin_id)
    db.commit()
    db.refresh(c)
    return {**_detail(db, c), "planRound": round_no}


def admin_delete(db: Session, collab_id: str) -> None:
    """지우기 — 확정한 매장이 있으면 막는다(취소로 바꿔 이력을 남긴다)."""
    c = _get_collab(db, collab_id)
    confirmed = (
        db.query(CollabParticipant.id)
        .filter(CollabParticipant.collab_id == c.id, CollabParticipant.status == "confirmed")
        .first()
    )
    if confirmed:
        raise HTTPException(
            status_code=400, detail="확정한 매장이 있는 콜라보는 지울 수 없어요. 상태를 '취소'로 바꿔 주세요."
        )
    paths = [_report_path(f.url) for f in c.report_files]
    db.delete(c)
    db.commit()
    for path in paths:
        path.unlink(missing_ok=True)


def _get_participant(db: Session, participant_id: str) -> CollabParticipant:
    try:
        p = db.get(CollabParticipant, uuid.UUID(str(participant_id)))
    except ValueError:
        p = None
    if p is None:
        raise HTTPException(status_code=404, detail="참여 기록을 찾을 수 없어요.")
    return p


# ── 관리자 대신 신청 · 신청 취소 ───────────────────────────────────────
# 전화 등으로 받은 신청 · 신청 취소를 관리자가 매장 대신 한다 — 협업 확정 매장만(회원이 없으면 확정도 관리자가 대신).
# 협약 · 사업자 인증은 보지 않는다(관리자가 확인). 신청은 모집을 마감하기 전까지(모집 기간이 지나도),
# 신청 취소는 신청 · 확정 요청 단계면 언제든. 매장 화면엔 "admix가 대신 …"으로 보인다(storeAct byAdmix).
# 매장이 다시 신청할 수 있는 줄(미참여 · 취소)에 더해 거절 · 미참여 처리된 매장도 다시 넣는다 — 순서는 지금부터.
ADMIN_REOPENABLE = (*REOPENABLE, "declined")
WITHDRAWABLE = ("applied", "requested")
# 대신 신청할 수 없는 까닭 — 기간 겹침(overlap)은 경고라 확인하면 넣는다.
# 비공개 매장은 매장이 스스로 신청하지 못해 관리자가 넣는 경우라 막지 않는다. 폐업(영업 기록 진행 상태)만 막는다.
APPLY_BLOCK_LABEL = {
    "unpartnered": "협업 확정 전",
    "closed": "폐업",
    "test": "테스트 대상 아님",
    "joined": "참여 중",
}


def _ensure_can_apply(c: Collab) -> None:
    if c.status == "cancelled":
        raise HTTPException(status_code=409, detail="취소한 콜라보예요.")
    if c.status != "published":
        raise HTTPException(status_code=409, detail="매장 모집을 시작한 뒤 신청할 수 있어요.")
    if recruit_closed(c):
        raise HTTPException(status_code=409, detail="모집을 마감한 콜라보라 새 신청을 받을 수 없어요. 모집을 다시 연 뒤 신청해 주세요.")


def _closed_store_ids(db: Session, store_ids: list) -> set:
    """영업 기록에서 폐업 처리한 매장."""
    from src.services.collab_lead_service import CLOSED_STATUS

    if not store_ids:
        return set()
    rows = (
        db.query(CollabLead.store_id)
        .filter(CollabLead.store_id.in_(store_ids), CollabLead.status == CLOSED_STATUS)
        .all()
    )
    return {sid for (sid,) in rows}


def _apply_block(c: Collab, store: PartnersStore, p: CollabParticipant | None, closed: set) -> str | None:
    if not ps.is_partnered(store):
        return "unpartnered"
    if store.id in closed:
        return "closed"
    if not c.open_to_store(store):
        return "test"
    if p is not None and p.status not in ADMIN_REOPENABLE:
        return "joined"
    return None


def _holdings(db: Session, store_ids: list) -> dict:
    """매장마다 잡혀 있는 콜라보 [(콜라보, 참여 줄)] — 확정 요청 · 확정, 취소되지 않은 콜라보."""
    out: dict = {}
    if not store_ids:
        return out
    rows = (
        db.query(Collab, CollabParticipant)
        .join(CollabParticipant, CollabParticipant.collab_id == Collab.id)
        .filter(
            CollabParticipant.store_id.in_(store_ids),
            CollabParticipant.status.in_(HOLDING),
            Collab.status != "cancelled",
        )
        .all()
    )
    for c, p in rows:
        out.setdefault(p.store_id, []).append((c, p))
    return out


def _overlap_with(c: Collab, holds: list) -> Collab | None:
    """c 와 기간이 겹치는, 매장이 잡혀 있는 다른 콜라보."""
    return next((h for h, hp in holds if h.id != c.id and _overlaps(c, h, hp)), None)


def _apply_state(
    c: Collab, store: PartnersStore, p: CollabParticipant | None, holds: list, closed: set
) -> tuple[str, Collab | None]:
    """대신 신청 상태 — APPLY_BLOCK_LABEL 의 까닭 · overlap(겹치는 콜라보) · ok."""
    block = _apply_block(c, store, p, closed)
    if block:
        return block, None
    hit = _overlap_with(c, holds)
    return ("overlap", hit) if hit is not None else ("ok", None)


def _short_collab(c: Collab | None) -> dict | None:
    return dict(id=str(c.id), brandName=c.brand_name, title=c.title) if c is not None else None


def admin_apply(db: Session, collab_id: str, store_ids: list[str], *, force: bool = False) -> dict:
    """매장 여러 곳을 한 번에 대신 신청 — 한 곳이라도 안 되면 아무것도 넣지 않는다.
    기간이 겹치는 콜라보에 잡혀 있는 매장은 force 로 확인받은 뒤에만."""
    c = _get_collab(db, collab_id)
    _ensure_can_apply(c)
    ids = []
    for sid in dict.fromkeys(store_ids):
        try:
            ids.append(uuid.UUID(str(sid)))
        except ValueError:
            raise HTTPException(status_code=404, detail="매장을 찾을 수 없어요.") from None
    if not ids:
        raise HTTPException(status_code=400, detail="신청할 매장을 골라 주세요.")
    stores = (
        db.query(PartnersStore)
        .options(selectinload(PartnersStore.members))
        .filter(PartnersStore.id.in_(ids))
        .all()
    )
    if len(stores) != len(ids):
        raise HTTPException(status_code=404, detail="매장을 찾을 수 없어요.")
    stores.sort(key=lambda s: ids.index(s.id))
    parts = {
        p.store_id: p
        for p in db.query(CollabParticipant)
        .filter(CollabParticipant.collab_id == c.id, CollabParticipant.store_id.in_(ids))
        .all()
    }
    holds = _holdings(db, ids)
    closed = _closed_store_ids(db, ids)
    blocked, overlapped = [], []
    for s in stores:
        state, hit = _apply_state(c, s, parts.get(s.id), holds.get(s.id, []), closed)
        if state in APPLY_BLOCK_LABEL:
            blocked.append(f"{s.name}({APPLY_BLOCK_LABEL[state]})")
        elif state == "overlap":
            overlapped.append(f"{s.name}({hit.brand_name} {hit.title})")
    if blocked:
        raise HTTPException(status_code=409, detail=f"신청할 수 없는 매장이 있어요: {', '.join(blocked)}")
    if overlapped and not force:
        raise HTTPException(
            status_code=409, detail=f"기간이 겹치는 콜라보에 참여 중인 매장이 있어요: {', '.join(overlapped)}"
        )
    for s in stores:
        existing = parts.get(s.id)
        if existing is not None:
            _reopen(existing)
            _log(existing, "added", "admix")
        else:
            p = CollabParticipant(
                collab_id=c.id,
                store_id=s.id,
                user_id=s.members[0].user_id if s.members else None,
                status="applied",
            )
            _log(p, "added", "admix")
            db.add(p)
    db.commit()
    return _detail(db, c)


def admin_add_participant(db: Session, collab_id: str, store_code: str, *, force: bool = False) -> dict:
    """매장 ID(S-XXXX-XXXX, 소문자 · 하이픈 없이도)로 대신 신청."""
    raw = ps.normalize_store_code(store_code)
    store = db.query(PartnersStore).filter(PartnersStore.store_code == raw).first()
    if store is None:
        raise HTTPException(status_code=400, detail=f"매장을 찾지 못했어요: {store_code}")
    if not ps.is_partnered(store):
        raise HTTPException(status_code=400, detail="협업 확정 매장만 신청할 수 있어요.")
    return admin_apply(db, collab_id, [str(store.id)], force=force)


def admin_withdraw(db: Session, participant_id: str) -> dict:
    """대신 신청 취소 — 매장이 신청을 취소한 것처럼 미참여로(모집 중이면 매장이 다시 신청할 수 있다).
    확정 요청을 받은 매장도 — 광고주가 고른 것도 같이 풀린다. 대체 매장 확정 요청(117)은 매장 변동에서."""
    p = _get_participant(db, participant_id)
    c = p.collab
    if c.status == "cancelled":
        raise HTTPException(status_code=409, detail="취소한 콜라보예요.")
    if p.status not in WITHDRAWABLE:
        raise HTTPException(status_code=409, detail="신청했거나 확정 요청을 받은 매장만 신청을 취소할 수 있어요.")
    if p.confirm_due is not None:
        raise HTTPException(status_code=409, detail="대체 매장 확정 요청은 매장 변동에서 바꿔 주세요.")
    p.status = "passed"
    p.closed_at = datetime.now(timezone.utc)
    p.requested_at = p.picked_at = None
    p.decline_reason = p.declined_by = None
    _log(p, "withdrawn", "admix")
    db.commit()
    return _detail(db, c)


def admin_apply_candidates(
    db: Session, collab_id: str, keyword: str | None = None, page: int = 1, page_size: int = 30
) -> dict:
    """대신 신청 창 — 협업 확정 매장마다 이 콜라보에 신청할 수 있는지(APPLY_BLOCK_LABEL · overlap · ok),
    가능 범위, 지금 잡혀 있는 다른 콜라보(engaged — 확정 요청 · 확정, 아직 철수 전)."""
    c = _get_collab(db, collab_id)
    q = (
        db.query(PartnersStore)
        .options(
            selectinload(PartnersStore.members).joinedload(PartnersStoreMember.user),
            joinedload(PartnersStore.store_type),
        )
        .filter(ps.partnered_clause())
    )
    kw = (keyword or "").strip()
    if kw:
        q = q.filter(ps.store_keyword_clause(kw))
    total = q.count()
    page_size = max(1, min(page_size, 100))
    stores = q.order_by(PartnersStore.name, PartnersStore.id).offset((max(page, 1) - 1) * page_size).limit(page_size).all()
    ids = [s.id for s in stores]
    parts = {
        p.store_id: p
        for p in db.query(CollabParticipant)
        .filter(CollabParticipant.collab_id == c.id, CollabParticipant.store_id.in_(ids or [uuid.uuid4()]))
        .all()
    }
    holds = _holdings(db, ids)
    closed = _closed_store_ids(db, ids)
    today = today_kst()
    items = []
    for s in stores:
        p = parts.get(s.id)
        held = holds.get(s.id, [])
        state, hit = _apply_state(c, s, p, held, closed)
        engaged = [
            dict(**_short_collab(h), status=hp.status, overlap=_overlaps(c, h, hp))
            for h, hp in sorted(held, key=lambda x: x[0].install_date)
            if h.id != c.id and _held_span(h, hp)[1] >= today
        ]
        items.append(
            dict(
                id=str(s.id),
                storeCode=s.store_code,
                name=s.name,
                address=s.address,
                storeType=s.store_type.name if s.store_type is not None else None,
                hidden=s.status != "active",
                members=[member_name(m.user) for m in s.members if m.user is not None and member_name(m.user)],
                linked=any(m.user is not None for m in s.members),
                scope=ps.clean_scope(s.scope),
                state=state,
                overlap=_short_collab(hit),
                engaged=engaged,
                status=p.status if p is not None else None,
                participantId=str(p.id) if p is not None else None,
            )
        )
    return dict(total=total, items=items)


def admin_store_recruiting(db: Session, store_id: str) -> dict:
    """매장 상세 "모집 중인 콜라보" — 지금 모집 중인 콜라보마다 이 매장을 대신 신청 · 신청 취소할 수 있는지.
    테스트 대상이 아닌 테스트 콜라보는 뺀다."""
    try:
        store = (
            db.query(PartnersStore)
            .options(selectinload(PartnersStore.members))
            .filter(PartnersStore.id == uuid.UUID(str(store_id)))
            .first()
        )
    except ValueError:
        store = None
    if store is None:
        raise HTTPException(status_code=404, detail="매장을 찾을 수 없어요.")
    today = today_kst()
    collabs = (
        db.query(Collab)
        .filter(
            Collab.status == "published",
            Collab.recruit_start <= today,
            Collab.recruit_end >= today,
            Collab.recruit_closed_at.is_(None),
        )
        .order_by(Collab.recruit_end, Collab.created_at)
        .all()
    )
    collabs = [c for c in collabs if c.open_to_store(store)]
    parts = {
        p.collab_id: p
        for p in db.query(CollabParticipant)
        .filter(
            CollabParticipant.store_id == store.id,
            CollabParticipant.collab_id.in_([c.id for c in collabs] or [uuid.uuid4()]),
        )
        .all()
    }
    holds = _holdings(db, [store.id]).get(store.id, [])
    closed = _closed_store_ids(db, [store.id])
    items = []
    for c in collabs:
        p = parts.get(c.id)
        state, hit = _apply_state(c, store, p, holds, closed)
        items.append(
            dict(
                collabId=str(c.id),
                brandName=c.brand_name,
                title=c.title,
                recruitEnd=_d(c.recruit_end),
                installDate=_d(c.install_date),
                removalDate=_d(c.removal_date),
                state=state,
                overlap=_short_collab(hit),
                status=p.status if p is not None else None,
                participantId=str(p.id) if p is not None else None,
                withdrawable=p is not None and p.status in WITHDRAWABLE and p.confirm_due is None,
            )
        )
    return dict(partnered=ps.is_partnered(store), items=items)


def _set_status(
    db: Session,
    p: CollabParticipant,
    status: str,
    confirmer: str | None = None,
    *,
    actor: str = "admix",
    detail: str | None = None,
    user: User | None = None,
) -> None:
    """상태 바꾸기 — 누가(actor: admix · brand · store) 바꿨는지 이력(106)에 한 줄 남긴다. 같은 상태면 그대로.
    user — 매장이 바꿨으면 그 회원(126)."""
    now = datetime.now(timezone.utc)
    if status not in PARTICIPANT_STATUSES:
        raise HTTPException(status_code=400, detail="알 수 없는 상태예요.")
    if status == p.status:
        return
    # 상태가 바뀌면 매장 거절 기록(105)은 지운다 — 매장이 거절할 때는 decline_request 가 이 뒤에 다시 적는다.
    p.decline_reason = p.declined_by = None
    if status == "applied":
        p.requested_at = p.closed_at = None
    elif status == "requested":
        p.requested_at = now
        p.closed_at = None
    elif status == "confirmed":
        _mark_confirmed(db, p, (confirmer or "").strip() or ADMIX_CONFIRMER, p.checked_items, actor, user)
        p.closed_at = None
        return
    else:  # declined · cancelled
        p.closed_at = now
    p.status = status
    _log(p, status, actor, detail, user=user)


def admin_confirm_doc(db: Session, participant_id: str) -> dict:
    """어드민 확정서 보기(2026-11-30 사용자 "어드민에서도 볼 수 있게") — 매장이 보는 확정서와 같은 내용이라
    매장 화면 모양(serialize_for_store) 그대로 + 매장 이름. 확정 번호가 있을 때만(대리 확정 포함)."""
    p = _get_participant(db, participant_id)
    if not p.confirm_no:
        raise HTTPException(status_code=404, detail="확정서가 없어요.")
    out = serialize_for_store(p.collab, p)
    out["storeName"] = p.store.name if p.store is not None else None
    return out


def _decline_waiting(db: Session, c: Collab) -> int:
    """확정 마감 때 — 확정 요청에 답하지 않은 매장을 지금 미참여로 닫는다(진행 확정을 할 수 있게).
    매장별 기한이 있는 대체 매장 요청(117)은 그대로. 닫은 수. 커밋은 부르는 쪽에서."""
    waiting = [p for p in c.participants if p.status == "requested" and p.confirm_due is None]
    for p in waiting:
        _set_status(db, p, "declined", actor="admix", detail="확정 마감")
        p.picked_at = None
    if waiting:
        db.flush()
    return len(waiting)


# 모집을 마감해도 고를 수 있는 매장 — 신청했거나 확정 요청을 받았던 매장(거절 · 기한 지남 포함).
# 미참여로 답했거나 참여를 취소한 매장은 새 신청과 같아 모집 중에만.
_SELECTABLE_AFTER_RECRUIT = ("applied", "requested", "declined")


def _ensure_can_select(db: Session, p: CollabParticipant, status: str) -> None:
    """신청 · 확정 요청 · 확정으로 바꿀 수 있나 — 미참여 · 참여 취소는 언제나.
    진행 확정 뒤엔 막는다. 모집 마감 뒤엔 신청한 매장 중에서만 고른다(확정 요청 거두기 포함). 확정 마감 뒤엔 확정 요청 · 확정을 막는다."""
    if status == p.status or status not in ("applied", "requested", "confirmed"):
        return
    c = p.collab
    if proceeded(c):
        raise HTTPException(status_code=409, detail=PROCEEDED_DETAIL)
    if recruit_closed(c):
        unrequest = status == "applied" and p.status == "requested"
        # 다시 신청(미참여 · 취소 · 거절 → 신청)이나 신청한 적 없는 매장 고르기는 새 신청과 같다.
        if (status == "applied" and not unrequest) or p.status not in _SELECTABLE_AFTER_RECRUIT:
            raise HTTPException(status_code=409, detail=RECRUIT_CLOSED_DETAIL)
    if status in ("requested", "confirmed") and confirm_closed(c):
        raise HTTPException(status_code=409, detail=CONFIRM_CLOSED_DETAIL)


def admin_update_participant(db: Session, participant_id: str, data: dict) -> dict:
    """확정 요청 보내기 · 대리 확정 · 미참여 · 취소 · 되돌리기, 재입고 처리 완료, 메모."""
    p = _get_participant(db, participant_id)
    was = p.status
    if "status" in data and data["status"]:
        _ensure_can_select(db, p, data["status"])
        _set_status(db, p, data["status"], data.get("confirmer"))
    if data.get("restock_done"):
        p.restock_requested_at = None
    if "admin_memo" in data:
        p.admin_memo = _txt(data["admin_memo"])
    db.commit()
    if p.status == "requested" and was != "requested":
        collab_confirm_mail.notify_requested(db, [p])
    return _detail(db, p.collab)


def admin_bulk_status(db: Session, collab_id: str, participant_ids: list[str], status: str) -> dict:
    """여러 매장에 한 번에 — 주로 광고주가 고른 매장 모두에게 확정 요청 보내기."""
    c = _get_collab(db, collab_id)
    newly_requested: list[CollabParticipant] = []
    for pid in participant_ids:
        p = _get_participant(db, pid)
        if p.collab_id == c.id:
            _ensure_can_select(db, p, status)
            if status == "requested" and p.status != "requested":
                newly_requested.append(p)
            _set_status(db, p, status)
    db.commit()
    collab_confirm_mail.notify_requested(db, newly_requested)
    return _detail(db, c)


# 매장 변동(117) — 진행 확정 뒤 확정 매장이 진행하지 못하면 사유와 함께 취소로 돌리고, admix가 대체 매장을 광고주에게 제안한다.
# 광고주가 수락하면 그 매장에 확정 요청(매장별 기한) → 매장이 확정하면 대체 완료. 광고주 거절 · 매장 거절 · 기한 지남이면 다시 제안.
# 사유는 광고주 매장 변동 탭에 그대로 보인다.
STORE_CHANGE_REASON_MAX = 200
# 진행 불가 처리 때 참여 이력 줄 detail 머리 — 뒤에 사유. 사유를 고치면 이 줄도 같이 고친다.
STORE_CHANGE_LOG_PREFIX = "매장 변동 · "
REPLACEMENT_CONFIRM_DAYS = 3
# 광고주가 대체 매장 확정 요청을 거둘 때 이력 detail — 매장 화면 구분(requestWithdrawnAt)에도 쓴다.
REPLACEMENT_WITHDRAWN = "대체 매장 확정 요청 취소"


def _ensure_changeable(c: Collab) -> None:
    if c.status == "cancelled":
        raise HTTPException(status_code=409, detail="취소한 콜라보예요.")
    if c.brand_contract is None:
        raise HTTPException(
            status_code=409, detail="진행 확정 뒤에만 매장 변동을 남길 수 있어요. 그 전엔 상태를 바꿔 주세요."
        )


def change_state(ch: CollabStoreChange) -> str:
    """none 찾는 중 · proposed 광고주 답 기다림 · rejected 광고주 거절 · requested 매장 확정 기다림
    · failed 매장 거절 · 기한 지남 · replaced 대체 완료."""
    r = ch.replacement
    if r is not None:
        if r.status == "confirmed":
            return "replaced"
        return "requested" if r.status == "requested" else "failed"
    if ch.proposed_store_id is not None:
        return "rejected" if ch.answer == "rejected" else "proposed"
    return "none"


def _get_change(db: Session, change_id: str) -> CollabStoreChange:
    try:
        ch = db.get(CollabStoreChange, uuid.UUID(str(change_id)))
    except ValueError:
        ch = None
    if ch is None:
        raise HTTPException(status_code=404, detail="매장 변동을 찾을 수 없어요.")
    return ch


def _propose(db: Session, c: Collab, ch: CollabStoreChange, store_code: str, admin_name: str | None) -> None:
    """대체 매장 제안 — 매장 ID로 찾는다. 확정 요청을 보낸 뒤엔 바꾸지 못하고, 그 전엔 다시 제안하면 덮는다."""
    if change_state(ch) in ("requested", "replaced"):
        raise HTTPException(status_code=409, detail="대체 매장에 확정 요청을 보낸 뒤엔 다시 제안할 수 없어요.")
    raw = ps.normalize_store_code(store_code)
    store = db.query(PartnersStore).filter(PartnersStore.store_code == raw).first()
    if store is None:
        raise HTTPException(status_code=400, detail=f"매장을 찾지 못했어요: {store_code}")
    if ch.participant is not None and store.id == ch.participant.store_id:
        raise HTTPException(status_code=400, detail="진행 불가 매장과 다른 매장을 골라 주세요.")
    if not ps.is_partnered(store):
        raise HTTPException(status_code=400, detail="협업 확정 매장만 제안할 수 있어요.")
    p = _participant(db, c, store)
    if p is not None and p.status in ("confirmed", "requested"):
        raise HTTPException(status_code=409, detail="이미 확정됐거나 확정 요청을 받은 매장이에요.")
    ch.proposed_store = store
    ch.proposed_at = datetime.now(timezone.utc)
    ch.proposed_by = _txt(admin_name, 255)
    ch.answer = ch.answered_at = None
    ch.replacement = None


def admin_drop_participant(
    db: Session, participant_id: str, reason: str, proposed_code: str | None, admin_name: str | None
) -> dict:
    """확정 매장이 진행하지 못함 — 참여를 취소로 돌리고 매장 변동을 남긴다. 대체 매장 ID가 있으면 광고주에게 제안."""
    p = _get_participant(db, participant_id)
    c = p.collab
    _ensure_changeable(c)
    if p.status != "confirmed":
        raise HTTPException(status_code=400, detail="확정된 매장만 진행 불가로 처리할 수 있어요.")
    text = _txt(reason, STORE_CHANGE_REASON_MAX)
    if not text:
        raise HTTPException(status_code=400, detail="진행 불가한 사유를 적어 주세요.")
    change = CollabStoreChange(collab_id=c.id, reason=text, created_by=_txt(admin_name, 255))
    change.participant = p
    if proposed_code and proposed_code.strip():
        _propose(db, c, change, proposed_code, admin_name)
    _set_status(db, p, "cancelled", detail=f"{STORE_CHANGE_LOG_PREFIX}{text}")
    db.add(change)
    db.commit()
    return _detail(db, c)


def _change_log_lines(c: Collab, p: CollabParticipant) -> dict:
    """매장 변동 id → 그 진행 불가 처리 때 남긴 참여 이력 줄. 이력엔 변동 id가 없어 둘 다 남긴 순서로 짝짓는다
    (진행 불가 처리 한 번에 둘이 하나씩 생긴다)."""
    lines = sorted(
        (g for g in p.logs if g.kind == "cancelled" and (g.detail or "").startswith(STORE_CHANGE_LOG_PREFIX)),
        key=lambda g: g.created_at,
    )
    changes = [ch for ch in c.store_changes if ch.participant_id == p.id]
    return {ch.id: g for ch, g in zip(changes, lines)}


def admin_edit_store_change(db: Session, change_id: str, reason: str) -> dict:
    """진행 불가 사유를 고친다 — 광고주 · 매장 화면에 보이는 사유와 참여 이력의 그 줄을 같이."""
    ch = _get_change(db, change_id)
    c = _get_collab(db, str(ch.collab_id))
    if c.status == "cancelled":
        raise HTTPException(status_code=409, detail="취소한 콜라보예요.")
    text = _txt(reason, STORE_CHANGE_REASON_MAX)
    if not text:
        raise HTTPException(status_code=400, detail="진행 불가한 사유를 적어 주세요.")
    line = _change_log_lines(c, ch.participant).get(ch.id) if ch.participant is not None else None
    if line is not None:
        line.detail = f"{STORE_CHANGE_LOG_PREFIX}{text}"
    ch.reason = text
    db.commit()
    return _detail(db, c)


def admin_propose_replacement(db: Session, change_id: str, store_code: str, admin_name: str | None) -> dict:
    """대체 매장을 나중에 · 다시 제안한다(찾는 중 · 답 기다림 · 광고주 거절 · 매장 거절 · 기한 지남)."""
    ch = _get_change(db, change_id)
    c = _get_collab(db, str(ch.collab_id))
    _ensure_changeable(c)
    _propose(db, c, ch, store_code, admin_name)
    db.commit()
    return _detail(db, c)


def answer_store_change(db: Session, c: Collab, change_id: str, accept: bool) -> CollabParticipant | None:
    """광고주 답 — 수락하면 제안 매장에 확정 요청(오늘부터 REPLACEMENT_CONFIRM_DAYS일 끝까지), 거절하면 admix가 다시 찾는다.
    커밋은 부르는 쪽에서."""
    ch = _get_change(db, change_id)
    if ch.collab_id != c.id:
        raise HTTPException(status_code=404, detail="매장 변동을 찾을 수 없어요.")
    _ensure_changeable(c)
    if change_state(ch) != "proposed":
        raise HTTPException(status_code=409, detail="답할 제안이 없어요. 새로고침해 주세요.")
    now = datetime.now(timezone.utc)
    ch.answer, ch.answered_at = ("accepted" if accept else "rejected"), now
    if not accept:
        return None
    store = ch.proposed_store
    if store is None or not ps.is_partnered(store):
        raise HTTPException(status_code=409, detail="제안한 매장에 확정 요청을 보낼 수 없어요. admix에 알려 주세요.")
    p = _participant(db, c, store)
    if p is not None and p.status in ("confirmed", "requested"):
        raise HTTPException(status_code=409, detail="이미 확정됐거나 확정 요청을 받은 매장이에요.")
    # 이 수락으로 새로 넣은 줄은 신청 시각을 수락 시각과 같게 — 되돌릴 때 원래 신청 매장(미선정 등)과 가른다.
    if p is None:
        p = CollabParticipant(
            collab_id=c.id,
            store_id=store.id,
            user_id=store.members[0].user_id if store.members else None,
            status="applied",
            applied_at=now,
        )
        _log(p, "added", "admix")
        db.add(p)
    elif p.status in REOPENABLE:
        _reopen(p)
        p.applied_at = now
        _log(p, "added", "admix")
    p.picked_at = now
    _set_status(db, p, "requested", actor="brand", detail="대체 매장")
    day = now.astimezone(KST).date() + timedelta(days=REPLACEMENT_CONFIRM_DAYS)
    p.confirm_due = datetime.combine(day, time(23, 59, 59), tzinfo=KST)
    ch.replacement = p
    db.flush()
    return p


def undo_store_change_answer(db: Session, c: Collab, change_id: str) -> None:
    """광고주가 답을 되돌린다 — 같은 제안이 다시 답 기다림이 된다.
    거절은 admix가 그사이 다른 매장을 제안하기 전까지, 수락은 매장이 확정하기 전까지(확정 요청을 거둔다).
    확정 요청을 거둔 매장은 이 수락으로 넣은 줄이면 취소, 원래 신청 매장이면 신청으로 돌아간다. 커밋은 부르는 쪽에서."""
    ch = _get_change(db, change_id)
    if ch.collab_id != c.id:
        raise HTTPException(status_code=404, detail="매장 변동을 찾을 수 없어요.")
    _ensure_changeable(c)
    state = change_state(ch)
    if state not in ("rejected", "requested"):
        raise HTTPException(status_code=409, detail="되돌릴 답이 없어요. 새로고침해 주세요.")
    if state == "requested":
        p = ch.replacement
        if ch.answered_at is not None and p.applied_at is not None and p.applied_at >= ch.answered_at:
            _set_status(db, p, "cancelled", actor="brand", detail=REPLACEMENT_WITHDRAWN)
        else:
            p.status = "applied"
            p.requested_at = p.closed_at = None
            _log(p, "unrequested", "brand", "대체 매장")
        p.picked_at = p.confirm_due = None
        ch.replacement = None
    ch.answer = ch.answered_at = None


def _store_ref(s: PartnersStore | None) -> dict | None:
    if s is None:
        return None
    return dict(storeId=str(s.id), storeCode=s.store_code, storeName=s.name)


def _store_changes(db: Session, c: Collab) -> list[dict]:
    rows = (
        db.query(CollabStoreChange)
        .options(
            joinedload(CollabStoreChange.participant).joinedload(CollabParticipant.store),
            joinedload(CollabStoreChange.proposed_store),
            joinedload(CollabStoreChange.replacement).joinedload(CollabParticipant.store),
        )
        .filter(CollabStoreChange.collab_id == c.id)
        .order_by(CollabStoreChange.created_at)
        .all()
    )
    out = []
    for r in rows:
        rep = r.replacement
        out.append(
            dict(
                id=str(r.id),
                at=_iso(r.created_at),
                reason=r.reason,
                createdBy=r.created_by,
                state=change_state(r),
                store=_store_ref(r.participant.store if r.participant else None),
                proposal=(
                    dict(
                        store=_store_ref(r.proposed_store),
                        at=_iso(r.proposed_at),
                        by=r.proposed_by,
                        answer=r.answer,
                        answeredAt=_iso(r.answered_at),
                    )
                    if r.proposed_store_id
                    else None
                ),
                replacement=(
                    dict(
                        **(_store_ref(rep.store) or {}),
                        participantId=str(rep.id),
                        status=rep.status,
                        confirmDue=_iso(confirm_due_of(c, rep)),
                        confirmedAt=_iso(rep.confirmed_at),
                    )
                    if rep is not None
                    else None
                ),
            )
        )
    return out


def admin_upload_photo(db: Session, participant_id: str, step: str, file: UploadFile) -> dict:
    """설치 사진(admix) · 점검 사진 대신 올리기 — 단계마다 여러 장(107, 10장까지)."""
    if step not in PHOTO_STEPS:
        raise HTTPException(status_code=400, detail="사진 단계를 다시 골라 주세요.")
    p = _get_participant(db, participant_id)
    _check_photo_room(db, p, step)
    url = ps.upload_image(file, folder="collab", max_side=COLLAB_PHOTO_MAX_SIDE)
    _save_photo(db, p, step, url, "admix")
    db.commit()
    return _detail(db, p.collab)


def photo_review_count(p: CollabParticipant) -> int:
    """매장이 올려 검토를 기다리는 사진 수(118) — 확정 매장만."""
    if p.status != "confirmed":
        return 0
    return sum(1 for ph in p.photos if ph.published_at is None)


def collab_photo_review_count(c: Collab) -> int:
    """콜라보의 검토 대기 사진 수 — 취소한 콜라보는 0. 탭 · 콜라보 진행 메뉴 숫자."""
    if c.status == "cancelled":
        return 0
    return sum(photo_review_count(p) for p in c.participants)


def admin_publish_photo(db: Session, photo_id: str, publish: bool) -> dict:
    """매장이 올린 점검 사진을 검토해 광고주에게 올린다 · 올린 것을 내린다(118)."""
    try:
        ph = db.get(CollabPhoto, uuid.UUID(str(photo_id)))
    except ValueError:
        ph = None
    if ph is None:
        raise HTTPException(status_code=404, detail="사진을 찾을 수 없어요.")
    if publish and ph.published_at is None:
        ph.published_at = datetime.now(timezone.utc)
    elif not publish:
        ph.published_at = None
    db.commit()
    return _detail(db, ph.participant.collab)


VISIT_KINDS = ("install", "removal")
VISIT_DAYS_MAX = 30
_WEEKDAYS = "월화수목금토일"


def _visit_text(at: datetime, days: int) -> str:
    """방문 안내 이력 한 줄 — "3일 이내(12.13(일)까지)"."""
    k = at.astimezone(KST)
    return f"{days}일 이내({k:%m.%d}({_WEEKDAYS[k.weekday()]})까지)"


def admin_send_visits(db: Session, collab_id: str, kind: str, rows: list[dict], *, notify: bool = False) -> dict:
    """설치 · 철수 방문 안내를 매장마다 보낸다(118). 다시 보내면 덮고, 참여 이력에 한 줄씩 남긴다.
    rows: participant_id · days(오늘부터 n일 이내). 방문 기한(보낸 날 + n일)을 설치 · 철수 날로 쓴다.
    notify — 그 매장 회원에게 메일 · 카카오톡도(라우터만 켠다, 테스트가 실제로 보내지 않게)."""
    if kind not in VISIT_KINDS:
        raise HTTPException(status_code=400, detail="설치 · 철수 중에서 골라 주세요.")
    c = _get_collab(db, collab_id)
    if c.status == "cancelled":
        raise HTTPException(status_code=409, detail="취소한 콜라보예요.")
    if not rows:
        raise HTTPException(status_code=400, detail="보낼 매장을 골라 주세요.")
    now = datetime.now(timezone.utc)
    today = today_kst()
    sent: list[tuple[CollabParticipant, int]] = []
    for r in rows:
        p = _get_participant(db, str(r.get("participant_id") or ""))
        name = p.store.name if p.store else "매장"
        if p.collab_id != c.id or p.status != "confirmed":
            raise HTTPException(status_code=400, detail=f"{name}: 확정한 매장에만 보낼 수 있어요.")
        days = r.get("days")
        if not isinstance(days, int) or isinstance(days, bool) or not 0 < days <= VISIT_DAYS_MAX:
            raise HTTPException(status_code=400, detail=f"{name}: 방문까지 날 수를 1~{VISIT_DAYS_MAX}일로 적어 주세요.")
        at = datetime.combine(today + timedelta(days=days), time.min, tzinfo=KST)
        if kind == "install":
            p.install_visit_at, p.install_visit_minutes, p.install_visit_sent_at = at, None, now
        else:
            p.removal_visit_at, p.removal_visit_sent_at = at, now
        _log(p, f"{kind}_visit", "admix", _visit_text(at, days))
        sent.append((p, days))
    db.commit()
    if notify:
        from src.services import collab_visit_mail

        collab_visit_mail.notify(c, kind, sent)
    return _detail(db, c)


def admin_record_removal(
    db: Session, collab_id: str, participant_ids: list[str], done: bool, at: datetime | None = None
) -> dict:
    """철수 완료 기록(119) — 고른 확정 매장마다 철수한 때(at, 비면 지금)로 적고(done), 잘못 적었으면 되돌린다.
    이미 적은 매장에 at 을 주면 그 때로 고친다. 매장 화면은 기록이 있으면 완료로,
    어드민은 확정 매장이 모두 철수하면 콜라보를 완료로 본다. 참여 이력에 한 줄씩(때 고치기는 이력 없이)."""
    c = _get_collab(db, collab_id)
    if c.status == "cancelled":
        raise HTTPException(status_code=409, detail="취소한 콜라보예요.")
    if not participant_ids:
        raise HTTPException(status_code=400, detail="매장을 골라 주세요.")
    when = chosen_at(at, "철수한")
    for pid in participant_ids:
        p = _get_participant(db, str(pid))
        name = p.store.name if p.store else "매장"
        if p.collab_id != c.id or p.status != "confirmed":
            raise HTTPException(status_code=400, detail=f"{name}: 확정한 매장만 철수를 기록할 수 있어요.")
        if done and p.removed_at is None:
            p.removed_at = when
            _log(p, "removed", "admix")
        elif done and at is not None:
            p.removed_at = when
        elif not done and p.removed_at is not None:
            p.removed_at = None
            _log(p, "removal_undone", "admix")
    db.commit()
    return _detail(db, c)


def admin_delete_photo(db: Session, photo_id: str) -> dict:
    try:
        ph = db.get(CollabPhoto, uuid.UUID(str(photo_id)))
    except ValueError:
        ph = None
    if ph is None:
        raise HTTPException(status_code=404, detail="사진을 찾을 수 없어요.")
    collab = ph.participant.collab
    db.delete(ph)
    db.commit()
    return _detail(db, collab)


def _report_file(f: CollabReportFile) -> dict:
    return dict(id=str(f.id), name=f.name, size=f.size, uploadedBy=f.uploaded_by, createdAt=_iso(f.created_at))


def _report_path(url: str) -> Path:
    return Path(get_settings().upload_dir) / url.removeprefix("/uploads/")


def _get_report_file(db: Session, file_id: str) -> CollabReportFile:
    try:
        f = db.get(CollabReportFile, uuid.UUID(str(file_id)))
    except ValueError:
        f = None
    if f is None:
        raise HTTPException(status_code=404, detail="보고서 파일을 찾을 수 없어요.")
    return f


def admin_upload_report(db: Session, collab_id: str, file: UploadFile, uploaded_by: str | None) -> dict:
    """결과 보고서 파일 올리기(086) — 한 번에 하나, 여러 번 올려 모은다. 콜라보 상세 모양으로 돌려준다."""
    c = _get_collab(db, collab_id)
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in REPORT_FILE_EXTS:
        raise HTTPException(status_code=400, detail="PDF · PPT · 문서 · 엑셀 · 이미지 · ZIP 파일만 올릴 수 있어요.")
    content = file.file.read(REPORT_FILE_MAX + 1)
    if not content:
        raise HTTPException(status_code=400, detail="빈 파일이에요.")
    if len(content) > REPORT_FILE_MAX:
        raise HTTPException(status_code=400, detail="50MB 이하 파일만 올릴 수 있어요.")
    rel = f"collab-report/{c.id}/{uuid.uuid4().hex}{ext}"
    dest = Path(get_settings().upload_dir) / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(content)
    db.add(
        CollabReportFile(
            collab_id=c.id,
            name=(file.filename or dest.name)[:255],
            url=f"/uploads/{rel}",
            size=len(content),
            uploaded_by=(uploaded_by or "")[:255] or None,
        )
    )
    db.commit()
    db.refresh(c)
    return _detail(db, c)


# 결과 보고서 임시 글(134) — 칸마다 이만큼까지.
REPORT_NOTE_FIELDS = ("summary", "result", "feedback", "next")
REPORT_NOTE_MAX = 3000


def admin_save_report_note(db: Session, collab_id: str, data: dict, by: str | None) -> dict:
    """결과 보고서 임시 글 저장 — 칸을 모두 비우면 글을 지운다. 콜라보 상세 모양으로 돌려준다."""
    c = _get_collab(db, collab_id)
    note = {k: _txt(data.get(k), REPORT_NOTE_MAX) for k in REPORT_NOTE_FIELDS}
    if any(note.values()):
        note["updatedAt"] = _iso(datetime.now(timezone.utc))
        note["updatedBy"] = (by or "")[:100] or None
        c.report_note = note
    else:
        c.report_note = None
    db.commit()
    db.refresh(c)
    return _detail(db, c)


def admin_report_file(db: Session, file_id: str) -> tuple[Path, str]:
    f = _get_report_file(db, file_id)
    path = _report_path(f.url)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="파일을 찾을 수 없어요.")
    return path, f.name


def admin_delete_report(db: Session, file_id: str) -> dict:
    f = _get_report_file(db, file_id)
    c, path = f.collab, _report_path(f.url)
    db.delete(f)
    db.commit()
    path.unlink(missing_ok=True)
    db.refresh(c)
    return _detail(db, c)


def admin_add_notice(db: Session, collab_id: str, data: dict) -> dict:
    c = _get_collab(db, collab_id)
    title, body = _txt(data.get("title"), 200), _txt(data.get("body"))
    if not title or not body:
        raise HTTPException(status_code=400, detail="공지 제목과 내용을 적어 주세요.")
    notice = CollabNotice(collab_id=c.id, title=title, body=body, author=_txt(data.get("author"), 100) or "admix 운영팀")
    db.add(notice)
    db.commit()
    _notify_notice(db, notice)
    db.refresh(c)
    return _detail(db, c)


def _notify_notice(db: Session, notice: CollabNotice) -> None:
    """공지 알림 메일 — 확정 매장 회원에게. 메일이 실패해도 공지는 그대로."""
    from src.services import collab_notice_mail

    try:
        collab_notice_mail.notify_notice(db, notice)
    except Exception:
        logger.exception("콜라보 공지 메일을 줄 세우지 못했어요")


def admin_delete_notice(db: Session, notice_id: str) -> dict:
    try:
        n = db.get(CollabNotice, uuid.UUID(str(notice_id)))
    except ValueError:
        n = None
    if n is None:
        raise HTTPException(status_code=404, detail="공지를 찾을 수 없어요.")
    c = n.collab
    db.delete(n)
    db.commit()
    db.refresh(c)
    return _detail(db, c)


def admin_summary(db: Session) -> dict:
    """콜라보 어드민 첫 화면 — 지금 처리할 일 숫자."""
    today = today_kst()
    partners = db.query(User).filter(User.member_category == "partner", User.status != "withdrawn")
    biz = (
        db.query(BusinessRegistration.status, func.count(BusinessRegistration.id))
        .join(User, User.id == BusinessRegistration.user_id)
        .filter(User.member_category == "partner", User.status != "withdrawn")
        .group_by(BusinessRegistration.status)
        .all()
    )
    biz_counts = dict(biz)
    # 광고주 사업자등록증 검토 대기 — 사이드 메뉴 "광고주 회원" 옆 숫자(11-11 사용자).
    advertiser_biz_reviewing = (
        db.query(func.count(BusinessRegistration.id))
        .join(User, User.id == BusinessRegistration.user_id)
        .filter(
            User.member_category == "advertiser",
            User.status != "withdrawn",
            BusinessRegistration.status == "reviewing",
        )
        .scalar()
    )
    has_store = db.query(PartnersStoreMember.id).filter(PartnersStoreMember.user_id == User.id).exists()
    # 협약 매장 — 지금 유효한 협약(새 판 동의 · 해지로 끝나지 않음)을 한 제휴사 회원이 연결된 매장 수.
    # 회원 하나에 매장 여러 곳이라 회원 수와 따로 센다. 같은 매장에 회원이 여럿이어도 한 곳.
    agreed_stores = (
        db.query(func.count(func.distinct(PartnersStoreMember.store_id)))
        .join(User, User.id == PartnersStoreMember.user_id)
        .filter(
            User.member_category == "partner",
            User.status != "withdrawn",
            User.partner_agreed_at.isnot(None),
            User.partner_agreement_version == PARTNER_AGREEMENT_VERSION,
            or_(User.partner_termination_effective_on.is_(None), User.partner_termination_effective_on > today),
        )
        .scalar()
    )
    collabs = db.query(Collab).all()
    phases: dict[str, int] = {}
    for c in collabs:
        ph = phase_of(c, today)
        phases[ph] = phases.get(ph, 0) + 1
    running_ids = [c.id for c in collabs if phase_of(c, today) == "running"]
    photo_due = 0
    if running_ids:
        parts = (
            db.query(CollabParticipant)
            .options(selectinload(CollabParticipant.photos), joinedload(CollabParticipant.collab))
            .filter(CollabParticipant.collab_id.in_(running_ids), CollabParticipant.status == "confirmed")
            .all()
        )
        for p in parts:
            done = {ph.step for ph in p.photos}
            if any(k["date"] <= today.isoformat() and k["step"] not in done for k in (p.collab.checks or [])):
                photo_due += 1
    return dict(
        today=today.isoformat(),
        members=dict(
            total=partners.count(),
            # 예전 판에 동의한 회원도 "협약 전" — 새 판에 다시 동의해야 한다(회원 목록 agreement 필터와 같게).
            notAgreed=partners.filter(
                or_(
                    User.partner_agreed_at.is_(None),
                    User.partner_agreement_version.is_distinct_from(PARTNER_AGREEMENT_VERSION),
                )
            ).count(),
            noStore=partners.filter(
                User.partner_agreed_at.isnot(None),
                User.partner_agreement_version == PARTNER_AGREEMENT_VERSION,
                ~has_store,
            ).count(),
            bizReviewing=biz_counts.get("reviewing", 0),
            bizProvisional=biz_counts.get("provisional", 0),
            # 오늘(KST 0시부터) 가입한 제휴사 회원 — 대시보드 "오늘 가입"(11-30 사용자, 누적은 total).
            newToday=partners.filter(User.created_at >= datetime.combine(today, time(0, 0), tzinfo=KST)).count(),
            agreedStores=agreed_stores,
        ),
        advertisers=dict(bizReviewing=advertiser_biz_reviewing),
        stores=dict(
            total=db.query(func.count(PartnersStore.id)).scalar(),
            unlinked=db.query(func.count(PartnersStore.id)).filter(~PartnersStore.members.any()).scalar(),
            hidden=db.query(func.count(PartnersStore.id)).filter(PartnersStore.status == "hidden").scalar(),
        ),
        requestsPending=db.query(func.count(PartnersStoreRequest.id))
        .filter(PartnersStoreRequest.status == "pending")
        .scalar(),
        collabs=phases,
        confirmWaiting=db.query(func.count(CollabParticipant.id))
        .join(Collab, Collab.id == CollabParticipant.collab_id)
        .filter(CollabParticipant.status == "requested", Collab.status != "cancelled")
        .scalar(),
        restockOpen=db.query(func.count(CollabParticipant.id))
        .filter(CollabParticipant.restock_requested_at.isnot(None), CollabParticipant.status == "confirmed")
        .scalar(),
        photoDue=photo_due,
        # 광고주 콜라보 의뢰 — 접수된 수는 사이드 메뉴 "콜라보 의뢰" 옆 숫자, 안 연 수는 목록 다시 불러오기용(081).
        collabRequestsSubmitted=collab_request_service.submitted_count(db),
        collabRequestsNew=collab_request_service.new_count(db),
        # 확정했는데 아직 매장 모집을 열지 않은 의뢰 — 사이드 메뉴 "매장 모집" 옆 숫자(11-26).
        recruitReady=collab_request_service.recruit_ready_count(db),
    )
