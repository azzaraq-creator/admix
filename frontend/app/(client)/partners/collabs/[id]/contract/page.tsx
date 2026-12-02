import type { Metadata } from "next";

import { AdvContract } from "../../../_components/advertiser/AdvContract";
import { CollabDetail } from "../../../_components/workspace/CollabDetail";
import { ByMember } from "../../../_components/workspace/workspaceUi";

export const metadata: Metadata = {
  title: "광고주 계약서 | admix 콜라보",
};

/**
 * 광고주 계약서(2026-12-01) — 진행 확정 뒤 넘어오는 화면. 제휴사는 매장 계약서를 서명 링크(/contract/<token>)로 쓰니
 * 이 주소로 오면 콜라보 상세를 보여 준다.
 */
export default async function PartnersCollabContractPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const key = decodeURIComponent(id);
  return (
    <ByMember
      partner={<CollabDetail id={key} />}
      advertiser={<AdvContract id={key} />}
    />
  );
}
