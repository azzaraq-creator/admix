"""콜라보 매장 금액 — 하루 금액 × 진행 일수(기간 할인), 매장 휴무일은 뺀다.
화면 frontend/lib/collabFee.ts · closedDays.ts 와 같은 계산이다(할인 칸 · 반올림 · 휴무일 세기)."""

from __future__ import annotations

from datetime import date, timedelta

# 기간 할인 — 진행 일수가 이 일수를 넘기면 그 할인(%) · 가장 긴 칸. 화면 FEE_PLANS 와 같다.
FEE_PLAN_OFFS = ((3, 0), (7, 10), (30, 15))

# 한국 공휴일 — 화면 frontend/lib/krHolidays.ts 와 같은 목록(해마다 다음 해를 더한다).
KR_HOLIDAYS = frozenset(
    {
    "2026-01-01",  # 신정
    "2026-02-16",  # 설날 연휴
    "2026-02-17",  # 설날
    "2026-02-18",  # 설날 연휴
    "2026-03-01",  # 삼일절
    "2026-03-02",  # 대체공휴일(삼일절)
    "2026-05-01",  # 노동절
    "2026-05-05",  # 어린이날
    "2026-05-24",  # 부처님오신날
    "2026-05-25",  # 대체공휴일(부처님오신날)
    "2026-06-03",  # 전국동시지방선거
    "2026-06-06",  # 현충일
    "2026-07-17",  # 제헌절
    "2026-08-15",  # 광복절
    "2026-08-17",  # 대체공휴일(광복절)
    "2026-09-24",  # 추석 연휴
    "2026-09-25",  # 추석
    "2026-09-26",  # 추석 연휴
    "2026-10-03",  # 개천절
    "2026-10-05",  # 대체공휴일(개천절)
    "2026-10-09",  # 한글날
    "2026-12-25",  # 성탄절
    "2027-01-01",  # 신정
    "2027-02-06",  # 설날 연휴
    "2027-02-07",  # 설날
    "2027-02-08",  # 설날 연휴
    "2027-02-09",  # 대체공휴일(설날)
    "2027-03-01",  # 삼일절
    "2027-05-01",  # 노동절
    "2027-05-03",  # 대체공휴일(노동절)
    "2027-05-05",  # 어린이날
    "2027-05-13",  # 부처님오신날
    "2027-06-06",  # 현충일
    "2027-07-17",  # 제헌절
    "2027-07-19",  # 대체공휴일(제헌절)
    "2027-08-15",  # 광복절
    "2027-08-16",  # 대체공휴일(광복절)
    "2027-09-14",  # 추석 연휴
    "2027-09-15",  # 추석
    "2027-09-16",  # 추석 연휴
    "2027-10-03",  # 개천절
    "2027-10-04",  # 대체공휴일(개천절)
    "2027-10-09",  # 한글날
    "2027-10-11",  # 대체공휴일(한글날)
    "2027-12-25",  # 성탄절
    "2027-12-27",  # 대체공휴일(성탄절)
    }
)

# date.weekday() 0=월 … 6=일 → 휴무일 키(partners_service.CLOSED_DAYS).
_WEEK_KEYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")


def fee_off_for(days: int) -> int:
    off = 0
    for d, o in FEE_PLAN_OFFS:
        if days >= d:
            off = o
    return off


def closed_dates(hours: dict | None, start: date, end: date) -> list[date]:
    """기간(start ~ end, 둘 다 포함) 중 매장이 쉬는 날 — 휴무 요일이거나, 공휴일 휴무 매장의 공휴일."""
    closed = set((hours or {}).get("closed") or [])
    if not closed or end < start:
        return []
    out: list[date] = []
    d = start
    while d <= end:
        if _WEEK_KEYS[d.weekday()] in closed or ("holiday" in closed and d.isoformat() in KR_HOLIDAYS):
            out.append(d)
        d += timedelta(days=1)
    return out


def period_fee(day_fee: int, start: date, end: date, hours: dict | None = None) -> int:
    """하루 금액 × 영업일(진행 일수 − 휴무일) − 기간 할인. 할인율은 진행 일수로 정한다."""
    days = (end - start).days + 1
    if days <= 0:
        return day_fee
    open_days = max(0, days - len(closed_dates(hours, start, end)))
    # 반올림은 화면 Math.round 와 같게 0.5 올림.
    return (day_fee * open_days * (100 - fee_off_for(days)) + 50) // 100


def store_period_fee(store, start: date, end: date) -> int | None:
    """매장 하나의 기간 금액 — 매장 하루 금액(collab_fee)이 없으면 None(금액 협의)."""
    if store is None or store.collab_fee is None:
        return None
    return period_fee(store.collab_fee, start, end, store.hours)
