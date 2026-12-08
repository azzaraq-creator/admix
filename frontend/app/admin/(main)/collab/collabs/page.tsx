import { AdminCard } from "@/components/admin/AdminCard";

import { CollabsBoardView } from "./_components/CollabsBoardView";

/** 콜라보 — 매장 모집을 연 콜라보 전부(전체 · 매장 모집 · 계약 · 준비 · 진행 · 결과 탭). 상세는 /admin/collab/collabs/[id]. */
export default function AdminCollabsPage() {
  return (
    <AdminCard>
      <CollabsBoardView />
    </AdminCard>
  );
}
