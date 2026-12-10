"""솔라피(카카오 브랜드메시지 · 알림톡) API — 키가 없으면 enabled() 가 False 라 아무것도 보내지 않는다.

인증은 HMAC-SHA256(date + salt, API Secret). 이미지는 먼저 올려 fileId 를 받고, 발송 때 imageId 로 붙인다.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import logging
import re
import secrets
from datetime import datetime, timezone

import httpx

from src.config import get_settings

logger = logging.getLogger(__name__)

API = "https://api.solapi.com"
TIMEOUT = 20.0


def enabled() -> bool:
    s = get_settings()
    return bool(s.solapi_api_key and s.solapi_api_secret and s.solapi_pfid)


def phone_digits(phone: str | None) -> str:
    """010-1234-5678 → 01012345678. 숫자가 아니면 빈 글."""
    return re.sub(r"\D", "", phone or "")


def _auth() -> str:
    s = get_settings()
    date = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    salt = secrets.token_hex(16)
    signature = hmac.new(s.solapi_api_secret.encode(), (date + salt).encode(), hashlib.sha256).hexdigest()
    return f"HMAC-SHA256 apiKey={s.solapi_api_key}, date={date}, salt={salt}, signature={signature}"


def _post(path: str, body: dict) -> dict:
    res = httpx.post(f"{API}{path}", json=body, headers={"Authorization": _auth()}, timeout=TIMEOUT)
    if res.status_code >= 400:
        try:
            err = res.json()
            detail = f"{err.get('errorCode')} {err.get('errorMessage')}"
        except ValueError:
            detail = res.text[:300]
        raise RuntimeError(f"솔라피 {path} {res.status_code}: {detail}")
    return res.json()


def upload_image(content: bytes, *, name: str = "image.jpg", file_type: str = "BMS") -> str:
    """이미지를 솔라피에 올리고 fileId 를 돌려준다. 브랜드메시지 이미지형은 file_type BMS."""
    body = {"file": base64.b64encode(content).decode(), "type": file_type, "name": name}
    return _post("/storage/v1/files", body)["fileId"]


def send_many(messages: list[dict], *, scheduled_at: datetime | None = None) -> dict:
    """여러 건을 한 그룹으로 보낸다. scheduled_at 이 있으면 그때 보내도록 예약한다.
    응답의 failedMessageList 는 접수 단계에서 거절된 건(번호 형식 등) — 카톡 도착 여부는 솔라피 발송 내역에서 본다."""
    body: dict = {"messages": messages}
    if scheduled_at is not None:
        body["scheduledDate"] = scheduled_at.isoformat()
    result = _post("/messages/v4/send-many/detail", body)
    failed = result.get("failedMessageList") or []
    if failed:
        logger.warning("솔라피 접수 실패 %d건: %s", len(failed), [f.get("statusMessage") for f in failed][:5])
    return result
