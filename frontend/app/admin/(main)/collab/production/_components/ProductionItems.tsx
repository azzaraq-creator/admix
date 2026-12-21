"use client";

import { Button, Chip, Disclosure, TextArea } from "@heroui/react";
import { Check, Play } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useAdminProductionActions } from "@/hooks/collabContract";
import { useSonner } from "@/hooks/useSonner";
import { dotDateTime } from "@/lib/adminCollab";
import { extractApiError } from "@/lib/apiError";
import {
  type AdminCollabProduction,
  PRODUCTION_PHOTO_STEP_LABEL,
  PRODUCTION_PHOTO_STEPS,
  type ProductionAction,
  type ProductionItem,
} from "@/lib/collabContract";
import { cn } from "@/lib/utils";

import { PhotoGrid } from "../../_components/PhotoGrid";
import { DateEditButton, useDateDialog } from "../../_components/useDateDialog";
import { makeStateOf } from "./makeState";
import { MakeSteps } from "./makeUi";

/*
 * 제작 과정 상세의 항목 카드 — 항목마다 시작 · 시안 · 과정 · 완료 네 칸을 왼쪽에서 오른쪽으로.
 * 입금을 확인한 뒤에만 기록한다. 콜라보 전체 제작 시작 · 완료는 서버가 항목에서 정한다(하나라도 시작 = 시작, 모두 완료 = 완료).
 */

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

/** 항목 카드들과 진행 항목에서 빠진 기록. */
export function ProductionItems({ collabId, v }: { collabId: string; v: AdminCollabProduction }) {
  const current = v.items.filter((it) => it.current);
  const gone = v.items.filter((it) => !it.current);
  const editable = Boolean(v.paidAt) && !v.cancelled;
  return (
    <div className="flex flex-col gap-[12px]">
      {!editable && (
        <p className="text-[14px] text-tone-4a5565">
          {v.cancelled
            ? "취소한 콜라보입니다. 남은 기록은 볼 수만 있습니다."
            : "입금을 확인하면 제작을 시작하고 사진을 올릴 수 있습니다."}
        </p>
      )}
      {current.map((it, i) => (
        <ItemCard
          key={it.label}
          collabId={collabId}
          it={it}
          max={v.maxPerStep}
          editable={editable}
          eager={i === 0}
        />
      ))}
      {gone.length > 0 && (
        <div className="mt-[12px] flex flex-col gap-[12px]">
          <div className="flex flex-col gap-[2px]">
            <p className="text-[14px] font-semibold text-black">진행 항목에서 빠진 기록</p>
            <p className="text-[13px] text-tone-4a5565">
              콜라보를 고쳐 이름이 바뀌었거나 빠진 항목입니다. 사진은 보고 지울 수 있습니다.
            </p>
          </div>
          {gone.map((it) => (
            <ItemCard key={it.label} collabId={collabId} it={it} max={v.maxPerStep} editable={false} />
          ))}
        </div>
      )}
    </div>
  );
}

/** 네 칸 중 하나 — 번호(채우면 체크) · 이름 · 오른쪽 작은 글. */
function StepBox({
  n,
  label,
  filled,
  meta,
  children,
}: {
  n: number;
  label: string;
  filled: boolean;
  meta?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-[10px] rounded-[12px] bg-white p-[12px] dark:bg-gray-200">
      <div className="flex items-center gap-[6px]">
        <span
          className={cn(
            "flex size-[18px] shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
            filled ? "bg-primary-500 text-white" : "bg-gray-100 text-tone-4a5565",
          )}
        >
          {filled ? <Check className="size-[11px]" strokeWidth={3} /> : n}
        </span>
        <span className="text-[13px] font-semibold text-black">{label}</span>
        {meta && (
          <span className="ml-auto flex min-w-0 items-center text-[12px] text-disabled">{meta}</span>
        )}
      </div>
      {children}
    </section>
  );
}

/**
 * 제작 항목 하나 — 머리(이름 · 단계 막대 · 제작비) → 시작 · 시안 · 과정 · 완료 네 칸 → 버튼.
 * 머리를 눌러 접고 편다. 처음엔 완료한 항목만 접어 두고, 접으면 머리에 단계별 사진 수를 보인다.
 * 입금 전이라 아무 기록이 없으면 머리만 — 빈 칸을 늘어놓지 않는다.
 */
function ItemCard({
  collabId,
  it,
  max,
  editable,
  eager = false,
}: {
  collabId: string;
  it: ProductionItem;
  max: number;
  editable: boolean;
  /** 맨 위 항목 — 사진을 바로 불러온다(LCP). */
  eager?: boolean;
}) {
  const actions = useAdminProductionActions(collabId);
  const { success, error } = useSonner();
  const { ask, dateDialog } = useDateDialog();
  const [note, setNote] = useState(it.startNote ?? "");
  const [editing, setEditing] = useState(false);
  const state = makeStateOf(it);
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
  const empty = !it.startedAt && !it.startNote && !it.photos.length;

  const run = async (action: ProductionAction, done: string, text?: string, at?: string) => {
    try {
      await actions.act.mutateAsync({ label: it.label, action, note: text, at });
      success(done);
      setEditing(false);
    } catch (err) {
      error("처리 실패", extractApiError(err));
    }
  };

  const writing = canAct && (!it.startedAt || editing);

  // 시작 · 완료는 실제로 한 때를 고른다(처음엔 지금). 남은 때를 고칠 땐 시작 ≤ 완료.
  const startAt = async (retime: boolean) => {
    const v = await ask({
      title: retime ? "시작한 때 고치기" : `${it.label} 제작 시작`,
      fields: [{ key: "at", label: "시작한 때", value: it.startedAt, withTime: true, noFuture: true }],
      validate: (x) =>
        it.doneAt && new Date(x.at) > new Date(it.doneAt) ? "시작한 때는 완료한 때보다 늦을 수 없습니다." : null,
      confirmText: retime ? "저장" : "제작 시작",
    });
    if (!v) return;
    if (retime) void run("start_at", "시작한 때 수정 완료", undefined, v.at);
    else void run("start", "제작 시작", note, v.at);
  };
  const doneAt = async (retime: boolean) => {
    const v = await ask({
      title: retime ? "완료한 때 고치기" : `${it.label} 제작 완료`,
      fields: [{ key: "at", label: "완료한 때", value: it.doneAt, withTime: true, noFuture: true }],
      validate: (x) =>
        it.startedAt && new Date(x.at) < new Date(it.startedAt) ? "완료한 때는 시작한 때보다 이를 수 없습니다." : null,
      confirmText: retime ? "저장" : "제작 완료",
    });
    if (!v) return;
    if (retime) void run("done_at", "완료한 때 수정 완료", undefined, v.at);
    else void run("done", "제작 완료", undefined, v.at);
  };

  const head = (
    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-[16px] gap-y-[6px]">
      <span className="flex min-w-0 flex-col gap-[2px]">
        {it.kind && <span className="text-[12px] font-medium text-tone-4a5565">{it.kind}</span>}
        <b className="text-[15px] font-semibold break-keep text-black">{it.label}</b>
        {!open && photoSummary && <span className="text-xs text-disabled">{photoSummary}</span>}
      </span>
      {/* 제작비 · 단계 막대는 오른쪽 끝에 — 항목 이름 길이와 상관없이 카드마다 같은 자리. */}
      <span className="ml-auto flex shrink-0 items-center gap-[16px]">
        {it.cost != null && (
          <span className="text-[13px] text-tone-4a5565">제작비 {won(it.cost)}</span>
        )}
        {it.current ? (
          editable && <MakeSteps state={state} />
        ) : (
          <Chip size="sm" variant="soft">
            지난 기록
          </Chip>
        )}
      </span>
    </span>
  );

  if (!canAct && empty)
    return <article className="flex rounded-[16px] bg-gray-50 p-[14px] sm:p-[16px]">{head}</article>;

  return (
    <article className="rounded-[16px] bg-gray-50 p-[14px] sm:p-[16px]">
      <Disclosure isExpanded={open} onExpandedChange={setOpen}>
        <Disclosure.Heading>
          <Disclosure.Trigger className="flex w-full items-center gap-[10px] rounded-[8px] text-left">
            {head}
            <Disclosure.Indicator className="size-[16px] shrink-0 text-gray-400" />
          </Disclosure.Trigger>
        </Disclosure.Heading>
        {/* Body는 바깥 틀에 고정 여백이 있어 안 쓴다. 좌우 · 아래 4px은 접는 칸이 잘라 내는 포커스 테두리 자리. */}
        <Disclosure.Content className="-mx-[4px] data-[expanded=true]:-mb-[4px]">
          <div className="flex flex-col gap-[12px] px-[4px] pt-[14px] pb-[4px]">
            <div className="grid gap-[8px] md:grid-cols-2 xl:grid-cols-4">
              <StepBox
                n={1}
                label="시작"
                filled={Boolean(it.startedAt)}
                meta={
                  it.startedAt ? (
                    <>
                      <span className="truncate">{dotDateTime(it.startedAt).slice(5)}</span>
                      {canAct && (
                        <DateEditButton
                          label="시작한 때"
                          onPress={() => void startAt(true)}
                          isDisabled={busy}
                          className="-my-[4px]"
                        />
                      )}
                    </>
                  ) : undefined
                }
              >
                {writing ? (
                  // 사진 칸과 같은 높이 — 3칸 바둑판에서 메모가 두 칸, 버튼이 사진 한 장 자리(정사각형).
                  <div className="grid grid-cols-3 gap-[8px]">
                    <TextArea
                      variant="secondary"
                      fullWidth
                      rows={1}
                      aria-label={`${it.label} 제작을 어떻게 시작했는지`}
                      placeholder="메모 (광고주에겐 안 보임)"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="col-span-2 h-full min-h-0 resize-none rounded-[12px] px-[10px] py-[8px] text-[13px]"
                    />
                    {it.startedAt ? (
                      <div className="flex aspect-square min-w-0 flex-col gap-[6px]">
                        <Button
                          size="sm"
                          onPress={() => void run("note", "시작 기록 수정 완료", note)}
                          isDisabled={busy || note.trim() === (it.startNote ?? "")}
                          className="h-auto w-full flex-1 rounded-[10px]"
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
                          className="h-auto w-full flex-1 rounded-[10px]"
                        >
                          취소
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="ghost"
                        onPress={() => void startAt(false)}
                        isDisabled={busy}
                        className="aspect-square h-auto w-full min-w-0 flex-col gap-[4px] rounded-[12px] bg-gray-50 px-0 text-xs font-semibold text-primary-800 data-[hovered=true]:bg-gray-100"
                      >
                        <Play className="size-[18px]" />
                        제작 시작
                      </Button>
                    )}
                  </div>
                ) : it.startNote ? (
                  <div className="flex items-start gap-[8px]">
                    <p className="min-w-0 flex-1 text-[14px] break-keep whitespace-pre-wrap text-black">{it.startNote}</p>
                    {canAct && (
                      <Button size="sm" variant="tertiary" onPress={() => setEditing(true)} className="shrink-0">
                        고치기
                      </Button>
                    )}
                  </div>
                ) : it.startedAt ? (
                  <div className="flex items-center gap-[8px]">
                    <p className="flex-1 text-[13px] text-disabled">-</p>
                    {canAct && (
                      <Button size="sm" variant="tertiary" onPress={() => setEditing(true)}>
                        적기
                      </Button>
                    )}
                  </div>
                ) : (
                  <p className="text-[13px] text-disabled">시작 전</p>
                )}
              </StepBox>

              {PRODUCTION_PHOTO_STEPS.map((step, i) => {
                const photos = it.photos.filter((ph) => ph.step === step);
                return (
                  <StepBox
                    key={step}
                    n={i + 2}
                    label={PRODUCTION_PHOTO_STEP_LABEL[step]}
                    // 완료 칸은 항목을 끝냈을 때, 시안 · 과정 칸은 사진이 있을 때 채운다.
                    filled={step === "done" ? Boolean(it.doneAt) : photos.length > 0}
                    meta={photos.length ? `${photos.length}장` : undefined}
                  >
                    {!canAct && !photos.length ? (
                      <p className="text-[13px] text-disabled">사진 없음</p>
                    ) : (
                      <PhotoGrid
                        label={PRODUCTION_PHOTO_STEP_LABEL[step]}
                        max={max}
                        readOnly={!canAct}
                        canDelete={canDelete}
                        eager={eager}
                        className="grid-cols-3"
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
                  </StepBox>
                );
              })}
            </div>

            {canAct && it.startedAt && (
              <div className="flex flex-wrap items-center gap-[8px]">
                {it.doneAt ? (
                  <>
                    <span className="flex items-center text-[13px] text-tone-4a5565">
                      {dotDateTime(it.doneAt)} 완료
                      <DateEditButton label="완료한 때" onPress={() => void doneAt(true)} isDisabled={busy} />
                    </span>
                    <Button
                      size="sm"
                      variant="tertiary"
                      onPress={() => void run("undone", "완료 되돌리기 완료")}
                      isDisabled={busy}
                    >
                      완료 되돌리기
                    </Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" onPress={() => void doneAt(false)} isDisabled={busy}>
                      <Check className="size-[14px]" />
                      제작 완료
                    </Button>
                    <Button
                      size="sm"
                      variant="tertiary"
                      onPress={() => void run("reset", "시작 기록 되돌리기 완료")}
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
      {dateDialog}
    </article>
  );
}
