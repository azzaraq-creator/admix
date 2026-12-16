"""어드민 매장 관리 — 협업 확정 매장 엑셀(xlsx).

매장 정보 · 위치 · 연결 회원만 담는다. 등급(금액 · 항목 점수 포함) · 사진 · 관리자 메모 · 모집 중인 콜라보 ·
콜라보 참여 기록은 넣지 않는다. 줄은 목록과 같은 조건 · 순서(최근 등록 순)다.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from io import BytesIO

from sqlalchemy.orm import Session

from src.models.partners_store import PartnersStore
from src.services import partners_service as ps

_KST = timezone(timedelta(hours=9))
_STATUS = {"active": "공개", "hidden": "비공개"}


def _when(dt: datetime | None) -> str | None:
    return dt.astimezone(_KST).strftime("%Y-%m-%d %H:%M") if dt else None


def _members(s: PartnersStore) -> str | None:
    """연결 회원 — 먼저 연결한 순으로 "고유번호 이름"(이름이 없으면 아이디)."""
    users = [m.user for m in s.members if m.user is not None]
    return ", ".join(" ".join(filter(None, [u.partner_code, u.name or u.login_id])) for u in users) or None


def _hours(s: PartnersStore) -> str | None:
    """운영 시간 — 요일 구분마다 "평일 10:00 ~ 22:00". 입력값 없이 글로만 적은 예전 매장은 그 글."""
    slots = [x for x in (s.hours or {}).get("slots") or [] if x.get("open") and x.get("close")]
    if not slots:
        return s.business_hours or None
    days = [x["days"] for x in slots]
    return ", ".join(f"{ps.hours_days_label(x['days'], days)} {x['open']} ~ {x['close']}" for x in slots)


def _closed(s: PartnersStore) -> str | None:
    closed = (s.hours or {}).get("closed") or []
    return ", ".join(ps.CLOSED_DAYS[d] for d in closed if d in ps.CLOSED_DAYS) or None


def _scope(key: str) -> Callable[[PartnersStore], str | None]:
    return lambda s: ps.SCOPE_VALUES.get(ps.clean_scope(s.scope).get(key, ""))


def _num(v) -> float | None:
    return float(v) if v is not None else None


# (칸 이름, 너비, 값) — 너비는 글자 수 기준.
_COLUMNS: list[tuple[str, int, Callable[[PartnersStore], object]]] = [
    ("매장 ID", 14, lambda s: s.store_code),
    ("매장명", 22, lambda s: s.name),
    ("매장 유형", 10, lambda s: s.store_type.name if s.store_type else None),
    ("공개 상태", 10, lambda s: _STATUS.get(s.status, s.status)),
    ("회원 연결", 10, lambda s: "연결됨" if any(m.user is not None for m in s.members) else "연결 전"),
    ("연결 회원", 28, _members),
    ("전화번호", 15, lambda s: s.phone),
    ("사장 이름", 10, lambda s: s.owner_name),
    ("주요 고객층", 20, lambda s: s.main_customers),
    ("규모(석)", 9, lambda s: s.seats),
    ("운영 시간", 36, _hours),
    ("휴무일", 16, _closed),
    ("소개", 40, lambda s: s.intro),
    *((f"가능 범위({label})", 12, _scope(key)) for key, label in ps.SCOPE_ITEMS.items()),
    ("주소", 36, lambda s: s.address),
    ("상세 주소", 16, lambda s: s.address_detail),
    ("시/도", 10, lambda s: s.city),
    ("시/군/구", 10, lambda s: s.district),
    ("위도", 12, lambda s: _num(s.latitude)),
    ("경도", 12, lambda s: _num(s.longitude)),
    ("매체 찾기 ID", 12, lambda s: s.media_id),
    ("등록일시", 17, lambda s: _when(s.created_at)),
    ("마지막 수정", 17, lambda s: _when(s.updated_at)),
]
# 줄바꿈이 들어갈 수 있는 칸 — 칸 안에서 줄을 바꿔 보인다.
_WRAP = {"소개"}


def export_partnered_xlsx(
    db: Session, *, keyword: str | None = None, store_type: int | None = None, grade: str | None = None
) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    stores = (
        ps.admin_query(db, keyword=keyword, linked="yes", store_type=store_type, grade=grade)
        .order_by(PartnersStore.created_at.desc())
        .all()
    )
    wb = Workbook()
    ws = wb.active
    ws.title = "협업 확정 매장"
    ws.append([label for label, _, _ in _COLUMNS])
    for s in stores:
        ws.append([value(s) for _, _, value in _COLUMNS])

    head_font, head_fill = Font(bold=True), PatternFill("solid", fgColor="F5F5F5")
    top = Alignment(vertical="top")
    wrap = Alignment(vertical="top", wrap_text=True)
    for col, (label, width, _) in enumerate(_COLUMNS, start=1):
        letter = get_column_letter(col)
        ws.column_dimensions[letter].width = width
        head = ws.cell(row=1, column=col)
        head.font, head.fill = head_font, head_fill
        for row in range(2, ws.max_row + 1):
            ws.cell(row=row, column=col).alignment = wrap if label in _WRAP else top
    ws.freeze_panes = "C2"
    ws.auto_filter.ref = ws.dimensions
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()
