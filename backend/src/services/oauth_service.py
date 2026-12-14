"""소셜 로그인(카카오/네이버) — authorize URL, 토큰 교환, 프로필 조회, 유저 연동.

state CSRF 검증은 세션 저장소가 필요해 MVP에서는 생략(프런트 연동 시 추가).
비밀번호 재설정/이메일 로그인과 동일한 users 테이블을 공유하며, 소셜 계정은
social_accounts 로 매핑한다.
"""
from __future__ import annotations

from urllib.parse import urlencode

import httpx
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.config import get_settings
from src.models.user import SocialAccount, User

settings = get_settings()

_PROVIDERS = {
    "kakao": {
        "authorize_url": "https://kauth.kakao.com/oauth/authorize",
        "token_url": "https://kauth.kakao.com/oauth/token",
        "profile_url": "https://kapi.kakao.com/v2/user/me",
    },
    "naver": {
        "authorize_url": "https://nid.naver.com/oauth2.0/authorize",
        "token_url": "https://nid.naver.com/oauth2.0/token",
        "profile_url": "https://openapi.naver.com/v1/nid/me",
    },
}

# 소셜 제공자가 이메일을 주지 않았을 때 넣는 자리표시 이메일의 도메인.
PLACEHOLDER_EMAIL_SUFFIX = "@social.local"


def _conf(provider: str) -> dict:
    if provider not in _PROVIDERS:
        raise HTTPException(status_code=404, detail="지원하지 않는 소셜 제공자입니다.")
    creds = {
        "kakao": (settings.kakao_client_id, settings.kakao_client_secret, settings.kakao_redirect_uri),
        "naver": (settings.naver_client_id, settings.naver_client_secret, settings.naver_redirect_uri),
    }[provider]
    return {**_PROVIDERS[provider], "client_id": creds[0], "client_secret": creds[1], "redirect_uri": creds[2]}


# 로그인 시 계정 선택/재동의 화면 파라미터 (로그아웃·비밀번호 재입력 없음).
# - kakao: prompt=select_account → 저장된 카카오 계정이 여러 개면 계정 선택 화면 표시,
#   하나뿐이면 그대로 통과.
# - naver: auth_type=reprompt → 재인증/재동의 화면 표출.
_AUTHORIZE_EXTRA_PARAMS = {
    "kakao": {"prompt": "select_account"},
    "naver": {"auth_type": "reprompt"},
}


def build_authorize_url(provider: str, state: str) -> str:
    conf = _conf(provider)
    params = {
        "response_type": "code",
        "client_id": conf["client_id"],
        "redirect_uri": conf["redirect_uri"],
        "state": state,
        **_AUTHORIZE_EXTRA_PARAMS.get(provider, {}),
    }
    return f"{conf['authorize_url']}?{urlencode(params)}"


def _exchange_code(provider: str, code: str, state: str) -> dict:
    conf = _conf(provider)
    data = {
        "grant_type": "authorization_code",
        "client_id": conf["client_id"],
        "client_secret": conf["client_secret"],
        "redirect_uri": conf["redirect_uri"],
        "code": code,
        "state": state,
    }
    with httpx.Client(timeout=10) as client:
        resp = client.post(conf["token_url"], data=data)
    if resp.status_code != 200:
        raise HTTPException(status_code=401, detail="소셜 토큰 교환에 실패했습니다.")
    return resp.json()


def _fetch_profile(provider: str, access_token: str) -> dict:
    conf = _conf(provider)
    with httpx.Client(timeout=10) as client:
        resp = client.get(conf["profile_url"], headers={"Authorization": f"Bearer {access_token}"})
    if resp.status_code != 200:
        raise HTTPException(status_code=401, detail="소셜 프로필 조회에 실패했습니다.")
    body = resp.json()
    if provider == "kakao":
        account = body.get("kakao_account") or {}
        return {
            "provider_id": str(body.get("id")),
            "email": account.get("email"),
            "name": (account.get("profile") or {}).get("nickname"),
        }
    response = body.get("response") or {}
    return {
        "provider_id": str(response.get("id")),
        "email": response.get("email"),
        "name": response.get("name") or response.get("nickname"),
    }


def _ensure_not_sanctioned(user: User | None) -> None:
    """제재(sanctioned) 계정만 차단. 휴면/탈퇴는 여기서 막지 않는다."""
    if user is not None and user.status == "sanctioned":
        raise HTTPException(status_code=403, detail="서비스 이용이 제한되었습니다.")


def login_with_provider(db: Session, provider: str, code: str, state: str) -> tuple[User, bool]:
    """소셜 로그인 — (회원, 탈퇴 신청한 계정을 되살렸나). 처음 보는 소셜 계정이면 새 회원을 만든다."""
    from src.services import member_withdrawal_service as mw

    token_data = _exchange_code(provider, code, state)
    access_token = token_data.get("access_token")
    if not access_token:
        raise HTTPException(status_code=401, detail="소셜 토큰 교환에 실패했습니다.")
    profile = _fetch_profile(provider, access_token)
    provider_id = profile["provider_id"]
    if not provider_id:
        raise HTTPException(status_code=401, detail="소셜 프로필 식별자를 가져오지 못했습니다.")

    account = (
        db.query(SocialAccount)
        .filter(SocialAccount.provider == provider, SocialAccount.provider_id == provider_id)
        .first()
    )
    if account is not None:
        user = db.query(User).filter(User.id == account.user_id).first()
        if user is not None and mw.is_due(user):
            # 유예가 끝난 계정 — 지우고 처음 가입처럼 새로 만든다.
            mw.finalize(db, user)
            account = None
    if account is not None:
        _ensure_not_sanctioned(user)
        restored = mw.on_login(db, user)
        account.access_token = access_token
        account.refresh_token = token_data.get("refresh_token")
        db.commit()
        db.refresh(user)
        return user, restored

    # 소셜 계정은 provider_id 로만 식별한다. 같은 이메일의 이메일가입/타 소셜 계정과
    # 병합하지 않고 별개 계정으로 관리(login_id = provider 네임스페이스).
    # 신규 소셜 가입: 이메일 인증 전까지 verified=False (프런트가 인증 화면으로 유도).
    # 제공자가 이메일을 주면 화면 pre-fill 용으로 email 에 저장, 없으면 placeholder.
    user = User(
        login_id=f"{provider}_{provider_id}",
        email=profile.get("email") or f"{provider}_{provider_id}{PLACEHOLDER_EMAIL_SUFFIX}",
        password=None,
        name=profile.get("name"),
        verified=False,
    )
    db.add(user)
    db.flush()

    db.add(
        SocialAccount(
            provider=provider,
            provider_id=provider_id,
            user_id=user.id,
            access_token=access_token,
            refresh_token=token_data.get("refresh_token"),
            expires_at=None,
        )
    )
    db.commit()
    db.refresh(user)
    return user, False


def complete_sns_signup(
    db: Session,
    user: User,
    email: str,
    marketing_consent: bool,
    member_category: str | None = None,
    name: str | None = None,
    phone: str | None = None,
    company_name: str | None = None,
    marketing_sms: bool | None = None,
    marketing_email: bool | None = None,
    store_info: dict | None = None,
) -> User:
    """SNS 가입 마무리 — 이메일 확정 + 회원정보·약관(마케팅 동의 · 받을 방법) 저장.

    시안(00. 회원가입)상 카카오·네이버 가입은 이메일 인증 단계를 건너뛴다.
    그래서 소셜 제공자가 준 이메일(가입 시 user.email 에 저장)을 그대로 쓰면 인증을
    생략하고, 제공자가 이메일을 안 줬거나(placeholder) 다른 이메일로 바꾸면
    인증코드 확인(confirm)이 선행돼야 한다.
    """
    from src.services import auth_service

    provider_email = (
        None if user.email.endswith(PLACEHOLDER_EMAIL_SUFFIX) else user.email
    )
    if email != provider_email and not auth_service.is_email_verified(db, email):
        raise HTTPException(status_code=400, detail="이메일 인증이 필요합니다.")
    # 제휴사(콜라보)는 매장 정보가 꼭 있어야 한다(089) — 무엇을 바꾸기 전에 먼저 확인한다.
    final_category = member_category if member_category is not None else user.member_category
    store = auth_service.clean_partner_store_info(store_info) if final_category == "partner" else None
    # 연락받을 이메일은 수신 가능 여부만 확인하므로 이미 가입된 이메일이어도 허용.
    user.email = email
    user.verified = True
    # 회원 유형을 먼저 — 마케팅 받을 방법이 유형에 따라 다르다(광고주는 이메일만).
    if member_category is not None:
        user.member_category = member_category
    auth_service.set_marketing(user, marketing_consent, marketing_sms, marketing_email)
    if phone:
        from src.services import member_withdrawal_service as mw

        mw.find_pending(db, phone=phone)
        taken = (
            db.query(User).filter(User.phone == phone, User.id != user.id).first()
        )
        if taken:
            if taken.status == mw.WITHDRAWING:
                raise HTTPException(status_code=409, detail=auth_service.WITHDRAWING_PHONE)
            raise HTTPException(status_code=409, detail="이미 가입된 전화번호입니다.")
        user.phone = phone
    # 보내지 않은 값은 건드리지 않는다(예전 클라이언트·소셜 프로필 이름 보존).
    if name:
        user.name = name
    if company_name is not None:
        user.company_name = company_name or None
    if store:
        auth_service.apply_partner_store_info(db, user, store)
    db.commit()
    db.refresh(user)
    return user
