import type { Metadata } from "next";

import { StoreContractSign } from "../../_components/workspace/StoreContractSign";

export const metadata: Metadata = {
  title: "매장 계약서 | admix 콜라보",
  description: "admix 콜라보 매장 계약서 전자 서명",
  // 링크를 받은 매장만 여는 화면 — 검색에 남기지 않는다.
  robots: { index: false, follow: false },
};

/**
 * 매장 계약서 전자 서명(2026-12-01 사용자: "매장은 전자서명이니까 매장에게 url을 보내주려고 해") —
 * admix가 어드민에서 복사한 링크를 매장에 보낸다. 같은 날 "로그인 필요하고, 본인 매장이 아닐 경우 못 보게 막아줘" —
 * 콜라보 화면 안에 두어 콜라보 로그인 창을 쓰고, 그 매장에 연결된 회원만 본다(서버가 막는다).
 */
export default async function StoreContractPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <StoreContractSign token={decodeURIComponent(token)} />;
}
