"use client";

import { Button, Label, Modal, Radio, RadioGroup } from "@heroui/react";
import { X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useSaveCollab } from "@/hooks/adminCollab";
import { contractKeys, useAdminContracts } from "@/hooks/collabContract";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useSonner } from "@/hooks/useSonner";
import { dotDateTime, toLocalInput } from "@/lib/adminCollab";
import { extractApiError } from "@/lib/apiError";
import type { AdminCollabDetail } from "@/lib/partners";
import { addDays, todayKst } from "@/lib/partnersPreview";

import { CollabDateInput, CollabTimeInput } from "../../_components/CollabDateInput";

const md = (d: string) => d.slice(5).replace("-", ".");

/** 지금 모집 상태 한 줄 — 마감(진행 확정 · 어드민)이 모집 기간보다 먼저. */
export function recruitStateOf(c: AdminCollabDetail, today = todayKst()) {
  if (c.recruitClosedAt) return `${dotDateTime(c.recruitClosedAt).slice(5)} 마감`;
  if (today < c.recruitStart) return "모집 전";
  if (today <= c.recruitEnd) return "모집 중";
  return "모집 기간 끝남";
}

/**
 * 매장 모집 관리 — 모집 기간 · 매장 확정 기한 · 열림/마감을 한 창에서.
 * 마감은 서버 collab.recruit_closed_at(111): 진행 확정 때 차고, 여기서 다시 열면 비운다(진행 확정도 되돌아간다).
 */
export function RecruitControl({ c }: { c: AdminCollabDetail }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="secondary" onPress={() => setOpen(true)}>
        모집 관리
      </Button>
      <Modal.Backdrop isOpen={open} onOpenChange={setOpen}>
        <Modal.Container placement="center" className="px-[16px] sm:px-0">
          <Modal.Dialog
            aria-label="매장 모집 관리"
            className="max-h-[90dvh] w-full max-w-[480px] gap-0 overflow-y-auto rounded-[20px] bg-surface p-[20px] sm:p-[28px]"
          >
            <Modal.CloseTrigger
              aria-label="닫기"
              className="right-[16px] top-[16px] size-[32px] rounded-[13px] bg-transparent p-0 text-gray-400 data-[hovered=true]:bg-gray-50 data-[hovered=true]:text-black"
            >
              <X className="size-[18px]" />
            </Modal.CloseTrigger>
            {open && <RecruitForm c={c} onDone={() => setOpen(false)} />}
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}

const FIELD_LABEL = "text-[13px] font-semibold text-gray-700";

/** 서버 기본 매장 확정 기한(collab_service._default_confirm_due) 날짜 — 모집 마감 4일 뒤, 설치 전날을 넘지 않게. */
export function defaultDueDate(end: string, installDate: string) {
  const cap = addDays(installDate, -1);
  const d = addDays(end, 4);
  return d > cap ? (cap < end ? end : cap) : d;
}

const STATE_OPTIONS = [
  { value: "open", text: "모집 열기" },
  { value: "closed", text: "모집 마감" },
] as const;

function RecruitForm({ c, onDone }: { c: AdminCollabDetail; onDone: () => void }) {
  const save = useSaveCollab();
  const qc = useQueryClient();
  const { success } = useSonner();
  const { confirm, confirmDialog } = useAdminConfirm();
  // 진행 확정한 콜라보 — 다시 열면 진행 확정이 되돌아간다(서버 reset_proceed).
  const { data: contracts } = useAdminContracts(c.id);
  const proceeded = Boolean(contracts?.brand);
  const today = todayKst();
  const [start, setStart] = useState(c.recruitStart);
  const [end, setEnd] = useState(c.recruitEnd);
  // 매장 확정 기한 — 날짜 · 시각 두 칸, 모두 필수. 서버에 비어 있으면 서버 기본값(모집 마감 4일 뒤 18시,
  // 설치 전날까지)으로 채워 보여 준다.
  const saved = toLocalInput(c.confirmDue);
  const [dueDate, setDueDate] = useState(saved ? saved.slice(0, 10) : defaultDueDate(c.recruitEnd, c.installDate));
  const [dueTime, setDueTime] = useState(saved ? saved.slice(11, 16) : "18:00");
  const [state, setState] = useState<"open" | "closed">(c.recruitClosedAt ? "closed" : "open");
  const [serverError, setServerError] = useState("");

  const error = !start || !end || !dueDate || !dueTime
    ? "모집 시작 · 마감일과 매장 확정 기한을 모두 적어 주세요."
    : start > end
      ? "모집 마감이 모집 시작보다 빨라요."
      : end >= c.installDate
        ? `모집 마감은 설치일(${md(c.installDate)}) 앞이어야 해요.`
        : dueDate < end
          ? "매장 확정 기한은 모집 마감일보다 빠를 수 없어요."
          : state === "open" && today > end
            ? "모집을 열려면 모집 마감일을 오늘 이후로 늘려 주세요."
            : "";

  const submit = async () => {
    if (error) return;
    setServerError("");
    const reopening = Boolean(c.recruitClosedAt) && state === "open";
    if (reopening && proceeded) {
      const ok = await confirm({
        title: "모집을 다시 열까요?",
        description:
          "다시 열면 진행 확정이 취소돼요. 광고주 계약서와 보낸 금액 · 입금 기한, 서명 전 매장 계약서가 지워지고, 다시 진행 확정해야 계약 · 입금을 이어 갈 수 있어요.",
        confirmText: "다시 열기",
        cancelText: "닫기",
      });
      if (!ok) return;
    }
    try {
      await save.mutateAsync({
        id: c.id,
        payload: {
          recruit_start: start,
          recruit_end: end,
          confirm_due: `${dueDate}T${dueTime}`,
          recruit_closed: state === "closed",
        },
      });
      // 진행 확정이 되돌아갔을 수 있다 — 계약 · 입금 칸 · 메뉴 숫자도 다시 불러온다.
      void qc.invalidateQueries({ queryKey: contractKeys.admin(c.id) });
      void qc.invalidateQueries({ queryKey: contractKeys.adminDeals() });
      const was = c.recruitClosedAt ? "closed" : "open";
      success(
        was === state
          ? "모집 일정을 바꿨어요."
          : state === "open"
            ? proceeded
              ? "모집을 다시 열었어요. 진행 확정이 취소됐어요."
              : "모집을 다시 열었어요."
            : "모집을 마감했어요.",
      );
      onDone();
    } catch (err) {
      setServerError(extractApiError(err));
    }
  };

  return (
    <div className="flex flex-col gap-[20px]">
      <div className="flex flex-col gap-[4px] pr-[32px]">
        <h2 className="text-[18px] font-bold text-black">매장 모집 관리</h2>
      </div>

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-[16px] gap-y-[6px] rounded-[12px] bg-gray-50 px-[14px] py-[12px] text-[13px]">
        <dt className="text-tone-4a5565">지금</dt>
        <dd className="font-semibold text-gray-900">{recruitStateOf(c, today)}</dd>
        <dt className="text-tone-4a5565">기존 모집</dt>
        <dd className="text-gray-900">
          {md(c.recruitStart)} ~ {md(c.recruitEnd)}
        </dd>
      </dl>

      <div className="flex flex-col gap-[8px]">
        <span className="text-[13px] font-semibold text-gray-700">모집 상태</span>
        <RadioGroup
          aria-label="모집 상태"
          orientation="horizontal"
          value={state}
          onChange={(v) => setState(v as "open" | "closed")}
          className="flex w-full flex-nowrap gap-[2px] rounded-[10px] bg-gray-100 p-[3px]"
        >
          {STATE_OPTIONS.map((o) => (
            <Radio key={o.value} value={o.value} className="group mt-0 flex-1">
              <Radio.Content className="flex w-full cursor-pointer items-center justify-center rounded-[8px] px-[11px] py-[7px] transition-colors group-data-[selected=true]:bg-surface group-data-[selected=true]:shadow-sm">
                <Radio.Control className="hidden">
                  <Radio.Indicator />
                </Radio.Control>
                <Label className="cursor-pointer whitespace-nowrap text-[13px] font-semibold text-gray-500 group-data-[selected=true]:text-gray-900">
                  {o.text}
                </Label>
              </Radio.Content>
            </Radio>
          ))}
        </RadioGroup>
      </div>

      <div className="grid grid-cols-2 gap-[12px]">
        <div className="flex flex-col gap-[6px]">
          <span className={FIELD_LABEL}>모집 시작</span>
          <CollabDateInput label="모집 시작" value={start} onChange={setStart} />
        </div>
        <div className="flex flex-col gap-[6px]">
          <span className={FIELD_LABEL}>모집 마감</span>
          <CollabDateInput label="모집 마감" value={end} max={c.installDate} onChange={setEnd} />
        </div>
        <div className="col-span-2 flex flex-col gap-[6px]">
          <span className={FIELD_LABEL}>매장 확정 기한</span>
          <div className="flex gap-[8px]">
            <CollabDateInput
              label="매장 확정 기한 날짜"
              value={dueDate}
              min={end || undefined}
              max={c.installDate}
              onChange={setDueDate}
              className="min-w-0 flex-1"
            />
            <CollabTimeInput
              label="매장 확정 기한 시각"
              value={dueTime}
              onChange={setDueTime}
              className="w-[112px] shrink-0"
            />
          </div>
        </div>
      </div>

      {(error || serverError) && (
        <p role="alert" className="text-[13px] font-semibold text-error">
          {error || serverError}
        </p>
      )}

      <div className="flex justify-end gap-[8px]">
        <Button size="sm" variant="tertiary" onPress={onDone}>
          닫기
        </Button>
        <Button size="sm" onPress={() => void submit()} isDisabled={!!error || save.isPending}>
          저장
        </Button>
      </div>
      {confirmDialog}
    </div>
  );
}
