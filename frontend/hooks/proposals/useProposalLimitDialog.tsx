"use client";

import { useRouter } from "next/navigation";

import { useConfirm } from "@/hooks/useConfirm";

import type { ProposalLimitDetail } from "./apis";

// 기획안 생성 한도 도달 안내 다이얼로그. 생성 진입점(내 기획안 / 담기 모달) 공용.
export function useProposalLimitDialog() {
  const router = useRouter();
  const { confirm, confirmDialog } = useConfirm();

  const showLimitDialog = async (tier: ProposalLimitDetail["tier"]) => {
    if (tier === "guest") {
      const ok = await confirm({
        title: "기획안 생성 한도 도달",
        description:
          "무료 체험용 기획안 생성 한도 1건을 모두 사용했습니다.\n회원가입 후 더 많은 기획안을 생성하고 관리하시기 바랍니다.",
        confirmText: "회원가입하기",
      });
      if (ok) router.push("/signup");
    } else {
      const ok = await confirm({
        title: "기획안 생성 한도 도달",
        description:
          "기획안 생성 한도 5건을 모두 사용했습니다.\n사업자 인증을 완료하면 무제한으로 이용할 수 있습니다.",
        confirmText: "프로필 이동",
      });
      if (ok) router.push("/profile");
    }
  };

  return { showLimitDialog, limitDialog: confirmDialog };
}
