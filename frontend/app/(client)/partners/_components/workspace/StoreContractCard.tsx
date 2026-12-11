"use client";

import { Button } from "@heroui/react";
import { ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";

import { MaskIcon } from "@/components/common/MaskIcon";
import { storeContractPath } from "@/lib/collabContract";
import type { PreviewCollab } from "@/lib/partnersPreview";
import { kstStamp } from "@/lib/partnersPreview";

/**
 * 서명한 매장 계약서 한 줄 — 지금 상황 확정서 줄 바로 아래, 같은 모양(아이콘 · 이름 · 일시 | 보기).
 * 서명 전엔 대시보드 "다음 일정" · 진행 체크리스트 줄에서 서명 링크로 간다.
 */
export function StoreContractSignedRow({ c }: { c: PreviewCollab }) {
  const router = useRouter();
  const k = c.contract;
  if (!k || c.standing !== "confirmed" || !k.token || k.status !== "signed") return null;
  const token = k.token;
  return (
    <div className="flex flex-wrap items-center gap-x-[12px] gap-y-[8px]">
      <p className="flex min-w-0 flex-1 items-start gap-[8px] text-[12px] leading-[1.55] break-keep text-gray-600">
        <MaskIcon src="/icons/stroke-square-check.svg" className="mt-[2px] size-[14px] shrink-0 text-gray-500" />
        <span>
          <b className="font-semibold text-gray-800">매장 계약서</b>
          {" · "}
          {k.signedAt && (
            <>
              <span className="sm:hidden">{kstStamp(k.signedAt).slice(0, 5)} </span>
              <span className="max-sm:hidden">{kstStamp(k.signedAt)} </span>
            </>
          )}
          {k.signedBy && `${k.signedBy} `}서명
        </span>
      </p>
      <Button
        size="sm"
        variant="ghost"
        onPress={() => router.push(storeContractPath(token))}
        className="h-[24px] min-w-0 shrink-0 gap-[2px] rounded-[9px] px-[6px] text-[12px] font-medium text-gray-500 hover:text-gray-900 data-[hovered=true]:bg-gray-100 data-[pressed=true]:bg-gray-200"
      >
        계약서 보기
        <ChevronRight className="size-[12px]" />
      </Button>
    </div>
  );
}
