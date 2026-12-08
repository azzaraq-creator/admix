"""admix 제작(115) — 콜라보 진행 항목 중 admix 가 만드는 것마다 어떻게 시작했는지 · 시작 · 완료와 시안 · 과정 · 완료 사진.

- 항목은 이름(조건이 있으면 조건 — 제작비 줄과 같은 이름)으로 진행 항목과 잇는다. 콜라보를 고쳐 진행 항목에서 빠진
  기록도 시작 기록이나 사진이 있으면 목록 끝에 남겨 보인다(고치기는 못 하고 사진 지우기만).
- 콜라보 전체 제작 시작 · 완료(collab_deal)는 항목에서 정한다 — 하나라도 시작하면 시작, 지금 항목이 모두 끝나면 완료.
  거래 단계(production → ready) · 광고주 화면 · 메뉴 숫자는 그 값을 그대로 쓴다.
- 입금 확인 뒤에만 기록 · 사진을 올린다. 사진은 매장 사진과 같은 규칙(긴 변 1600px, 운영은 S3)이고, 지우면 파일도 지운다.
"""
from __future__ import annotations

import uuid
from datetime import datetime
from pathlib import Path

from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session, selectinload

from src.config import get_settings
from src.models.collab import Collab
from src.models.collab_contract import CollabDeal, CollabProductionItem, CollabProductionPhoto
from src.models.user import User
from src.services import collab_contract_service as cc
from src.services import collab_request_service as rs
from src.services import collab_service as cs
from src.services import media_service as ms
from src.services import partners_service as ps

# draft 시안 · process 과정 · done 완료
PRODUCTION_STEPS = ("draft", "process", "done")
PRODUCTION_PHOTO_MAX_PER_STEP = 20
PRODUCTION_PHOTO_FOLDER = "collab-production"
# start_at · done_at — 이미 남은 시작 · 완료 때만 고친다(실제로 한 때).
PRODUCTION_ACTIONS = ("start", "note", "done", "undone", "reset", "start_at", "done_at")
START_NOTE_MAX = 1000


def _iso(v: datetime | None) -> str | None:
    return v.isoformat() if v else None


def _rows(db: Session, collab: Collab) -> list[CollabProductionItem]:
    return (
        db.query(CollabProductionItem)
        .filter(CollabProductionItem.collab_id == collab.id)
        .order_by(CollabProductionItem.created_at)
        .all()
    )


def _sync(db: Session, collab: Collab, deal: CollabDeal) -> None:
    """콜라보 전체 제작 시작 · 완료를 항목에서 다시 정한다 — 시작 = 가장 이른 항목 시작, 완료 = 지금 항목이 모두 끝난 때."""
    names = [name for name, _ in cc.production_entries(collab)]
    rows = {r.label: r for r in _rows(db, collab)}
    current = [rows.get(n) for n in names]
    starts = [r.started_at for r in current if r is not None and r.started_at]
    dones = [r.done_at for r in current if r is not None and r.done_at]
    deal.production_started_at = min(starts) if starts else None
    deal.production_done_at = max(dones) if names and len(dones) == len(names) else None


def _photo(p: CollabProductionPhoto) -> dict:
    return {"id": str(p.id), "step": p.step, "url": p.image_url, "by": p.uploaded_by, "at": _iso(p.created_at)}


def _item(name: str, kind: str, row: CollabProductionItem | None, cost: int | None, current: bool) -> dict:
    return {
        "label": name,
        # 진행 항목 이름(예: 브랜딩 소모품) — 이름이 조건이면 그 위에 작게.
        "kind": kind if kind and kind != name else None,
        "current": current,
        "cost": cost,
        "startNote": row.start_note if row else None,
        "startedAt": _iso(row.started_at) if row else None,
        "doneAt": _iso(row.done_at) if row else None,
        "photos": [_photo(p) for p in row.photos] if row else [],
    }


def _view(db: Session, collab: Collab) -> dict:
    deal = cc._deal(db, collab)
    entries = cc.production_entries(collab)
    rows = {r.label: r for r in _rows(db, collab)}
    costs = {c["label"]: c["amount"] for c in cc._costs(deal)}
    items = [_item(name, kind, rows.pop(name, None), costs.get(name), True) for name, kind in entries]
    items += [
        _item(r.label, "", r, costs.get(r.label), False)
        for r in rows.values()
        if r.photos or r.started_at or r.start_note
    ]
    return {
        "collabId": str(collab.id),
        "needed": bool(entries),
        "cancelled": collab.status == "cancelled" or bool(deal and deal.cancelled_at),
        "paidAt": _iso(deal.paid_at) if deal else None,
        "installDate": collab.install_date.isoformat(),
        "startedAt": _iso(deal.production_started_at) if deal else None,
        "doneAt": _iso(deal.production_done_at) if deal else None,
        "maxPerStep": PRODUCTION_PHOTO_MAX_PER_STEP,
        "items": items,
    }


def admin_get(db: Session, collab_id: str) -> dict:
    """어드민 콜라보 상세 "admix 제작" 탭. 콜라보를 고쳐 항목이 바뀌었으면 전체 시작 · 완료를 맞춰 둔다."""
    collab = cs._get_collab(db, collab_id)
    deal = cc._deal(db, collab)
    if deal is not None and deal.paid_at:
        before = (deal.production_started_at, deal.production_done_at)
        _sync(db, collab, deal)
        if (deal.production_started_at, deal.production_done_at) != before:
            db.commit()
    return _view(db, collab)


def admin_list(db: Session) -> dict:
    """어드민 "admix 제작" 메뉴 — 취소하지 않은 콜라보마다 한 줄, 그 안에 admix 제작 항목(지금 진행 항목만), 설치일 순.
    할 일 · 진행 중 · 완료와 상태(진행 확정 전 · 입금 대기 · 시작 전 · 제작 중 · 제작 완료)는 화면이 시각으로 정한다."""
    collabs = [
        c
        for c in db.query(Collab).filter(Collab.status != "cancelled").order_by(Collab.install_date).all()
        if cc.production_entries(c)
    ]
    if not collabs:
        return {"items": []}
    ids = [c.id for c in collabs]
    counts = cs._counts(db, ids)
    deals = {d.collab_id: d for d in db.query(CollabDeal).filter(CollabDeal.collab_id.in_(ids))}
    rows = {
        (r.collab_id, r.label): r
        for r in db.query(CollabProductionItem)
        .options(selectinload(CollabProductionItem.photos))
        .filter(CollabProductionItem.collab_id.in_(ids))
    }
    out: list[dict] = []
    for c in collabs:
        deal = deals.get(c.id)
        if deal is not None and deal.cancelled_at:
            continue
        info = cs.admin_serialize(c, counts.get(c.id))
        costs = {x["label"]: x["amount"] for x in cc._costs(deal)}
        makes = []
        for name, kind in cc.production_entries(c):
            row = rows.get((c.id, name))
            makes.append(
                {
                    "label": name,
                    "kind": kind if kind and kind != name else None,
                    "cost": costs.get(name),
                    "startedAt": _iso(row.started_at) if row else None,
                    "doneAt": _iso(row.done_at) if row else None,
                    "photos": len(row.photos) if row else 0,
                }
            )
        out.append(
            {
                "collab": {
                    k: info[k]
                    for k in (
                        "id",
                        "title",
                        "brandName",
                        "brandImageUrl",
                        "phase",
                        "proceededAt",
                        "installDate",
                        "startDate",
                        "endDate",
                        "targetStores",
                        "counts",
                        "quantity",
                    )
                },
                "paidAt": _iso(deal.paid_at) if deal else None,
                # 입금 기한 — 계약서를 보낼 때 정한다(입금을 기다리는 콜라보 카드).
                "payDue": deal.payment_due.isoformat() if deal and deal.payment_due else None,
                "makes": makes,
            }
        )
    return {"items": out}


def advertiser_get(db: Session, user: User, request_id: str) -> dict:
    """광고주 콜라보 상세 — 내 의뢰의 admix 제작 진행 · 사진. 어드민 화면에서 시작 메모(업체 · 수량 등 admix 내부 기록) ·
    올린 관리자 · 사진 한도와 진행 항목에서 빠진 기록은 뺀다. 입금 전에도 항목은 보인다(진행 없이)."""
    rs.ensure_advertiser(user)
    req = rs._mine_or_404(db, user, request_id)
    if req.collab is None:
        raise HTTPException(status_code=409, detail="매장 모집을 시작한 콜라보에서만 볼 수 있어요.")
    v = _view(db, req.collab)
    return {
        "collabId": v["collabId"],
        "needed": v["needed"],
        "cancelled": v["cancelled"],
        "paidAt": v["paidAt"],
        "installDate": v["installDate"],
        "startedAt": v["startedAt"],
        "doneAt": v["doneAt"],
        "items": [
            {
                "label": it["label"],
                "kind": it["kind"],
                "cost": it["cost"],
                "startedAt": it["startedAt"],
                "doneAt": it["doneAt"],
                "photos": [{"id": p["id"], "step": p["step"], "url": p["url"], "at": p["at"]} for p in it["photos"]],
            }
            for it in v["items"]
            if it["current"]
        ],
    }


def _editable(db: Session, collab: Collab) -> CollabDeal:
    deal = cc._deal(db, collab)
    if collab.status == "cancelled" or (deal and deal.cancelled_at):
        raise HTTPException(status_code=409, detail="취소한 콜라보예요.")
    if deal is None or not deal.paid_at:
        raise HTTPException(status_code=409, detail="입금을 확인한 뒤에 제작을 기록해요.")
    return deal


def _row(db: Session, collab: Collab, label: str) -> CollabProductionItem:
    """지금 진행 항목의 제작 기록 — 없으면 만든다."""
    name = (label or "").strip()
    if name not in {n for n, _ in cc.production_entries(collab)}:
        raise HTTPException(status_code=404, detail="제작 항목을 찾을 수 없어요. 새로 고친 뒤 다시 해 주세요.")
    row = (
        db.query(CollabProductionItem)
        .filter(CollabProductionItem.collab_id == collab.id, CollabProductionItem.label == name)
        .first()
    )
    if row is None:
        row = CollabProductionItem(collab_id=collab.id, label=name)
        db.add(row)
        db.flush()
    return row


def admin_act(
    db: Session, collab_id: str, label: str, action: str, note: str | None = None, at: datetime | None = None
) -> dict:
    """항목 하나 — start(어떻게 시작했는지와 함께) · note(시작 메모 고치기) · done · undone(완료 되돌리기) · reset(시작 되돌리기)
    · start_at · done_at(남은 시작 · 완료 때 고치기). at 은 실제로 한 때 — start · done 에서 비면 지금."""
    if action not in PRODUCTION_ACTIONS:
        raise HTTPException(status_code=400, detail="알 수 없는 요청이에요.")
    collab = cs._get_collab(db, collab_id)
    deal = _editable(db, collab)
    row = _row(db, collab, label)
    text = (note or "").strip()[:START_NOTE_MAX] or None
    if action == "start":
        row.start_note = text
        row.started_at = row.started_at or cs.chosen_at(at, "제작 시작")
    elif action == "note":
        if not row.started_at:
            raise HTTPException(status_code=409, detail="제작을 시작한 뒤에 고칠 수 있어요.")
        row.start_note = text
    elif action == "done":
        when = cs.chosen_at(at, "제작 완료")
        row.started_at = row.started_at or when
        row.done_at = row.done_at or when
    elif action == "start_at":
        if not row.started_at or at is None:
            raise HTTPException(status_code=409, detail="제작을 시작한 뒤에 고칠 수 있어요.")
        when = cs.chosen_at(at, "제작 시작")
        if row.done_at and when > row.done_at:
            raise HTTPException(status_code=400, detail="시작한 때는 완료한 때보다 뒤일 수 없어요.")
        row.started_at = when
    elif action == "done_at":
        if not row.done_at or at is None:
            raise HTTPException(status_code=409, detail="제작을 마친 뒤에 고칠 수 있어요.")
        when = cs.chosen_at(at, "제작 완료")
        if row.started_at and when < row.started_at:
            raise HTTPException(status_code=400, detail="완료한 때는 시작한 때보다 앞설 수 없어요.")
        row.done_at = when
    elif action == "undone":
        row.done_at = None
    else:
        row.started_at = row.done_at = None
    db.flush()
    _sync(db, collab, deal)
    db.commit()
    return _view(db, collab)


def admin_upload(db: Session, collab_id: str, label: str, step: str, file: UploadFile, by: str | None) -> dict:
    """시안 · 과정 · 완료 사진 한 장 — 단계마다 PRODUCTION_PHOTO_MAX_PER_STEP 장까지."""
    if step not in PRODUCTION_STEPS:
        raise HTTPException(status_code=400, detail="사진 단계를 다시 골라 주세요.")
    collab = cs._get_collab(db, collab_id)
    _editable(db, collab)
    row = _row(db, collab, label)
    if sum(1 for p in row.photos if p.step == step) >= PRODUCTION_PHOTO_MAX_PER_STEP:
        raise HTTPException(
            status_code=400, detail=f"한 단계에 사진은 {PRODUCTION_PHOTO_MAX_PER_STEP}장까지 올릴 수 있어요."
        )
    url = ps.upload_image(file, folder=PRODUCTION_PHOTO_FOLDER, max_side=cs.COLLAB_PHOTO_MAX_SIDE)
    db.add(CollabProductionPhoto(item_id=row.id, step=step, image_url=url, uploaded_by=(by or "")[:255] or None))
    db.commit()
    return _view(db, collab)


def _remove_file(url: str) -> None:
    """올린 사진 파일 지우기 — S3 면 객체, 로컬이면 파일. 실패해도 지운 것으로 둔다(남은 파일은 무해)."""
    settings = get_settings()
    key = ms._s3_key_from_url(url, settings.s3_bucket)
    if key:
        try:
            ms._s3_client().delete_object(Bucket=settings.s3_bucket, Key=key)
        except Exception:
            pass
    elif url.startswith(f"/uploads/{PRODUCTION_PHOTO_FOLDER}/"):
        (Path(settings.upload_dir) / url.removeprefix("/uploads/")).unlink(missing_ok=True)


def admin_delete_photo(db: Session, photo_id: str) -> dict:
    try:
        photo = db.get(CollabProductionPhoto, uuid.UUID(str(photo_id)))
    except ValueError:
        photo = None
    if photo is None:
        raise HTTPException(status_code=404, detail="사진을 찾을 수 없어요.")
    item = db.get(CollabProductionItem, photo.item_id)
    collab = cs._get_collab(db, str(item.collab_id))
    url = photo.image_url
    db.delete(photo)
    db.commit()
    _remove_file(url)
    return _view(db, collab)
