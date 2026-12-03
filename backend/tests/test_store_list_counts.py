"""어드민 매장 목록 "콜라보 응답" 수 — 매장 상세와 같은 기준.
참여 = 확정까지 된 것(확정 뒤 콜라보가 취소돼도 센다)."""

from types import SimpleNamespace as NS

from src.services import collab_service as cs


def test_participated():
    live, cancelled = NS(status="published"), NS(status="cancelled")
    rows = [
        (live, "joined", NS(status="confirmed")),  # 확정 · 진행 → 참여
        (cancelled, "joined", NS(status="confirmed")),  # 확정 뒤 콜라보 취소 → 참여
        (live, "joined", NS(status="cancelled")),  # 신청했지만 안 됨 → 안 셈
        (cancelled, "joined", NS(status="applied")),  # 신청만 하고 콜라보 취소 → 안 셈
        (live, "passed", NS(status="passed")),  # 미참여
        (live, "silent", None),  # 무응답
        (live, "waiting", None),  # 모집 중이라 답 기다림 → 어디에도 안 셈
    ]
    counts = cs._list_counts(rows)
    assert "answered" not in counts
    assert counts["participated"] == 2
    assert counts["passed"] == 1 and counts["silent"] == 1
