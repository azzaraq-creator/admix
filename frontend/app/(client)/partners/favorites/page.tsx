import { redirect } from "next/navigation";

/** 관심 매장 메뉴는 없앴다 — 예전 주소로 오면 매장 찾기로(매장 고정이 대신한다). */
export default function PartnersFavoritesPage() {
  redirect("/partners/find");
}
