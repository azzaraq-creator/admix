"""메일 · 카카오톡 버튼 주소 — 사이트 주소(https://www.admix.co.kr) + "/" + 상황마다 코드에서 정한 뒷부분.

뒷부분엔 #{변수}를 넣을 수 있고, 보낼 때 값을 주소에 맞게(%xx) 바꿔 넣는다. 어드민 화면은 주소를 보기만 한다.
"""
from __future__ import annotations

import re
from urllib.parse import quote

SITE_BASE = "https://www.admix.co.kr"
VAR_RE = re.compile(r"#\{([^{}\s]+)\}")


def path(rest: str, values: dict[str, str]) -> str:
    """사이트 안 경로 — "/" + 값을 넣은 뒷부분. 뒷부분이 비면 사이트 첫 화면."""
    return "/" + VAR_RE.sub(lambda m: quote(values.get(m.group(1)) or "", safe=""), rest)


def full(base: str, site_path: str) -> str:
    """사이트 주소를 붙인 버튼 주소 — 사이트 주소가 없는 서버면 빈 주소(버튼이 빠진다). 첫 화면은 사이트 주소 그대로."""
    if not (base and site_path):
        return ""
    return base if site_path == "/" else f"{base}{site_path}"


def root_text() -> str:
    """화면에 보일 앞부분 — 사이트 주소 + "/"."""
    from src.config import get_settings

    return f"{get_settings().email_link_base or SITE_BASE}/"
