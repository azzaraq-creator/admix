"use client";

import { Button, Checkbox, Label, Modal } from "@heroui/react";
import { X } from "lucide-react";
import { useState } from "react";

import { useRecordCollabRemovals } from "@/hooks/adminCollab";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useSonner } from "@/hooks/useSonner";
import { dotDateTime } from "@/lib/adminCollab";
import { extractApiError } from "@/lib/apiError";
import { visitParts, visitWhen } from "@/lib/collabVisit";
import type { AdminCollabDetail, AdminCollabParticipant } from "@/lib/partners";
import { todayKst } from "@/lib/partnersPreview";

const CHECKBOX_ACCENT =
  "[--app-accent:var(--accent)] [--app-accent-foreground:var(--accent-foreground)]";

const nameOf = (p: AdminCollabParticipant) => p.storeName ?? p.storeCode ?? "매장";

/** 이 매장 철수 날 — 철수 방문을 보냈으면 그 날, 아니면 콜라보 철수일. */
const removalDayOf = (c: AdminCollabDetail, p: AdminCollabParticipant) =>
  p.removalVisit ? visitParts(p.removalVisit.at).date : c.removalDate;

/**
 * 참여 매장 탭 머리 "철수 기록" — 철수를 마친 확정 매장을 골라 적는다. 적은 매장은 제휴사 화면에서 완료로 보이고,
 * 확정 매장이 모두 철수하면 콜라보도 완료(콜라보 결과)로 넘어간다. 잘못 적었으면 줄마다 되돌린다.
 */
export function CollabRemovalButton({ c }: { c: AdminCollabDetail }) {
  const [open, setOpen] = useState(false);
  const confirmed = c.participants.filter((p) => p.status === "confirmed");
  if (c.status === "cancelled" || !confirmed.length || todayKst() < c.installDate) return null;
  const left = confirmed.filter((p) => !p.removedAt).length;
  return (
    <>
      <Button size="sm" variant="secondary" onPress={() => setOpen(true)}>
        철수 기록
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
  const today = todayKst();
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
      await record.mutateAsync({ collabId: c.id, participantIds: chosen.map((p) => p.id), done: true });
      success(
        `${chosen.length}곳을 철수 완료로 기록했어요.`,
        chosen.length === left.length ? "확정 매장이 모두 철수해 콜라보가 완료됐어요." : undefined,
      );
      onDone();
    } catch (err) {
      error("기록하지 못했어요.", extractApiError(err));
    }
  };

  const undo = async (p: AdminCollabParticipant) => {
    const ok = await confirm({
      title: "철수 기록을 되돌릴까요?",
      description: "되돌리면 제휴사 화면에서 다시 진행 중으로 보여요.",
      cancelText: "닫기",
      confirmText: "되돌리기",
    });
    if (!ok) return;
    try {
      await record.mutateAsync({ collabId: c.id, participantIds: [p.id], done: false });
      toggle(p.id, false);
      success(`${nameOf(p)} 철수 기록을 되돌렸어요.`);
    } catch (err) {
      error("되돌리지 못했어요.", extractApiError(err));
    }
  };

  return (
    <>
      <Modal.Header className="flex flex-col gap-[4px] p-0 pr-[36px]">
        <Modal.Heading className="text-lg leading-[26px] font-bold text-black">철수 기록</Modal.Heading>
        <p className="text-sm text-tone-4a5565">
          철수를 마친 매장을 골라 기록해요. 기록한 매장은 제휴사 화면에서 완료로 보여요.
        </p>
      </Modal.Header>

      <Modal.Body className="-mx-[4px] flex min-h-0 flex-col overflow-y-auto p-0 px-[4px]">
        <ul className="flex flex-col">
          {stores.map((p, i) => {
            const name = nameOf(p);
            const plan = p.removalVisit
              ? `철수 방문 ${visitWhen(visitParts(p.removalVisit.at).date, visitParts(p.removalVisit.at).time)}`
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
                      <span className="text-xs text-disabled">철수 완료 · {dotDateTime(p.removedAt).slice(5)}</span>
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

      <Modal.Footer className="flex items-center justify-end gap-[8px] p-0">
        <Button variant="secondary" onPress={onDone}>
          닫기
        </Button>
        <Button
          variant="primary"
          isDisabled={!chosen.length || record.isPending}
          onPress={() => void submit()}
          className="font-semibold"
        >
          {left.length === 0
            ? "모두 철수했어요"
            : chosen.length
              ? `${chosen.length}곳 철수 완료`
              : "매장을 골라 주세요"}
        </Button>
      </Modal.Footer>
      {confirmDialog}
    </>
  );
}
