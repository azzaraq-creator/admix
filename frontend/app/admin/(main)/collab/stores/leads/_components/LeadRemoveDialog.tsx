"use client";

import {
  AlertDialog,
  Button,
  Description,
  Label,
  Radio,
  RadioGroup,
} from "@heroui/react";
import { useState } from "react";

import { HEROUI_ACCENT_SCOPE } from "@/app/(client)/(auth)/signup/_components/signupUi";
import type { CollabLead } from "@/lib/collabLeads";
import { cn } from "@/lib/utils";

export type LeadRemoveChoice = "close" | "delete";

/**
 * 삭제 · 폐업 고르기 — 폐업은 기록을 남기고 진행 상태만 폐업으로(매장이 있으면 비공개), 삭제는 되돌릴 수 없다.
 * 고르지 않고 열면 폐업이 먼저 골라져 있다(되돌릴 수 있는 쪽).
 */
export function LeadRemoveDialog({
  lead,
  isOpen,
  onOpenChange,
  onConfirm,
  isPending,
}: {
  lead: Pick<
    CollabLead,
    "name" | "storeId" | "storeCode" | "fromStore" | "hasSource"
  >;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (choice: LeadRemoveChoice) => void;
  isPending?: boolean;
}) {
  const [choice, setChoice] = useState<LeadRemoveChoice>("close");
  // 열 때마다 폐업부터 — 지난번에 삭제를 골랐어도.
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) setChoice("close");
  }
  const deleteNote =
    lead.fromStore && lead.storeId
      ? `매장(${lead.storeCode})도 같이 지워져요. 되돌릴 수 없어요.`
      : lead.hasSource
        ? "원본 파일을 다시 가져오면 다시 생겨요."
        : "지우면 되돌릴 수 없어요.";
  const options: { value: LeadRemoveChoice; label: string; note: string }[] = [
    {
      value: "close",
      label: "폐업 처리",
      note: `기록은 남기고 진행 상태를 폐업으로 바꿔요. 지도에서 빠져요.${
        lead.storeId ? ` 매장(${lead.storeCode})은 비공개로 바뀌어요.` : ""
      }`,
    },
    { value: "delete", label: "삭제", note: deleteNote },
  ];

  return (
    <AlertDialog.Backdrop
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable
      isKeyboardDismissDisabled={false}
    >
      <AlertDialog.Container placement="center" size="sm">
        <AlertDialog.Dialog className="rounded-[20px]">
          <AlertDialog.Header>
            <AlertDialog.Heading className="text-lg font-bold leading-[28px] tracking-[-0.04px] text-black">
              삭제 또는 폐업
            </AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body>
            <p className="text-sm font-medium leading-[20px] text-disabled">
              매장명:{" "}
              <span className="font-semibold text-black">{lead.name}</span>
            </p>
            <RadioGroup
              aria-label="삭제 또는 폐업"
              value={choice}
              onChange={(v) => setChoice(v as LeadRemoveChoice)}
              className={cn(HEROUI_ACCENT_SCOPE, "mt-[14px] flex flex-col gap-[8px]")}
            >
              {options.map((o) => (
                <Radio key={o.value} value={o.value} className="group mt-0">
                  <Radio.Content className="flex w-full cursor-pointer items-start gap-[10px] rounded-[14px] border border-gray-200 px-[14px] py-[12px] transition-colors group-data-[selected=true]:border-primary-300 group-data-[selected=true]:bg-primary-50">
                    <Radio.Control className="mt-[2px] shrink-0">
                      <Radio.Indicator />
                    </Radio.Control>
                    <div className="flex min-w-0 flex-col gap-[2px]">
                      <Label className="cursor-pointer text-sm font-semibold text-black">
                        {o.label}
                      </Label>
                      <Description className="break-keep text-xs leading-[18px]">
                        {o.note}
                      </Description>
                    </div>
                  </Radio.Content>
                </Radio>
              ))}
            </RadioGroup>
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button variant="tertiary" onPress={() => onOpenChange(false)}>
              취소
            </Button>
            <Button
              variant={choice === "delete" ? "danger" : "primary"}
              onPress={() => onConfirm(choice)}
              isDisabled={isPending}
            >
              {choice === "delete" ? "삭제" : "폐업 처리"}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
