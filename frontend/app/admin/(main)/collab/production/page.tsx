import { AdminCard } from "@/components/admin/AdminCard";

import { ProductionBoardView } from "./_components/ProductionBoardView";

/** admix 제작 — 콜라보마다 흩어진 admix 제작 항목을 한곳에서(기록은 콜라보 상세 계약 · 준비 탭). */
export default function AdminCollabProductionPage() {
  return (
    <AdminCard>
      <ProductionBoardView />
    </AdminCard>
  );
}
