"use client";

import { Button } from "@heroui/react";
import { X } from "lucide-react";
import type { ComponentType, ReactNode } from "react";

import { MaskIcon } from "@/components/common/MaskIcon";
import { useUiMode } from "@/lib/uiModeClient";
import { cn } from "@/lib/utils";

/**
 * 새 UI 창 머리 띠 — 무슨 창인지(아이콘 + 짧은 이름)와 닫기 X. Modal.Dialog · AlertDialog.Dialog의 첫 자식으로 둔다.
 * 지금 UI에선 그리지 않는다. 띠가 있는 창의 나머지 모양(구분선 아래 큰 제목 · 본문 · 회색 바닥 띠)은 app/ui-next.css가 맡고,
 * 창에 원래 있던 닫기 X와 머리 아이콘(data-next-hide)은 이 띠가 대신하므로 숨긴다.
 */
export function ModalKind({
  icon: Icon,
  children,
  danger = false,
  closable = true,
}: {
  /** lucide · components/icons 아이콘, 또는 public/icons 파일 주소(글자색을 따르는 MaskIcon). */
  icon: ComponentType<{ className?: string }> | string;
  /** 짧은 창 이름 — "확정 요청" · "문의"처럼. 큰 제목(질문)은 Modal.Heading에. */
  children: ReactNode;
  /** 되돌릴 수 없는 일(취소 · 삭제 · 거절) — 빨강. */
  danger?: boolean;
  /** 닫으면 안 되는 창만 false. */
  closable?: boolean;
}) {
  if (useUiMode() !== "next") return null;
  return (
    <div
      data-modal-kind
      className="flex h-[52px] shrink-0 items-center justify-between gap-[8px] border-b border-gray-100 pr-[10px] pl-[20px]"
    >
      <span
        className={cn(
          "flex min-w-0 items-center gap-[8px] text-[13px] font-semibold",
          danger ? "text-rose-600" : "text-primary-600",
        )}
      >
        <span aria-hidden className="flex shrink-0">
          {typeof Icon === "string" ? (
            <MaskIcon src={Icon} className="size-[15px]" />
          ) : (
            <Icon className="size-[15px]" />
          )}
        </span>
        <span className="truncate">{children}</span>
      </span>
      {closable && (
        <Button
          slot="close"
          isIconOnly
          variant="ghost"
          aria-label="닫기"
          className="size-[32px] min-w-0 shrink-0 rounded-[10px] text-gray-400 data-[hovered=true]:text-gray-700"
        >
          <X className="size-[18px]" />
        </Button>
      )}
    </div>
  );
}
