"""소셜 로그인 라우터 — 카카오/네이버 authorize URL + 콜백."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from src.database import get_db
from src.models.user import User
from src.schemas.auth import (
    OAuthUrlResponse,
    SnsCompleteRequest,
    TokenResponse,
    UserResponse,
)
from src.services import auth_service, oauth_service
from src.utils.deps import get_current_user
from src.utils.request_info import client_ip, user_agent
from src.utils.security import generate_url_token

router = APIRouter(prefix="/auth/sns", tags=["auth"])


@router.get("/{provider}", response_model=OAuthUrlResponse)
def authorize(provider: str) -> OAuthUrlResponse:
    state = generate_url_token()
    return OAuthUrlResponse(url=oauth_service.build_authorize_url(provider, state))


@router.get("/{provider}/callback", response_model=TokenResponse)
def callback(
    provider: str,
    request: Request,
    code: str = Query(...),
    state: str = Query(""),
    db: Session = Depends(get_db),
) -> TokenResponse:
    user, restored = oauth_service.login_with_provider(db, provider, code, state)
    access, refresh = auth_service.issue_tokens(
        db, user, method=provider, ip=client_ip(request), user_agent=user_agent(request)
    )
    return TokenResponse(access_token=access, refresh_token=refresh, restored=restored)


@router.post("/complete", response_model=UserResponse)
def complete(
    body: SnsCompleteRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> User:
    return oauth_service.complete_sns_signup(
        db,
        current_user,
        body.email,
        body.marketing_consent,
        member_category=body.member_category,
        name=body.name,
        phone=body.phone,
        company_name=body.company_name,
        marketing_sms=body.marketing_sms,
        marketing_email=body.marketing_email,
        store_info=body.store_info.model_dump() if body.store_info else None,
    )
