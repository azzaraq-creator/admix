"""이메일 인증 비즈니스 로직 — 회원가입/로그인/토큰/비밀번호 재설정."""
from __future__ import annotations

import secrets
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from src.config import get_settings
from src.models.member_profile import BusinessRegistration, MemberSanction
from src.models.user import EmailVerification, PasswordReset, RefreshToken, User
from src.models.user_login_log import UserLoginLog
from src.utils.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    generate_url_token,
    hash_password,
    hash_token,
    verify_password,
)

settings = get_settings()

PASSWORD_RESET_TTL_SECONDS = 3600
EMAIL_CODE_TTL_SECONDS = 600

# 자동 로그인으로 볼 쉰 시간(100) — 토큰은 1시간짜리라 쓰는 동안엔 1시간쯤마다 바꾼다.
# 지난 토큰이 끝나고도 이만큼 넘게 아무것도 안 하다가 바꾸면 "다시 들어온 것"으로 보고 로그인 기록에 남긴다.
AUTO_LOGIN_IDLE = timedelta(minutes=30)


def issue_tokens(
    db: Session,
    user: User,
    remember: bool = False,
    *,
    method: str | None = None,
    ip: str | None = None,
    user_agent: str | None = None,
) -> tuple[str, str]:
    """토큰을 준다. method 가 있으면 로그인 기록(100)에 한 줄 남긴다 — 쓰는 동안 바꾸는 토큰은 method 없이."""
    access = create_access_token(
        {"sub": str(user.id)}, settings.jwt_access_secret, settings.jwt_access_expires
    )
    refresh_expires = (
        settings.jwt_refresh_expires_remember if remember else settings.jwt_refresh_expires
    )
    refresh = create_refresh_token(
        {"sub": str(user.id), "remember": remember},
        settings.jwt_refresh_secret,
        refresh_expires,
    )
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(seconds=refresh_expires)
    db.add(RefreshToken(token=hash_token(refresh), user_id=user.id, expires_at=expires_at))
    # 마지막 로그인(091) — 회원 정보 수정이 아니라서 updated_at(마지막 업데이트)은 그대로 둔다(onupdate 막기).
    db.query(User).filter(User.id == user.id).update(
        {User.last_login_at: now, User.updated_at: User.updated_at}, synchronize_session=False
    )
    if method:
        db.add(UserLoginLog(user_id=user.id, method=method, ip=ip, user_agent=user_agent, created_at=now))
    db.commit()
    return access, refresh


# 탈퇴를 신청한(유예 중) 계정과 겹칠 때 — 가입 화면은 먼저 이메일 · 번호 확인에서 복구 창을 띄우고, 이건 그 뒤 마지막 검사.
WITHDRAWING_EMAIL = "탈퇴를 신청한 계정의 이메일이에요. 그 계정으로 로그인하면 복구돼요."
WITHDRAWING_PHONE = "탈퇴를 신청한 계정의 전화번호예요. 그 계정으로 로그인하면 복구돼요."


def register(
    db: Session,
    email: str,
    password: str,
    name: str | None,
    phone: str | None = None,
    membership_type: str = "individual",
    company_name: str | None = None,
    marketing_consent: bool = False,
    member_category: str | None = None,
    marketing_sms: bool | None = None,
    marketing_email: bool | None = None,
    store_info: dict | None = None,
) -> User:
    if not is_email_verified(db, email):
        raise HTTPException(status_code=400, detail="이메일 인증이 필요합니다.")
    # 제휴사(콜라보) 매장 정보는 계정을 만들기 전에 먼저 확인한다(빠졌으면 계정도 만들지 않는다).
    store = clean_partner_store_info(store_info) if member_category == "partner" else None
    from src.services import member_withdrawal_service as mw

    # 유예가 끝났는데 아직 안 지운 계정은 여기서 지우고 본다(가입이 막히지 않게).
    mw.find_pending(db, email=email, phone=phone)
    taken = db.query(User).filter(User.login_id == email).first()
    if taken:
        if taken.status == mw.WITHDRAWING:
            raise HTTPException(status_code=409, detail=WITHDRAWING_EMAIL)
        raise HTTPException(status_code=409, detail="이미 가입된 이메일입니다.")
    taken = db.query(User).filter(User.phone == phone).first() if phone else None
    if taken:
        if taken.status == mw.WITHDRAWING:
            raise HTTPException(status_code=409, detail=WITHDRAWING_PHONE)
        raise HTTPException(status_code=409, detail="이미 가입된 전화번호입니다.")
    user = User(
        login_id=email,
        email=email,
        password=hash_password(password),
        name=name,
        phone=phone or None,
        membership_type=membership_type,
        member_category=member_category or "general",
        company_name=company_name or None,
    )
    set_marketing(user, marketing_consent, marketing_sms, marketing_email)
    db.add(user)
    if store:
        apply_partner_store_info(db, user, store)
    db.commit()
    db.refresh(user)
    return user


# admix 자기 사업자 번호(11-18) — 제휴사 가입 매장 정보에 쓰면 막는다(사용자: "admix 번호만 막아줘").
# 다른 회원과 같은 번호는 막지 않는다 — 같은 매장을 함께 운영하는 분(094)이 같은 번호로 가입한다.
ADMIX_BUSINESS_REGISTRATION_NO = "533-81-03199"


def clean_partner_store_info(info: dict | None) -> dict:
    """제휴사 가입 "매장 정보"(089, 2026-11-13 사용자) — 상호 · 사업자 번호 · 대표자명 · 주소는 필수, 상세 주소는 선택.
    사업자 번호는 숫자 10자리를 000-00-00000 으로 맞춰 저장한다(광고주 사업자 번호와 같은 모양). 빠지거나 틀리면 400."""
    info = info or {}
    out = {
        key: str(info.get(key) or "").strip()
        for key in ("business_name", "business_registration_no", "representative_name", "address", "address_detail")
    }
    missing = [
        label
        for key, label in (
            ("business_name", "상호"),
            ("business_registration_no", "사업자 번호"),
            ("representative_name", "대표자명"),
            ("address", "주소"),
        )
        if not out[key]
    ]
    if missing:
        raise HTTPException(status_code=400, detail=f"매장 정보({' · '.join(missing)})를 입력해 주세요.")
    digits = "".join(ch for ch in out["business_registration_no"] if ch.isdigit())
    if len(digits) != 10:
        raise HTTPException(status_code=400, detail="사업자 번호는 숫자 10자리로 입력해 주세요.")
    out["business_registration_no"] = f"{digits[:3]}-{digits[3:5]}-{digits[5:]}"
    if out["business_registration_no"] == ADMIX_BUSINESS_REGISTRATION_NO:
        raise HTTPException(
            status_code=400, detail="admix 사업자 번호로는 가입할 수 없어요. 매장의 사업자 번호를 입력해 주세요."
        )
    out["address_detail"] = out["address_detail"] or None
    return out


def apply_partner_store_info(db: Session, user: User, store: dict) -> None:
    """확인한 매장 정보를 사업자 등록 줄에 적는다 — 줄이 없으면 미등록 상태로 만든다(인증 상태 · 등록증 파일은 그대로)."""
    reg = user.business_registration
    if reg is None:
        reg = BusinessRegistration(status="unregistered")
        user.business_registration = reg
        db.add(reg)
    for key, value in store.items():
        setattr(reg, key, value)


def set_marketing(
    user: User, consent: bool | None, sms: bool | None = None, email: bool | None = None
) -> None:
    """마케팅 정보 수신 동의와 받을 방법(문자 · 이메일, 083) — 보낸 값만 바꾼다.
    방법을 안 보내고 동의만 켜면(가입 · admix 내 정보) 둘 다 받는 것으로 본다.
    동의를 켠 채 방법을 모두 끄면 안 된다. 동의를 끄면 고른 방법은 그대로 두었다가 다시 켤 때 쓴다.
    카카오톡은 제휴사만 — 다른 회원은 받을 방법이 이메일 하나(부르기 전에 member_category 를 먼저 정해 둔다)."""
    if user.member_category != "partner":
        sms = None
        user.marketing_sms = False
        if email is None and (consent or (consent is None and user.marketing_consent)):
            email = True
    if consent is not None:
        user.marketing_consent = consent
    if sms is not None:
        user.marketing_sms = sms
    if email is not None:
        user.marketing_email = email
    if user.marketing_consent and not (user.marketing_sms or user.marketing_email):
        if sms is None and email is None:
            user.marketing_sms = user.marketing_email = True
        else:
            raise HTTPException(status_code=400, detail="마케팅 정보를 받을 방법을 하나 이상 골라 주세요.")


def reset_business_verification(user: User) -> None:
    """회원 유형을 바꾸면 사업자 인증을 처음부터 다시 받게 한다 — 올린 등록증과 인증 · 반려 상태를 비운다.

    상호 · 사업자등록번호 · 주소 같은 입력 칸은 그대로 둔다(제휴사 매장 정보 · 협약서가 쓴다). 반려 기록(095)도 그대로.
    """
    reg = user.business_registration
    if reg is None:
        return
    reg.status = "unregistered"
    reg.license_file_url = None
    reg.license_file_name = None
    reg.license_uploaded_at = None
    reg.verified_at = None
    reg.provisional_at = None
    reg.rejected_at = None
    reg.reject_reason = None


def update_profile(
    db: Session,
    user: User,
    name: str | None = None,
    company_name: str | None = None,
    phone: str | None = None,
    marketing_consent: bool | None = None,
    marketing_sms: bool | None = None,
    marketing_email: bool | None = None,
    member_category: str | None = None,
    contact_name: str | None = None,
    position: str | None = None,
    department: str | None = None,
) -> User:
    if member_category is not None and member_category != user.member_category:
        # 슈퍼 계정 묶음(087)은 유형마다 계정이 따로라, 유형을 바꾸면 계정 전환 목록이 꼬인다.
        if user.account_group_id is not None:
            raise HTTPException(
                status_code=400,
                detail="슈퍼 계정은 회원 유형을 바꿀 수 없습니다. 계정 전환을 이용해 주시기 바랍니다.",
            )
        user.member_category = member_category
        reset_business_verification(user)
    # 담당자 정보 — 보낸 칸만 바꾸고, 빈 값이면 지운다.
    for key, value in (("contact_name", contact_name), ("position", position), ("department", department)):
        if value is not None:
            setattr(user, key, value.strip() or None)
    if name is not None:
        user.name = name
    if company_name is not None:
        user.company_name = company_name or None
    if phone is not None:
        if phone and db.query(User).filter(
            User.phone == phone, User.id != user.id
        ).first():
            raise HTTPException(status_code=409, detail="이미 사용 중인 전화번호입니다.")
        user.phone = phone or None
    set_marketing(user, marketing_consent, marketing_sms, marketing_email)
    db.commit()
    db.refresh(user)
    return user


def authenticate(db: Session, email: str, password: str) -> tuple[User, bool]:
    """이메일 · 비밀번호 로그인. 탈퇴를 신청한(유예 중) 계정이면 되살린다 — (회원, 되살렸나)."""
    from src.services import member_withdrawal_service as mw

    user = db.query(User).filter(User.login_id == email).first()
    if user is None or user.password is None or not verify_password(password, user.password):
        raise HTTPException(status_code=401, detail="이메일 또는 비밀번호가 올바르지 않습니다.")
    restored = mw.on_login(db, user)
    ensure_can_sign_in(db, user)
    return user, restored


def ensure_can_sign_in(db: Session, user: User) -> None:
    """로그인해도 되는 계정인지 — 탈퇴 · 탈퇴 신청 · 지금 제재 중이면 403. 로그인과 계정 전환이 같이 쓴다.
    탈퇴 신청(유예 중) 계정은 로그인이 먼저 되살린다(authenticate) — 계정 전환으로는 되살리지 않는다."""
    if user.status == "withdrawn":
        raise HTTPException(status_code=403, detail="탈퇴한 계정입니다.")
    if user.status == "withdrawing":
        raise HTTPException(status_code=403, detail="탈퇴를 신청한 계정입니다.")
    # 제재는 status 플래그가 아니라 제재 기간(오늘이 start_date~end_date 사이)으로 판정.
    # end_date 없음 = 무기한. 미래 제재/종료된 제재는 로그인 차단하지 않는다.
    today = date.today()
    active_sanction = (
        db.query(MemberSanction)
        .filter(
            MemberSanction.user_id == user.id,
            MemberSanction.start_date <= today,
            or_(
                MemberSanction.end_date.is_(None),
                MemberSanction.end_date >= today,
            ),
        )
        .first()
    )
    if active_sanction is not None:
        raise HTTPException(status_code=403, detail="서비스 이용이 제한되었습니다.")


def switch_account(
    db: Session,
    current: User,
    target_id,
    remember: bool = False,
    refresh_token: str | None = None,
) -> tuple[str, str]:
    """슈퍼 계정 묶음(087) 안에서 다른 계정으로 옮긴다 — 같은 묶음일 때만. 지금 계정의 리프레시 토큰은 폐기한다."""
    target = db.query(User).filter(User.id == target_id).first()
    if (
        target is None
        or current.account_group_id is None
        or target.account_group_id != current.account_group_id
    ):
        raise HTTPException(status_code=403, detail="전환할 수 없는 계정이에요.")
    ensure_can_sign_in(db, target)
    if refresh_token:
        row = db.query(RefreshToken).filter(RefreshToken.token == hash_token(refresh_token)).first()
        if row is not None and row.user_id == current.id:
            row.revoked = True
    # 내부 계정 전환은 로그인 기록(100)에 남기지 않는다(11-26 사용자: "계정 전환은 빼줘").
    return issue_tokens(db, target, remember=remember)


def withdraw(db: Session, user: User, *, reason: str | None = None) -> datetime:
    """탈퇴 신청 — 바로 지우지 않고 30일 유예(128). 계정을 지우는 때를 돌려준다."""
    from src.services import member_withdrawal_service as mw

    return mw.request(db, user, reason=reason)


def rotate_refresh_token(
    db: Session, refresh_token: str, ip: str | None = None, user_agent: str | None = None
) -> tuple[str, str]:
    payload = decode_token(refresh_token, settings.jwt_refresh_secret)
    if payload is None or payload.get("type") != "refresh":
        raise HTTPException(status_code=401, detail="유효하지 않은 리프레시 토큰입니다.")
    row = db.query(RefreshToken).filter(RefreshToken.token == hash_token(refresh_token)).first()
    if row is None:
        raise HTTPException(status_code=401, detail="만료되었거나 폐기된 토큰입니다.")
    if row.revoked:
        # 이미 폐기된 토큰의 재사용 = 탈취 정황(RFC 6819). 해당 유저 전체 세션 무효화.
        db.query(RefreshToken).filter(
            RefreshToken.user_id == row.user_id, RefreshToken.revoked == False  # noqa: E712
        ).update({"revoked": True})
        db.commit()
        raise HTTPException(status_code=401, detail="보안을 위해 다시 로그인해 주세요.")
    if row.expires_at < datetime.now(timezone.utc):
        raise HTTPException(status_code=401, detail="만료되었거나 폐기된 토큰입니다.")
    user = db.query(User).filter(User.id == row.user_id).first()
    if user is None or user.status == "withdrawing":
        raise HTTPException(status_code=401, detail="사용자를 찾을 수 없습니다.")
    row.revoked = True
    db.commit()
    # 지난 토큰이 끝나고(1시간) 30분 넘게 쉬었다가 바꾸면 자동 로그인으로 다시 들어온 것(100).
    # 쓰는 동안 1시간마다 바꾸는 건 기록하지 않는다.
    idle = datetime.now(timezone.utc) - row.created_at - timedelta(seconds=settings.jwt_access_expires)
    method = "auto" if idle > AUTO_LOGIN_IDLE else None
    return issue_tokens(
        db, user, bool(payload.get("remember", False)), method=method, ip=ip, user_agent=user_agent
    )


def revoke_refresh_token(db: Session, refresh_token: str) -> None:
    row = db.query(RefreshToken).filter(RefreshToken.token == hash_token(refresh_token)).first()
    if row is not None and not row.revoked:
        row.revoked = True
        db.commit()


def change_password(db: Session, user: User, current: str, new: str) -> None:
    if user.password is None or not verify_password(current, user.password):
        raise HTTPException(status_code=400, detail="현재 비밀번호가 올바르지 않습니다.")
    user.password = hash_password(new)
    db.commit()


def create_password_reset(db: Session, email: str) -> str | None:
    # 비밀번호 재설정은 이메일 가입자 전용 → 가입한 이메일(login_id, 유니크) 기준 조회.
    # 추가로 비밀번호 보유(password IS NOT NULL) 계정만 대상(SNS 전용 계정 제외).
    user = (
        db.query(User)
        .filter(User.login_id == email, User.password.isnot(None))
        .first()
    )
    if user is None:
        return None
    token = generate_url_token()
    expires_at = datetime.now(timezone.utc) + timedelta(seconds=PASSWORD_RESET_TTL_SECONDS)
    db.add(PasswordReset(token=token, user_id=user.id, expires_at=expires_at))
    db.commit()
    return token


def send_password_reset_email(email: str, token: str) -> None:
    """비밀번호 재설정 링크 이메일 발송 (BackgroundTask 로 호출)."""
    from src.utils.mailer import send_email

    base = settings.email_link_base
    link = f"{base}/reset-password?token={token}"
    seconds = PASSWORD_RESET_TTL_SECONDS
    expiry = f"{seconds // 3600}시간" if seconds % 3600 == 0 else f"{seconds // 60}분"
    logo_html = (
        f'<img src="{base}/service/admix-logo-email-light.png" alt="admix" '
        'width="105" height="30" style="display:block;border:0;width:105px;height:30px">'
        if base
        else 'admix<span style="color:#7a3fe0">●</span>'
    )
    subject = "[admix] 새로운 비밀번호를 재설정해주세요"
    text = (
        "안녕하세요.\n"
        "회원님의 비밀번호 재설정 요청이 접수되었습니다.\n"
        "아래 링크를 클릭하여 새로운 비밀번호를 설정해 주세요.\n\n"
        f"{link}\n\n"
        f"링크는 보안을 위해 {expiry} 후 만료됩니다.\n"
        "만약 비밀번호 재설정을 요청하지 않으셨다면 본 메일을 무시해 주세요.\n"
        "감사합니다."
    )
    html = f"""\
<div style="margin:0;padding:0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr>
      <td align="center" style="padding:24px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">
          <tr>
            <td style="padding:24px 0;font-family:'Pretendard',-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;font-size:22px;font-weight:700;letter-spacing:0.5px">
              {logo_html}
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:17px;font-family:'Pretendard',-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;font-size:20px;font-weight:600;line-height:28px;letter-spacing:-0.08px">
              [admix] 새로운 비밀번호를 재설정해주세요
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:17px;font-family:'Pretendard',-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;font-size:16px;font-weight:500;line-height:24px">
              안녕하세요.<br>
              회원님의 비밀번호 재설정 요청이 접수되었습니다.<br>
              아래 버튼을 클릭하여 새로운 비밀번호를 설정해 주세요.
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:17px">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td bgcolor="#7a3fe0" style="border-radius:8px">
                    <a href="{link}" style="display:inline-block;padding:12px 16px;font-family:'Pretendard',-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;font-size:16px;font-weight:500;line-height:24px;color:#ffffff;text-decoration:none;border-radius:8px">비밀번호 재설정</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="font-family:'Pretendard',-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;font-size:16px;font-weight:500;line-height:24px">
              링크는 보안을 위해 {expiry} 후 만료됩니다.<br>
              만약 비밀번호 재설정을 요청하지 않으셨다면 본 메일을 무시해 주세요.<br>
              감사합니다.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</div>"""
    send_email(email, subject, text, html)


def confirm_password_reset(db: Session, token: str, new_password: str) -> None:
    row = db.query(PasswordReset).filter(PasswordReset.token == token).first()
    if row is None or row.used or row.expires_at < datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="유효하지 않거나 만료된 토큰입니다.")
    user = db.query(User).filter(User.id == row.user_id).first()
    if user is None:
        raise HTTPException(status_code=400, detail="사용자를 찾을 수 없습니다.")
    user.password = hash_password(new_password)
    row.used = True
    db.query(RefreshToken).filter(
        RefreshToken.user_id == user.id, RefreshToken.revoked == False  # noqa: E712
    ).update({"revoked": True})
    db.commit()


def create_email_verification(db: Session, email: str) -> str:
    """이메일 인증코드(6자리) 발급. 이전 미인증 코드는 정리하고 새로 발급."""
    db.query(EmailVerification).filter(
        EmailVerification.email == email, EmailVerification.verified == False  # noqa: E712
    ).delete()
    code = f"{secrets.randbelow(1_000_000):06d}"
    expires_at = datetime.now(timezone.utc) + timedelta(seconds=EMAIL_CODE_TTL_SECONDS)
    db.add(EmailVerification(email=email, code=code, expires_at=expires_at))
    db.commit()
    return code


def send_email_verification_code(email: str, code: str) -> None:
    """이메일 인증코드 발송 (BackgroundTask 로 호출)."""
    from src.utils.mailer import send_email

    minutes = EMAIL_CODE_TTL_SECONDS // 60
    base = settings.email_link_base
    logo_html = (
        f'<img src="{base}/service/admix-logo-email-light.png" alt="admix" '
        'width="105" height="30" style="display:block;border:0;width:105px;height:30px">'
        if base
        else 'admix<span style="color:#7a3fe0">●</span>'
    )
    subject = "[admix] 이메일 인증코드를 확인해주세요"
    text = (
        "안녕하세요.\n"
        "회원가입을 위한 이메일 인증 요청이 접수되었습니다.\n"
        "아래 인증코드를 입력하여 이메일 인증을 완료해 주세요.\n\n"
        f"인증코드 : {code}\n\n"
        f"인증코드는 보안을 위해 {minutes}분 후 만료됩니다.\n"
        "만약 이메일 인증을 요청하지 않으셨다면 본 메일을 무시해 주세요.\n"
        "감사합니다."
    )
    html = f"""\
<div style="margin:0;padding:0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr>
      <td align="center" style="padding:24px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">
          <tr>
            <td style="padding:24px 0;font-family:'Pretendard',-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;font-size:22px;font-weight:700;letter-spacing:0.5px">
              {logo_html}
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:17px;font-family:'Pretendard',-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;font-size:20px;font-weight:600;line-height:28px;letter-spacing:-0.08px">
              [admix] 이메일 인증코드를 확인해주세요
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:17px;font-family:'Pretendard',-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;font-size:16px;font-weight:500;line-height:24px">
              안녕하세요.<br>
              회원가입을 위한 이메일 인증 요청이 접수되었습니다.<br>
              아래 인증코드를 입력하여 이메일 인증을 완료해 주세요.
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:17px;font-family:'Pretendard',-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif">
              <p style="margin:0;font-size:16px;font-weight:500;line-height:24px">인증코드</p>
              <p style="margin:4px 0 0;font-size:24px;font-weight:700;line-height:32px;letter-spacing:-0.1px">{code}</p>
            </td>
          </tr>
          <tr>
            <td style="font-family:'Pretendard',-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;font-size:16px;font-weight:500;line-height:24px">
              인증코드는 보안을 위해 {minutes}분 후 만료됩니다.<br>
              만약 이메일 인증을 요청하지 않으셨다면 본 메일을 무시해 주세요.<br>
              감사합니다.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</div>"""
    send_email(email, subject, text, html)


def confirm_email_verification(db: Session, email: str, code: str) -> None:
    """인증코드 확인. 성공 시 해당 이메일을 인증 완료 상태로 표시."""
    row = (
        db.query(EmailVerification)
        .filter(EmailVerification.email == email, EmailVerification.verified == False)  # noqa: E712
        .order_by(EmailVerification.created_at.desc())
        .first()
    )
    if row is None or row.expires_at < datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="인증번호가 만료되었습니다. 다시 요청해 주세요.")
    if row.code != code:
        raise HTTPException(status_code=400, detail="인증번호가 올바르지 않습니다.")
    row.verified = True
    db.commit()


def is_email_verified(db: Session, email: str) -> bool:
    """해당 이메일에 대해 인증 완료된 코드가 존재하는지."""
    return (
        db.query(EmailVerification)
        .filter(EmailVerification.email == email, EmailVerification.verified == True)  # noqa: E712
        .first()
        is not None
    )


def is_phone_registered(db: Session, phone: str, exclude_user_id=None) -> bool:
    """전화번호가 다른 회원에게 이미 쓰이는지 — 회원정보 단계 중복 체크용.

    register / update_profile 의 409 판정과 같은 조건(완전 일치)이다. SNS 가입은
    소셜 로그인 때 회원이 먼저 생기므로 본인(exclude_user_id)은 빼고 본다.
    """
    query = db.query(User).filter(User.phone == phone)
    if exclude_user_id is not None:
        query = query.filter(User.id != exclude_user_id)
    return query.first() is not None


def is_email_registered(db: Session, email: str) -> bool:
    """해당 이메일이 이미 가입 아이디(login_id)로 사용 중인지 — 이메일 가입 중복 체크용."""
    return db.query(User).filter(User.login_id == email).first() is not None


def change_contact_email(db: Session, user: User, email: str, code: str) -> User:
    """연락받을(인증) 이메일 변경 — 인증코드 확인 후 email 갱신.

    email 은 수신 가능 여부만 검증하므로 이미 가입된 이메일이어도 허용(중복 가능).
    로그인 아이디(login_id)는 변경하지 않는다.

    화면에서 먼저 /email/verify/confirm 으로 "확인"을 받은 뒤 변경하므로, 이미 인증 완료된
    코드도 받는다. 단 가장 최근에 발급된 코드여야 하고(재전송 전 옛 코드는 무효) 만료 전이어야 한다.
    """
    row = (
        db.query(EmailVerification)
        .filter(EmailVerification.email == email)
        .order_by(EmailVerification.created_at.desc())
        .first()
    )
    if row is None or row.expires_at < datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="인증번호가 만료되었습니다. 다시 요청해 주세요.")
    if row.code != code:
        raise HTTPException(status_code=400, detail="인증번호가 올바르지 않습니다.")
    row.verified = True
    user.email = email
    db.commit()
    db.refresh(user)
    return user
