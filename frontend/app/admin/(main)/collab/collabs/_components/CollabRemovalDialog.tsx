"use client";

import { Button, Checkbox, Label, Modal, type ButtonProps } from "@heroui/react";
import { X } from "lucide-react";
import { useState } from "react";

import { useRecordCollabRemovals } from "@/hooks/adminCollab";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useSonner } from "@/hooks/useSonner";
import { dotDateTime } from "@/lib/adminCollab";
import { extractApiError } from "@/lib/apiError";
import { visitParts, visitWithinDays } from "@/lib/collabVisit";
import type { AdminCollabDetail, AdminCollabParticipant } from "@/lib/partners";
import { todayKst } from "@/lib/partnersPreview";

import { CollabDateInput, CollabTimeInput } from "../../_components/CollabDateInput";
import { DateEditButton, kstParts, useDateDialog } from "../../_components/useDateDialog";

const CHECKBOX_ACCENT =
  "[--app-accent:var(--accent)] [--app-accent-foreground:var(--accent-foreground)]";

const nameOf = (p: AdminCollabParticipant) => p.storeName ?? p.storeCode ?? "매장";

/** 이 매장 철수 날 — 철수 방문을 보냈으면 그 날, 아니면 콜라보 철수일. */
const removalDayOf = (c: AdminCollabDetail, p: AdminCollabParticipant) =>
  p.removalVisit ? visitParts(p.removalVisit.at).date : c.removalDate;

/**
 * 진행 탭 머리 "철수 기록" — 철수를 마친 확정 매장을 골라 적는다. 적은 매장은 제휴사 화면에서 완료로 보이고,
 * 확정 매장이 모두 철수하면 콜라보도 완료(콜라보 결과)로 넘어간다. 잘못 적었으면 줄마다 되돌린다.
 */
export function CollabRemovalButton({
  c,
  label = "철수 기록",
  variant = "secondary",
}: {
  c: AdminCollabDetail;
  label?: string;
  variant?: ButtonProps["variant"];
}) {
  const [open, setOpen] = useState(false);
  const confirmed = c.participants.filter((p) => p.status === "confirmed");
  if (c.status === "cancelled" || !confirmed.length || todayKst() < c.installDate) return null;
  const left = confirmed.filter((p) => !p.removedAt).length;
  return (
    <>
      <Button size="sm" variant={variant} onPress={() => setOpen(true)}>
        {label}
        {left < confirmed.length && (
          <span className="font-medium opacity-70">
            {confirmed.length - left}/{confirmed.length}
          </span>
        )}
      </Button>
      <Modal.Backdrop isOpen={open} onOpenChange={setOpen}>
        <Modal.Container placement="center" className="px-[16px] sm:px-0">
          <Modal.Dialog
            aria-label="철수 기록"
            className="flex max-h-[90dvh] w-full max-w-[560px] flex-col gap-[16px] rounded-[20px] bg-surface p-[20px] sm:p-[28px]"
          >
            <Modal.CloseTrigger
              aria-label="닫기"
              className="top-[16px] right-[16px] size-[32px] rounded-[13px] bg-transparent p-0 text-gray-400 data-[hovered=true]:bg-gray-50 data-[hovered=true]:text-black"
            >
              <X className="size-[18px]" />
            </Modal.CloseTrigger>
            {open && <RemovalForm c={c} stores={confirmed} onDone={() => setOpen(false)} />}
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}

/**
 * 콜라보 종료 — 철수 기록이 없는 확정 매장을 지금 철수 완료로 적는다. 확정 매장이 모두 철수하면
 * 콜라보가 완료(결과 단계)로 넘어가니, 따로 상태를 두지 않고 철수 기록으로 끝낸다.
 */
export function useEndCollab(c: AdminCollabDetail, onEnded?: () => void) {
  const record = useRecordCollabRemovals();
  const { success, error } = useSonner();
  const { confirm, confirmDialog } = useAdminConfirm();
  const left = c.participants.filter((p) => p.status === "confirmed" && !p.removedAt);
  const can = c.status !== "cancelled" && c.phase === "running" && left.length > 0;
  const early = todayKst() < c.removalDate;

  const end = async () => {
    const ok = await confirm({
      title: "콜라보를 종료하시겠습니까?",
      description: (
        <div className="flex flex-col gap-[8px] whitespace-normal">
          <p>철수 기록이 없는 {left.length}곳을 지금 철수 완료로 기록하고 결과 단계로 넘어갑니다.</p>
          {early && (
            <p className="font-semibold text-black">
              철수일({c.removalDate.slice(5).replace("-", ".")}) 전입니다.
            </p>
          )}
        </div>
      ),
      confirmText: "종료하기",
      cancelText: "닫기",
    });
    if (!ok) return;
    try {
      await record.mutateAsync({ collabId: c.id, participantIds: left.map((p) => p.id), done: true });
      success("콜라보 종료 완료", "결과 보고서를 작성해 주시기 바랍니다.");
      onEnded?.();
    } catch (err) {
      error("종료 실패", extractApiError(err));
    }
  };

  return { can, end, pending: record.isPending, dialog: confirmDialog };
}

/** 상세 머리 "종료하기" — 설치 뒤 진행 중일 때만. */
export function CollabEndButton({
  c,
  onEnded,
  variant = "secondary",
}: {
  c: AdminCollabDetail;
  onEnded?: () => void;
  variant?: ButtonProps["variant"];
}) {
  const { can, end, pending, dialog } = useEndCollab(c, onEnded);
  if (!can) return null;
  return (
    <>
      <Button size="sm" variant={variant} isDisabled={pending} onPress={() => void end()}>
        종료하기
      </Button>
      {dialog}
    </>
  );
}

function RemovalForm({
  c,
  stores,
  onDone,
}: {
  c: AdminCollabDetail;
  stores: AdminCollabParticipant[];
  onDone: () => void;
}) {
  const record = useRecordCollabRemovals();
  const { success, error } = useSonner();
  const { confirm, confirmDialog } = useAdminConfirm();
  const { ask, dateDialog } = useDateDialog();
  const today = todayKst();
  // 철수한 때 — 처음엔 지금. 지난 날로 고를 수 있고, 앞으로의 때는 막는다.
  const [opened] = useState(() => kstParts());
  const [when, setWhen] = useState(opened);
  const whenIso = when.date && when.time ? `${when.date}T${when.time}:00+09:00` : "";
  const whenProblem = !whenIso
    ? "철수한 때를 골라 주시기 바랍니다."
    : `${when.date}T${when.time}` > `${opened.date}T${opened.time}`
      ? "철수한 때는 지금보다 뒤일 수 없습니다."
      : null;
  // 철수 날이 된 매장은 처음부터 골라 둔다.
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(stores.filter((p) => !p.removedAt && removalDayOf(c, p) <= today).map((p) => p.id)),
  );
  const left = stores.filter((p) => !p.removedAt);
  const chosen = left.filter((p) => picked.has(p.id));
  const toggle = (id: string, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const submit = async () => {
    if (!chosen.length) return;
    try {
      await record.mutateAsync({
        collabId: c.id,
        participantIds: chosen.map((p) => p.id),
        done: true,
        at: whenIso,
      });
      success(
        `${chosen.length}곳 철수 완료 기록`,
        chosen.length === left.length ? "확정 매장이 모두 철수해 콜라보가 완료되었습니다." : undefined,
      );
      onDone();
    } catch (err) {
      error("기록 실패", extractApiError(err));
    }
  };

  /** 이미 적은 매장의 철수한 때만 고친다. */
  const retime = async (p: AdminCollabParticipant) => {
    const v = await ask({
      title: `${nameOf(p)} 철수한 때`,
      fields: [{ key: "at", label: "철수한 때", value: p.removedAt, withTime: true, noFuture: true }],
    });
    if (!v) return;
    try {
      await record.mutateAsync({ collabId: c.id, participantIds: [p.id], done: true, at: v.at });
      success(`${nameOf(p)} 철수한 때 수정 완료`);
    } catch (err) {
      error("수정 실패", extractApiError(err));
    }
  };

  const undo = async (p: AdminCollabParticipant) => {
    const ok = await confirm({
      title: "철수 기록을 되돌리시겠습니까?",
      description: "되돌리면 제휴사 화면에서 다시 진행 중으로 보입니다.",
      cancelText: "닫기",
      confirmText: "되돌리기",
    });
    if (!ok) return;
    try {
      await record.mutateAsync({ collabId: c.id, participantIds: [p.id], done: false });
      toggle(p.id, false);
      success(`${nameOf(p)} 철수 기록 되돌리기 완료`);
    } catch (err) {
      error("되돌리기 실패", extractApiError(err));
    }
  };

  return (
    <>
      <Modal.Header className="flex flex-col gap-[4px] p-0 pr-[36px]">
        <Modal.Heading className="text-lg leading-[26px] font-bold text-black">철수 기록</Modal.Heading>
        <p className="text-sm text-tone-4a5565">
          철수를 마친 매장을 골라 기록합니다. 기록한 매장은 제휴사 화면에서 완료로 보입니다.
        </p>
      </Modal.Header>

      <Modal.Body className="-mx-[4px] flex min-h-0 flex-col overflow-y-auto p-0 px-[4px]">
        <ul className="flex flex-col">
          {stores.map((p, i) => {
            const name = nameOf(p);
            const plan = p.removalVisit
              ? `철수 방문 ${visitWithinDays(p.removalVisit)}일 이내(${visitParts(p.removalVisit.at).date.slice(5).replace("-", ".")}까지)`
              : `철수일 ${c.removalDate.slice(5).replace("-", ".")}`;
            return (
              <li
                key={p.id}
                className={`flex items-center gap-[12px] ${i > 0 ? "border-t border-gray-100" : ""}`}
              >
                {p.removedAt ? (
                  <>
                    <span className="flex min-w-0 flex-1 flex-col py-[12px] pl-[30px]">
                      <span className="truncate text-sm font-semibold text-black">{name}</span>
                      <span className="flex items-center text-xs text-disabled">
                        철수 완료 · {dotDateTime(p.removedAt).slice(5)}
                        <DateEditButton
                          label={`${name} 철수한 때`}
                          onPress={() => void retime(p)}
                          isDisabled={record.isPending}
                        />
                      </span>
                    </span>
                    <Button
                      size="sm"
                      variant="tertiary"
                      isDisabled={record.isPending}
                      onPress={() => void undo(p)}
                    >
                      되돌리기
                    </Button>
                  </>
                ) : (
                  <Checkbox
                    isSelected={picked.has(p.id)}
                    onChange={(on) => toggle(p.id, on)}
                    className={`${CHECKBOX_ACCENT} w-full min-w-0 flex-1`}
                  >
                    {/* 누르는 칸(Content)이 줄을 꽉 채운다 — 위아래 여백 · 오른쪽 빈 곳을 눌러도 체크. */}
                    <Checkbox.Content className="w-full cursor-pointer items-center gap-[10px] py-[12px]">
                      <Checkbox.Control>
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                      <span className="flex min-w-0 flex-col">
                        <Label elementType="span" className="cursor-pointer truncate text-sm font-semibold text-black">
                          {name}
                        </Label>
                        <span className="text-xs text-disabled">{plan}</span>
                      </span>
                    </Checkbox.Content>
                  </Checkbox>
                )}
              </li>
            );
          })}
        </ul>
      </Modal.Body>

      {/* 고른 매장을 철수한 때 — 늦게 기록할 때 실제 날로. */}
      {left.length > 0 && (
        <div className="flex flex-col gap-[6px] border-t border-gray-100 pt-[14px]">
          <span className="text-[13px] font-semibold text-black">철수한 때</span>
          <div className="flex gap-[8px]">
            <CollabDateInput
              label="철수한 날"
              value={when.date}
              onChange={(date) => setWhen((w) => ({ ...w, date }))}
              max={today}
              className="min-w-0 flex-1"
            />
            <CollabTimeInput
              label="철수한 시각"
              value={when.time}
              onChange={(time) => setWhen((w) => ({ ...w, time }))}
              className="w-[132px] shrink-0"
            />
          </div>
          {whenProblem && <p className="text-[13px] text-error">{whenProblem}</p>}
        </div>
      )}

      <Modal.Footer className="flex items-center justify-end gap-[8px] p-0">
        <Button variant="secondary" onPress={onDone}>
          닫기
        </Button>
        <Button
          variant="primary"
          isDisabled={!chosen.length || record.isPending || Boolean(whenProblem)}
          onPress={() => void submit()}
          className="font-semibold"
        >
          {left.length === 0
            ? "모두 철수 완료"
            : chosen.length
              ? `${chosen.length}곳 철수 완료`
              : "매장 선택 필요"}
        </Button>
      </Modal.Footer>
      {confirmDialog}
      {dateDialog}
    </>
  );
}
