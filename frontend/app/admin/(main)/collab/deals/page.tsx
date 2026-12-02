import { AdminCard } from "@/components/admin/AdminCard";

import { DealsBoardView } from "./_components/DealsBoardView";

/** 계약 · 입금 — 매장 확정 뒤 진행 확정 · 계약서 · 입금 기한 공지 · 입금 · admix 제작(2026-12-01 사용자 흐름). */
export default function AdminCollabDealsPage() {
  return (
    <AdminCard>
      <DealsBoardView />
    </AdminCard>
  );
}
