"use client";

import { Button, Modal } from "@heroui/react";
import { CircleAlert, Trash2, TriangleAlert } from "lucide-react";
import Image from "next/image";
import { useCallback, useRef, useState, type ComponentProps, type ReactNode } from "react";

import { ModalKind } from "@/components/common/ModalKind";
import { CloseMediumIcon } from "@/components/icons";
import { useUiMode } from "@/lib/uiModeClient";
import { cn } from "@/lib/utils";

type ConfirmOptions = {
  title: string;
  description?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  /**
   * 삭제처럼 되돌릴 수 없는 동작 — 확인 버튼을 HeroUI danger(빨강)로 하고,
   * 제목 위에 빨간 휴지통(public/icons/trash.svg)을 띄운다.
   */
  destructive?: boolean;
  /** 안내만 하는 창 — 취소 버튼 없이 확인 버튼 하나만 둔다. */
  hideCancel?: boolean;
  /** 제목 위 아이콘(회색 칸) — 예: 안내용 느낌표. destructive면 빨간 휴지통이 우선한다. */
  icon?: ReactNode;
  /**
   * 아이콘 칸 색 — primary면 연보라 바탕(아이콘도 메인 컬러), danger면 옅은 빨강 바탕에 빨간 아이콘
   * (삭제 확인의 휴지통 칸과 같은 바탕)이고 확인 버튼도 빨강(HeroUI danger)이 된다. 기본은 회색.
   */
  iconTone?: "neutral" | "primary" | "danger";
  /**
   * 기획안 제출·제출 취소 시안("03. 제안서 - 상세" 컨펌) 모양 — 설명 16px 진회색, 버튼은 오른쪽에
   * 내용 폭(취소 90px · 확인 130px)으로 붙인다. width로 창 폭을 정한다(기본 400px).
   */
  compactActions?: boolean;
  width?: number;
  /** 확인 버튼을 보라 대신 회색(취소 버튼과 같은 모양)으로 — 단순 안내용. */
  neutral?: boolean;
  /** 새 UI 머리 띠 이름 — 없으면 확인 버튼 글자. */
  kind?: string;
  /** 새 UI 머리 띠 아이콘 — 없으면 삭제는 휴지통, 빨강 창은 경고, 그 밖엔 안내. */
  kindIcon?: ComponentProps<typeof ModalKind>["icon"];
};

// 버튼 — 매체 정보·기획안에 담기 팝업 하단 버튼과 같은 모양(13px, 곡률 15px).
const ACTION_CLASS =
  "h-auto min-w-0 flex-1 rounded-[15px] px-[14px] py-[10px] text-[13px] font-medium";

/**
 * 확인창 — useConfirm과 같은 사용법(`await confirm({...})` → true/false)을 HeroUI Modal로.
 * 모양은 admix 팝업(매체 정보·기획안에 담기)과 같다: 모서리 20px, 회색 원형 닫기, 16px 제목.
 */
export function useModalConfirm() {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback(
    (next: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        resolverRef.current = resolve;
        setOptions(next);
        setOpen(true);
      }),
    [],
  );

  const settle = useCallback((result: boolean) => {
    resolverRef.current?.(result);
    resolverRef.current = null;
    setOpen(false);
  }, []);

  // 확인 버튼을 빨강으로 — 삭제 확인이거나 빨간 아이콘 칸일 때.
  const danger = options?.destructive || options?.iconTone === "danger";
  const nextUi = useUiMode() === "next";

  // 새 UI — 다른 창과 같은 틀(머리 띠 · 구분선 아래 큰 제목 · 회색 바닥 띠, 모양은 app/ui-next.css).
  if (nextUi)
    return {
      confirm,
      confirmDialog: (
        <Modal.Backdrop
          isOpen={open}
          onOpenChange={(next) => {
            if (!next) settle(false);
          }}
        >
          <Modal.Container placement="center" size="md">
            <Modal.Dialog role="alertdialog" aria-label={options?.title}>
              <ModalKind
                icon={
                  options?.kindIcon ??
                  (options?.destructive ? Trash2 : danger ? TriangleAlert : CircleAlert)
                }
                danger={danger}
              >
                {options?.kind ?? options?.confirmText ?? "확인"}
              </ModalKind>
              <Modal.Body className="flex flex-col gap-[8px]">
                <Modal.Heading>{options?.title}</Modal.Heading>
                {options?.description && (
                  <div className="text-[14px] leading-[1.6] break-keep whitespace-pre-line text-gray-600">
                    {options.description}
                  </div>
                )}
              </Modal.Body>
              <Modal.Footer>
                {!options?.hideCancel && (
                  <Button variant="tertiary" onPress={() => settle(false)}>
                    {options?.cancelText ?? "취소"}
                  </Button>
                )}
                <Button
                  variant={danger ? "danger" : options?.neutral ? "tertiary" : "primary"}
                  onPress={() => settle(true)}
                >
                  {options?.confirmText ?? "확인"}
                </Button>
              </Modal.Footer>
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      ),
    };

  const confirmDialog = (
    <Modal.Backdrop
      isOpen={open}
      onOpenChange={(next) => {
        if (!next) settle(false);
      }}
    >
      <Modal.Container placement="center" className="px-[16px] sm:px-0">
        <Modal.Dialog
          role="alertdialog"
          aria-label={options?.title}
          style={options?.width ? { maxWidth: options.width } : undefined}
          className="w-full max-w-[400px] gap-0 rounded-[20px] bg-surface p-[20px] shadow-[0px_4px_60px_0px_rgba(0,0,0,0.25)] max-sm:p-[16px]"
        >
          <Modal.CloseTrigger
            aria-label="닫기"
            className="top-[20px] right-[20px] z-10 size-[28px] rounded-[14px] border border-tone-ececef bg-tone-eaeaeb p-0 text-tone-70707a max-sm:top-[16px] max-sm:right-[16px]"
          >
            <CloseMediumIcon className="size-[24px]" />
          </Modal.CloseTrigger>

          <Modal.Header className="flex min-h-[28px] flex-col justify-center gap-[6px] p-0 pr-[40px]">
            {options?.destructive && (
              // 아이콘 칸 44px → 곡률 19px. 옅은 빨강 바탕.
              <span className="mb-[6px] flex size-[44px] items-center justify-center rounded-[19px] bg-tone-fef2f2">
                <Image src="/icons/trash.svg" alt="" width={22} height={22} />
              </span>
            )}
            {!options?.destructive && options?.icon && (
              // 아이콘 칸 44px → 곡률 19px. 회색(또는 연보라) 바탕.
              <span
                aria-hidden
                className={cn(
                  "mb-[6px] flex size-[44px] items-center justify-center rounded-[19px]",
                  options.iconTone === "primary"
                    ? "bg-primary-50 text-primary-500"
                    : options.iconTone === "danger"
                      ? "bg-tone-fef2f2 text-danger"
                      : "bg-zinc-100 text-zinc-600",
                )}
              >
                {options.icon}
              </span>
            )}
            <Modal.Heading
              className={cn(
                "text-[16px] leading-[1.4] font-semibold break-keep text-black",
                options?.compactActions && "font-bold text-gray-900",
              )}
            >
              {options?.title}
            </Modal.Heading>
            {options?.description && (
              <div
                className={cn(
                  "text-[14px] leading-[1.6] whitespace-pre-line text-zinc-500",
                  options?.compactActions &&
                    "pt-[14px] pb-[10px] text-[16px] leading-[23px] text-gray-700",
                )}
              >
                {options.description}
              </div>
            )}
          </Modal.Header>

          <Modal.Footer
            className={cn(
              "mt-[20px] flex gap-[8px] p-0",
              options?.compactActions && "justify-end",
            )}
          >
            {!options?.hideCancel && (
              <Button
                variant="ghost"
                onPress={() => settle(false)}
                className={cn(
                  ACTION_CLASS,
                  "bg-tone-eeeeee text-zinc-900",
                  options?.compactActions && "w-[90px] flex-none",
                )}
              >
                {options?.cancelText ?? "취소"}
              </Button>
            )}
            <Button
              variant={danger ? "danger" : "primary"}
              onPress={() => settle(true)}
              className={cn(
                ACTION_CLASS,
                options?.compactActions && "w-[130px] flex-none",
                !danger &&
                  (options?.neutral
                    ? "bg-tone-eeeeee text-zinc-900"
                    : "bg-primary-500 text-white"),
              )}
            >
              {options?.confirmText ?? "확인"}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );

  return { confirm, confirmDialog };
}
