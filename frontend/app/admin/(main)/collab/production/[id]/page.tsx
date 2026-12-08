import { AdminCard } from "@/components/admin/AdminCard";

import { ProductionDetailView } from "../_components/ProductionDetailView";

/** 제작 과정 상세 — 콜라보 하나의 admix 제작 항목마다 시작 기록 · 시안 · 과정 · 완료 사진. */
export default async function AdminCollabProductionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AdminCard>
      <ProductionDetailView id={id} />
    </AdminCard>
  );
}
