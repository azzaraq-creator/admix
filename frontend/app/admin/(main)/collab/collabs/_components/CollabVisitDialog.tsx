"use client";

import { Button, Checkbox, Input, Label, Modal, Tabs } from "@heroui/react";
import { X } from "lucide-react";
import { useState } from "react";

import { useSendCollabVisits } from "@/hooks/adminCollab";
import { useSonner } from "@/hooks/useSonner";
import { dotDateTime } from "@/lib/adminCollab";
import { extractApiError } from "@/lib/apiError";
import { visitMessage, visitParts, type VisitKind } from "@/lib/collabVisit";
import type { AdminCollabDetail, AdminCollabParticipant } from "@/lib/partners";

import { CollabDateInput, CollabTimeInput } from "../../_components/CollabDateInput";

const CHECKBOX_ACCENT =
  "[--app-accent:var(--accent)] [--app-accent-foreground:var(--accent-foreground)]";

const KIND_LABEL: Record<VisitKind, string> = { install: "설치 방문", removal: "철수 방문" };
const DEFAULT_MINUTES = "30";
const MINUTES_MAX = 600;

type Draft = { on: boolean; date: string; time: string; minutes: string };

const visitOf = (p: AdminCollabParticipant, kind: VisitKind) =>
  kind === "install" ? p.installVisit : p.removalVisit;

/** 보낸 안내가 있으면 그 값(다시 보낼 땐 끔), 없으면 콜라보 설치일 · 철수일에 시간만 비워 켠다. */
function draftOf(c: AdminCollabDetail, p: AdminCollabParticipant, kind: VisitKind): Draft {
  const v = visitOf(p, kind);
  if (v) {
    const { date, time } = visitParts(v.at);
    return { on: false, date, time, minutes: String(v.minutes ?? DEFAULT_MINUTES) };
  }
  return {
    on: true,
    date: kind === "install" ? c.installDate : c.removalDate,
    time: "",
    minutes: DEFAULT_MINUTES,
  };
}

const minutesOf = (d: Draft) => {
  const n = Number(d.minutes);
  return Number.isInteger(n) && n > 0 && n <= MINUTES_MAX ? n : null;
};

/** 참여 매장 탭 머리 "방문 안내" — 확정 매장마다 설치 · 철수 방문 일시를 적어 보낸다(매장 콜라보 화면 · 대시보드에 보인다). */
export function CollabVisitButton({ c }: { c: AdminCollabDetail }) {
  const [open, setOpen] = useState(false);
  const confirmed = c.participants.filter((p) => p.status === "confirmed");
  if (c.status === "cancelled" || !confirmed.length) return null;
  return (
    <>
      <Button size="sm" variant="secondary" onPress={() => setOpen(true)}>
        방문 안내
      </Button>
      <Modal.Backdrop isOpen={open} onOpenChange={setOpen}>
        <Modal.Container placement="center" className="px-[16px] sm:px-0">
          <Modal.Dialog
            aria-label="방문 안내 보내기"
            className="flex max-h-[90dvh] w-full max-w-[760px] flex-col gap-[16px] rounded-[20px] bg-surface p-[20px] sm:p-[28px]"
          >
            <Modal.CloseTrigger
              aria-label="닫기"
              className="top-[16px] right-[16px] size-[32px] rounded-[13px] bg-transparent p-0 text-gray-400 data-[hovered=true]:bg-gray-50 data-[hovered=true]:text-black"
            >
              <X className="size-[18px]" />
            </Modal.CloseTrigger>
            {open && <VisitForm c={c} stores={confirmed} onDone={() => setOpen(false)} />}
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}

function VisitForm({
  c,
  stores,
  onDone,
}: {
  c: AdminCollabDetail;
  stores: AdminCollabParticipant[];
  onDone: () => void;
}) {
  const send = useSendCollabVisits();
  const { success, error } = useSonner();
  const [kind, setKind] = useState<VisitKind>("install");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const keyOf = (p: AdminCollabParticipant) => `${kind}:${p.id}`;
  const draft = (p: AdminCollabParticipant) => drafts[keyOf(p)] ?? draftOf(c, p, kind);
  const edit = (p: AdminCollabParticipant, patch: Partial<Draft>) =>
    setDrafts((prev) => ({ ...prev, [keyOf(p)]: { ...draft(p), ...patch } }));

  const picked = stores.filter((p) => draft(p).on);
  const incomplete = picked.some((p) => {
    const d = draft(p);
    return !d.date || !d.time || (kind === "install" && minutesOf(d) === null);
  });
  const sample = picked.find((p) => draft(p).date && draft(p).time);

  const submit = async () => {
    if (!picked.length || incomplete) return;
    try {
      await send.mutateAsync({
        collabId: c.id,
        kind,
        rows: picked.map((p) => {
          const d = draft(p);
          return {
            participantId: p.id,
            date: d.date,
            time: d.time,
            minutes: kind === "install" ? minutesOf(d) : null,
          };
        }),
      });
      success(`${picked.length}곳에 ${KIND_LABEL[kind]} 안내를 보냈어요.`);
      onDone();
    } catch (err) {
      error("보내지 못했어요.", extractApiError(err));
    }
  };

  return (
    <>
      <Modal.Header className="flex flex-col gap-[4px] p-0 pr-[36px]">
        <Modal.Heading className="text-lg leading-[26px] font-bold text-black">
          방문 안내 보내기
        </Modal.Heading>
        <p className="text-sm text-tone-4a5565">
          매장 콜라보 화면과 대시보드 다음 일정에 보여요. 다시 보내면 바뀐 일시로 바뀌어요.
        </p>
      </Modal.Header>

      <Tabs selectedKey={kind} onSelectionChange={(k) => setKind(k as VisitKind)}>
        <Tabs.ListContainer>
          <Tabs.List aria-label="방문 종류" className="w-fit">
            {(["install", "removal"] as const).map((k) => (
              <Tabs.Tab key={k} id={k} className="px-[14px]">
                {KIND_LABEL[k]}
                <Tabs.Indicator />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
      </Tabs>

      <Modal.Body className="-mx-[4px] flex min-h-0 flex-col overflow-y-auto p-0 px-[4px]">
        <ul className="flex flex-col">
          {stores.map((p, i) => {
            const d = draft(p);
            const sent = visitOf(p, kind);
            const name = `${p.storeCode ?? ""} ${p.storeName ?? ""}`.trim();
            return (
              <li
                key={p.id}
                className={`flex flex-wrap items-center gap-x-[12px] gap-y-[8px] py-[12px] ${i > 0 ? "border-t border-gray-100" : ""}`}
              >
                <Checkbox
                  isSelected={d.on}
                  onChange={(on) => edit(p, { on })}
                  className={`${CHECKBOX_ACCENT} min-w-0 flex-1 basis-[200px]`}
                >
                  <Checkbox.Content className="cursor-pointer items-center gap-[10px]">
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span className="flex min-w-0 flex-col">
                      <Label elementType="span" className="cursor-pointer truncate text-sm font-semibold text-black">
                        {name}
                      </Label>
                      <span className="text-xs text-disabled">
                        {sent ? `${dotDateTime(sent.sentAt).slice(5)} 보냄` : "아직 안 보냄"}
                      </span>
                    </span>
                  </Checkbox.Content>
                </Checkbox>
                <div className="flex items-center gap-[8px]">
                  <CollabDateInput
                    label={`${name} 방문 날짜`}
                    value={d.date}
                    onChange={(date) => edit(p, { date, on: true })}
                    className="w-[150px]"
                  />
                  <CollabTimeInput
                    label={`${name} 방문 시간`}
                    value={d.time}
                    onChange={(time) => edit(p, { time, on: true })}
                    className="w-[124px]"
                  />
                  {kind === "install" && (
                    <div className="flex items-center gap-[6px]">
                      <Input
                        variant="secondary"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={MINUTES_MAX}
                        aria-label={`${name} 예상 소요 시간(분)`}
                        value={d.minutes}
                        onChange={(e) => edit(p, { minutes: e.target.value, on: true })}
                        className="w-[72px]"
                      />
                      <span className="text-sm text-tone-4a5565">분</span>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Modal.Body>

      {sample && (
        <p className="rounded-[12px] bg-gray-50 px-[14px] py-[10px] text-sm text-tone-4a5565">
          <span className="mr-[6px] font-semibold text-black">매장에 보이는 글</span>
          {visitMessage(
            kind,
            draft(sample).date,
            draft(sample).time,
            kind === "install" ? minutesOf(draft(sample)) : null,
          )}
        </p>
      )}

      <Modal.Footer className="flex items-center justify-end gap-[8px] p-0">
        {incomplete && (
          <span className="mr-auto text-xs text-tone-4a5565">
            {kind === "install"
              ? "고른 매장의 날짜 · 시간 · 예상 소요 시간을 모두 적어 주세요."
              : "고른 매장의 날짜 · 시간을 모두 적어 주세요."}
          </span>
        )}
        <Button variant="secondary" onPress={onDone}>
          닫기
        </Button>
        <Button
          variant="primary"
          isDisabled={!picked.length || incomplete || send.isPending}
          onPress={() => void submit()}
          className="font-semibold"
        >
          {picked.length ? `${picked.length}곳에 보내기` : "보낼 매장을 골라 주세요"}
        </Button>
      </Modal.Footer>
    </>
  );
}
