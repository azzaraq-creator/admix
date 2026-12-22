"use client";

import { Button, Checkbox, Input, Label, Modal, Tabs, type ButtonProps } from "@heroui/react";
import { X } from "lucide-react";
import { useState } from "react";

import { useSendCollabVisits } from "@/hooks/adminCollab";
import { useSonner } from "@/hooks/useSonner";
import { dotDateTime } from "@/lib/adminCollab";
import { extractApiError } from "@/lib/apiError";
import { visitMessageOf, visitWithinDays, type VisitKind } from "@/lib/collabVisit";
import type { AdminCollabDetail, AdminCollabParticipant } from "@/lib/partners";
import { addDays, todayKst } from "@/lib/partnersPreview";

const CHECKBOX_ACCENT =
  "[--app-accent:var(--accent)] [--app-accent-foreground:var(--accent-foreground)]";

const KIND_LABEL: Record<VisitKind, string> = { install: "설치 방문", removal: "철수 방문" };
const DEFAULT_DAYS = 3;
const DAYS_MAX = 30;
const WEEK = "일월화수목금토";

type Draft = { on: boolean; days: string };

const visitOf = (p: AdminCollabParticipant, kind: VisitKind) =>
  kind === "install" ? p.installVisit : p.removalVisit;

/** 오늘 → 콜라보 설치일 · 철수일까지 날 수. 1~30일이 아니면 기본 3일. */
function plannedDays(c: AdminCollabDetail, kind: VisitKind): number {
  const planned = kind === "install" ? c.installDate : c.removalDate;
  const n = Math.round((Date.parse(planned) - Date.parse(todayKst())) / 86_400_000);
  return n >= 1 && n <= DAYS_MAX ? n : DEFAULT_DAYS;
}

/** 보낸 안내가 있으면 그 날 수(다시 보낼 땐 끔), 없으면 콜라보 설치일 · 철수일까지 남은 날로 켠다. */
function draftOf(c: AdminCollabDetail, p: AdminCollabParticipant, kind: VisitKind): Draft {
  const v = visitOf(p, kind);
  if (v) return { on: false, days: String(visitWithinDays(v)) };
  return { on: true, days: String(plannedDays(c, kind)) };
}

const daysOf = (d: Draft) => {
  const n = Number(d.days);
  return d.days !== "" && Number.isInteger(n) && n > 0 && n <= DAYS_MAX ? n : null;
};

/** 오늘 + n일 → "12.13(일)". */
function dueText(days: number): string {
  const ymd = addDays(todayKst(), days);
  const [y, m, d] = ymd.split("-").map(Number);
  return `${ymd.slice(5).replace("-", ".")}(${WEEK[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`;
}

/** 진행 탭 머리 "방문 안내" — 확정 매장마다 "n일 이내" 설치 · 철수 방문을 알린다(매장 콜라보 화면 · 대시보드에 보인다). */
export function CollabVisitButton({
  c,
  kind = "install",
  label = "방문 안내",
  variant = "secondary",
}: {
  c: AdminCollabDetail;
  /** 처음 열 탭 — 설치 · 철수. */
  kind?: VisitKind;
  label?: string;
  variant?: ButtonProps["variant"];
}) {
  const [open, setOpen] = useState(false);
  const confirmed = c.participants.filter((p) => p.status === "confirmed");
  if (c.status === "cancelled" || !confirmed.length) return null;
  return (
    <>
      <Button size="sm" variant={variant} onPress={() => setOpen(true)}>
        {label}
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
            {open && (
              <VisitForm c={c} stores={confirmed} initialKind={kind} onDone={() => setOpen(false)} />
            )}
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}

function VisitForm({
  c,
  stores,
  initialKind,
  onDone,
}: {
  c: AdminCollabDetail;
  stores: AdminCollabParticipant[];
  initialKind: VisitKind;
  onDone: () => void;
}) {
  const send = useSendCollabVisits();
  const { success, error } = useSonner();
  const [kind, setKind] = useState<VisitKind>(initialKind);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const keyOf = (p: AdminCollabParticipant) => `${kind}:${p.id}`;
  const draft = (p: AdminCollabParticipant) => drafts[keyOf(p)] ?? draftOf(c, p, kind);
  const edit = (p: AdminCollabParticipant, patch: Partial<Draft>) =>
    setDrafts((prev) => ({ ...prev, [keyOf(p)]: { ...draft(p), ...patch } }));

  const picked = stores.filter((p) => draft(p).on);
  const incomplete = picked.some((p) => daysOf(draft(p)) === null);
  const sampleDays = picked.map((p) => daysOf(draft(p))).find((n) => n !== null) ?? null;

  const submit = async () => {
    if (!picked.length || incomplete) return;
    try {
      await send.mutateAsync({
        collabId: c.id,
        kind,
        rows: picked.map((p) => ({ participantId: p.id, days: daysOf(draft(p)) ?? DEFAULT_DAYS })),
      });
      success(`${picked.length}곳에 ${KIND_LABEL[kind]} 안내 발송 완료`);
      onDone();
    } catch (err) {
      error("발송 실패", extractApiError(err));
    }
  };

  return (
    <>
      <Modal.Header className="flex flex-col gap-[4px] p-0 pr-[36px]">
        <Modal.Heading className="text-lg leading-[26px] font-bold text-black">
          방문 안내 보내기
        </Modal.Heading>
        <p className="text-sm text-tone-4a5565">
          매장 콜라보 화면과 대시보드 다음 일정에 보이고, 매장 회원에게 메일 · 카카오톡도 갑니다. 다시
          보내면 오늘부터 다시 셉니다.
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
            const n = daysOf(d);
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
                        {sent
                          ? `${dotDateTime(sent.sentAt).slice(5)} 보냄 · ${visitWithinDays(sent)}일 이내`
                          : "아직 안 보냄"}
                      </span>
                    </span>
                  </Checkbox.Content>
                </Checkbox>
                <div className="flex items-center gap-[6px]">
                  <Input
                    variant="secondary"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={DAYS_MAX}
                    aria-label={`${name} 방문까지 날 수`}
                    value={d.days}
                    onChange={(e) => edit(p, { days: e.target.value, on: true })}
                    className="w-[64px]"
                  />
                  <span className="text-sm text-tone-4a5565">일 이내</span>
                  <span className="w-[86px] text-xs text-disabled">
                    {n !== null ? `${dueText(n)}까지` : ""}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      </Modal.Body>

      {sampleDays !== null && (
        <p className="rounded-[12px] bg-gray-50 px-[14px] py-[10px] text-sm text-tone-4a5565">
          <span className="mr-[6px] font-semibold text-black">매장에 보이는 글</span>
          {visitMessageOf(kind, { at: "", days: sampleDays })}
        </p>
      )}

      <Modal.Footer className="flex items-center justify-end gap-[8px] p-0">
        {incomplete && (
          <span className="mr-auto text-xs text-tone-4a5565">
            고른 매장의 날 수를 1~{DAYS_MAX}일로 적어 주시기 바랍니다.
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
          {picked.length ? `${picked.length}곳에 보내기` : "보낼 매장 선택 필요"}
        </Button>
      </Modal.Footer>
    </>
  );
}
