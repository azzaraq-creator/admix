"""어드민 매장 목록 "콜라보 응답" 수 — 매장 상세와 같은 기준.
응답 = 참여 · 미참여로 답한 것 전부, 참여 = 확정됐고 콜라보가 취소되지 않은 것만."""

from types import SimpleNamespace as NS

from src.services import collab_service as cs


def test_answered_and_participated():
    live, cancelled = NS(status="published"), NS(status="cancelled")
    rows = [
        (live, "joined", NS(status="confirmed")),  # 확정 · 진행 → 참여
        (cancelled, "joined", NS(status="confirmed")),  # 확정 뒤 콜라보 취소 → 응답만
        (live, "joined", NS(status="cancelled")),  # 신청했지만 안 됨 → 응답만
        (live, "joined", NS(status="applied")),  # 아직 신청만 → 응답만
        (live, "passed", NS(status="passed")),  # 미참여 → 응답
        (live, "silent", None),  # 무응답
        (live, "waiting", None),  # 모집 중이라 답 기다림 → 어디에도 안 셈
    ]
    counts = cs._list_counts(rows)
    assert counts["answered"] == 5
    assert counts["participated"] == 1
    assert counts["passed"] == 1 and counts["silent"] == 1
