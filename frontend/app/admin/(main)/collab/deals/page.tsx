import { redirect } from "next/navigation";

import { collabsHref } from "../_components/collabStage";

/** 예전 계약 · 입금 메뉴 주소 — "콜라보 진행" 목록 계약 · 준비 탭으로 보낸다. */
export default function AdminCollabDealsPage() {
  redirect(collabsHref("prepare"));
}
