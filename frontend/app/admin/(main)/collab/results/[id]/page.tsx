import { redirect } from "next/navigation";

import { collabHref } from "../../_components/collabStage";

/** 예전 결과 보고서 주소 — 그 콜라보 상세 결과 탭으로 보낸다. */
export default async function AdminCollabReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(collabHref(id, "result"));
}
