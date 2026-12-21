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
import { cn } from "@/lib/utils";
import type { AdminCollabDetail } from "@/lib/partners";
import { addDays, mdRange, todayKst } from "@/lib/partnersPreview";

import { CollabDateInput } from "../../_components/CollabDateInput";

const md = (d: string) => d.slice(5).replace("-", ".");

/** 지금 매장 확정 상태 한 줄 — 어드민 확정 마감이 기한보다 먼저. */
export function confirmStateOf(c: AdminCollabDetail, today = todayKst()) {
  if (c.confirmClosedAt) return `${dotDateTime(c.confirmClosedAt).slice(5)} 마감`;
  const due = c.confirmDue ? toLocalInput(c.confirmDue).slice(0, 10) : defaultDueDate(c.recruitEnd, c.installDate);
  return today > due ? "기한 끝남" : `${md(due)}까지 받는 중`;
}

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
              className="right-[16px] top-[20px] size-[32px] rounded-[13px] sm:top-[28px] bg-transparent p-0 text-gray-400 data-[hovered=true]:bg-gray-50 data-[hovered=true]:text-black"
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

type OpenClosed = "open" | "closed";

const STATE_OPTIONS = [
  { value: "open", text: "모집 열기" },
  { value: "closed", text: "모집 마감" },
] as const;

const CONFIRM_OPTIONS = [
  { value: "open", text: "확정 받기" },
  { value: "closed", text: "확정 마감" },
] as const;

/** 둘 중 하나 고르는 칸(모집 상태 · 확정 상태). */
function Segmented({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: OpenClosed;
  options: readonly { value: OpenClosed; text: string }[];
  onChange: (v: OpenClosed) => void;
}) {
  return (
    <RadioGroup
      aria-label={label}
      orientation="horizontal"
      value={value}
      onChange={(v) => onChange(v as OpenClosed)}
      className="flex w-full flex-nowrap gap-[2px] rounded-[10px] bg-gray-100 p-[3px]"
    >
      {options.map((o) => (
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
  );
}

function RecruitForm({ c, onDone }: { c: AdminCollabDetail; onDone: () => void }) {
  const save = useSaveCollab();
  const qc = useQueryClient();
  const { success } = useSonner();
  const { confirm, confirmDialog } = useAdminConfirm();
  // 진행 확정한 콜라보 — 모집을 다시 열면 진행 확정이 되돌아간다(서버 reset_proceed).
  const { data: contracts } = useAdminContracts(c.id);
  const proceeded = Boolean(contracts?.brand);
  const today = todayKst();
  // 모집 — 상태(열기 · 마감)와 기간. 마감이면 기간은 쓰이지 않아 흐리게 원래 값을 보여 주고 보내지 않는다.
  const [recruit, setRecruit] = useState<OpenClosed>(c.recruitClosedAt ? "closed" : "open");
  const [start, setStart] = useState(c.recruitStart);
  const [end, setEnd] = useState(c.recruitEnd);
  // 매장 확정 — 모집과 따로 상태(받기 · 마감)와 기한(날짜만, 그날 밤 12시까지). 마감이면 기한을 흐리게.
  // 서버에 기한이 비어 있으면 서버 기본값(모집 마감 4일 뒤, 설치 전날까지)으로 채워 보여 준다.
  const saved = toLocalInput(c.confirmDue);
  const savedDue = saved ? saved.slice(0, 10) : defaultDueDate(c.recruitEnd, c.installDate);
  const [confirmState, setConfirmState] = useState<OpenClosed>(c.confirmClosedAt ? "closed" : "open");
  // 확정 마감을 고르면 모집도 마감으로(반대로 모집을 열어도 확정은 그대로). 저장 전에 확정 받기로 되돌리면 모집도 고르기 전 상태로.
  const [recruitBeforeAuto, setRecruitBeforeAuto] = useState<OpenClosed | null>(null);
  const changeConfirm = (v: OpenClosed) => {
    setConfirmState(v);
    if (v === "closed" && recruit === "open") {
      setRecruitBeforeAuto(recruit);
      setRecruit("closed");
    } else if (v === "open" && recruitBeforeAuto) {
      setRecruit(recruitBeforeAuto);
      setRecruitBeforeAuto(null);
    }
  };
  const [dueDate, setDueDate] = useState(savedDue);
  const [serverError, setServerError] = useState("");

  const recruitClosing = recruit === "closed";
  const confirmClosing = confirmState === "closed";
  const shownStart = recruitClosing ? c.recruitStart : start;
  const shownEnd = recruitClosing ? c.recruitEnd : end;
  const shownDue = confirmClosing ? savedDue : dueDate;
  // 확정 요청에 답을 기다리는 매장 — 확정을 마감하면 미참여가 된다. 진행 확정 뒤엔 대체 매장 요청뿐이라 그대로 둔다.
  const waiting = proceeded ? 0 : c.counts.requested;
  const closingConfirmNow = confirmClosing && !c.confirmClosedAt;
  // 바뀐 게 있는지 — 마감한 묶음의 날짜는 보내지 않으니 열린 묶음의 날짜만 본다.
  const dirty =
    Boolean(c.recruitClosedAt) !== recruitClosing ||
    (!recruitClosing && (start !== c.recruitStart || end !== c.recruitEnd)) ||
    Boolean(c.confirmClosedAt) !== confirmClosing ||
    (!confirmClosing && dueDate !== savedDue);

  const error = !shownStart || !shownEnd || !shownDue
    ? "모집 시작 · 마감일과 매장 확정 기한을 모두 적어 주시기 바랍니다."
    : !recruitClosing && start > end
      ? "모집 마감이 모집 시작보다 빠릅니다."
      : !recruitClosing && end >= c.installDate
        ? `모집 마감은 설치일(${md(c.installDate)}) 앞이어야 합니다.`
        : !recruitClosing && today > end
          ? "모집을 열려면 모집 마감일을 오늘 이후로 늘려 주시기 바랍니다."
          : shownDue < shownEnd
            ? "매장 확정 기한은 모집 마감일보다 빠를 수 없습니다."
            : !confirmClosing && c.confirmClosedAt && today > dueDate
              ? "확정을 다시 받으려면 매장 확정 기한을 오늘 이후로 늘려 주시기 바랍니다."
              : "";

  const submit = async () => {
    if (error || !dirty) return;
    setServerError("");
    if (closingConfirmNow && waiting > 0) {
      const ok = await confirm({
        title: "확정을 마감하시겠습니까?",
        description: `답을 기다리는 매장 ${waiting}곳이 미참여가 됩니다. 마감한 뒤엔 이 매장들이 확정할 수 없습니다.`,
        confirmText: "확정 마감",
        cancelText: "닫기",
      });
      if (!ok) return;
    }
    if (c.recruitClosedAt && !recruitClosing && proceeded) {
      const ok = await confirm({
        title: "모집을 다시 여시겠습니까?",
        description:
          "다시 열면 진행 확정이 취소됩니다. 광고주 계약서와 보낸 금액 · 입금 기한, 서명 전 매장 계약서가 지워지고, 다시 진행 확정해야 계약 · 입금을 이어 갈 수 있습니다.",
        confirmText: "다시 열기",
        cancelText: "닫기",
      });
      if (!ok) return;
    }
    try {
      await save.mutateAsync({
        id: c.id,
        payload: {
          ...(recruitClosing ? {} : { recruit_start: start, recruit_end: end }),
          recruit_closed: recruitClosing,
          ...(confirmClosing ? {} : { confirm_due: dueDate }),
          confirm_closed: confirmClosing,
        },
      });
      // 진행 확정이 되돌아갔을 수 있다 — 계약 · 입금 칸 · 메뉴 숫자도 다시 불러온다.
      void qc.invalidateQueries({ queryKey: contractKeys.admin(c.id) });
      void qc.invalidateQueries({ queryKey: contractKeys.adminDeals() });
      const changed: string[] = [];
      if (Boolean(c.recruitClosedAt) !== recruitClosing)
        changed.push(recruitClosing ? "모집 마감" : "모집 다시 열기");
      if (Boolean(c.confirmClosedAt) !== confirmClosing)
        changed.push(confirmClosing ? "확정 마감" : "확정 다시 받기");
      success(changed.length ? `${changed.join(" · ")} 완료` : "모집 일정 변경 완료");
      onDone();
    } catch (err) {
      setServerError(extractApiError(err));
    }
  };

  return (
    <div className="flex flex-col gap-[20px]">
      <div className="flex flex-col gap-[4px] pr-[32px]">
        {/* 제목 줄을 X 버튼(32px)과 같은 높이로 — 세로 가운데가 맞는다. */}
        <h2 className="flex h-[32px] items-center text-[18px] font-bold text-black">매장 모집 관리</h2>
      </div>

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-[16px] gap-y-[6px] rounded-[12px] bg-gray-50 px-[14px] py-[12px] text-[13px]">
        <dt className="text-tone-4a5565">모집</dt>
        <dd className="text-gray-900">
          <span className="font-semibold">{recruitStateOf(c, today)}</span>
          <span className="ml-[6px] text-tone-4a5565">
            {mdRange(c.recruitStart, c.recruitEnd)}
          </span>
        </dd>
        <dt className="text-tone-4a5565">확정</dt>
        <dd className="font-semibold text-gray-900">{confirmStateOf(c, today)}</dd>
      </dl>

      <div className="flex flex-col gap-[8px]">
        <span className={FIELD_LABEL}>모집 상태</span>
        <Segmented
          label="모집 상태"
          value={recruit}
          options={STATE_OPTIONS}
          onChange={(v) => {
            // 직접 고른 모집 상태는 확정 받기로 되돌려도 그대로 둔다.
            setRecruit(v);
            setRecruitBeforeAuto(null);
          }}
        />
        <div className="mt-[4px] grid grid-cols-2 gap-[12px]">
          <div className="flex flex-col gap-[6px]">
            <span className={cn(FIELD_LABEL, recruitClosing && "text-disabled")}>모집 시작</span>
            <CollabDateInput
              label="모집 시작"
              value={shownStart}
              onChange={setStart}
              isDisabled={recruitClosing}
            />
          </div>
          <div className="flex flex-col gap-[6px]">
            <span className={cn(FIELD_LABEL, recruitClosing && "text-disabled")}>모집 마감</span>
            <CollabDateInput
              label="모집 마감"
              value={shownEnd}
              max={c.installDate}
              onChange={setEnd}
              isDisabled={recruitClosing}
            />
          </div>
        </div>
        <span className="text-[12px] text-disabled">
          {!recruitClosing
            ? "마감일: 밤 12시까지"
            : c.recruitClosedAt
              ? "다시 열 때 변경 가능"
              : "저장 시 바로 마감"}
        </span>
      </div>

      <div className="flex flex-col gap-[8px] border-t border-gray-100 pt-[20px]">
        <span className={FIELD_LABEL}>매장 확정</span>
        <Segmented label="확정 상태" value={confirmState} options={CONFIRM_OPTIONS} onChange={changeConfirm} />
        <div className="mt-[4px] flex flex-col gap-[6px]">
          <span className={cn(FIELD_LABEL, confirmClosing && "text-disabled")}>매장 확정 기한</span>
          <CollabDateInput
            label="매장 확정 기한"
            value={shownDue}
            min={shownEnd || undefined}
            max={c.installDate}
            onChange={setDueDate}
            isDisabled={confirmClosing}
          />
        </div>
        <span className="text-[12px] text-disabled">
          {!confirmClosing
            ? waiting > 0
              ? `확정일: 밤 12시까지 · 답 기다리는 매장 ${waiting}곳`
              : "확정일: 밤 12시까지"
            : c.confirmClosedAt
              ? "다시 받을 때 변경 가능"
              : waiting > 0
                ? `저장 시 바로 마감 · 답 기다리는 매장 ${waiting}곳 미참여`
                : "저장 시 바로 마감"}
        </span>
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
        <Button size="sm" onPress={() => void submit()} isDisabled={!dirty || !!error || save.isPending}>
          저장
        </Button>
      </div>
      {confirmDialog}
    </div>
  );
}
