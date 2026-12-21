"use client";

import { Button, Card } from "@heroui/react";
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";

import { ChangeSummary } from "@/components/collabPlan/ChangeSummary";
import { MaskIcon } from "@/components/common/MaskIcon";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";
import {
  PlanAuthorLabels,
  PlanCompare,
  PlanEditor,
  type PeriodEditorProps,
  type PlanFileActions,
} from "@/components/collabPlan/PlanSheet";
import { partnersApi, usePartnersStores } from "@/hooks/partners";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import {
  averageFee,
  earliestRequestStart,
  kstDate,
  PREVIEW_TODAY,
  reviewFromOf,
  type AdvCollab,
} from "@/lib/advertiserPreview";
import { extractApiError } from "@/lib/apiError";
import {
  BRAND_AUTHOR_LABEL,
  changedKeys,
  compareOf,
  derivedOf,
  fieldLabel,
  latestRound,
  planAvgOf,
  planCalendarOf,
  planErrorsOf,
  planStoreOf,
  roundLabel,
  roundNo,
  roundPayloadOf,
  type PlanBlock,
  type PlanContent,
  type PlanFieldKey,
  type PlanStore,
  type PlanVersion,
} from "@/lib/collabPlan";
import { kstStamp } from "@/lib/partnersPreview";
import { useUiMode } from "@/lib/uiModeClient";
import { cn } from "@/lib/utils";

import { PanelCard } from "../workspace/workspaceUi";
import { useRememberSentRequest } from "./advStore";
import { ConfirmModal, say, sayDone } from "./advUi";
import { PlanStoreDetail } from "./PlanStoreModal";
import { ScheduleCalendar } from "./ScheduleCalendar";

const CARD = "gap-[14px] bg-surface p-[18px] backdrop-blur-none sm:p-[24px]";
/** 보내기 아이콘 — 의뢰 보내기 · 어드민 기획안 보내기와 같은 종이비행기(11-18 사용자 "send.svg로"). */
const SEND_ICON = "/icons/proposal-detail/send.svg";

/** 아래 고정 줄에서 부르는 기획안 동작(2026-11-26 사용자: 의뢰 취소 대신 "다시 고치기, 이대로 확정"). 늘 마지막 차수에 한다. */
export interface PlanReviewHandle {
  edit: () => void;
  confirm: () => void;
}

/**
 * "기획안" 탭(085, 2026-11-12 사용자) — admix가 보낸 기획안을 수정 전 · 후로 나란히 보고, 이대로 확정하거나
 * 항목을 직접 고쳐 다시 보낸다(admix와 같은 방식, 항목마다 수정 이유). 몇 차례든 오갈 수 있다.
 */
export function AdvPlanReview({
  c,
  block,
  ref,
  onEditingChange,
}: {
  c: AdvCollab;
  block: PlanBlock;
  ref?: Ref<PlanReviewHandle>;
  /** 고치기를 열고 닫을 때 — 고치는 동안엔 아래 줄 버튼을 숨긴다(고치기 카드에 취소 · 보내기가 있다). */
  onEditingChange?: (editing: boolean) => void;
}) {
  const requestId = c.requestId!;
  const nextUi = useUiMode() === "next";
  // 추가 기획 첨부(11-12) — admix 가 기획안에 붙인 파일 · 내 의뢰서 첨부를 받아 본다(기획안에서 첨부를 바꾸지는 않는다).
  const fileActions: PlanFileActions = {
    load: (f) => partnersApi.collabRequestPlanFile(requestId, f.id),
    onError: (err) => say(extractApiError(err) || "첨부 파일 열기 실패"),
  };
  const rememberSent = useRememberSentRequest();
  const stores = usePartnersStores({});
  const options = useMemo(
    () => (stores.data ?? []).map(planStoreOf),
    [stores.data],
  );

  const cmp = compareOf(block, c.originalAt);
  const latest = cmp.after;
  // 지난 차수 펼쳐 보기(2026-11-26 사용자: "이전 것도 누르면 볼 수 있게 … 다시 고치기, 이대로 확정 버튼은 없이 내용만") — null 이면 마지막 차수.
  const lastAt = cmp.versions.length - 1;
  const [viewAt, setViewAt] = useState<number | null>(null);
  const viewing = viewAt != null && viewAt < lastAt ? viewAt : null;
  const shown = viewing == null ? cmp : compareOf(block, c.originalAt, viewing);
  const avg = planAvgOf(block, averageFee(options));
  // 처음 의뢰서를 낸 날 — 고친 기획안의 예상 일정도 admix 검토 7영업일을 그날부터 센다(11-26 사용자).
  const reviewFrom = reviewFromOf(c);
  const requestDate = reviewFrom ? kstDate(reviewFrom) : undefined;
  const myTurn = c.requestStatus === "proposed";
  const confirmed = c.requestStatus === "confirmed";

  const [draft, setDraft] = useState<PlanContent | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Partial<Record<PlanFieldKey, string>>>(
    {},
  );
  const [dialog, setDialog] = useState<"send" | "confirm" | "discard" | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  // 지정 희망 매장 상세 팝업(11-13, 11-18 매장 찾기와 같은 상세 팝업으로) — 누른 매장, 닫으면 null.
  const [storeView, setStoreView] = useState<PlanStore | null>(null);
  const editing = draft !== null;
  const changed = draft ? changedKeys(latest.content, draft) : [];
  const dirty =
    editing &&
    (changed.length > 0 || Object.values(notes).some((v) => v.trim()));

  const [leaving, setLeaving] = useState<((ok: boolean) => void) | null>(null);
  useUnsavedChangesGuard(
    dirty,
    () => new Promise<boolean>((resolve) => setLeaving(() => resolve)),
    { interceptLinks: true },
  );
  const answerLeave = (ok: boolean) => {
    leaving?.(ok);
    setLeaving(null);
  };

  const setEditing = (next: PlanContent | null) => {
    setDraft(next);
    onEditingChange?.(next !== null);
  };
  const start = () => {
    setViewAt(null);
    setEditing(structuredClone(latest.content));
    setNotes({});
    setErrors({});
  };
  useImperativeHandle(ref, () => ({
    edit: () => {
      if (!editing) start();
    },
    confirm: () => {
      setViewAt(null);
      setDialog("confirm");
    },
  }));
  const askSend = () => {
    if (!draft) return;
    const e = planErrorsOf(draft, latest.content);
    setErrors(e);
    const first = Object.keys(e)[0] as PlanFieldKey | undefined;
    if (first) return say(`${fieldLabel(first)} — ${e[first]}`);
    if (!changed.length)
      return say("바꾼 항목이 없습니다. 그대로 괜찮으면 확정해 주시기 바랍니다.");
    setDialog("send");
  };

  const send = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      // 그사이 admix가 다시 보낸 차수가 있으면 서버가 409 로 막는다(펼쳐 둔 차수 baseRound).
      rememberSent(
        await partnersApi.sendCollabRequestRound(
          requestId,
          roundPayloadOf(draft, notes, latestRound(block), avg, requestDate),
        ),
      );
      setEditing(null);
      setDialog(null);
      say("고친 기획안을 admix에 보냈습니다. admix가 확인하고 다시 알려 드립니다.");
    } catch (err) {
      say(
        extractApiError(err) ||
          "기획안을 보내지 못했습니다. 잠시 뒤 다시 시도해 주시기 바랍니다.",
      );
    } finally {
      setBusy(false);
    }
  };
  const confirm = async () => {
    setBusy(true);
    try {
      rememberSent(
        await partnersApi.confirmCollabRequest(requestId, latestRound(block)),
      );
      setDialog(null);
      sayDone("기획안을 확정했습니다. admix가 이 내용으로 콜라보를 준비합니다.");
    } catch (err) {
      say(extractApiError(err) || "확정하지 못했습니다. 잠시 뒤 다시 시도해 주시기 바랍니다.");
    } finally {
      setBusy(false);
    }
  };

  // 머리 — 제목 오른쪽에 일시만(11-18 사용자: 안내 글은 빼고 "일시만 뜨게 해주고, 타이틀 우측에" → 11-26 버튼 자리인 카드 오른쪽 끝으로).
  // 광고주 차례면 제목은 "n차 기획안"만(같은 날 "타이틀을 2차 기획안이라고만"). 지금 상황 설명은 위 상태 칸 · 아래 띠가 한다.
  const at = latest.createdAt ? kstStamp(latest.createdAt) : "";
  const head =
    viewing != null
      ? {
          title: shown.after.round === 0 ? "1차 의뢰서" : `${roundNo(shown.after.round)}차 기획안`,
          at: shown.after.createdAt ? kstStamp(shown.after.createdAt) : "",
        }
      : confirmed
        ? {
            title: `${roundNo(latest.round)}차 기획안으로 확정 완료`,
            at: block.confirmedAt ? kstStamp(block.confirmedAt) : at,
          }
        : myTurn
          ? { title: `${roundNo(latest.round)}차 기획안`, at }
          : { title: "고친 기획안 admix 검토 중", at };

  // 진행 기간 고치기 — 의뢰서처럼 예상 일정 달력에서 시작일 → 끝날을 눌러 고른다(2026-11-18 사용자: "의뢰서의 캘린더와 동일하게").
  // 고르면 모집 · 준비 · 설치 · 철수 · 중간 보고까지 고친 내용으로 다시 칠한다. 최소 3일(기획안 검사와 같다).
  // 고를 수 있는 첫날도 의뢰서와 같게(11-18 사용자 "응") — 오늘 보내도 admix 검토 · 모집 · 확정 · 준비 · 설치를 최소로 마친 다음 날부터,
  // 그 전 날은 툴팁으로 이유. 지금 기간이 그보다 이르면 그대로 둘 수는 있다(안 바꾼 기간은 검사하지 않는다).
  const calendar = draft ? planCalendarOf(draft, derivedOf(draft, avg, undefined, requestDate).schedule) : null;
  const periodCalendar = (p: PeriodEditorProps) => (
    <ScheduleCalendar
      s={calendar?.s ?? null}
      requestDate={requestDate ?? PREVIEW_TODAY}
      prepLabel={calendar?.prepLabel}
      months={3}
      select={{
        start: p.start,
        end: p.end,
        min: earliestRequestStart(PREVIEW_TODAY, draft?.targetStores || 1, requestDate),
        minReason: "admix 검토 · 매장 모집 · 확정 · 준비 · 설치 기간이 필요합니다.",
        minDays: 3,
        onChange: p.onChange,
      }}
    />
  );

  // 기획안은 화면 너비 전체로 — "주고받은 기획안"은 기획안 카드 바깥 위에(2026-11-18 사용자: 오른쪽 칸을 "다른 데에 배치"
  // → 카드 머리 아래 띠 → 같은 날 "2차 기획안 바깥에 배치해 줘").
  // 차수 · 첨부 이름은 "광고주" 대신 "브랜드"(11-27 사용자) — 아래 공유 비교 · 편집기도 같은 이름을 쓰게 감싼다.
  return (
    <PlanAuthorLabels.Provider value={BRAND_AUTHOR_LABEL}>
    <div className="flex flex-col gap-[16px]">
      <RoundTrail
        split={nextUi}
        versions={cmp.versions}
        selected={editing ? lastAt : (viewing ?? lastAt)}
        onSelect={editing ? undefined : (i) => setViewAt(i === lastAt ? null : i)}
      />
      <div className="flex min-w-0 flex-col gap-[16px]">
        {editing && draft ? (
          <PanelCard className={CARD}>
            {/* 제목 아래 "n차 · …에서 고쳐요 · n개 항목 수정 · 고친 항목엔 이유를 …" 안내는 뺐다(12-01 사용자 "이 문구는 빼줘"). */}
            <Card.Title className="text-[16px] font-bold break-keep text-gray-900">항목별로 고치기</Card.Title>
            <PlanEditor
              base={latest.content}
              draft={draft}
              onDraft={(next) => {
                setDraft(next);
                if (Object.keys(errors).length)
                  setErrors(planErrorsOf(next, latest.content));
              }}
              notes={notes}
              onNotes={setNotes}
              errors={errors}
              storeOptions={options}
              avg={avg}
              fileActions={fileActions}
              renderPeriod={periodCalendar}
              requestDate={requestDate}
            />
            <div className="flex flex-wrap items-center justify-end gap-[8px]">
              <Button
                variant="tertiary"
                onPress={() => (dirty ? setDialog("discard") : setEditing(null))}
                isDisabled={busy}
                className="h-[44px] rounded-[19px] px-[16px] font-semibold"
              >
                취소
              </Button>
              <Button
                onPress={askSend}
                isDisabled={busy}
                className="h-[44px] rounded-[19px] px-[18px] font-bold"
              >
                <MaskIcon src={SEND_ICON} className="size-[16px]" />
                admix에 보내기
              </Button>
            </div>
          </PanelCard>
        ) : (
          <PanelCard className={CARD}>
            {/* 다시 고치기 · 이대로 확정은 아래 고정 줄에만 — 이 자리엔 일시(11-26 사용자: "버튼은 밑에 있으니까 이거 없애주고 여기에 일시를"). */}
            <div className="flex flex-wrap items-baseline justify-between gap-x-[12px] gap-y-[2px]">
              <Card.Title className="min-w-0 text-[16px] font-bold break-keep text-gray-900">
                {head.title}
              </Card.Title>
              {head.at && (
                <span className="text-[12px] whitespace-nowrap text-gray-500">
                  {head.at}
                </span>
              )}
            </div>
            <PlanCompare
              look={nextUi ? "sections" : "card"}
              before={shown.before}
              after={shown.after}
              notes={shown.notes}
              fileActions={fileActions}
              onStore={setStoreView}
            />
          </PanelCard>
        )}
      </div>

      {storeView && <PlanStoreDetail store={storeView} onClose={() => setStoreView(null)} />}
      <ConfirmModal
        isOpen={dialog === "confirm"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`${roundNo(latest.round)}차 기획안으로 확정하시겠습니까?`}
        kind="기획안 확정"
        confirmLabel="이대로 확정"
        isDisabled={busy}
        example={false}
        onConfirm={() => void confirm()}
      >
        <p>확정하면 admix가 이 기획안대로 매장 모집을 준비합니다.</p>
        <p>확정 뒤 바꿀 게 생기면 admix에 문의해 주시기 바랍니다.</p>
      </ConfirmModal>

      <ConfirmModal
        isOpen={dialog === "send"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`${changed.length}개 항목을 고쳐 admix에 보내시겠습니까?`}
        kind="고친 기획안 보내기"
        confirmLabel="보내기"
        isDisabled={busy}
        example={false}
        onConfirm={() => void send()}
      >
        {draft && <ChangeSummary keys={changed} before={latest.content} after={draft} />}
        <p>admix가 확인하고 다시 보냅니다. 그 전엔 확정할 수 없습니다.</p>
      </ConfirmModal>

      <ConfirmModal
        isOpen={dialog === "discard"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="고친 내용을 버리시겠습니까?"
        kind="고친 내용 버리기"
        confirmLabel="버리기"
        danger
        example={false}
        onConfirm={() => {
          setEditing(null);
          setDialog(null);
        }}
      >
        <p>고친 항목과 적은 수정 이유가 사라집니다.</p>
      </ConfirmModal>

      <ConfirmModal
        isOpen={!!leaving}
        onOpenChange={(o) => !o && answerLeave(false)}
        title="고치던 기획안이 있습니다"
        kind="고치던 기획안"
        confirmLabel="나가기"
        danger
        example={false}
        onConfirm={() => answerLeave(true)}
      >
        <p>지금 나가면 고친 내용이 사라집니다. 그래도 나가시겠습니까?</p>
      </ConfirmModal>
    </div>
    </PlanAuthorLabels.Provider>
  );
}

/**
 * 주고받은 기획안 — 기획안 카드 바깥 위 가로 타임라인(11-18 사용자: 오른쪽 칸을 "다른 데에 배치" → "문구 칸을 없애주고, UI를 다시"
 * → "2차 기획안 바깥에 배치해 줘").
 * 이름표 · 회색 상자 없이 점 · 점선으로 차수를 잇는다. 차수 이름만(11-26 사용자: 보낸 때 · 수정 항목 수 "없애줘").
 * 지금 펼쳐 본 차수만 보라 점 · 보라 글자. 누르면 그 차수를 아래 카드에 펼친다(onSelect, 고치는 동안엔 없음).
 * 화면을 넘으면 줄을 바꾸지 않고 옆으로 넘긴다(11-27 사용자: "화면을 넘어가면 옆으로 슬라이드") — 고른 차수가 늘 보이게 맞춘다.
 * 넘칠 때만 양옆에 작은 화살표(같은 날 "양옆에 작은 화살표 만드는 게 나은 거 같기도") — 끝에 닿은 쪽은 흐리게.
 */
function RoundTrail({
  versions,
  selected,
  onSelect,
  split = false,
}: {
  versions: PlanVersion[];
  selected: number;
  onSelect?: (i: number) => void;
  /** 차수 · 보낸 쪽을 점 대신 글자 굵기 · 색으로 나눈다("2차" 진하게 + "admix" 옅게, 새 UI). */
  split?: boolean;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  // 넘치는지 · 양 끝에 닿았는지 — 크기가 바뀔 때(처음 포함) · 넘길 때 잰다. 화살표가 생겨 줄이 좁아져도 계속 넘쳐 흔들리지 않는다.
  const [edge, setEdge] = useState({ over: false, start: true, end: true });
  const measure = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const next = {
      over: el.scrollWidth > el.clientWidth + 1,
      start: el.scrollLeft <= 1,
      end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 1,
    };
    setEdge((cur) => (cur.over === next.over && cur.start === next.start && cur.end === next.end ? cur : next));
  }, []);
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    for (const li of Array.from(el.children)) ro.observe(li);
    return () => ro.disconnect();
  }, [measure, versions.length]);
  // 고른 차수가 보이게 — 화살표가 생겨 줄이 좁아졌을 때도 다시 맞춘다(edge.over).
  useEffect(() => {
    const list = listRef.current;
    const item = list?.children[selected] as HTMLElement | undefined;
    if (!list || !item) return;
    const pad = 6;
    const left = item.offsetLeft - pad;
    const right = item.offsetLeft + item.offsetWidth + pad - list.clientWidth;
    if (left < list.scrollLeft) list.scrollTo({ left, behavior: "smooth" });
    else if (right > list.scrollLeft) list.scrollTo({ left: right, behavior: "smooth" });
  }, [selected, versions.length, edge.over]);
  const slide = (dir: -1 | 1) => {
    const el = listRef.current;
    if (el) el.scrollBy({ left: dir * Math.max(120, el.clientWidth * 0.7), behavior: "smooth" });
  };
  const arrow = (dir: -1 | 1) => (
    <Button
      isIconOnly
      size="sm"
      variant="ghost"
      aria-label={dir < 0 ? "앞 차수 보기" : "뒤 차수 보기"}
      isDisabled={dir < 0 ? edge.start : edge.end}
      onPress={() => slide(dir)}
      className="size-[28px] min-w-0 shrink-0 rounded-full text-gray-500"
    >
      {dir < 0 ? <ChevronLeftIcon className="size-[16px]" /> : <ChevronRightIcon className="size-[16px]" />}
    </Button>
  );

  // 가려진 쪽 끝을 흐리게 — 글자가 칼같이 잘려 보이지 않게(넘길 게 남은 쪽만).
  const fade = `linear-gradient(to right, ${edge.start ? "#000" : "transparent"}, #000 20px, #000 calc(100% - 20px), ${edge.end ? "#000" : "transparent"})`;
  return (
    <div className="flex items-center gap-[2px]">
      {edge.over && arrow(-1)}
      <ol
        ref={listRef}
        aria-label="주고받은 기획안"
        onScroll={measure}
        style={edge.over ? { maskImage: fade, WebkitMaskImage: fade } : undefined}
        className="relative flex min-w-0 flex-1 items-center overflow-x-auto overscroll-x-contain px-[6px] py-[2px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {versions.map((v, i) => {
          const on = i === selected;
          const body = (
            <>
              <span
                aria-hidden
                className={cn(
                  "size-[8px] shrink-0 rounded-full",
                  on ? "bg-primary-500 ring-4 ring-primary-100 dark:ring-primary-500/20" : "bg-gray-300",
                )}
              />
              <span
                className={cn(
                  "text-[13px] leading-[18px] font-semibold",
                  on ? "text-primary-700" : "text-gray-700",
                  onSelect && !on && "group-hover:text-gray-900",
                )}
              >
                {split && v.round > 0 ? (
                  <span className="flex items-baseline gap-[5px]">
                    {roundNo(v.round)}차
                    <span className={cn("font-medium", on ? "text-primary-400" : "text-gray-400")}>{BRAND_AUTHOR_LABEL[v.author]}</span>
                  </span>
                ) : (
                  roundLabel(v, BRAND_AUTHOR_LABEL)
                )}
              </span>
            </>
          );
          return (
            <li key={v.round} className="flex shrink-0 items-center whitespace-nowrap">
              {i > 0 && <span aria-hidden className="mx-[12px] w-[28px] border-t border-dashed border-gray-300 sm:w-[40px]" />}
              {onSelect ? (
                <Button
                  variant="ghost"
                  aria-current={on ? "step" : undefined}
                  onPress={() => onSelect(i)}
                  className="group flex h-auto cursor-pointer transform-none items-center gap-[8px] rounded-[8px] bg-transparent px-0 py-[4px] outline-none focus-visible:ring-2 focus-visible:ring-primary-300"
                >
                  {body}
                </Button>
              ) : (
                <span className="flex items-center gap-[8px] py-[4px]">{body}</span>
              )}
            </li>
          );
        })}
      </ol>
      {edge.over && arrow(1)}
    </div>
  );
}
