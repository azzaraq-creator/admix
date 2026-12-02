"use client";

import { Button } from "@heroui/react";
import { CheckCircle2, PenLine } from "lucide-react";
import { useRouter } from "next/navigation";

import { storeContractPath } from "@/lib/collabContract";
import type { PreviewCollab } from "@/lib/partnersPreview";
import { kstStamp } from "@/lib/partnersPreview";

/*
 * 매장 계약서 줄(2026-12-01 사용자: "매장에도 매장 전용 계약서로 넘어가게 해주고 … 매장은 전자 서명으로") —
 * 광고주가 진행을 확정하면 확정 매장 상세의 지금 상황 바로 아래에 뜬다. 누르면 서명 링크(/partners/contract/<token>)로 간다
 * (admix가 보내 주는 링크와 같은 화면). 서명하면 한 줄로 가라앉는다.
 * 흰 카드를 늘리지 않게 회색 바탕 한 줄 · 강조는 버튼 하나만. 확정서(최종 확정 때 생기는 문서)와 헷갈리지 않게 이름은 "매장 계약서".
 * 계약서 상태는 콜라보 목록에 같이 내려온다(c.contract) — 알림 "매장 계약서에 서명해 주세요"와 같은 값.
 */
export function StoreContractCard({ c }: { c: PreviewCollab }) {
  const router = useRouter();
  const k = c.contract;
  if (!k || c.standing !== "confirmed" || !k.token) return null;
  const href = storeContractPath(k.token);
  if (k.status === "signed")
    return (
      <div className="flex items-center gap-[8px] px-[4px] text-[13px] text-gray-500">
        <CheckCircle2 className="size-[15px] shrink-0 text-gray-400" />
        <span className="min-w-0 flex-1 break-keep">
          매장 계약서에 서명했어요{k.signedAt ? ` · ${kstStamp(k.signedAt)}` : ""}
        </span>
        <button
          type="button"
          onClick={() => router.push(href)}
          className="shrink-0 font-semibold text-gray-700 underline-offset-[3px] hover:underline"
        >
          보기
        </button>
      </div>
    );
  return (
    <div className="flex items-center gap-[12px] rounded-[20px] bg-gray-100 px-[16px] py-[14px] max-sm:flex-wrap sm:px-[20px]">
      <PenLine aria-hidden className="size-[18px] shrink-0 text-gray-600" />
      <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
        <p className="text-[15px] font-bold break-keep text-gray-900">매장 계약서에 서명해 주세요</p>
        <p className="text-[13px] break-keep text-gray-500">브랜드가 진행을 확정했어요. 바로 전자 서명할 수 있어요.</p>
      </div>
      <Button
        size="sm"
        onPress={() => router.push(href)}
        className="h-[38px] shrink-0 rounded-[16px] px-[14px] text-[14px] font-bold max-sm:w-full"
      >
        서명하기
      </Button>
    </div>
  );
}
