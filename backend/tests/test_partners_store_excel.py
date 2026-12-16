"""어드민 매장 관리 — 협업 확정 매장 엑셀. 매장 정보 · 위치 · 연결 회원만, 등급 · 메모 · 사진은 넣지 않는다."""

from __future__ import annotations

from datetime import datetime, timezone
from io import BytesIO

from openpyxl import load_workbook
from sqlalchemy.orm import Session

from src.models.user import User
from src.services import partners_service as ps
from src.services import partners_store_excel as pse
from tests.test_collab_flow import _store, db, partner  # noqa: F401


def _sheet(db: Session, keyword: str) -> list[dict]:
    ws = load_workbook(BytesIO(pse.export_partnered_xlsx(db, keyword=keyword))).active
    rows = list(ws.iter_rows(values_only=True))
    return [dict(zip(rows[0], r)) for r in rows[1:]]


def test_export_partnered_stores(db: Session, partner: User):  # noqa: F811
    ps.ensure_partner_code(db, partner)
    db.refresh(partner)
    linked = _store(db, partner)
    linked.phone, linked.seats, linked.admin_memo, linked.collab_grade = "02-000-0000", 24, "메모", "A"
    linked.scope = {"print": "ok", "goods": "no"}
    linked.hours = {"slots": [{"days": "daily", "open": "10:00", "close": "22:00"}], "closed": ["sat", "sun"]}
    solo = _store(db)  # 회원 없이 협업 확정
    solo.partnered_at = datetime.now(timezone.utc)
    _store(db)  # 협업 확정 전 — 엑셀에 없다
    db.commit()

    rows = _sheet(db, "테스트매장-")
    assert {r["매장명"] for r in rows} == {linked.name, solo.name}
    head = set(rows[0])
    assert not head & {"등급", "콜라보 금액", "관리자 메모", "사진"}
    row = next(r for r in rows if r["매장명"] == linked.name)
    assert (row["회원 연결"], row["연결 회원"]) == ("연결됨", f"{partner.partner_code} {partner.name}")
    assert (row["전화번호"], row["규모(석)"], row["휴무일"]) == ("02-000-0000", 24, "토요일, 일요일")
    assert row["운영 시간"] == "매일 10:00 ~ 22:00"
    assert (row["가능 범위(브랜딩 제작물)"], row["가능 범위(브랜드 굿즈)"], row["가능 범위(공간 활용)"]) == (
        "가능",
        "불가능",
        None,
    )
    assert "메모" not in row.values() and "A" not in row.values()
    other = next(r for r in rows if r["매장명"] == solo.name)
    assert (other["회원 연결"], other["연결 회원"]) == ("연결 전", None)
