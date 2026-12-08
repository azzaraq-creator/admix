"use client";

import { Button, Separator } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";

import { adminCollabKeys } from "@/hooks/adminCollab/keys";
import { useAdminContractActions, useAdminContracts } from "@/hooks/collabContract";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useSonner } from "@/hooks/useSonner";
import { extractApiError } from "@/lib/apiError";
import type { AdminCollabDetail } from "@/lib/partners";

/**
 * 진행 확정(광고주 대신) — 콜라보 상세 머리 "모집 관리" 옆. 어느 탭에서든 보이게 둔다.
 * 진행 확정 = 모집 마감. 모집을 다시 열면 진행 확정이 되돌아가서(서버 reset_proceed) 다시 이 버튼으로 확정한다.
 * 확정 매장 1곳 이상 · 답 안 한 확정 요청 0곳일 때만 되고, 아니면 눌렀을 때 이유를 알려 준다.
 */
export function ProceedControl({ c }: { c: AdminCollabDetail }) {
  const { data: k } = useAdminContracts(c.id);
  const actions = useAdminContractActions(c.id);
  const qc = useQueryClient();
  const { confirm, alert, confirmDialog } = useAdminConfirm();
  const { success, error } = useSonner();

  if (!k || k.brand || k.stage === "cancelled" || c.status !== "published") return null;

  const { confirmed, requested } = k.participants;
  const ready = confirmed > 0 && requested === 0;

  const press = async () => {
    if (!ready) {
      await alert({
        title: "아직 진행을 확정할 수 없어요",
        description:
          confirmed === 0
            ? "확정한 매장이 있어야 진행을 확정할 수 있어요."
            : `확정 요청에 답하지 않은 매장이 ${requested}곳 있어요. 모두 답하면 확정할 수 있어요.`,
      });
      return;
    }
    const ok = await confirm({
      title: "광고주 대신 진행을 확정할까요?",
      description: `확정 매장 ${confirmed}곳으로 모집을 마감하고 광고주 계약서와 매장 계약서를 만들어요. 광고주에게 확정을 받은 경우에만 눌러 주세요.`,
      confirmText: "진행 확정",
      cancelText: "닫기",
    });
    if (!ok) return;
    try {
      await actions.proceed.mutateAsync();
      // 단계 · 모집 관리 · 목록도 다시 불러온다.
      await qc.invalidateQueries({ queryKey: [...adminCollabKeys.all] });
      success("진행을 확정했어요. 모집을 마감했어요.");
    } catch (err) {
      error("처리하지 못했어요", extractApiError(err));
    }
  };

  return (
    <>
      {/* 앞(모집 관리 · 수정)과 나눠 보이게 — 버튼이 없을 땐 선도 없다. */}
      <Separator orientation="vertical" className="h-[20px] self-center" />
      {/* 늘 보라 — 아직 확정할 수 없으면 눌렀을 때 이유를 알려 준다. */}
      <Button
        size="sm"
        variant="primary"
        onPress={() => void press()}
        isDisabled={actions.proceed.isPending}
      >
        진행 확정
      </Button>
      {confirmDialog}
    </>
  );
}
