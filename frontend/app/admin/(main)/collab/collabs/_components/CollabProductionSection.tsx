"use client";

import { Button, Chip, Disclosure, TextArea } from "@heroui/react";
import { Check } from "lucide-react";
import { useState } from "react";

import { LoadingState } from "@/components/common/RouteStates";
import { useAdminProduction, useAdminProductionActions } from "@/hooks/collabContract";
import { useSonner } from "@/hooks/useSonner";
import { dotDateTime } from "@/lib/adminCollab";
import { extractApiError } from "@/lib/apiError";
import {
  PRODUCTION_PHOTO_STEP_LABEL,
  PRODUCTION_PHOTO_STEPS,
  type ProductionAction,
  type ProductionItem,
} from "@/lib/collabContract";

import { CollabSection, DayText } from "../../_components/collabUi";
import { PhotoGrid } from "../../_components/PhotoGrid";

/*
 * 어드민 콜라보 상세 "admix 제작" 탭 — 진행 항목 중 admix가 만드는 것마다
 * 어떻게 시작했는지(메모) · 시작 · 완료와 시안 · 과정 · 완료 사진. 입금을 확인한 뒤에만 기록한다.
 * 콜라보 전체 제작 시작 · 완료는 서버가 항목에서 정한다(하나라도 시작 = 시작, 모두 완료 = 완료).
 */

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

type ItemState = "todo" | "making" | "done";
const stateOf = (it: { startedAt: string | null; doneAt: string | null }): ItemState =>
  it.doneAt ? "done" : it.startedAt ? "making" : "todo";
const STATE_LABEL: Record<ItemState, string> = { todo: "시작 전", making: "제작 중", done: "제작 완료" };
const STATE_COLOR: Record<ItemState, "default" | "accent" | "success"> = {
  todo: "default",
  making: "accent",
  done: "success",
};

const SUB = "flex items-baseline gap-[6px] text-xs";

export function CollabProductionSection({ collabId }: { collabId: string }) {
  const q = useAdminProduction(collabId);
  const v = q.data;
  if (!v)
    return (
      <CollabSection title="admix 제작">
        {q.isError ? (
          <p className="text-[14px] text-tone-4a5565">제작 기록을 불러오지 못했어요.</p>
        ) : (
          <LoadingState />
        )}
      </CollabSection>
    );
  const current = v.items.filter((it) => it.current);
  const gone = v.items.filter((it) => !it.current);
  const editable = Boolean(v.paidAt) && !v.cancelled;
  const doneCount = current.filter((it) => it.doneAt).length;
  const overall = stateOf(v);
  return (
    <CollabSection
      title="admix 제작"
      desc={
        <>
          <DayText d={v.installDate} /> 설치 전까지 · {current.length}개 중 {doneCount}개 완료
        </>
      }
      right={
        <Chip size="sm" variant="soft" color={STATE_COLOR[overall]}>
          {STATE_LABEL[overall]}
        </Chip>
      }
    >
      <div className="flex flex-col gap-[12px]">
        {!editable && (
          <p className="text-[14px] text-tone-4a5565">
            {v.cancelled
              ? "취소한 콜라보예요. 남은 기록은 볼 수만 있어요."
              : "입금을 확인하면 제작을 시작하고 사진을 올릴 수 있어요."}
          </p>
        )}
        {current.map((it) => (
          <ItemCard key={it.label} collabId={collabId} it={it} max={v.maxPerStep} editable={editable} />
        ))}
        {gone.length > 0 && (
          <div className="mt-[12px] flex flex-col gap-[12px]">
            <div className="flex flex-col gap-[2px]">
              <p className="text-[14px] font-semibold text-black">진행 항목에서 빠진 기록</p>
              <p className="text-[13px] text-tone-4a5565">
                콜라보를 고쳐 이름이 바뀌었거나 빠진 항목이에요. 사진은 보고 지울 수 있어요.
              </p>
            </div>
            {gone.map((it) => (
              <ItemCard key={it.label} collabId={collabId} it={it} max={v.maxPerStep} editable={false} />
            ))}
          </div>
        )}
      </div>
    </CollabSection>
  );
}

/**
 * 제작 항목 하나 — 머리(이름 · 상태 · 제작비) → 시작 기록 → 시안 · 과정 · 완료 사진 → 버튼.
 * 머리를 눌러 접고 편다. 처음엔 완료한 항목만 접어 두고, 접으면 머리에 단계별 사진 수를 보인다.
 */
function ItemCard({
  collabId,
  it,
  max,
  editable,
}: {
  collabId: string;
  it: ProductionItem;
  max: number;
  editable: boolean;
}) {
  const actions = useAdminProductionActions(collabId);
  const { success, error } = useSonner();
  const [note, setNote] = useState(it.startNote ?? "");
  const [editing, setEditing] = useState(false);
  const state = stateOf(it);
  const [open, setOpen] = useState(state !== "done");
  const photoSummary = PRODUCTION_PHOTO_STEPS.map((step) => {
    const n = it.photos.filter((ph) => ph.step === step).length;
    return n ? `${PRODUCTION_PHOTO_STEP_LABEL[step]} ${n}장` : null;
  })
    .filter(Boolean)
    .join(" · ");
  const busy = actions.act.isPending;
  const canAct = editable && it.current;
  // 진행 항목에서 빠진 기록은 고치진 못해도 잘못 올린 사진은 지울 수 있다.
  const canDelete = canAct || !it.current;

  const run = async (action: ProductionAction, done: string, text?: string) => {
    try {
      await actions.act.mutateAsync({ label: it.label, action, note: text });
      success(done);
      setEditing(false);
    } catch (err) {
      error("처리하지 못했어요", extractApiError(err));
    }
  };

  const writing = canAct && (!it.startedAt || editing);

  return (
    <article className="rounded-[16px] bg-gray-50 p-[14px] sm:p-[16px]">
      <Disclosure isExpanded={open} onExpandedChange={setOpen}>
        <Disclosure.Heading>
          <Disclosure.Trigger className="flex w-full items-start gap-[10px] rounded-[8px] text-left">
            <span className="flex min-w-0 flex-1 flex-wrap items-start gap-x-[10px] gap-y-[6px]">
              <span className="flex min-w-0 flex-col gap-[2px]">
                {it.kind && <span className="text-[12px] font-medium text-tone-4a5565">{it.kind}</span>}
                <span className="flex flex-wrap items-center gap-x-[8px] gap-y-[4px]">
                  <b className="text-[15px] font-semibold break-keep text-black">{it.label}</b>
                  {it.current && (
                    <Chip size="sm" variant="soft" color={STATE_COLOR[state]}>
                      {STATE_LABEL[state]}
                    </Chip>
                  )}
                </span>
                {!open && photoSummary && <span className="text-xs text-disabled">{photoSummary}</span>}
              </span>
              {it.cost != null && (
                <span className="ml-auto text-[13px] text-tone-4a5565">제작비 {won(it.cost)}</span>
              )}
            </span>
            <Disclosure.Indicator className="mt-[2px] size-[16px] text-gray-400" />
          </Disclosure.Trigger>
        </Disclosure.Heading>
        {/* Body는 바깥 틀에 고정 여백이 있어 안 쓴다. 좌우 · 아래 4px은 접는 칸이 잘라 내는 포커스 테두리 자리. */}
        <Disclosure.Content className="-mx-[4px] data-[expanded=true]:-mb-[4px]">
          <div className="flex flex-col gap-[16px] px-[4px] pt-[16px] pb-[4px]">
            {(it.current || it.startNote) && (
              <section className="flex flex-col gap-[8px]">
                <div className={SUB}>
                  <span className="font-semibold text-black">시작 기록</span>
                  {it.startedAt && <span className="text-disabled">{dotDateTime(it.startedAt)}</span>}
                </div>
                {writing ? (
                  <div className="flex flex-col gap-[8px]">
                    <TextArea
                      variant="primary"
                      fullWidth
                      rows={2}
                      aria-label={`${it.label} 제작을 어떻게 시작했는지`}
                      placeholder="광고주에게는 보이지 않아요."
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                    <div className="flex flex-wrap gap-[8px]">
                      {it.startedAt ? (
                        <>
                          <Button
                            size="sm"
                            onPress={() => void run("note", "시작 기록을 고쳤어요.", note)}
                            isDisabled={busy || note.trim() === (it.startNote ?? "")}
                          >
                            저장
                          </Button>
                          <Button
                            size="sm"
                            variant="tertiary"
                            onPress={() => {
                              setNote(it.startNote ?? "");
                              setEditing(false);
                            }}
                          >
                            취소
                          </Button>
                        </>
                      ) : (
                        <Button size="sm" onPress={() => void run("start", "제작을 시작했어요.", note)} isDisabled={busy}>
                          제작 시작
                        </Button>
                      )}
                    </div>
                  </div>
                ) : it.startNote ? (
                  <div className="flex items-start gap-[8px]">
                    <p className="min-w-0 flex-1 text-[14px] whitespace-pre-wrap text-black">{it.startNote}</p>
                    {canAct && (
                      <Button size="sm" variant="tertiary" onPress={() => setEditing(true)} className="shrink-0">
                        고치기
                      </Button>
                    )}
                  </div>
                ) : it.startedAt ? (
                  <div className="flex items-center gap-[8px]">
                    <p className="flex-1 text-[14px] text-disabled">적은 내용이 없어요.</p>
                    {canAct && (
                      <Button size="sm" variant="tertiary" onPress={() => setEditing(true)}>
                        적기
                      </Button>
                    )}
                  </div>
                ) : (
                  <p className="text-[14px] text-disabled">아직 시작하지 않았어요.</p>
                )}
              </section>
            )}

            <div className="flex flex-col gap-[16px]">
              {PRODUCTION_PHOTO_STEPS.map((step) => {
                const photos = it.photos.filter((ph) => ph.step === step);
                return (
                  <section key={step} className="flex min-w-0 flex-col gap-[8px]">
                    <div className={SUB}>
                      <span className="font-semibold text-black">{PRODUCTION_PHOTO_STEP_LABEL[step]}</span>
                      {photos.length > 0 && <span className="text-disabled">{photos.length}장</span>}
                    </div>
                    {!canAct && !photos.length ? (
                      <p className="text-[13px] text-disabled">사진이 없어요.</p>
                    ) : (
                      <PhotoGrid
                        label={PRODUCTION_PHOTO_STEP_LABEL[step]}
                        max={max}
                        onWhite={false}
                        readOnly={!canAct}
                        canDelete={canDelete}
                        className="grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10"
                        photos={photos.map((ph) => ({
                          id: ph.id,
                          url: ph.url,
                          caption: dotDateTime(ph.at).slice(5),
                          title: `${ph.by ? `${ph.by} · ` : ""}${dotDateTime(ph.at)}`,
                        }))}
                        onUpload={(file) => actions.upload.mutateAsync({ label: it.label, step, file })}
                        onDelete={(id) => actions.remove.mutateAsync(id)}
                        deleting={actions.remove.isPending}
                      />
                    )}
                  </section>
                );
              })}
            </div>

            {canAct && it.startedAt && (
              <div className="flex flex-wrap items-center gap-[8px]">
                {it.doneAt ? (
                  <>
                    <span className="text-[13px] text-tone-4a5565">{dotDateTime(it.doneAt)} 완료</span>
                    <Button
                      size="sm"
                      variant="tertiary"
                      onPress={() => void run("undone", "완료를 되돌렸어요.")}
                      isDisabled={busy}
                    >
                      완료 되돌리기
                    </Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" onPress={() => void run("done", "제작을 마쳤어요.")} isDisabled={busy}>
                      <Check className="size-[14px]" />
                      제작 완료
                    </Button>
                    <Button
                      size="sm"
                      variant="tertiary"
                      onPress={() => void run("reset", "시작 기록을 되돌렸어요.")}
                      isDisabled={busy}
                    >
                      시작 되돌리기
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
        </Disclosure.Content>
      </Disclosure>
    </article>
  );
}
