import { redirect } from "next/navigation";

/** 영업 기록은 매장 등록으로 만든다 — 회원 없이 등록하면 영업 기록에 남는다. 예전 주소는 매장 등록으로. */
export default function AdminCollabLeadNewPage() {
  redirect("/admin/collab/stores/new");
}
