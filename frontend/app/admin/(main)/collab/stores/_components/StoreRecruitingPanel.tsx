"use client";

import { Button } from "@heroui/react";
import Link from "next/link";

import { AdminPanel } from "@/components/admin/AdminPanel";
import {
  useProxyApply,
  useProxyWithdraw,
  useStoreRecruiting,
} from "@/hooks/adminCollab";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useSonner } from "@/hooks/useSonner";
import { PARTICIPANT_STATUS_LABEL, shortDate } from "@/lib/adminCollab";
import { extractApiError } from "@/lib/apiError";
import {
  PROXY_BLOCK_LABEL,
  WITHDRAW_NOTE,
  overlapText,
  type StoreRecruitingItem,
} from "@/lib/collabProxy";

import { ParticipantChip } from "../../_components/collabUi";

/**
 * 매장 상세 "모집 중인 콜라보" — 협업 확정 매장을 지금 모집 중인 콜라보에 대신 신청하거나 신청을 취소한다.
 * 모집을 마감한 콜라보는 콜라보 상세 참여 매장 창에서 신청을 취소한다.
 */
export function StoreRecruitingPanel({ storeId }: { storeId: string }) {
  const { data } = useStoreRecruiting(storeId);
  const apply = useProxyApply();
  const withdraw = useProxyWithdraw();
  const { confirm, confirmDialog } = useAdminConfirm();
  const { success, error } = useSonner();
  if (!data?.partnered) return null;
  const busy = apply.isPending || withdraw.isPending;

  const applyTo = async (it: StoreRecruitingItem) => {
    const force = it.state === "overlap";
    if (
      !(await confirm({
        title: force ? "기간이 겹치는 콜라보가 있어요" : "대신 신청할까요?",
        description: force && it.overlap
          ? `${it.overlap.brandName} ${it.overlap.title}에 참여 중이에요. 그래도 신청할까요?`
          : `${it.brandName} ${it.title}`,
        confirmText: "신청",
      }))
    )
      return;
    try {
      await apply.mutateAsync({ collabId: it.collabId, storeIds: [storeId], force });
      success("대신 신청했어요.", it.title);
    } catch (err) {
      error("신청하지 못했어요.", extractApiError(err));
    }
  };

  const withdrawFrom = async (it: StoreRecruitingItem) => {
    if (
      !it.participantId ||
      !(await confirm({
        title: "신청을 취소할까요?",
        description: WITHDRAW_NOTE,
        confirmText: "신청 취소",
        destructive: true,
      }))
    )
      return;
    try {
      await withdraw.mutateAsync(it.participantId);
      success("신청을 취소했어요.", it.title);
    } catch (err) {
      error("취소하지 못했어요.", extractApiError(err));
    }
  };

  return (
    <AdminPanel title="모집 중인 콜라보">
      {data.items.length ? (
        <ul className="flex flex-col">
          {data.items.map((it, i) => (
            <li
              key={it.collabId}
              className={`flex flex-wrap items-center justify-between gap-x-[16px] gap-y-[8px] py-[12px] ${i ? "border-t border-gray-100" : ""}`}
            >
              <span className="flex min-w-0 flex-col">
                <span className="text-xs text-disabled">{it.brandName}</span>
                <Link
                  href={`/admin/collab/collabs/${it.collabId}?tab=recruit`}
                  className="truncate text-sm font-semibold text-black no-underline hover:underline"
                >
                  {it.title}
                </Link>
                <span className="text-xs text-disabled">
                  모집 마감 {shortDate(it.recruitEnd)} · 설치{" "}
                  {shortDate(it.installDate)} ~ 철수 {shortDate(it.removalDate)}
                </span>
                {it.overlap && it.state === "overlap" && (
                  <span className="text-xs text-warning">
                    {overlapText(it.overlap)}
                  </span>
                )}
              </span>
              <span className="flex shrink-0 items-center gap-[8px]">
                <ItemState it={it} />
                {it.withdrawable ? (
                  <Button
                    size="sm"
                    variant="danger-soft"
                    isDisabled={busy}
                    onPress={() => void withdrawFrom(it)}
                  >
                    신청 취소
                  </Button>
                ) : (it.state === "ok" || it.state === "overlap") && (
                  <Button
                    size="sm"
                    variant="secondary"
                    isDisabled={busy}
                    onPress={() => void applyTo(it)}
                  >
                    대신 신청
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-disabled">지금 모집 중인 콜라보가 없어요.</p>
      )}
      {confirmDialog}
    </AdminPanel>
  );
}

/** 참여 중이면 상태 칩, 신청할 수 없으면 까닭, 전에 답했으면(미참여 등) 그 답. */
function ItemState({ it }: { it: StoreRecruitingItem }) {
  if (it.state === "joined" && it.status)
    return <ParticipantChip status={it.status} />;
  const block = PROXY_BLOCK_LABEL[it.state];
  if (block) return <span className="text-xs text-disabled">{block}</span>;
  if (it.status)
    return (
      <span className="text-xs text-disabled">
        {PARTICIPANT_STATUS_LABEL[it.status]}
      </span>
    );
  return <span className="text-xs text-disabled">답 없음</span>;
}
