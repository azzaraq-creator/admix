"""광고 메일 수신거부(로그인 없이 — 메일 속 링크의 서명으로 확인)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from src.database import get_db
from src.services import marketing_unsubscribe as mu

router = APIRouter(prefix="/marketing", tags=["marketing"])

BAD_LINK = "수신거부 링크를 다시 확인해 주세요."


def _email(t: str) -> str:
    email = mu.email_of(t)
    if not email:
        raise HTTPException(status_code=400, detail=BAD_LINK)
    return email


@router.get("/unsubscribe")
def unsubscribe_status(t: str = Query(...), db: Session = Depends(get_db)):
    """화면에 보일 주소(가림) · 지금 받고 있는지 — 바꾸지 않는다(메일 검사기가 링크를 미리 열어도 괜찮게)."""
    email = _email(t)
    return {"email": mu.mask(email), "subscribed": mu.subscribed(db, email)}


@router.post("/unsubscribe")
def unsubscribe(t: str = Query(...), db: Session = Depends(get_db)):
    """수신거부 — 화면의 버튼 · 메일 앱 "구독 취소"(List-Unsubscribe-Post 본문은 보지 않는다)."""
    email = _email(t)
    mu.unsubscribe(db, email)
    return {"email": mu.mask(email), "subscribed": False}
