import { redirect } from "next/navigation";

import { collabsHref } from "../_components/collabStage";

/** 예전 메뉴 주소 — "콜라보 진행" 목록 매장 모집 탭으로 보낸다. */
export default function Page() {
  redirect(collabsHref("recruit"));
}
