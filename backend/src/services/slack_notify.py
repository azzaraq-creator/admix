"""광고주 · 제휴사 슬랙 알림 — admix 담당자가 보는 채널 두 곳(Incoming Webhook).

웹훅 주소(SLACK_WEBHOOK_ADVERTISER · SLACK_WEBHOOK_PARTNER)가 비면 아무것도 보내지 않는다.
로컬은 SLACK_TEST=true 라 글 앞에 [테스트]가 붙는다.
보내기는 줄 세운 배경 스레드 하나가 한다 — 요청을 붙잡지 않고, 슬랙이 실패해도 요청은 그대로 성공한다.
알림 함수는 DB 저장(commit)이 끝난 뒤에 부른다. 글마다 처리할 어드민 화면 "바로가기"를 붙인다.

매장 정보 수정 요청 · 추가 요청 · 문의(매장마다)와 점검 사진(매장 · 점검 차수마다)은 마지막 요청 뒤 5분 동안
새 요청이 없으면 한 번에 보낸다. 기다리는 묶음은 메모리에만 있어, 서버가 다시 켜지면 최근 기록을 DB에서 다시 읽어 채운다.
"""

from __future__ import annotations

import json
import logging
import queue
import threading
import time
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from src.config import get_settings
from src.models.advertiser_collab_request import AdvertiserCollabRequest
from src.models.collab import Collab, CollabParticipant, CollabPhoto
from src.models.collab_contract import CollabContract
from src.models.partners_store import PartnersStore, PartnersStoreMember, PartnersStoreRequest
from src.models.user import User

logger = logging.getLogger(__name__)

ADVERTISER = "advertiser"
PARTNER = "partner"

_CHANNEL_OF_CATEGORY = {"advertiser": ADVERTISER, "partner": PARTNER}


# ── 보내기 ─────────────────────────────────────────────────────────────

_queue: queue.Queue[tuple[str, str]] = queue.Queue(maxsize=500)
_worker_lock = threading.Lock()
_worker: threading.Thread | None = None
_POST_TIMEOUT_S = 10
_RETRY_PAUSE_S = 3
TEST_PREFIX = "*[테스트]* "  # 슬랙 mrkdwn 굵게


def _webhook(channel: str) -> str:
    s = get_settings()
    return (s.slack_webhook_advertiser if channel == ADVERTISER else s.slack_webhook_partner).strip()


def enabled(channel: str) -> bool:
    return bool(_webhook(channel))


def _post(url: str, text: str) -> None:
    body = json.dumps({"text": text}).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=_POST_TIMEOUT_S) as res:
        res.read()


def _run() -> None:
    while True:
        url, text = _queue.get()
        for attempt in (1, 2):
            try:
                _post(url, text)
                break
            except Exception:
                if attempt == 2:
                    logger.warning("슬랙 알림을 보내지 못했어요: %s", text[:80], exc_info=True)
                else:
                    time.sleep(_RETRY_PAUSE_S)


def _ensure_worker() -> None:
    global _worker
    with _worker_lock:
        if _worker is None or not _worker.is_alive():
            _worker = threading.Thread(target=_run, name="slack-notify", daemon=True)
            _worker.start()


def send(channel: str, text: str) -> None:
    """채널에 글 하나 — 웹훅이 없으면 그냥 넘어간다. 줄이 가득 차면 버린다."""
    url = _webhook(channel)
    if not url:
        return
    if get_settings().slack_test:
        text = TEST_PREFIX + text
    _ensure_worker()
    try:
        _queue.put_nowait((url, text))
    except queue.Full:
        logger.warning("슬랙 알림 줄이 가득 차 버렸어요: %s", text[:80])


# ── 글 다듬기 ───────────────────────────────────────────────────────────


def esc(text: str | None) -> str:
    """슬랙이 특수하게 읽는 & < > 만 바꾼다(이름 · 상호에 들어 있어도 그대로 보이게)."""
    return (text or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _one_line(text: str | None, max_len: int = 150) -> str:
    t = " ".join(str(text or "").split())
    return t if len(t) <= max_len else t[: max_len - 1] + "…"


# 숫자로 끝날 때 — 읽는 소리의 받침(0 영 · 1 일 · 3 삼 · 6 육 · 7 칠 · 8 팔).
_DIGIT_FINAL = {"0": "ㅇ", "1": "ㄹ", "3": "ㅁ", "6": "ㄱ", "7": "ㄹ", "8": "ㄹ"}


def ro(word: str) -> str:
    """'으로' / '로' — 받침이 없거나 ㄹ 받침이면 '로'. 한글 · 숫자가 아닌 글자로 끝나면 '(으)로'."""
    for ch in reversed(word or ""):
        code = ord(ch) - 0xAC00
        if 0 <= code < 11172:
            final = code % 28
            return "로" if final in (0, 8) else "으로"
        if ch.isdigit():
            f = _DIGIT_FINAL.get(ch)
            return "로" if f in (None, "ㄹ") else "으로"
        if ch.isalpha():
            return "(으)로"
    return "(으)로"


def _who(user: User) -> str:
    return (user.name or "").strip() or user.login_id


def _go(path: str) -> str:
    """어드민 화면 바로가기 — 공개 주소(WEB_BASE_URL)가 없으면 붙이지 않는다."""
    base = get_settings().email_link_base
    return f" <{base}{path}|바로가기>" if base else ""


# ── 광고주 · 제휴사 공통 ─────────────────────────────────────────────────

_MEMBER_PAGE = {ADVERTISER: "/admin/collab/advertisers/{id}", PARTNER: "/admin/collab/members/{id}"}


def biz_review_requested(user: User) -> None:
    """사업자등록증을 올려 검토를 요청 — 광고주 · 제휴사 회원만(그 밖 회원 유형은 보내지 않는다)."""
    channel = _CHANNEL_OF_CATEGORY.get(user.member_category)
    if channel is None:
        return
    link = _go(_MEMBER_PAGE[channel].format(id=user.id))
    send(channel, f"{esc(_who(user))}님이 사업자등록증 검토를 요청하였습니다.{link}")


# ── 광고주 ─────────────────────────────────────────────────────────────


def _request_link(req: AdvertiserCollabRequest) -> str:
    return _go(f"/admin/collab/collab-requests/{req.id}")


def _campaign(title: str | None) -> str:
    """캠페인명을 꺾쇠로 감싼다 — 슬랙에서 < > 는 링크 문법이라 esc 로 &lt; &gt; 를 보내야 글자로 보인다."""
    return esc(f"<{(title or '').strip() or '제목 없음'}>")


def collab_request_sent(req: AdvertiserCollabRequest) -> None:
    send(
        ADVERTISER,
        f"{esc(req.brand_name)}에서 {_campaign(req.title)} 콜라보 의뢰서를 보냈습니다.{_request_link(req)}",
    )


def collab_request_resent(req: AdvertiserCollabRequest) -> None:
    """admix 기획안이 오가기 전 의뢰서를 통째로 고쳐 다시 보냄."""
    send(
        ADVERTISER,
        f"{esc(req.brand_name)}에서 {_campaign(req.title)} 콜라보 의뢰서를 다시 보냈습니다.{_request_link(req)}",
    )


def collab_round_sent(req: AdvertiserCollabRequest, round_no: int, title: str) -> None:
    """광고주가 고쳐 보낸 차수 — 화면 차수 번호는 round_no + 1(처음 의뢰서가 1차). title 은 그 차수에 적힌 캠페인명."""
    send(
        ADVERTISER,
        f"{esc(req.brand_name)}에서 {_campaign(title)} 콜라보 {round_no + 1}차 기획안을 보냈습니다."
        f"{_request_link(req)}",
    )


def plan_confirmed(req: AdvertiserCollabRequest, title: str) -> None:
    """광고주가 admix 기획안을 확정 — 다음은 admix 매장 모집 시작(의뢰 상세에 모집 시작 버튼)."""
    send(
        ADVERTISER,
        f"{esc(req.brand_name)}에서 {_campaign(title)} 콜라보 기획안을 확정했습니다. 매장 모집을 시작해 주세요.{_request_link(req)}",
    )


def stores_all_confirmed(collab: Collab) -> None:
    """광고주 진행 확정 — 함께할 매장을 다 정해 모집을 마감했다. 다음은 admix 계약서 보내기."""
    send(
        ADVERTISER,
        f"{esc(collab.brand_name)}에서 {_campaign(collab.title)} 콜라보를 함께할 매장을 모두 확정하였습니다."
        f"{_go(f'/admin/collab/collabs/{collab.id}?tab=prepare')}",
    )


# ── 제휴사 ─────────────────────────────────────────────────────────────


def _requests_link(store_id) -> str:
    return _go(f"/admin/collab/requests?store_id={store_id}")


def store_link_requested(user: User, store: PartnersStore) -> None:
    send(PARTNER, f"{esc(_who(user))}님이 {esc(store.name)}에 연결을 요청했습니다.{_requests_link(store.id)}")


def _agreement_party(db: Session, user: User) -> str:
    """협약서 제휴사 칸의 상호 — 가입 때 적은 상호(089), 없으면 연결 매장 · 회사명."""
    reg = user.business_registration
    if reg is not None and (reg.business_name or "").strip():
        return reg.business_name.strip()
    name = (
        db.query(PartnersStore.name)
        .join(PartnersStoreMember, PartnersStoreMember.store_id == PartnersStore.id)
        .filter(PartnersStoreMember.user_id == user.id)
        .order_by(PartnersStoreMember.created_at)
        .limit(1)
        .scalar()
    )
    return (name or user.company_name or "").strip() or "상호 미입력"


def agreement_signed(db: Session, user: User, *, renewed: bool) -> None:
    """협약서 작성 — 처음이면 '작성', 예전 판 · 해지로 끝난 협약을 다시 하면 '다시 작성'(판 번호와 함께).
    바로가기는 회원 상세에서 협약서 PDF 창을 연 채로."""
    if not enabled(PARTNER):
        return
    party = _agreement_party(db, user)
    link = _go(f"/admin/collab/members/{user.id}?pdf=agreement")
    if renewed:
        version = (user.partner_agreement_version or "").strip()
        doc = f"협약서(v{version})를" if version else "협약서를"
        send(PARTNER, f"{esc(_who(user))}님이 {esc(party)}{ro(party)} {doc} 다시 작성하였습니다.{link}")
    else:
        send(PARTNER, f"{esc(_who(user))}님이 {esc(party)}{ro(party)} 협약서를 작성하였습니다.{link}")


def store_contract_signed(user: User, collab: Collab, store: PartnersStore | None, contract: CollabContract) -> None:
    """매장 계약서 서명 — 바로가기는 콜라보 상세 계약 · 입금 탭에서 그 매장 계약서 창을 연 채로."""
    name = (store.name if store else "").strip()
    where = f"{esc(name)}{ro(name)} " if name else ""
    link = _go(f"/admin/collab/collabs/{collab.id}?tab=prepare&contract={contract.id}")
    send(PARTNER, f"{esc(_who(user))}님이 {where}{_campaign(collab.title)} 콜라보의 계약서를 작성하였습니다.{link}")


# ── 5분 묶음(매장 수정 요청 · 점검 사진) ──────────────────────────────────

QUIET = timedelta(minutes=5)
_TICK_S = 15
# 서버가 다시 켜질 때 이만큼 전 기록까지 다시 읽는다 — 꺼져 있던 사이 5분이 찬 묶음도 놓치지 않게.
_RESTART_MARGIN = timedelta(seconds=60)

# 묶음 열쇠 → (이 묶음 첫 요청 시각, 마지막 요청 시각).
# 열쇠: ("edit", 매장 id) · ("photo", 참여 id, 점검 단계)
_batches: dict[tuple, tuple[datetime, datetime]] = {}
_batches_lock = threading.Lock()

_CHECK_NO = {"check1": 1, "check2": 2, "check3": 3}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _touch(key: tuple, at: datetime | None) -> None:
    at = at or _now()
    with _batches_lock:
        first, _ = _batches.get(key, (at, at))
        _batches[key] = (min(first, at), at)


def store_edit_requested(store_id: uuid.UUID, at: datetime | None = None) -> None:
    """매장 정보 수정 요청 · 추가 요청 · 문의 하나 — 매장 묶음에 더하고 5분 기다리기를 다시 시작한다."""
    if enabled(PARTNER):
        _touch(("edit", store_id), at)


def check_photos_uploaded(participant_id: uuid.UUID, step: str, at: datetime | None = None) -> None:
    """매장이 점검 사진을 올림(더 올리기 · 바꾸기 포함) — 그 매장 · 차수 묶음에 더한다."""
    if enabled(PARTNER) and step in _CHECK_NO:
        _touch(("photo", participant_id, step), at)


def _store_request_labels() -> dict[str, str]:
    from src.services.partners_service import INQUIRY_FIELD, INQUIRY_LABEL, REQUEST_FIELDS

    return {**REQUEST_FIELDS, INQUIRY_FIELD: INQUIRY_LABEL}


def edit_digest_text(db: Session, store_id: uuid.UUID, since: datetime) -> str | None:
    """since 뒤에 보낸, 아직 처리 전인 수정 요청 · 추가 요청 · 문의를 한 글로. 그사이 다 처리됐으면 None."""
    from src.services.partners_service import INQUIRY_FIELD

    labels = _store_request_labels()
    R = PartnersStoreRequest
    rows = (
        db.query(R)
        .filter(
            R.store_id == store_id,
            R.status == "pending",
            R.field.in_(tuple(labels)),
            R.updated_at >= since,
        )
        .order_by(R.updated_at)
        .all()
    )
    store = db.get(PartnersStore, store_id)
    if not rows or store is None:
        return None
    edits = [r for r in rows if r.field != INQUIRY_FIELD]
    what = "매장 정보 수정을 요청하였습니다." if edits else "추가 요청 · 문의를 보냈습니다."
    lines = [f"{esc(store.name)}에서 {what}{_requests_link(store.id)}"]
    for r in rows:
        if r.field == INQUIRY_FIELD:
            lines.append(f"• {labels[r.field]}: {esc(_one_line(r.content, 300))}")
            continue
        before = esc(_one_line(r.before_text)) or "(없음)"
        after = esc(_one_line(r.after_text)) or "(비움)"
        memo = f" (남긴 말: {esc(_one_line(r.content))})" if (r.content or "").strip() else ""
        lines.append(f"• {labels[r.field]}: {before} → {after}{memo}")
    return "\n".join(lines)


def photo_digest_text(db: Session, participant_id: uuid.UUID, step: str, since: datetime) -> str | None:
    """since 뒤에 매장이 올린 그 차수 점검 사진이 남아 있으면 한 글로. 그사이 다 지웠으면 None."""
    p = db.get(CollabParticipant, participant_id)
    if p is None or p.store is None or p.collab is None:
        return None
    fresh = (
        db.query(CollabPhoto.id)
        .filter(
            CollabPhoto.participant_id == participant_id,
            CollabPhoto.step == step,
            CollabPhoto.uploaded_by == "cafe",
            CollabPhoto.created_at >= since,
        )
        .first()
    )
    if fresh is None:
        return None
    link = _go(f"/admin/collab/collabs/{p.collab_id}?tab=run&participant={p.id}")
    return (
        f"{esc(p.store.name)}에서 {_campaign(p.collab.title)} 콜라보의 {_CHECK_NO[step]}차 점검 사진을 업로드했습니다.{link}"
    )


def _take_due(now: datetime) -> list[tuple[tuple, datetime]]:
    with _batches_lock:
        due = [(key, first) for key, (first, last) in _batches.items() if now - last >= QUIET]
        for key, _ in due:
            _batches.pop(key, None)
    return due


def flush_batches(db: Session, now: datetime | None = None) -> int:
    """5분 동안 조용한 묶음을 보낸다 — 보낸 글 수."""
    sent = 0
    for key, first in _take_due(now or _now()):
        if key[0] == "edit":
            text = edit_digest_text(db, key[1], first)
        else:
            text = photo_digest_text(db, key[1], key[2], first)
        if text:
            send(PARTNER, text)
            sent += 1
    return sent


def _reload_recent(db: Session) -> None:
    """다시 켜질 때 — 아직 5분이 차지 않았을 최근 요청 · 사진을 묶음으로 되살린다(어드민이 답을 단 요청은 빼고)."""
    since = _now() - QUIET - _RESTART_MARGIN
    R = PartnersStoreRequest
    edits = (
        db.query(R.store_id, R.updated_at)
        .filter(
            R.status == "pending",
            R.field.in_(tuple(_store_request_labels())),
            R.admin_reply.is_(None),
            R.updated_at > since,
        )
        .all()
    )
    for store_id, at in sorted(edits, key=lambda x: x[1]):
        store_edit_requested(store_id, at)
    photos = (
        db.query(CollabPhoto.participant_id, CollabPhoto.step, CollabPhoto.created_at)
        .filter(CollabPhoto.uploaded_by == "cafe", CollabPhoto.created_at > since)
        .all()
    )
    for participant_id, step, at in sorted(photos, key=lambda x: x[2]):
        check_photos_uploaded(participant_id, step, at)


def start_batch_sender() -> None:
    """5분 묶음 보내기 루프 — 제휴사 웹훅이 있을 때만."""
    if not enabled(PARTNER):
        return

    def loop() -> None:
        from src.database import SessionLocal

        try:
            with SessionLocal() as db:
                _reload_recent(db)
        except Exception:
            logger.exception("최근 매장 요청 · 점검 사진을 다시 읽지 못했어요")
        while True:
            time.sleep(_TICK_S)
            try:
                with SessionLocal() as db:
                    flush_batches(db)
            except Exception:
                logger.exception("슬랙 묶음 알림 실패")

    threading.Thread(target=loop, name="slack-batches", daemon=True).start()
