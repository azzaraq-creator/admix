import { redirect } from "next/navigation";

/** 계약 · 입금은 콜라보 진행 · 상세 "계약 · 입금" 탭에서 — 이 주소로 와도 콜라보 진행으로 보낸다. */
export default function AdminCollabDealsPage() {
  redirect("/admin/collab/collabs");
}
