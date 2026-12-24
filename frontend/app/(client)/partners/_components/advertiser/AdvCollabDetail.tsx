"use client";

import {
  Button,
  Card,
  Chip,
  Input,
  Link,
  Popover,
  Tabs,
  toast,
  Tooltip,
} from "@heroui/react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  FileText,
  Images,
  Pencil,
  Receipt,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import {
  Fragment,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";

import { NumberedSections } from "@/components/collabPlan/NumberedSections";
import { BrandAvatar } from "@/components/common/BrandAvatar";
import { CollabScopeLines } from "@/components/common/CollabScope";
import { ExternalTrigger } from "@/components/common/ExternalTrigger";
import { ImageLightbox } from "@/components/common/ImageLightbox";
import { MaskIcon } from "@/components/common/MaskIcon";
import { MediaImage } from "@/components/common/MediaImage";
import { LoadingState } from "@/components/common/RouteStates";
import { contractKeys, useMyContract, useMyContractActions } from "@/hooks/collabContract";
import { partnersApi, partnersKeys } from "@/hooks/partners";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { TOAST_TIMEOUT } from "@/hooks/useSonner";
import {
  CANCEL_HALF_REFUND_DAYS,
  COURSE,
  EXTRA_LABEL,
  ITEM_LABEL,
  PREVIEW_TODAY,
  STORES_PER_INSTALL_DAY,
  admixMakeItems,
  applicantRows,
  accountText,
  canConfirmProceed,
  contractStepOf,
  canDelay,
  canPick,
  costOf,
  delayBlockers,
  installDateFor,
  installOrder,
  lineup,
  isLive,
  isMatchingPhase,
  kstDate,
  makeItems,
  mdw,
  mdwRange,
  needsDecision,
  paymentOf,
  phaseOf,
  PREP_SHORT,
  prepKeyOf,
  previewNow,
  refundFor,
  reportsOf,
  reviewFromOf,
  scheduleOf,
  stageOf,
  stagePaymentOf,
  statsOf,
  storeAmountOf,
  storeFeeOf,
  storeOf,
  todoOf,
  vatOf,
  withVat,
  wonText,
  type AdvCollab,
  type Billing,
  type ReportKind,
  type Schedule,
  type EntryPhoto,
  type StoreChange,
  type StoreRef,
} from "@/lib/advertiserPreview";
import { extractApiError } from "@/lib/apiError";
import { closedLine } from "@/lib/closedDays";
import { mediaSrc } from "@/lib/media";
import { brandContractLabel, PAYMENT_NOTICE_DAYS, type AdvertiserContract } from "@/lib/collabContract";
import { filesOf, latestContent, latestRound, roundNo, type PlanStore } from "@/lib/collabPlan";
import {
  addDays,
  diffDays,
  kstStamp,
  md,
  periodDays,
  type Tone,
} from "@/lib/partnersPreview";
import { formatPhone } from "@/lib/phone";
import { useUiMode } from "@/lib/uiModeClient";
import { cn } from "@/lib/utils";

import {
  LifeSteps,
  openedHere,
  StatusTrack,
  TimelineItem,
} from "../workspace/CollabDetail";
import { PanelCard, SectionHead, StatusChip } from "../workspace/workspaceUi";
import {
  advActions,
  useAdvServerSync,
  useAdvState,
  useAnswerStoreChange,
  useApplicantAction,
  useRememberSentRequest,
} from "./advStore";
import { advListHref } from "./AdvCollabList";
import { AdvPlanReview, type PlanReviewHandle } from "./AdvPlanReview";
import { PlanFilePreview } from "./PlanFilePreview";
import { PlanStoreDetail } from "./PlanStoreModal";
import { InvoiceModal, ReportModal } from "./advDocs";
import { ProductionItems, advProductionKey, productionHint, useAdvProduction } from "./advProduction";
import { ScheduleCalendar, scheduleMonthCount } from "./ScheduleCalendar";
import {
  ADV_FROM,
  ADV_NEW_HREF,
  ActionBar,
  BAR_BUTTON,
  BAR_GHOST,
  ConfirmModal,
  DayStrip,
  GradeMark,
  InfoRows,
  StoreThumb,
  eulReul,
  say,
  type AdvFrom,
} from "./advUi";

/*
 * /partners/collabs/[id] (광고주) — 콜라보 상세.
 * 위에서부터: 브랜드 · 제목 → 지금 상황(상태 색 카드 + 의뢰 → 모집 → 매장 검토 · 확정 → 준비 → 진행 → 완료)
 * → 탭(의뢰 내용 | 일정(달력 + 점선으로 묶은 상세 일정 + 일정 조정 요청) | 매장(신청 · 확정) | 비용(진행 확정 · 계산서 · 입금 + 영수증)
 *   | 문서(계산서 · 보고서) | 매장 변동) → 아래 고정 줄(지금 할 일 버튼 하나).
 * 12-01 사용자 "신청 매장과 확정 매장을 합쳐주고, 비용을 따로 분리해 줘" — 예전 탭 "신청 매장" · "확정 매장 · 비용".
 * 진행 중 소진 현황은 보여 주지 않고 보고 시점의 보고서로만 알린다(프로토타입 원칙). 누른 결과는 이 탭에만 남는다.
 */

type Tab = "overview" | "plan" | "schedule" | "stores" | "cost" | "make" | "progress" | "documents" | "changes";
/** 탭 묶음 — 위 줄은 묶음, 아래 작은 탭 줄은 그 묶음의 탭(하나뿐이면 작은 탭 줄은 숨긴다). */
type TabGroup = "before" | "running" | "result";
const TAB_GROUPS: [TabGroup, string][] = [
  ["before", "시작 전"],
  ["running", "진행 중"],
  ["result", "문서/결과"],
];
const GROUP_OF: Record<Tab, TabGroup> = {
  overview: "before",
  plan: "before",
  schedule: "before",
  stores: "running",
  cost: "running",
  make: "running",
  progress: "running",
  changes: "running",
  documents: "result",
};

/**
 * 다시 불러오기 — 의뢰 · 신청 매장(목록), 거래(진행 확정 · 입금), 이 의뢰 계약서를 서버에서 다시 받는다.
 * 받은 값은 useAdvServerSync 가 이 탭 콜라보에 합친다. 예시 콜라보(서버 의뢰 없음)도 누를 수 있다 — 바뀌는 게 없을 뿐.
 */
function RefreshButton({ requestId }: { requestId?: string }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await Promise.all([
        qc.refetchQueries({ queryKey: partnersKeys.collabRequests() }, { throwOnError: true }),
        qc.refetchQueries({ queryKey: contractKeys.deals() }, { throwOnError: true }),
        ...(requestId
          ? [
              qc.refetchQueries({ queryKey: contractKeys.mine(requestId) }, { throwOnError: true }),
              qc.refetchQueries({ queryKey: advProductionKey(requestId) }, { throwOnError: true }),
            ]
          : []),
      ]);
      toast("새로 불러오기 완료", {
        timeout: TOAST_TIMEOUT,
        indicator: <RefreshCw data-slot="toast-default-icon" />,
      });
    } catch {
      toast("불러오지 못했습니다. 잠시 뒤 다시 시도해 주시기 바랍니다.", {
        timeout: TOAST_TIMEOUT,
        indicator: <RefreshCw data-slot="toast-default-icon" className="text-red-400" />,
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      isIconOnly
      variant="tertiary"
      aria-label="새로고침"
      isDisabled={busy}
      onPress={() => void run()}
      className="ml-auto size-[40px] shrink-0 rounded-[15px]"
    >
      <RefreshCw className={cn("size-[16px]", busy && "animate-spin")} />
    </Button>
  );
}

/** 시작~끝 날짜 — 좁은 화면은 시작일만(여섯 칸이 한 줄에 들어가게, 진행 칸과 같다). */
function spanDate(from: string, to: string) {
  return (
    <>
      {md(from)}
      <span className="max-sm:hidden">~{md(to)}</span>
    </>
  );
}

/**
 * 광고주 기준 흐름 — 의뢰 → 모집 → 매장 검토 · 확정 → 준비 → 진행 → 완료(날짜는 철수일)와 지금 단계. 취소면 그리지 않는다.
 * 11-27 사용자: 매장 확정 · 진행 확정을 "매장 검토 · 확정" 한 칸으로(진행 확정 · 입금 대기도 이 칸), 그 뒤 준비 기간(설치 포함),
 * 모집 · 검토 · 확정 · 준비 칸은 시작~끝 날짜.
 */
function lifeOf(c: AdvCollab) {
  if (c.status === "cancelled") return null;
  const s = scheduleOf(c);
  const p = phaseOf(s);
  const b = c.billing;
  let at = 0;
  if (c.status === "approved") {
    // 진행을 확정했으면 입금 전이어도 준비 칸(모집만 닫았으면 아직 모집 · 확정 칸), 다시 열면(111) 입금 전까진 모집 · 확정 칸.
    // 진행이 끝나고 철수일 전이면 완료 칸이 지금(철수일이 지나야 모두 끝남).
    if (b && (s.closedOn || b.paidAt))
      at =
        p === "done" && PREVIEW_TODAY > s.removalDate ? 6 : p === "done" || p === "removal" ? 5 : p === "running" ? 4 : 3;
    else at = p === "upcoming" || p === "recruiting" ? 1 : 2;
  }
  // 모집 중에 진행 확정하면 모집 마감 · 확정이 그날로 당겨진다(scheduleOf) — 검토 · 확정 칸은 그날 하루.
  // 준비 날짜는 일정 달력과 같게 다음 날부터(지금 단계 표시는 그날부터 준비).
  const reviewFrom = addDays(s.recruitEnd, 1);
  // 준비는 설치까지 들어간다 — 확정이 설치 시작보다 늦게 잡혔어도(어드민이 날짜를 당김) 설치 첫날부터는 준비로 본다.
  const prepFrom = addDays(s.confirmDue, 1) < s.installStart ? addDays(s.confirmDue, 1) : s.installStart;
  return {
    at,
    steps: [
      { label: "의뢰", date: c.requestedAt ? md(kstDate(c.requestedAt)) : "-" },
      { label: "모집", date: spanDate(s.noticeDate, s.recruitEnd) },
      {
        label: "매장 검토 · 확정",
        date: reviewFrom <= s.confirmDue ? spanDate(reviewFrom, s.confirmDue) : md(s.confirmDue),
      },
      // admix가 만드는 항목이 있으면 준비 및 제작 — 휴대폰은 칸이 좁아 줄인 이름.
      makeItems(c).length
        ? { label: "준비 및 제작", short: "준비·제작", date: spanDate(prepFrom, addDays(c.startDate, -1)) }
        : { label: "준비", date: spanDate(prepFrom, addDays(c.startDate, -1)) },
      { label: "진행", date: spanDate(c.startDate, c.endDate) },
      { label: "완료", date: md(s.removalDate) },
    ],
  };
}

/** 지금 상황 제목 색(광고주만) — 카드는 흰 바탕. 보완 요청 · 입금 지연은 빨강, 취소는 회색. */
const ADV_PANEL_TONE: Record<ReturnType<typeof stageOf>["tone"], { title: string }> = {
  purple: { title: "text-gray-900" },
  amber: { title: "text-gray-900" },
  blue: { title: "text-gray-900" },
  green: { title: "text-gray-900" },
  gray: { title: "text-gray-700" },
  red: { title: "text-error" },
};

// 의뢰 검토 중 색은 11-17 사용자가 노랑 → 청록 → 노랑으로 바꿔 보다가 "처음 색깔이 가장 나은 것 같기도" — 원래 보라 그대로.
/**
 * 지금 상황 — 새 UI는 제휴사 상세와 같은 모양(카드 틀 없이 화면 폭 그대로 + StatusTrack, 설명은 지금 단계 아래 말풍선),
 * 지금 UI는 흰 카드 + LifeSteps.
 */
function StatusPanel({ c, showSub }: { c: AdvCollab; showSub: boolean }) {
  const nextUi = useUiMode() === "next";
  const stage = stageOf(c);
  const tone = ADV_PANEL_TONE[stage.tone];
  const todo = todoOf(c);
  const s = scheduleOf(c);
  const p = phaseOf(s);
  const life = lifeOf(c);
  const total = periodDays(c.startDate, c.endDate);
  const day = diffDays(PREVIEW_TODAY, c.startDate) + 1;
  const meta =
    isLive(c) && p === "running"
      ? `${day}일차 / ${total}일`
      : isLive(c) && p === "recruiting"
        ? // 마감 날엔 "D-0" 대신 "오늘"(12-01 사용자) — 대시보드 모집 칩(dDay)과 같은 말.
          `마감 ${diffDays(s.recruitEnd, PREVIEW_TODAY) === 0 ? "오늘" : `D-${diffDays(s.recruitEnd, PREVIEW_TODAY)}`}`
        : null;
  // 기획안이 온 때(returned + 기획안)는 설명 줄을 뺀다 — 아래 띠 · 기획안 탭이 같은 말을 한다.
  const sub =
    (showSub || (c.status === "returned" && !c.plan) || c.status === "cancelled") && todo ? todo.text : null;
  // 새 UI에서 진행 흐름이 있으면 설명은 흐름의 지금 단계 아래 말풍선으로.
  const subInTrack = nextUi && !!life;
  return (
    <section
      aria-label="지금 상황"
      className={
        nextUi
          ? "flex flex-col gap-[20px] pt-[4px] pb-[12px] sm:pb-[20px]"
          : "flex flex-col gap-[14px] rounded-[24px] bg-surface p-[16px] ring-1 ring-gray-200 ring-inset sm:gap-[16px] sm:p-[22px]"
      }
    >
      <div className="flex items-center gap-[12px] sm:gap-[14px]">
        <div className="flex min-w-0 flex-1 flex-col">
          <h2
            className={cn(
              "leading-[1.35] font-bold break-keep",
              nextUi ? "text-[22px] sm:text-[24px]" : "text-[20px] sm:text-[22px]",
              tone.title,
            )}
          >
            {stage.label}
          </h2>
          {sub && !subInTrack && (
            <p className="mt-[2px] text-[14px] leading-[1.5] break-keep text-gray-700">{sub}</p>
          )}
        </div>
        {meta && (
          // 새 UI의 모집 마감 남은 날은 옅은 빨강(진행 중 "n일차"는 회색 그대로).
          <span
            className={cn(
              "flex h-[26px] shrink-0 items-center rounded-[10px] px-[10px] text-[12px] font-bold",
              nextUi && p === "recruiting" ? "bg-tone-fff1f0 text-red" : "bg-gray-100 text-gray-800",
            )}
          >
            {meta}
          </span>
        )}
      </div>
      {life &&
        (nextUi ? (
          <StatusTrack steps={life.steps} at={life.at} note={sub ?? undefined} />
        ) : (
          <LifeSteps steps={life.steps} at={life.at} className="bg-gray-50" />
        ))}
      {c.delay && c.delay.status !== "applied" && isLive(c) && (
        <p className="flex items-start gap-[8px] border-t border-gray-100 pt-[12px] text-[12px] leading-[1.55] break-keep text-gray-600">
          <CalendarClock className="mt-[2px] size-[14px] shrink-0 text-gray-500" />
          일정 조정 {c.delay.status === "blocked" ? "불가" : "확인 중"} · 시작 {mdw(c.delay.fromStart)} → {mdw(c.delay.newStart)}
        </p>
      )}
    </section>
  );
}

/** 탭 안 카드 머리 — 제목 · 오른쪽 작은 설명. */
function PanelHead({ title, hint, right }: { title: ReactNode; hint?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[6px]">
      <div className="flex min-w-0 flex-col">
        <Card.Title className="text-[16px] font-bold break-keep text-gray-900">{title}</Card.Title>
        {hint && <Card.Description className="text-[12px] break-keep text-gray-500">{hint}</Card.Description>}
      </div>
      {right}
    </div>
  );
}

/**
 * 의뢰 내용 표 — 의뢰서처럼 왼쪽 이름 칸(옅은 회색) | 오른쪽 내용, 위 굵은 선 · 줄마다 가는 선(어드민 의뢰서 KvTable과 같은 모양).
 * 지나온 모양: 제목 밑줄 + 여백(11-12) → 묶음마다 회색 판(11-17 "잘 구분되어 보일 수 있게") → 테두리 상자 + 회색 제목 띠
 * ("위 숫자 칸이랑 같은 UI라 구분이 안 돼") → 두 칸에 상자 여섯 개가 "시선이 흩어진다 · 의뢰서처럼 보였으면"(11-17 사용자)
 * → 한 줄기 표 하나로. 위로 아래로만 읽으면 된다.
 */
function SheetTable({ children }: { children: ReactNode }) {
  // 휴대폰(sm 미만)은 이름 칸이 좁아 글자가 꺾여서 이름 띠 위 · 내용 아래로 쌓는다.
  return (
    <dl className="grid border-t-2 border-gray-900 text-[14px] sm:grid-cols-[140px_minmax(0,1fr)]">
      {children}
    </dl>
  );
}

function SheetRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <>
      <dt className="flex flex-wrap items-baseline gap-x-[6px] gap-y-[2px] bg-gray-50 px-[12px] py-[8px] text-[13px] leading-[1.5] font-semibold break-keep text-gray-700 sm:flex-col sm:flex-nowrap sm:items-start sm:border-b sm:border-gray-200 sm:px-[16px] sm:py-[13px]">
        {label}
        {hint && <span className="text-[12px] font-medium text-gray-400">{hint}</span>}
      </dt>
      <dd className="flex min-w-0 flex-col gap-[8px] border-b border-gray-200 px-[4px] py-[12px] leading-[1.6] break-keep text-gray-900 sm:px-[16px] sm:py-[13px]">
        {children}
      </dd>
    </>
  );
}

/** 의뢰 내용 맨 위 숫자 칸 — 매장 수 · 모집 · 비용. */
function Fact({ label, value, sub, className }: { label: string; value: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-[2px] rounded-[16px] bg-gray-50 px-[14px] py-[12px] sm:px-[16px] sm:py-[14px]", className)}>
      <span className="text-[12px] font-medium text-gray-500">{label}</span>
      <span className="text-[17px] leading-[1.35] font-bold break-keep text-gray-900">{value}</span>
      {sub && <span className="text-[12px] leading-[1.45] break-keep text-gray-500">{sub}</span>}
    </div>
  );
}

/**
 * "의뢰 내용" 탭 — 새 UI는 숫자 세 칸 판 + 의뢰서 단계 이름의 묶음 칸(아래 nextUi 갈래).
 * 지금 UI는 숫자 칸(매장 수 · 모집 · 비용) 아래로 의뢰서 같은 표 하나(SheetTable):
 * 기본안(+ 추가 기획) → 매장 운영(옛 의뢰) → 지정 희망 매장 → 남긴 말 → 담당자. 11-17까진 넓은 화면에서 두 칸 묶음이었다.
 * 일정은 따로 "일정" 탭(11-12 사용자 "의뢰 내용 따로, 일정 따로").
 */
function Overview({ c, title }: { c: AdvCollab; title: string }) {
  const nextUi = useUiMode() === "next";
  const applied = new Set(c.entries.map((e) => e.storeId));
  // 매장 운영 값(할 일 · 공간 · 수량 · 혜택 · 멘트)은 11-11부터 의뢰서에서 받지 않는다 — 적힌 것만 보인다.
  const opt = (label: string, value: ReactNode | false | undefined): [string, ReactNode][] => (value ? [[label, value]] : []);
  const ops: [string, ReactNode][] = [
    ...opt("매장이 할 일", c.task),
    ...opt("원하는 공간", c.space),
    ...opt(
      "매장별 수량",
      c.quantityPerStore > 0 &&
        `${c.quantityPerStore.toLocaleString("ko-KR")}개 · 구매 고객의 ${Math.round(c.targetRatio * 100)}%에게 증정`,
    ),
    ...opt("매장 혜택", c.benefit),
    ...opt("직원 안내 멘트", c.staffScript && `“${c.staffScript}”`),
    ...c.extras.map((x): [string, ReactNode] => [EXTRA_LABEL[x.kind], x.body]),
  ];

  const contact = c.contact?.name ? c.contact : null;
  // 추가 기획 첨부 — 마지막 기획안 차수의 파일(의뢰서 첨부 "request" + admix가 붙인 파일), 기획안이 없으면 의뢰서 첨부.
  const planFiles = c.plan
    ? filesOf(latestContent(c.plan))
    : c.extraPlanFile
      ? [{ id: "request", name: c.extraPlanFile.name, size: c.extraPlanFile.size }]
      : [];
  // 의뢰 일시는 오른쪽 문서 번호 옆.
  const head = (
    <PanelHead
      title={title}
      right={
        (c.requestedAt || c.requestCode) && (
          <span className="flex flex-wrap items-center justify-end gap-x-[8px] text-[12px] font-medium">
            {c.requestedAt && <span className="text-gray-500">{kstStamp(c.requestedAt)} 의뢰</span>}
            {c.requestedAt && c.requestCode && <span aria-hidden className="h-[10px] w-px bg-gray-200" />}
            {c.requestCode && <span className="text-gray-400">{c.requestCode}</span>}
          </span>
        )
      }
    />
  );
  const review = c.reviewNote && (
    <div className="flex flex-col gap-[4px] rounded-[16px] bg-error-bg px-[14px] py-[12px]">
      <span className="text-[12px] font-bold text-error">admix 보완 요청</span>
      <p className="text-[14px] leading-[1.6] font-semibold break-keep whitespace-pre-wrap text-gray-900">{c.reviewNote}</p>
    </div>
  );
  // 기본안 — 준비 상태 칩은 이름 바로 옆(오른쪽 끝으로 보내면 눈이 오가서).
  const itemList =
    c.items.length === 0 ? (
      <p className="text-gray-500">고른 기본안 없음</p>
    ) : (
      <ul className="flex flex-col divide-y divide-dashed divide-gray-200">
        {c.items.map((i) => {
          const key = prepKeyOf(c.itemPrep?.[i]);
          return (
            <li key={i} className="flex flex-col gap-[2px] py-[10px] first:pt-0 last:pb-0">
              <span className="flex flex-wrap items-center gap-x-[8px] gap-y-[4px]">
                <b className="font-semibold">{ITEM_LABEL[i]}</b>
                {key && (
                  <Chip size="sm" variant="soft" color={key === "admix" ? "accent" : "default"} className="shrink-0">
                    {PREP_SHORT[key]}
                  </Chip>
                )}
              </span>
              {c.itemNotes[i] && (
                <span className="text-[13px] leading-[1.55] whitespace-pre-wrap text-gray-600">{c.itemNotes[i]}</span>
              )}
            </li>
          );
        })}
      </ul>
    );
  const makeNote = admixMakeItems(c).length > 0 && (
    <p className="text-[12px] leading-[1.5] text-gray-500">
      admix 제작은 콜라보 비용과 별도입니다 — 품목 · 수량 · 사양을 확인한 뒤 견적을 드립니다.
    </p>
  );
  // 추가 기획 첨부는 눌러서 미리보기 — 사진 썸네일 · 창에서 크게 · PDF는 바로, 그 밖은 내려받기.
  const extraPlan = (
    <>
      {c.extraPlan && <p className="whitespace-pre-wrap">{c.extraPlan}</p>}
      {planFiles.map((f) => (
        <PlanFilePreview key={f.id} requestId={c.requestId} file={f} fileId={f.id} />
      ))}
    </>
  );
  const hasExtraPlan = !!c.extraPlan || planFiles.length > 0;
  const preferredList = (
    <ul className="flex flex-wrap gap-[6px]">
      {c.preferred.map((p) => (
        <li
          key={p.id}
          className={cn(
            "flex items-center gap-[6px] rounded-[12px] px-[10px] py-[4px] text-[13px] ring-1",
            applied.has(p.id) ? "bg-primary-50 text-primary-700 ring-primary-100" : "bg-gray-50 text-gray-700 ring-gray-100",
          )}
        >
          <GradeMark grade={p.grade} showEmpty />
          <b className="font-semibold">{p.name}</b>
          {(() => {
            const a = storeAmountOf(c, p);
            return (
              <span className="text-[12px] opacity-70">
                {a.amount ? wonText(a.amount) : "금액 협의"}
                {a.days ? `(${a.days - a.closedDays.length}일 진행${a.closedDays.length ? `, 휴무 ${a.closedDays.length}일` : ""})` : ""}
              </span>
            );
          })()}
          {applied.has(p.id) && <span className="text-[11px] font-bold">신청함</span>}
        </li>
      ))}
    </ul>
  );

  /*
   * 새 UI — 의뢰서 그대로 읽히게: 의뢰서 단계 번호 · 이름(일정 → 기본 정보 → 기본안 → 매장 모집 → 지정 매장 → 남긴 말) 순서로
   * 한 줄기 목록. 넓으면 왼쪽 단계 이름 | 오른쪽 이름표 · 값, 값은 굵고 크게, 풀이는 값 옆 회색. 일정 상세는 "일정" 탭.
   */
  if (nextUi) {
    const val = (main: ReactNode, sub?: ReactNode) => (
      <span className="flex flex-wrap items-baseline gap-x-[8px] gap-y-[2px]">
        <b className="font-semibold text-gray-900">{main}</b>
        {sub && <span className="text-[13px] font-normal text-gray-500">{sub}</span>}
      </span>
    );
    const none = (t = "없음") => <span className="font-normal text-gray-400">{t}</span>;
    type Row = [string, ReactNode];
    const sections: [string, Row[], ReactNode?][] = [
      [
        "일정",
        [["진행 기간", c.startDate && c.endDate ? val(`${mdwRange(c.startDate, c.endDate)}`, `${periodDays(c.startDate, c.endDate)}일`) : none("정해지지 않음")]],
      ],
      [
        "기본 정보",
        [
          ["캠페인명", c.title ? val(c.title) : none()],
          ...(c.summary ? [["한 줄 소개", <span key="s" className="font-medium text-gray-900">{c.summary}</span>] as Row] : []),
          [
            "콜라보 담당자",
            contact
              ? val(contact.name, [contact.role, contact.phone && formatPhone(contact.phone)].filter(Boolean).join(" / "))
              : none(),
          ],
        ],
      ],
      [
        "콜라보 기본안",
        [
          ...(c.items.length
            ? c.items.map((i): Row => {
                const key = prepKeyOf(c.itemPrep?.[i]);
                return [
                  ITEM_LABEL[i],
                  <span key={i} className="flex flex-col gap-[2px]">
                    <span className="flex flex-wrap items-center gap-[8px]">
                      {key ? (
                        <Chip size="sm" variant="soft" color={key === "admix" ? "accent" : "default"} className="shrink-0">
                          {PREP_SHORT[key]}
                        </Chip>
                      ) : (
                        none("준비 상태 비워 둠")
                      )}
                    </span>
                    {c.itemNotes[i] && (
                      <span className="text-[14px] leading-[1.55] font-normal whitespace-pre-wrap text-gray-700">{c.itemNotes[i]}</span>
                    )}
                  </span>,
                ];
              })
            : [["기본안", none("고른 기본안 없음")] as Row]),
          ...(hasExtraPlan ? [["추가 기획", <span key="x" className="flex flex-col gap-[6px] font-normal">{extraPlan}</span>] as Row] : []),
        ],
        makeNote,
      ],
      ...(ops.length ? [["매장 운영", ops.map(([k, v]): Row => [k, <span key={k} className="font-medium whitespace-pre-wrap">{v}</span>])] as [string, Row[]]] : []),
      [
        "매장 모집",
        [
          ["모집 코스", val(COURSE[c.course].label, COURSE[c.course].detail)],
          ["집행 매장 수", val(`최소 ${c.minStores}곳 · 최대 ${c.targetStores}곳`)],
        ],
      ],
      [
        "지정 매장",
        [["지정 희망 매장", c.preferred.length ? preferredList : none("없음")]],
      ],
      ...(c.memo ? [["남긴 말", [["admix에 남긴 말", <span key="m" className="font-medium whitespace-pre-wrap">{c.memo}</span>]]] as [string, Row[]]] : []),
    ];
    return (
      <PanelCard className="gap-[18px] p-[18px] sm:p-[24px]">
        {head}
        {review}
        <NumberedSections
          sections={sections.map(([name, rows, foot]) => ({
            name,
            rows: rows.map(([k, v]) => ({ key: k, label: k, value: v })),
            foot,
          }))}
        />
      </PanelCard>
    );
  }

  return (
    <PanelCard className="gap-[24px] p-[18px] sm:p-[24px]">
      {head}
      {review}
      <div className="flex flex-col gap-[8px]">
          <div className="grid grid-cols-2 gap-[8px]">
            <Fact label="매장 수" value={`목표 ${c.targetStores}곳`} sub={`최소 ${c.minStores}곳부터 진행`} />
            {/* "확정 1"처럼 숫자만 다음 줄로 떨어지지 않게 숫자 앞은 줄바꿈 없는 칸으로. */}
            <Fact label="매장 모집" value={COURSE[c.course].label} sub={COURSE[c.course].detail.replace(/ (\d)/g, " $1")} />
          </div>
      </div>
      <SheetTable>
        <SheetRow label="콜라보 기본안" hint={c.items.length ? `${c.items.length}가지` : undefined}>
          {itemList}
          {makeNote}
        </SheetRow>
        {hasExtraPlan && (
          <SheetRow label="추가 기획" hint="협의 후 결정">
            {extraPlan}
          </SheetRow>
        )}
        {/* 매장 운영 값(할 일 · 공간 · 수량 · 혜택 · 멘트)은 11-11부터 의뢰서에서 받지 않는다 — 옛 의뢰에 적힌 것만. */}
        {ops.map(([k, v]) => (
          <SheetRow key={k} label={k}>
            <p className="whitespace-pre-wrap">{v}</p>
          </SheetRow>
        ))}
        {/* 오른쪽 "n곳 · admix가 먼저 연락해 신청을 권해요"는 11-17 사용자가 문구 → 개수까지 차례로 뺐다. */}
        {c.preferred.length > 0 && (
          <SheetRow label="지정 희망 매장">
            {preferredList}
          </SheetRow>
        )}
        {c.memo && (
          <SheetRow label="admix에 남긴 말">
            <p className="whitespace-pre-wrap">{c.memo}</p>
          </SheetRow>
        )}
        {contact && (
          <SheetRow label="콜라보 담당자">
            <p className="flex flex-wrap items-baseline gap-x-[10px] gap-y-[2px]">
              <b className="font-semibold">{contact.name}</b>
              {contact.role && <span className="text-gray-500">{contact.role}</span>}
              {contact.phone && <span className="text-gray-700">{formatPhone(contact.phone)}</span>}
            </p>
          </SheetRow>
        )}
      </SheetTable>
    </PanelCard>
  );
}

/** 새 UI 일정 탭 칸 — 판 바탕 · 여백 없이(페이지 바탕과 같아 여백만 남아서). */
const FLAT_CARD = "gap-[14px] rounded-none border-0 bg-transparent p-0 backdrop-blur-none";

/** 상세 일정 한 줄 — [날짜, 할 일, 날짜 대신 보일 글자]. */
type PlanRow = [string, string, string?];

/** 새 UI 상세 일정 한 줄 — 누가(me = 광고주), 언제(until 이면 "…까지" 기한), 무엇을. */
type NextPlanRowData = {
  date: string;
  text: string;
  who?: "me" | "admix" | "store";
  until?: boolean;
  /** 기간이면 끝날 — "시작 ~ 끝"으로 보인다. */
  end?: string;
  /** 날짜 대신 보일 글자(아직 날짜가 없을 때). */
  dateText?: string;
};

/** 새 UI 상세 일정 묶음 — 광고주가 할 일은 "~하기"로, admix · 매장 일은 누가 하는지 이름표로 나눈다. */
function nextScheduleGroups(c: AdvCollab, s: Schedule, req: string | undefined, reviewTo: string) {
  const groups: { title: string; rows: NextPlanRowData[] }[] = [];
  if (req)
    groups.push({
      title: "의뢰",
      rows: [
        { date: req, text: "의뢰서 보내기", who: "me" },
        c.approvedAt
          ? { date: kstDate(c.approvedAt), text: "의뢰 승인", who: "admix" }
          : req < reviewTo
            ? { date: reviewTo, text: "의뢰 검토", who: "admix", until: true }
            : { date: req, text: "의뢰 검토", who: "admix" },
      ],
    });
  const proceedOnly = s.closedOn === s.confirmDue;
  groups.push(
    {
      title: "매장 모집",
      rows: [
        { date: s.noticeDate, text: "매장 모집 시작", who: "admix" },
        ...(s.midShareDate < s.recruitEnd ? [{ date: s.midShareDate, text: "모집 현황 공유", who: "admix" } as const] : []),
        { date: s.recruitEnd, text: "매장 신청 마감", who: "store", until: true },
      ],
    },
    {
      title: "매장 확정과 입금",
      rows: [
        ...(s.reviewEnd < s.confirmDue
          ? [{ date: s.reviewEnd, text: "신청 매장 골라 확정 요청 보내기", who: "me", until: true } as const]
          : []),
        ...(proceedOnly ? [] : [{ date: s.confirmDue, text: "확정 요청에 답하기", who: "store", until: true } as const]),
        { date: s.confirmDue, text: "진행 확정하기", who: "me", until: true },
        c.billing && !c.billing.pendingNotice
          ? { date: kstDate(c.billing.dueAt), text: "계약서 보내고 집행비용 입금하기", who: "me", until: true }
          : { date: s.confirmDue, text: "계약서 보내고 집행비용 입금하기", who: "me", dateText: "계약서와 함께 안내" },
      ],
    },
    {
      title: "설치와 진행",
      rows: [
        { date: s.installStart, text: `매장 설치(${s.installDays}일)`, who: "admix" },
        { date: c.startDate, end: c.endDate, text: "콜라보 진행", who: "store" },
        ...s.checks.map(
          (k, i): NextPlanRowData => ({
            date: k.date,
            text: `${s.checks.length > 1 ? `중간 보고 ${i + 1}` : "중간 보고"}(진행 ${k.day}일차)`,
            who: "admix",
          }),
        ),
        { date: s.removalDate, text: "철수와 결과 보고서", who: "admix" },
      ],
    },
  );
  return groups;
}

/** 누가 하는 일인지 이름표 — 브랜드(광고주)는 보라 판, admix는 회색 판에 보라 글자, 매장은 회색. 폭을 맞춰 할 일 글자가 한 줄로 선다. */
const WHO_LABEL = { me: "브랜드", admix: "admix", store: "매장" } as const;

function NextPlanRow({ r }: { r: NextPlanRowData }) {
  const past = (r.end ?? r.date) < PREVIEW_TODAY && !r.dateText;
  const today = r.date === PREVIEW_TODAY && !r.end && !r.dateText;
  const mine = r.who === "me" && !past;
  const left = diffDays(r.date, PREVIEW_TODAY);
  return (
    <li className={cn("flex items-center justify-between gap-[12px] py-[5px] text-[13px] leading-[1.45]", past && "opacity-50")}>
      <span className="flex min-w-0 items-center gap-[8px]">
        <span
          className={cn(
            "flex h-[20px] w-[52px] shrink-0 items-center justify-center rounded-[6px] text-[11px] font-semibold",
            r.who === "me"
              ? "bg-primary-100 text-primary-700 dark:bg-primary-500/20 dark:text-primary-200"
              : r.who === "admix"
                ? "bg-gray-100 text-primary-600 dark:text-primary-300"
                : r.who
                  ? "bg-gray-100 text-gray-500"
                  : "",
          )}
        >
          {r.who ? WHO_LABEL[r.who] : null}
        </span>
        <span className={cn("min-w-0 break-keep", mine ? "font-semibold text-gray-900" : "text-gray-700")}>{r.text}</span>
      </span>
      <span className="flex shrink-0 items-baseline gap-[6px] whitespace-nowrap">
        {mine && !r.dateText && left > 0 && <span className="text-[12px] font-bold text-primary-600">D-{left}</span>}
        <span className={cn(today ? "font-bold text-primary-600" : past ? "text-gray-500" : "font-semibold text-gray-900")}>
          {r.dateText ?? (today ? "오늘" : r.end ? `${mdwRange(r.date, r.end)}` : `${mdw(r.date)}${r.until ? "까지" : ""}`)}
        </span>
      </span>
    </li>
  );
}

/**
 * 일정 탭 오른쪽 "상세 일정" — 날짜별 할 일을 묶음(의뢰 | 매장 모집 | 매장 확정 · 입금 | 설치 · 진행)으로, 묶음 사이는 점선.
 * 새 UI는 제휴사 진행 순서와 같은 타임라인(TimelineItem — 점 · 점선, 지금 묶음은 보라 테두리 판). 가로 묶음 넷은 해 봤다가 되돌렸다.
 * 처음엔 영수증 모양(톱니 가장자리 · 가운데 머리 · 합계 줄)이었는데 11-12 사용자 "진짜 영수증 말고, 점선으로 분리한 건 좋아"
 * → 달력과 같은 보통 카드로 두고 점선 묶음만 남겼다. 지난 날은 흐리게, 오늘은 보라 "오늘".
 */
function ScheduleDetail({ c, s, wide }: { c: AdvCollab; s: Schedule; wide?: boolean }) {
  const nextUi = useUiMode() === "next";
  const req = c.requestedAt ? kstDate(c.requestedAt) : undefined;
  const reviewTo = addDays(s.noticeDate, -1);
  const groups: { title: string; rows: PlanRow[] }[] = [];
  if (req)
    groups.push({
      title: "의뢰",
      rows: [
        [req, "의뢰"],
        c.approvedAt
          ? [kstDate(c.approvedAt), "admix 승인"]
          : req < reviewTo
            ? [reviewTo, "admix 검토", `~${mdw(reviewTo)}`]
            : [req, "admix 검토"],
      ],
    });
  groups.push(
    {
      title: "매장 모집",
      rows: [
        [s.noticeDate, "매장 모집 공지"],
        // 모집 중에 진행 확정해 모집이 일찍 끝나면 그 뒤에 올 줄(모집 현황 공유 · 검토 마감)은 뺀다.
        ...(s.midShareDate < s.recruitEnd ? [[s.midShareDate, "모집 현황 공유"] as PlanRow] : []),
        [s.recruitEnd, "모집 마감"],
      ],
    },
    {
      title: "매장 확정 · 입금",
      rows: [
        ...(s.reviewEnd < s.confirmDue ? [[s.reviewEnd, "신청 매장 검토 마감"] as PlanRow] : []),
        [s.confirmDue, s.closedOn === s.confirmDue ? "진행 확정 · 집행비용" : "매장 확정 → 진행 확정 · 집행비용"],
        // 입금 기한은 기획안 확정 직전에 admix와 정한다(2026-11-18 사용자: "입금 기한은 아직 안 정해") — 정해지기 전엔 날짜 대신 글.
        // 입금 기한은 admix가 계약서와 함께 정해 보낸다 — 보내기 전엔 날짜 대신 글.
        c.billing && !c.billing.pendingNotice
          ? [kstDate(c.billing.dueAt), "입금 기한"]
          : [s.confirmDue, "입금 기한", "계약서와 함께 안내"],
      ],
    },
    {
      title: "설치 · 진행",
      rows: [
        [s.installStart, `설치 ${s.installDays}일(${STORES_PER_INSTALL_DAY}곳당 1일)`],
        [c.startDate, "콜라보 시작"],
        // 중간 보고는 한 번(11-18 사용자: "50%에만") — 어드민이 기획안에서 고른 날이 있으면 그날.
        ...s.checks.map((k, i): PlanRow => [
          k.date,
          `${s.checks.length > 1 ? `중간 보고 ${i + 1}` : "중간 보고"}(진행 ${k.day}일차)`,
        ]),
        [s.removalDate, "철수 · 결과 보고서"],
      ],
    },
  );
  const row = ([d, t, text]: PlanRow) => {
    const today = d === PREVIEW_TODAY && !text;
    const past = d < PREVIEW_TODAY;
    return (
      <li
        key={t}
        className={cn(
          "flex items-baseline justify-between gap-[12px] py-[4px] text-[13px] leading-[1.45]",
          past ? "text-gray-400" : "text-gray-700",
          today && "font-bold text-primary-600",
        )}
      >
        <span className="min-w-0 break-keep">{t}</span>
        <span className={cn("shrink-0 whitespace-nowrap", !past && !today && "font-semibold text-gray-900")}>
          {today ? "오늘" : (text ?? mdw(d))}
        </span>
      </li>
    );
  };
  const head = (
    <PanelHead
      title="상세 일정"
      hint={`콜라보 ${periodDays(c.startDate, c.endDate)}일 · ${mdwRange(c.startDate, c.endDate)}`}
    />
  );
  if (nextUi) {
    // 새 UI — 제휴사 진행 순서와 같은 타임라인(점 · 점선). 지금 묶음은 마지막 날이 오늘 이후인 첫 묶음, 그 묶음 줄은 보라 테두리 판.
    // 줄마다 누가 하는 일인지(브랜드 · admix · 매장) 이름표, 브랜드 할 일은 남은 날(D-n)까지.
    const steps = nextScheduleGroups(c, s, req, reviewTo);
    const cur = steps.findIndex((g) => g.rows.some((r) => r.date >= PREVIEW_TODAY));
    return (
      <PanelCard className={cn(FLAT_CARD, "gap-[16px]")}>
        <PanelHead title="상세 일정" />
        <ol aria-label="상세 일정" className="flex flex-col">
          {steps.map((g, gi) => {
            const now = gi === cur;
            const begun = g.rows.some((r) => r.date <= PREVIEW_TODAY);
            return (
              <TimelineItem
                key={g.title}
                now={now}
                past={cur === -1 || gi < cur}
                last={gi === steps.length - 1}
                nextNow={gi + 1 === cur}
              >
                <span className="flex items-center gap-[6px]">
                  <span
                    className={cn(
                      "text-[15px] leading-[24px] font-bold",
                      cur === -1 || gi < cur ? "text-gray-400" : "text-gray-900",
                    )}
                  >
                    {g.title}
                  </span>
                  {now && (
                    // 높이 18 → 곡률 6.
                    <span className="flex h-[18px] items-center rounded-[6px] bg-primary-500 px-[5px] text-[10px] font-bold text-white">
                      {begun ? "지금" : "다음"}
                    </span>
                  )}
                </span>
                <ol
                  className={cn(
                    "-mt-[4px] flex flex-col",
                    now &&
                      "mt-0 rounded-[14px] bg-primary-50 px-[12px] py-[6px] ring-1 ring-primary-300 ring-inset dark:bg-primary-500/10 dark:ring-primary-500/50",
                  )}
                >
                  {g.rows.map((r) => (
                    <NextPlanRow key={r.text} r={r} />
                  ))}
                </ol>
              </TimelineItem>
            );
          })}
        </ol>
      </PanelCard>
    );
  }
  return (
    <PanelCard className="gap-[6px] p-[18px] sm:p-[24px]">
      {head}
      {/* wide — 달력 아래 전체 폭(석 달 이상)일 땐 넓은 화면에서 묶음 넷을 가로로, 묶음 사이 점선도 세로로. */}
      <div className={cn("flex flex-col", wide && "lg:grid lg:grid-cols-4")}>
        {groups.map((g, gi) => (
          <div
            key={g.title}
            className={cn(
              "py-[12px]",
              gi > 0 && "border-t border-dashed border-gray-300",
              wide && "lg:pr-[20px] lg:last:pr-0",
              wide && gi > 0 && "lg:border-t-0 lg:border-l lg:pl-[20px]",
            )}
          >
            <p className="mb-[4px] text-[12px] font-semibold text-gray-500">{g.title}</p>
            <ol className="flex flex-col">{g.rows.map(row)}</ol>
          </div>
        ))}
      </div>
    </PanelCard>
  );
}

/**
 * "일정" 탭 — 왼쪽 달력(크게) | 오른쪽 상세 일정(점선 묶음, 11-12 사용자). 좁은 화면에선 달력 → 상세 일정.
 * 달력 카드는 반투명 대신 흰 바탕(11-12 사용자 "캘린더가 더 잘 보이게 흰색으로"), 두 카드는 같은 높이(늘어난 만큼 주 칸이 커진다).
 */
function ScheduleTab({ c }: { c: AdvCollab }) {
  const s = scheduleOf(c);
  // "의뢰" · admix 검토 칸은 처음 의뢰서를 낸 날부터(11-26 사용자 — 기획안을 고쳐 보내도 검토를 새로 세지 않는다).
  const reviewFrom = reviewFromOf(c);
  const requestDate = reviewFrom ? kstDate(reviewFrom) : undefined;
  // 달력은 일정이 걸친 달을 다 펼친다(11-17 사용자 "2달이면 2개, 3개이면 3개의 달로"). 두 달까진 오른쪽 상세 일정 옆에 나란히,
  // 석 달 이상이면 달력을 전체 폭(넓으면 석 달 나란히)으로 두고 상세 일정은 그 아래 가로로.
  const wide = scheduleMonthCount(s, requestDate) >= 3;
  // admix가 승인하기 전(검토 중 · 보완 요청 · 승인 전 취소)은 "예상 일정", 승인되면 "콜라보 일정"(11-12 사용자).
  // 제목 아래 설명 한 줄("admix가 승인하면 이 일정으로 진행해요" 등)은 뺐다(11-12 사용자 "이거 없애줘").
  const confirmed = isLive(c) || !!c.approvedAt;
  const nextUi = useUiMode() === "next";
  if (nextUi)
    // 새 UI — 카드 여백 없이: 달력은 한 줄(넘겨 보기) → 상세 일정(타임라인)은 그 아래.
    return (
      <div className="flex flex-col gap-[32px]">
        <PanelCard className={FLAT_CARD}>
          <PanelHead
            title={confirmed ? "콜라보 일정" : "예상 일정"}
            // 콜라보 날짜는 달력 머리 오른쪽에 이름을 붙여서(상세 일정 제목 아래에 두면 무슨 날짜인지 모른다).
            right={
              <span className="flex flex-wrap items-baseline gap-x-[8px] text-[13px] text-gray-500">
                콜라보 날짜
                <b className="font-semibold text-gray-900">
                  {mdwRange(c.startDate, c.endDate)}
                </b>
                <span>{periodDays(c.startDate, c.endDate)}일</span>
              </span>
            }
          />
          <ScheduleCalendar
            size="lg"
            months="fit"
            s={s}
            requestDate={requestDate}
            prepLabel={makeItems(c).length ? "제작과 준비" : "준비"}
          />
          {c.delay?.status === "applied" && (
            <p className="text-[12px] text-gray-500">
              시작일을 {mdw(c.delay.fromStart)}에서 {mdw(c.delay.newStart)}로 조정 완료
            </p>
          )}
        </PanelCard>
        <ScheduleDetail c={c} s={s} wide />
      </div>
    );
  return (
    <div className={cn("grid gap-[16px]", !wide && "lg:grid-cols-[minmax(0,1fr)_340px]")}>
      <PanelCard className="gap-[14px] bg-surface p-[18px] backdrop-blur-none sm:p-[24px]">
        <PanelHead title={confirmed ? "콜라보 일정" : "예상 일정"} />
        <ScheduleCalendar
          size="lg"
          months="all"
          className={wide ? undefined : "flex-1"}
          s={s}
          requestDate={requestDate}
          prepLabel={makeItems(c).length ? "제작 · 준비" : "준비"}
        />
        {c.delay?.status === "applied" && (
          <p className="text-[12px] text-gray-500">
            일정 조정 완료 · 시작 {mdw(c.delay.fromStart)} → {mdw(c.delay.newStart)}
          </p>
        )}
      </PanelCard>
      <ScheduleDetail c={c} s={s} wide={wide} />
    </div>
  );
}

/**
 * 진행 여부에 답하기 전 잠근 확정 버튼(12-01 사용자 "응답하기 전까진 확정 버튼을 비활성화"). 안내는 PC(sm 이상)에선 Tooltip —
 * 올리면 바로 뜨고 눌러도 닫히지 않는다 —, 휴대폰에선 눌렀을 때 Popover(12-01 사용자 "PC에서는 Tooltip, 모바일에서는 Popover").
 * HeroUI 비활성(isDisabled · aria-disabled)은 누름 · 올림까지 막아 안내를 못 띄워서 흐린 모양만 입힌다.
 */
// 진행 여부는 아래 고정 줄에서 묻는다(12-01 — 위 카드에서 옮김).
const LOCKED_HINT = "아래에서 진행할지 먼저 답해 주시기 바랍니다.";
function LockedButton({
  size,
  variant,
  className,
  children,
}: {
  size?: "sm" | "md" | "lg";
  variant?: "primary" | "secondary" | "tertiary" | "ghost";
  className?: string;
  children: ReactNode;
}) {
  const isDesktop = useIsDesktop();
  const button = (
    <Button size={size} variant={variant} className={cn(className, "cursor-not-allowed opacity-[var(--disabled-opacity)]")}>
      {children}
    </Button>
  );
  if (isDesktop)
    return (
      <Tooltip delay={0} closeDelay={0} shouldCloseOnPress={false}>
        {button}
        {/* 화살표(12-01 사용자 "Tooltip이나 Popover에 화살표도 넣어줘") — showArrow 는 간격만 띄우고 모양은 Tooltip.Arrow 가 그린다. */}
        <Tooltip.Content placement="top" showArrow>
          <Tooltip.Arrow />
          {LOCKED_HINT}
        </Tooltip.Content>
      </Tooltip>
    );
  return (
    <Popover>
      {button}
      <Popover.Content placement="top" offset={10} className="max-w-[260px] rounded-[14px]">
        <Popover.Arrow />
        <Popover.Dialog aria-label="진행 여부 안내" className="px-[12px] py-[9px] text-[13px] leading-[1.5] break-keep text-gray-800 outline-none">
          {LOCKED_HINT}
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/** 신청 · 확정 매장 표 칸 — 매장 | 상태 | 등급 | 진행일 | 금액 | 가능 범위 | 규모 | 버튼. 좁으면(lg 아래) 매장 칸 안에 차례로 쌓는다. */
const STORE_GRID = "lg:grid lg:grid-cols-[minmax(0,0.9fr)_72px_36px_76px_80px_minmax(0,1.3fr)_52px_84px]";
/** 새 UI 확정 매장 표 — 누를 버튼이 없어 버튼 칸을 뺀다. */
const STORE_GRID_NO_ACTION = "lg:grid lg:grid-cols-[minmax(0,0.9fr)_72px_36px_76px_80px_minmax(0,1.3fr)_52px]";

/**
 * 진행일 칸 — 휴무일을 뺀 진행 일수 / 기간 일수, 아래에 날마다 한 칸(휴무일은 옅게).
 * 기간을 모르면 "-".
 */
function RunDaysCell({ c, amt, dim = false }: { c: AdvCollab; amt: ReturnType<typeof storeAmountOf>; dim?: boolean }) {
  if (!amt.days) return <span className="text-[13px] text-gray-300 max-lg:hidden">-</span>;
  const open = amt.days - amt.closedDays.length;
  return (
    <span className={cn("flex flex-col gap-[5px] max-lg:hidden", dim && "opacity-50")}>
      <span className="text-[13px] text-gray-500">
        <b className="font-semibold text-gray-900">{open}일</b> / {amt.days}일
      </span>
      <DayStrip start={c.startDate} end={c.endDate} closed={amt.closedDays} className="w-full max-w-[64px]" />
    </span>
  );
}

/** 새 UI 버튼 칸 — 표 오른쪽 끝 세로 띠(옅은 회색)로 정보 칸과 나눈다. 줄 위아래 여백까지 덮어 띠가 끊기지 않게. */
const ACTION_STRIP =
  "lg:-my-[11px] lg:-mr-[4px] lg:flex lg:items-center lg:justify-center lg:self-stretch lg:bg-gray-50 lg:[li:last-child>&]:rounded-b-[10px] dark:lg:bg-gray-100/50";
// 머리 칸 — 위로 8px 올려 "확정" 글자에 여백을 주고, 아래 여백 · 머리 밑줄 · 표와의 간격(12px)까지 내려 첫 줄 띠와 잇는다.
const ACTION_STRIP_HEAD =
  "lg:-mt-[8px] lg:-mr-[4px] lg:-mb-[21px] lg:self-stretch lg:rounded-t-[10px] lg:bg-gray-50 lg:pt-[8px] lg:text-center dark:lg:bg-gray-100/50";

/** 새 UI 표 상태 · 등급 · 규모 칸은 가운데 정렬(머리 글자도). */
const T_CENTER = "lg:flex lg:justify-center";

/** 신청 · 확정 매장 이름 — 누르면 매장 정보 팝업. 새 UI는 늘 옅은 밑줄(올리면 진하게), 지금 UI는 올렸을 때만 밑줄. */
const NAME_LINK_NEXT = "underline decoration-gray-400 group-data-[hovered=true]:decoration-gray-900";
const NAME_LINK = "group-data-[hovered=true]:underline";

/** 규모 — 좌석 수. */
const seatsText = (n?: number | null) => (n ? `${n.toLocaleString("ko-KR")}석` : null);

function Stores({ c, locked, onExclude }: { c: AdvCollab; locked: boolean; onExclude: (storeId: string) => void }) {
  const nextUi = useUiMode() === "next";
  const nameLink = (linked: boolean) => (linked ? (nextUi ? NAME_LINK_NEXT : NAME_LINK) : undefined);
  const s = scheduleOf(c);
  const p = phaseOf(s);
  const rows = applicantRows(c);
  // 확정 요청을 거절한 매장(105) — 신청 매장 표 아래에 "매장 거절" + 사유(11-30 사용자 "광고주 화면에도 거절 사유 보여줘").
  // 어드민 미참여는 그대로 표에서 빠진다(광고주가 확정 요청을 취소한 매장은 신청으로 돌아가 표에 남는다).
  const declined = c.entries
    .filter((e) => e.status === "excluded" && e.declinedByStore)
    .sort((a, b) => (a.closedAt ?? "").localeCompare(b.closedAt ?? ""));
  // 11-26 사용자: 선착순 대신 신청 순으로 보여 주고 광고주가 직접 고른다 — 모집 중에도, 목표보다 많이도. 안 고른 매장은 후보.
  const picking = canPick(c);
  // 11-30 사용자 "확정 요청 보내기로 바꿔줘" — 고르기 대신 광고주가 그 매장에 바로 확정 요청을 보낸다(서버 104, 제휴사 화면으로 이어진다).
  // 예전에 고르기만 해 둔 매장(신청 + 고름)은 빼기로 되돌릴 수 있다. 누르는 동안 그 줄 버튼은 잠근다.
  const applicantAction = useApplicantAction();
  const [busy, setBusy] = useState<string | null>(null);
  const pick = async (storeId: string, name: string, on: boolean) => {
    setBusy(storeId);
    try {
      await applicantAction(c, storeId, on ? "pick" : "unpick");
      say(on ? `${name}에 확정 요청을 보냈습니다.` : `${eulReul(name)} 뺐습니다. 후보로 남습니다.`);
    } catch (err) {
      say(extractApiError(err) || "바꾸지 못했습니다. 잠시 뒤 다시 시도해 주시기 바랍니다.");
    } finally {
      setBusy(null);
    }
  };
  const preferred = new Set(c.preferred.map((x) => x.id));
  // 신청 매장을 누르면 매장 상세 팝업(11-30 사용자) — 기획안 지정 희망 매장과 같은 팝업. 실제 매장(서버 의뢰)만, 예시 콜라보는 그대로.
  const [storeView, setStoreView] = useState<PlanStore | null>(null);
  // 확정 요청 보내기는 한 번 더 묻는다(11-30 사용자 "한번 더 고를 거냐고 물어봐 줘") — 빼기는 바로. 닫히는 동안 제목이 남게 매장은 따로 둔다.
  const [pickTarget, setPickTarget] = useState<{ id: string; name: string } | null>(null);
  const [pickOpen, setPickOpen] = useState(false);
  // 신청과 확정을 칸 둘로 나눈다(12-01 사용자 "신청과 확정도 분리해서 보여줘. 그리고 신청, 확정 각각 금액 총합도 보여줘").
  // 신청 칸 = 아직 확정하지 않은 매장(후보 · 고름 · 확정 요청 중) + 거절한 매장, 확정 칸 = 확정한 매장.
  const pending = rows.filter((r) => r.e.status !== "confirmed");
  const confirmedRows = rows.filter((r) => r.e.status === "confirmed");
  const cancelled = c.status === "cancelled";
  const showConfirmed = p !== "upcoming" && !(cancelled && !confirmedRows.length);
  // 새 UI 신청 매장 표는 고를 수 있을 때만 버튼 칸(확정)을 둔다 — 고를 게 없으면 빈 칸이 된다.
  const appliedNoAction = nextUi && !picking;
  // 새 UI 신청 · 확정 매장 탭 — 확정 매장이 생기면 확정 탭이 기본. 직접 고른 탭은 그대로 둔다.
  const [storeTabPick, setStoreTab] = useState<"applied" | "confirmed" | null>(null);
  const storeTab = storeTabPick ?? (confirmedRows.length > 0 ? "confirmed" : "applied");
  // 줄 하나 — 신청 매장 · 확정 매장 칸이 같이 쓴다.
  // 확정 매장 표(새 UI)는 버튼 칸 없이.
  const noActionGrid = nextUi;
  const rowItem = ({ e, slot, picked, store }: (typeof rows)[number], i: number, noAction = false) => {
    const chip = (
      <StatusChip tone={e.status === "confirmed" ? "green" : e.status === "requested" ? "amber" : picked ? "purple" : "gray"}>
        {slot}
      </StatusChip>
    );
    const name = store?.name ?? "매장";
    // 금액 — 하루 금액 × 영업일(기간 중 휴무일 뺌).
    const amt = storeAmountOf(c, store);
    // 쉬는 요일은 매장 칸, 진행 일수는 진행일 칸.
    const closedNote = closedLine(store?.closed);
    // 새 UI 확정 요청 버튼은 회색 띠 위 흰 버튼 + 보라 글자(줄마다 있어 꽉 찬 보라는 무겁다).
    const askClass = nextUi
      ? "h-[30px] rounded-[12px] bg-surface px-[12px] text-[12px] font-semibold text-primary-700 shadow-[0_1px_2px_rgba(17,17,26,0.06)] ring-1 ring-gray-200 ring-inset data-[hovered=true]:bg-primary-50 dark:text-primary-200"
      : "h-[30px] rounded-[12px] px-[10px] text-[12px] font-semibold";
    const action =
      picking && e.status === "applied" && locked && !picked ? (
        <LockedButton size="sm" variant={nextUi ? "ghost" : "secondary"} className={askClass}>
          확정 요청
        </LockedButton>
      ) : picking && e.status === "applied" ? (
        <Button
          size="sm"
          variant={picked ? "tertiary" : nextUi ? "ghost" : "secondary"}
          isDisabled={busy === e.storeId}
          onPress={() => {
            if (picked) return void pick(e.storeId, name, false);
            setPickTarget({ id: e.storeId, name });
            setPickOpen(true);
          }}
          className={picked ? "h-[30px] rounded-[12px] px-[10px] text-[12px] font-semibold" : askClass}
        >
          {picked ? "빼기" : "확정 요청"}
        </Button>
      ) : picking && e.status === "requested" ? (
        <Button size="sm" variant="tertiary" onPress={() => onExclude(e.storeId)} className="h-[30px] rounded-[12px] px-[10px] text-[12px] font-semibold">
          취소
        </Button>
      ) : null;
    return (
      <li key={e.storeId} className={cn("flex items-center gap-[12px] px-[4px] py-[11px]", noAction ? STORE_GRID_NO_ACTION : STORE_GRID, i > 0 && "border-t border-gray-100")}>
        <StoreCell
          onPress={
            c.requestId && store
              ? () => setStoreView({ id: e.storeId, name: store.name, area: store.area, grade: store.grade, fee: store.fee })
              : undefined
          }
          label={`${name} 매장 정보 보기`}
        >
          <StoreThumb store={store} className="max-sm:size-[36px]" />
          <div className="flex min-w-0 flex-col gap-[2px]">
            <span className="flex items-center gap-[6px]">
              <b className={cn("truncate text-[14px] font-semibold text-gray-900 underline-offset-[3px]", nameLink(!!(c.requestId && store)))}>
                {store?.name ?? e.storeId}
              </b>
              {preferred.has(e.storeId) && <span className="shrink-0 text-[11px] font-bold text-primary-600">지정</span>}
            </span>
            {/* 이름 아래는 주소만 — 설치일은 일정 탭, 확정서 번호는 문서 탭에. 주소가 없는 예시 매장은 지역. */}
            <span className="truncate text-[12px] text-gray-500">{store?.address || store?.area}</span>
            {closedNote && <span className="truncate text-[12px] text-gray-500">{closedNote}</span>}
            {/* 좁은 화면 — 상태 · 등급 · 금액, 아래 줄에 가능 범위 · 규모. */}
            <span className="mt-[2px] flex flex-wrap items-center gap-[6px] text-[12px] text-gray-600 lg:hidden">
              {chip}
              <GradeMark grade={store?.grade ?? null} showEmpty />
              <b className="text-gray-900">{amt.amount ? wonText(amt.amount) : "금액 협의"}</b>
              {amt.days > 0 && <span className="text-gray-500">{amt.days - amt.closedDays.length}일 진행</span>}
              {seatsText(store?.seats) && <span className="text-gray-500">· {seatsText(store?.seats)}</span>}
            </span>
            <CollabScopeLines scope={store?.scope} empty={null} className="lg:hidden" />
          </div>
        </StoreCell>
        <span className={cn("max-lg:hidden", nextUi && T_CENTER)}>{chip}</span>
        <span className={cn("max-lg:hidden", nextUi && T_CENTER)}>
          <GradeMark grade={store?.grade ?? null} showEmpty />
        </span>
        <RunDaysCell c={c} amt={amt} />
        <span className="flex flex-col items-end text-right max-lg:hidden">
          <b className="text-[13px] text-gray-900">{amt.amount ? wonText(amt.amount) : "금액 협의"}</b>
          {amt.amount && amt.closedDays.length > 0 && (
            <span className="text-[11px] text-gray-500">휴무 {amt.closedDays.length}일 제외</span>
          )}
        </span>
        <CollabScopeLines scope={store?.scope} className="pl-[12px] text-[13px] max-lg:hidden" />
        <span className={cn("text-[13px] text-gray-700 max-lg:hidden", nextUi && "text-center")}>
          {seatsText(store?.seats) ?? <span className="text-gray-300">-</span>}
        </span>
        {!noAction && <span className={cn("shrink-0 text-right", nextUi && ACTION_STRIP)}>{action}</span>}
      </li>
    );
  };
  const tableHead = (noAction = false) => (
    <div
      className={cn(
        "gap-[12px] border-b border-gray-100 px-[4px] pb-[8px] text-[12px] font-semibold text-gray-500 max-lg:hidden",
        noAction ? STORE_GRID_NO_ACTION : STORE_GRID,
      )}
    >
      <span>매장</span>
      <span className={cn(nextUi && "text-center")}>상태</span>
      <span className={cn(nextUi && "text-center")}>등급</span>
      <span>진행일</span>
      <span className="text-right">금액</span>
      <span className="pl-[12px]">가능 범위</span>
      <span className={cn(nextUi && "text-center")}>규모</span>
      {/* 새 UI 버튼 칸은 회색 띠 + 머리 "확정"(빈 머리는 어색하다). */}
      {!noAction && <span className={cn(nextUi && ACTION_STRIP_HEAD)}>{nextUi ? "확정" : null}</span>}
    </div>
  );
  // 확정 마감 — 신청 매장 머리 오른쪽 끝(새 UI는 탭 줄 오른쪽 끝).
  // 확정 마감은 신청 매장 머리에 짧게(12-01 사용자 "이 문구를 신청 매장에 … 말은 간결하게" — 예전 확정 매장 머리 "…까지 매장이 확정해야 해요").
  // 제목 아래 줄 대신 머리 오른쪽 끝(같은 날 "오른쪽 끝에 배치해서 칸을 줄이는 게") — 머리가 한 줄이 된다.
  // 목표 미달인데 이대로 진행을 고른 때(아래 고정 줄에서 답함) — 그때 매장이 정해진 것으로 보고 확정 마감 옆에 짧게.
  // 확정이 끝났으면(어드민 마감 · 진행 확정 중 이른 때) 마감 시각만, 기한이 지났으면 그날, 아니면 확정 기한.
  const confirmClosedAt =
    [c.recruit?.confirmClosedAt, c.recruit ? c.recruit.proceededAt : c.billing?.confirmedAt]
      .filter((x): x is string => !!x)
      .sort()[0] ?? null;
  const confirmDue = p !== "upcoming" && (
    <span className="flex flex-wrap items-center gap-x-[10px] gap-y-[2px] text-[12px] text-gray-500">
      <span>
        {confirmClosedAt
          ? `확정 마감 ${kstStamp(confirmClosedAt)}`
          : PREVIEW_TODAY > s.confirmDue
            ? `확정 마감 ${mdw(s.confirmDue)}`
            : `확정 기한 ${mdw(s.confirmDue)}`}
      </span>
      {c.decision && <span>매장 확정 {kstStamp(c.decision.at)}</span>}
    </span>
  );
  // 제목 수는 표에 보이는 줄 그대로 — 거절한 매장도 신청한 매장이다(105).
  const appliedCount = pending.length + declined.length;
  // 신청 매장 본문(머리 아래) — 지금 UI는 칸 둘, 새 UI는 탭 둘이 같이 쓴다.
  const appliedBody = (
    <>
      {/* 고르는 동안 위에 있던 회색 안내("모집 중이에요(… 마감). 신청이 들어오는 대로 고를 수 있어요. 고른 매장에 … 확정 요청을
          보내요.")는 뺐다(11-27 사용자 "이건 필요 없는 듯?"). 고른 뒤 토스트가 확정 요청 여부를 알려 준다. */}
      {p === "upcoming" && (
        // 11-26 사용자: "간단하게 … 줄여줘" → "공지 말고 시작 어때? 그리고 시작 전에 칸이 너무 작은데 크게 보여줘" —
        // 예전 "…에 매장 모집 공지를 올려요. 신청이 들어오면 이곳에 순서대로 보여요."(작은 회색 띠).
        <EmptyBox>
          <b className="font-semibold text-gray-900">{mdw(s.noticeDate)}</b>에 매장 모집 시작
          {/* 11-26 사용자: "지금 바로 시작하고 싶으면 관리자에게 문의해 주세요. 라는 텍스트 추가해 줘" — 어드민이 매장 모집에서 그날 바로 연다. */}
          <span className="mt-[6px] block text-[13px] text-gray-500">
            지금 바로 시작하고 싶으면 관리자에게 문의해 주시기 바랍니다.
          </span>
        </EmptyBox>
      )}
      {pending.length + declined.length > 0 && tableHead(appliedNoAction)}
      <ul className="flex flex-col">
        {pending.map((r, i) => rowItem(r, i, appliedNoAction))}
        {declined.map((e, i) => {
          const store = storeOf(c, e.storeId);
          const amt = storeAmountOf(c, store);
          const closedNote = closedLine(store?.closed);
          const chip = <StatusChip tone="red">매장 거절</StatusChip>;
          const reason = e.closedReason ? `거절 사유 · ${e.closedReason}` : "거절 사유 없음";
          return (
            <li
              key={e.storeId}
              className={cn(
                "flex items-center gap-[12px] px-[4px] py-[11px]",
                appliedNoAction ? STORE_GRID_NO_ACTION : STORE_GRID,
                (pending.length > 0 || i > 0) && "border-t border-gray-100",
              )}
            >
              <StoreCell
                onPress={
                  c.requestId && store
                    ? () => setStoreView({ id: e.storeId, name: store.name, area: store.area, grade: store.grade, fee: store.fee })
                    : undefined
                }
                label={`${store?.name ?? "매장"} 매장 정보 보기`}
              >
                <StoreThumb store={store} className="max-sm:size-[36px]" />
                <div className="flex min-w-0 flex-col gap-[2px]">
                  <b className={cn("truncate text-[14px] font-semibold text-gray-900 underline-offset-[3px]", nameLink(!!(c.requestId && store)))}>
                    {store?.name ?? e.storeId}
                  </b>
                  <span className="truncate text-[12px] text-gray-500">
                    {store?.address || store?.area}
                    {e.closedAt ? ` · ${kstStamp(e.closedAt)} 거절` : ""}
                  </span>
                  {closedNote && <span className="truncate text-[12px] text-gray-500">{closedNote}</span>}
                  {/* 휴대폰은 칩 · 사유가 이 칸에 차례로(칩 바로 아래 사유). 사유는 줄이 꺾여도 다 보이게(truncate 없이). */}
                  <span className="flex items-center gap-[6px] lg:hidden">{chip}</span>
                  <span className="text-[12px] break-keep text-gray-600 lg:hidden">{reason}</span>
                </div>
              </StoreCell>
              {/* PC: 거절 사유는 상태의 "매장 거절" 칩 아래(11-30 사용자). 금액은 그대로 보인다(같은 날 사용자 "금액은 다시 보이게") —
                  상태 칸(96px) 안에서 사유가 길면 여러 줄로 꺾인다. */}
              <span className={cn("flex min-w-0 flex-col items-start gap-[4px] max-lg:hidden", nextUi && "items-center text-center")}>
                {chip}
                <span className="text-[12px] break-keep text-gray-600">{reason}</span>
              </span>
              <span className={cn("opacity-50 max-lg:hidden", nextUi && T_CENTER)}>
                <GradeMark grade={store?.grade ?? null} showEmpty />
              </span>
              <RunDaysCell c={c} amt={amt} dim />
              <b className="text-right text-[13px] text-gray-400 max-lg:hidden">
                {amt.amount ? wonText(amt.amount) : "금액 협의"}
              </b>
              <CollabScopeLines scope={store?.scope} className="pl-[12px] text-[13px] opacity-50 max-lg:hidden" />
              <span className={cn("text-[13px] text-gray-400 max-lg:hidden", nextUi && "text-center")}>{seatsText(store?.seats) ?? "-"}</span>
              {!appliedNoAction && <span className={cn("max-lg:hidden", nextUi && ACTION_STRIP)} />}
            </li>
          );
        })}
      </ul>
      {/* 합계는 칸 맨 아래(12-01 사용자 "합계는 맨 밑에 배치해 줘! 위에 신청 매장도 동일하게"). */}
      {pending.length > 0 && <FeeSum c={c} rows={pending} />}
      {!pending.length && !declined.length && p !== "upcoming" && (
        // 매장을 모두 확정했을 때는 아래 확정 매장이 본문이라 낮게.
        <EmptyBox compact={!nextUi && !cancelled && confirmedRows.length > 0}>
          {cancelled ? "취소한 콜라보입니다." : confirmedRows.length ? "확정을 기다리는 매장 없음" : "아직 신청한 매장 없음"}
        </EmptyBox>
      )}
      {/* 고른 매장 영수증은 비용 탭으로 옮겼다(12-01 사용자 "비용을 따로 분리해 줘"). */}
    </>
  );
  const confirmedBody = confirmedRows.length ? (
    <>
      {tableHead(noActionGrid)}
      <ul className="flex flex-col">{confirmedRows.map((r, i) => rowItem(r, i, noActionGrid))}</ul>
      <FeeSum c={c} rows={confirmedRows} />
    </>
  ) : (
    // 11-26 사용자: "아직 확정한 매장이 없어요.만 남겨주고, UI는 신청 매장과 동일하게".
    <EmptyBox>아직 확정한 매장 없음</EmptyBox>
  );
  return (
    <div className="flex flex-col gap-[16px]">
      {/* 목표 미달 때 "진행 방법" 라디오는 캠페인명 밑 질문으로 옮겼다(12-01 사용자 "신청 매장 탭에서 물어보는 게 아니라 캠페인명 밑에"). */}
      {nextUi && showConfirmed ? (
        // 새 UI — 신청 매장 · 확정 매장을 칸 하나 안 탭 둘로. 두 표 모양은 같다.
        <PanelCard className="gap-0 rounded-none border-0 bg-transparent p-0 backdrop-blur-none">
          <Tabs
            selectedKey={storeTab}
            onSelectionChange={(k) => setStoreTab(k === "confirmed" ? "confirmed" : "applied")}
            className="gap-[12px]"
          >
            <div className="flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[6px]">
              <Tabs.ListContainer className="w-fit max-w-full">
                <Tabs.List aria-label="신청 · 확정 매장">
                  <Tabs.Tab id="applied" className="gap-[5px] px-[14px] whitespace-nowrap">
                    신청 매장<span className="opacity-60">{appliedCount}</span>
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab id="confirmed" className="gap-[5px] px-[14px] whitespace-nowrap">
                    {/* 확정 매장은 늘 굵게 — 고르든 안 고르든 확정된 매장 칸이 먼저 눈에 든다. */}
                    <b className="font-bold text-gray-900">확정 매장</b>
                    <span className="font-bold text-gray-900 opacity-60">{confirmedRows.length}</span>
                    <Tabs.Indicator />
                  </Tabs.Tab>
                </Tabs.List>
              </Tabs.ListContainer>
              {confirmDue}
            </div>
            <Tabs.Panel id="applied" className="flex flex-col gap-[12px] p-0">
              {appliedBody}
            </Tabs.Panel>
            <Tabs.Panel id="confirmed" className="flex flex-col gap-[12px] p-0">
              {confirmedBody}
            </Tabs.Panel>
          </Tabs>
        </PanelCard>
      ) : (
        <>
          <PanelCard className="gap-[12px] p-[14px] sm:p-[22px]">
            <PanelHead
              // 곳 수는 칩으로(12-01 사용자 "1곳, 2곳 이거는 Chip으로").
              title={<CountTitle label="신청 매장" n={appliedCount} />}
              // "먼저 신청한 순서예요"(11-26) · "함께할 매장을 골라 주세요"(11-30) 모두 사용자 "없애줘"로 뺐다 — 표가 신청 순인 건 그대로.
              right={confirmDue}
            />
            {appliedBody}
          </PanelCard>
          {showConfirmed && (
            <PanelCard className="gap-[12px] p-[14px] sm:p-[22px]">
              <PanelHead title={<CountTitle label="확정 매장" n={confirmedRows.length} />} />
              {confirmedBody}
            </PanelCard>
          )}
        </>
      )}
      {storeView && <PlanStoreDetail store={storeView} onClose={() => setStoreView(null)} />}
      <ConfirmModal
        isOpen={pickOpen}
        onOpenChange={setPickOpen}
        title={`${pickTarget?.name ?? "이 매장"}에 확정 요청을 보내시겠습니까?`}
        kind="확정 요청"
        confirmLabel="확정 요청 보내기"
        isDisabled={!!busy}
        example={!c.requestId}
        onConfirm={() => {
          setPickOpen(false);
          if (pickTarget) void pick(pickTarget.id, pickTarget.name, true);
        }}
      >
        <p>매장이 {mdw(s.confirmDue)}까지 확정하면 함께합니다.</p>
        <p>확정 전에는 취소할 수 있습니다.</p>
      </ConfirmModal>
    </div>
  );
}

/** 칸 제목 + 곳 수 칩(12-01 사용자 "1곳, 2곳 이거는 Chip으로"). */
function CountTitle({ label, n }: { label: string; n: number }) {
  return (
    <span className="flex items-center gap-[8px]">
      {label}
      <StatusChip tone="gray">{n}곳</StatusChip>
    </span>
  );
}

/**
 * 칸 맨 아래 금액 합계 줄(12-01 사용자 "신청, 확정 각각 금액 총합도" → "합계는 맨 밑에"). 점선 위는 영수증 합계 줄과 같은 모양.
 * 금액 협의 매장은 넣지 않는다(costOf · 영수증과 같다). 모두 금액 협의면 "금액 협의".
 */
function FeeSum({ c, rows }: { c: AdvCollab; rows: { store?: StoreRef }[] }) {
  const nextUi = useUiMode() === "next";
  // 매장마다 기간 금액(휴무일 뺌) — 금액 협의 매장은 0.
  const amounts = rows.map((r) => storeAmountOf(c, r.store));
  const sum = amounts.reduce((a, x) => a + (x.amount ?? 0), 0);
  const closedDays = amounts.reduce((a, x) => a + (x.amount ? x.closedDays.length : 0), 0);
  if (!nextUi)
    return (
      <p className="flex items-baseline justify-between gap-[8px] border-t border-dashed border-gray-300 px-[4px] pt-[12px] text-[13px] text-gray-600">
        <span>
          합계
          {sum > 0 && closedDays > 0 && <span className="ml-[8px] text-[12px] text-gray-500">휴무 {closedDays}일 제외</span>}
        </span>
        <b className="text-[16px] font-bold text-gray-900">{sum ? wonText(sum) : "금액 협의"}</b>
      </p>
    );
  // 새 UI — 이름표 · 곳 수 · 금액 모두 한 단계 크고 진하게(색 띠 없이). 금액 협의 매장 · 휴무일은 합계에서 빠진다는 걸 옆에 작게.
  const open = amounts.filter((x) => !x.amount).length;
  return (
    <p className="flex flex-wrap items-baseline justify-between gap-x-[12px] gap-y-[2px] border-t border-dashed border-gray-300 px-[4px] pt-[14px]">
      <span className="flex items-baseline gap-[8px]">
        <b className="text-[15px] font-bold text-gray-900">합계</b>
        <span className="text-[13px] font-medium text-gray-600">{rows.length}곳</span>
        {sum > 0 && closedDays > 0 && <span className="text-[12px] text-gray-500">휴무 {closedDays}일 제외</span>}
        {sum > 0 && open > 0 && <span className="text-[12px] text-gray-500">금액 협의 {open}곳 제외</span>}
      </span>
      <b className="text-[20px] leading-[1.3] font-extrabold text-gray-900">{sum ? wonText(sum) : "금액 협의"}</b>
    </p>
  );
}

/** 신청 매장 줄의 매장 칸 — onPress 가 있으면 눌러서 매장 상세 팝업(마우스를 올리면 이름에 밑줄), 없으면 그냥 칸. */
function StoreCell({ onPress, label, children }: { onPress?: () => void; label: string; children: ReactNode }) {
  if (!onPress) return <div className="flex min-w-0 flex-1 items-center gap-[10px]">{children}</div>;
  return (
    <Button
      variant="ghost"
      onPress={onPress}
      aria-label={label}
      className="group h-auto min-h-0 w-full min-w-0 flex-1 justify-start gap-[10px] rounded-[12px] bg-transparent p-0 text-left font-normal whitespace-normal data-[hovered=true]:bg-transparent"
    >
      {children}
    </Button>
  );
}

/**
 * 고른 매장 합계(신청 매장 탭) · 확정 매장 합계(확정 매장 탭) — 영수증 모양(11-30 사용자 "영수증처럼 보이게"): 고른 매장 줄(이름 | 금액, 사이 점선은 같은 날 뺌) → 점선 → 합계, 아래 가장자리는 톱니.
 * 예전엔 회색 띠 한 줄("고른 매장 n곳 금액 합계 · 목표 n곳 ··· 0원"). 금액 협의 매장은 합계에 넣지 않는다(costOf 와 같다).
 * 합계 아래 "금액 협의 n곳은 합계에 넣지 않았어요." 줄은 뺐다(11-30 사용자 "이 문구 없애줘") — 줄마다 "금액 협의"로 보인다.
 */
/** 영수증 판 — 다크에선 gray-50 이 카드 바탕과 거의 같아 한 단계 밝게(gray-100). */
const RECEIPT_CLASS =
  "flex flex-col gap-[10px] rounded-t-[14px] bg-gray-50 px-[16px] pt-[14px] pb-[26px] text-[13px] dark:bg-gray-100";
/** 새 UI 영수증 — 흰 카드 위에서 묻히지 않게 한 단계 진하게. */
const RECEIPT_NEXT = "bg-gray-100 dark:bg-gray-200";
/** 영수증 아래 가장자리 톱니(16px 간격 · 8px 높이) — 바탕색과 상관없이 잘라 내 라이트 · 다크 모두 같다. */
const RECEIPT_EDGE: CSSProperties = {
  mask: "conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% / 16px 100%",
  WebkitMask: "conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% / 16px 100%",
};

/** 영수증 매장 아래 진행 줄 — 날 칸 · "n일 진행, 휴무 n일", 휴무일로 뺀 금액이 있으면 오른쪽에. */
function RunLine({
  period,
  closed,
  text,
  cut,
}: {
  /** 없으면 날 칸 없이 글만. */
  period?: { start: string; end: string };
  closed: readonly string[];
  text: string;
  cut: number;
}) {
  return (
    <span className="flex items-center justify-between gap-[12px] pl-[12px] text-[12px] text-gray-500">
      <span className="flex min-w-0 items-center gap-[8px]">
        {period && <DayStrip start={period.start} end={period.end} closed={closed} className="w-[48px]" />}
        <span className="min-w-0 truncate">{text}</span>
      </span>
      {cut > 0 && <span className="shrink-0">−{wonText(cut)}</span>}
    </span>
  );
}

function SelectedReceipt({
  title = "고른 매장",
  items,
  period,
  target,
  total,
  extras = [],
}: {
  /** 확정 매장 탭도 같은 영수증(11-30 사용자 "비용은 신청 매장처럼 아래에 영수증처럼 보여줘"). */
  title?: string;
  /**
   * fee = 낼 금액, full = 휴무일 빼기 전 금액, days = 기간 일수, closedDates = 기간 중 쉬는 날.
   * 기간을 알면 매장 아래 진행 줄(날마다 한 칸 · n일 진행), 휴무일이 있으면 그 줄 오른쪽에 뺀 금액.
   */
  items: {
    id: string;
    name: string;
    grade: StoreRef["grade"];
    fee: number | null;
    full?: number | null;
    days?: number;
    closedDates?: string[];
  }[];
  /** 콜라보 기간 — 진행 줄의 날 칸. */
  period?: { start: string; end: string };
  target: number;
  total: number;
  /** admix 제작비 줄 — 제작 항목마다 금액(12-01 사용자 "제작 항목마다 금액"). 금액이 null 이면 아직 정하지 않은 것. */
  extras?: { label: string; amount: number | null }[];
}) {
  const nextUi = useUiMode() === "next";
  return (
    <div className={cn(RECEIPT_CLASS, nextUi && RECEIPT_NEXT)} style={RECEIPT_EDGE}>
      <p className="flex items-baseline justify-between gap-[8px]">
        <b className="font-semibold text-gray-900">{title}</b>
        <span className="text-[12px] text-gray-500">목표 {target}곳</span>
      </p>
      {items.length ? (
        <ul className="flex flex-col gap-[6px]">
          {items.map((x) => {
            // 휴무일이 있으면 매장 줄은 빼기 전 금액, 바로 아래 진행 줄에서 뺀다.
            const closedN = x.closedDates?.length ?? 0;
            const cut = x.fee && x.full && closedN ? x.full - x.fee : 0;
            return (
              // 이름과 금액 사이 점선은 뺐다(11-30 사용자 "가운데 줄을 없애줘") — 양 끝 정렬만.
              <li key={x.id} className="flex flex-col gap-[2px] text-gray-700">
                <span className="flex items-center justify-between gap-[12px]">
                  {/* 이름 오른쪽에 등급 — 이름이 길면 이름만 줄임표. */}
                  <span className="flex min-w-0 items-center gap-[6px]">
                    <span className="min-w-0 truncate">{x.name}</span>
                    <GradeMark grade={x.grade} showEmpty />
                  </span>
                  <span className={cn("shrink-0", x.fee ? "text-gray-900" : "text-gray-500")}>
                    {x.fee ? wonText(cut ? (x.full ?? x.fee) : x.fee) : "금액 협의"}
                  </span>
                </span>
                {period && x.days ? (
                  <RunLine
                    period={period}
                    closed={x.closedDates ?? []}
                    text={`${x.days - closedN}일 진행${closedN ? `, 휴무 ${closedN}일` : ""}`}
                    cut={cut}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        // 고른 매장이 없으면 "-" 한 글자(11-30 사용자 — 예전 "아직 고른 매장이 없어요.").
        <p className="text-gray-400">-</p>
      )}
      {extras.length > 0 && (
        // 확정 매장과 admix 제작 사이 점선 — 합계 · 입금 줄과 같은 선.
        <div className="flex flex-col gap-[10px] border-t border-dashed border-gray-300 pt-[10px]">
          <b className="font-semibold text-gray-900">admix 제작</b>
          <ul className="flex flex-col gap-[6px]">
            {extras.map((x, i) => (
              <li key={i} className="flex items-baseline justify-between gap-[12px] text-gray-700">
                <span className="min-w-0 truncate">{x.label}</span>
                <span className={cn("shrink-0", x.amount !== null ? "text-gray-900" : "text-gray-500")}>
                  {x.amount !== null ? wonText(x.amount) : "금액 미정"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-col gap-[4px] border-t border-dashed border-gray-300 pt-[10px]">
        <p className="flex items-baseline justify-between gap-[8px]">
          <span className="text-gray-700">
            매장 총 {items.length}곳{extras.length ? ` + 제작 ${extras.length}건` : ""}
          </span>
          <b className="font-bold text-gray-900">{wonText(total)}</b>
        </p>
        {total > 0 && (
          <>
            <p className="flex items-baseline justify-between gap-[8px] text-gray-600">
              <span>부가세</span>
              <span className="text-gray-900">{wonText(vatOf(total))}</span>
            </p>
            {/* 부가세까지 더한 금액이 영수증의 합계 — 이 줄만 크게. */}
            <p className="flex items-baseline justify-between gap-[8px] pt-[6px]">
              <b className="text-[15px] font-bold text-gray-900">합계</b>
              <b className="text-[20px] font-bold text-gray-900">{wonText(total + vatOf(total))}</b>
            </p>
          </>
        )}
      </div>
    </div>
  );
}

/** 빈 칸 — 신청 매장 · 확정 매장이 비었거나 모집 전일 때 큰 회색 칸. compact 는 다른 칸이 본문일 때 낮게. */
function EmptyBox({ children, compact }: { children: ReactNode; compact?: boolean }) {
  return (
    <p
      className={cn(
        "flex items-center justify-center rounded-[16px] bg-gray-50 px-[16px] text-center text-[15px] break-keep text-gray-600",
        compact ? "py-[18px]" : "min-h-[120px] py-[28px] sm:min-h-[160px]",
      )}
    >
      <span>{children}</span>
    </p>
  );
}

/**
 * 비용 탭 — 진행 확정 · 계약서 카드 + 영수증(12-01 사용자 "비용을 따로 분리해 줘").
 * 영수증은 확정 매장이 생기면(또는 진행 확정 뒤) 확정 매장 합계, 그 전엔 고른 매장(확정 요청 · 확정) 합계 — 예전 신청 매장 · 확정 매장 탭 아래 영수증.
 * 진행 확정 뒤엔 영수증이 곧 집행비용 — 입금 기한 · 받을 계좌 · 입금은 영수증 옆(좁으면 아래) 입금 카드에.
 * 그래서 위 카드의 계산서 · 입금 기한 · 입금 · 위약금 줄은 영수증으로 옮겼다.
 */
/**
 * 진행 확정 카드 — 비용 탭 안에 있던 것을 콜라보 정보 위로 올렸다(12-01 사용자 "진행 확정 내용을 비용 탭에서 보여주는 게 아니라 따로 상단에").
 * 확정할 차례면 안내 + 버튼, 확정 뒤엔 진행 확정 · 광고주 계약서 · 매장 계약서 · admix 제작 · 취소. 금액은 매장 · admix 제작 · 합계를 나란히("같이 보여줘").
 * 계약서는 아래 고정 줄 "계약서 보기"로 연다. 진행 확정 뒤 취소는 어드민에서 한다.
 */
function ProceedCard({
  c,
  locked,
  onProceed,
  contract,
  onOpenMake,
}: {
  c: AdvCollab;
  locked: boolean;
  onProceed: () => void;
  /** 계약서 상태(110) — 진행 확정 뒤 서버 의뢰만. */
  contract?: AdvertiserContract;
  /** admix 제작 탭으로 — 줄 오른쪽 "항목별로 보기". */
  onOpenMake?: () => void;
}) {
  const cost = costOf(c);
  const b = c.billing;
  const canProceed = canConfirmProceed(c);
  const nextUi = useUiMode() === "next";
  // 진행 확정 뒤 이어지는 일 — 새 UI는 번호 단계, 지금 UI는 문장.
  const steps: [string, string][] = [
    ["진행 확정", "지금 단계"],
    ["계약서", "admix가 집행비용과 입금 기한을 적어 발송"],
    ["입금", `계약서 발송일부터 ${PAYMENT_NOTICE_DAYS}일 이내`],
    ["준비 시작", "입금 확인 뒤"],
  ];
  // 확정 전에 알아 둘 것 — 이름 | 내용.
  const notes: [string, string][] = [
    ["위약금", "입금 기한을 넘기면 발생"],
    ["확정 뒤 취소", `${CANCEL_HALF_REFUND_DAYS}일 이내 50% 공제 후 환불, 그 뒤는 admix와 협의`],
    ["일정 조정", "설치 전까지 요청 가능, 확정 매장 모두 확인 필요"],
  ];

  const confirmedCount = c.entries.filter((e) => e.status === "confirmed").length;
  // 계산서를 냈으면 admix가 알린 금액, 그 전엔 확정 매장 금액 합계(금액 협의 매장은 뺀다).
  const issued = !!b && !b.pendingNotice;
  const stores = issued ? (b.storesAmount ?? b.amount) : cost.confirmed;
  const costs = b?.productionCosts ?? [];
  // admix 제작비는 서버 의뢰만(예시 콜라보는 제작비를 따로 두지 않는다).
  const needsMake = !!c.requestId && (b?.production?.needed ?? admixMakeItems(c).length > 0);
  const makeOpen = needsMake && !costs.length && !issued;
  const storesText = !issued && !stores && confirmedCount ? "금액 협의" : wonText(stores);
  // 휴무일로 뺀 금액 — 발행 전(확정 매장 기준)만. 발행 뒤엔 admix가 적은 금액이라 따로 풀지 않는다.
  const closedCut = issued ? { days: 0, cut: 0 } : cost.confirmedClosed;
  // 확정 매장 진행 일수(휴무일 뺌) — 한 곳이면 그 매장, 여럿이면 같으면 "매장마다 n일", 다르면 "매장별 a~b일".
  const runs = c.entries
    .filter((e) => e.status === "confirmed")
    .map((e) => storeAmountOf(c, storeOf(c, e.storeId)))
    .filter((a) => a.days > 0);
  const opens = runs.map((a) => a.days - a.closedDays.length);
  const lo = Math.min(...opens);
  const hi = Math.max(...opens);
  // 휴무 날 수는 발행 뒤에도 보인다(금액만 admix가 적은 값).
  const closedN = runs.reduce((n, a) => n + a.closedDays.length, 0);
  const runText = !runs.length
    ? null
    : `${runs.length === 1 ? `${lo}일 진행` : lo === hi ? `매장마다 ${lo}일 진행` : `매장별 ${lo}~${hi}일 진행`}${
        closedN ? `, 휴무 ${closedN}일` : ""
      }`;
  const cells: [string, string, string?][] = [
    ["매장", storesText, closedCut.cut > 0 ? `확정 ${confirmedCount}곳, 휴무 ${closedCut.days}일 제외` : `확정 ${confirmedCount}곳`],
    [
      "admix 제작",
      costs.length ? wonText(costs.reduce((a, x) => a + x.amount, 0)) : makeOpen ? "금액 미정" : "없음",
      costs.length ? `${costs.length}건` : makeOpen ? "발행 때 결정" : undefined,
    ],
    // 합계는 입금할 금액 — 부가세 포함(금액 협의뿐이면 글 그대로).
    [
      "합계",
      issued ? wonText(withVat(b.amount)) : stores ? wonText(withVat(stores)) : storesText,
      issued || stores ? (makeOpen ? "부가세 포함 · 제작비 별도" : "부가세 포함") : makeOpen ? "제작비 별도" : undefined,
    ],
  ];
  // 새 UI — 금액은 집행비용 탭과 같은 영수증 모양(매장 · admix 제작 → 점선 → 부가세 · 합계).
  const subtotal = issued ? b.amount : stores;
  const receipt = (
    <div className={cn(RECEIPT_CLASS, RECEIPT_NEXT)} style={RECEIPT_EDGE}>
      <p className="flex items-baseline justify-between gap-[8px]">
        <b className="font-semibold text-gray-900">집행비용</b>
        {!issued && <span className="text-[12px] text-gray-500">확정 매장 기준</span>}
      </p>
      <ul className="flex flex-col gap-[6px] text-gray-700">
        <li className="flex items-baseline justify-between gap-[12px]">
          <span>매장 {confirmedCount}곳</span>
          <span className={stores ? "text-gray-900" : "text-gray-500"}>
            {closedCut.cut > 0 ? wonText(stores + closedCut.cut) : storesText}
          </span>
        </li>
        {runText && (
          <li>
            <RunLine
              // 한 곳이면 그 매장의 날 칸, 여럿이면 글만(매장마다 쉬는 날이 다르다).
              period={runs.length === 1 ? { start: c.startDate, end: c.endDate } : undefined}
              closed={runs[0]?.closedDays ?? []}
              text={runText}
              cut={closedCut.cut}
            />
          </li>
        )}
        <li className="flex items-baseline justify-between gap-[12px]">
          <span>admix 제작{costs.length ? ` ${costs.length}건` : ""}</span>
          <span className={costs.length ? "text-gray-900" : "text-gray-500"}>{cells[1][1]}</span>
        </li>
      </ul>
      <div className="flex flex-col gap-[4px] border-t border-dashed border-gray-300 pt-[10px]">
        {subtotal > 0 && (
          <p className="flex items-baseline justify-between gap-[8px] text-gray-600">
            <span>부가세</span>
            <span className="text-gray-900">{wonText(vatOf(subtotal))}</span>
          </p>
        )}
        <p className="flex items-baseline justify-between gap-[8px] pt-[6px]">
          <b className="text-[15px] font-bold text-gray-900">합계</b>
          <b className="text-[20px] font-bold text-gray-900">{subtotal > 0 ? wonText(withVat(subtotal)) : storesText}</b>
        </p>
        {makeOpen && <p className="text-right text-[12px] text-gray-500">admix 제작비는 발행 때 결정</p>}
      </div>
    </div>
  );
  return (
    <PanelCard className={cn("gap-[12px] p-[18px] sm:p-[22px]", canProceed && "ring-2 ring-primary-200")}>
      <PanelHead title={b ? "진행 확정 · 계약서" : "진행 확정"} />
      {canProceed &&
        (nextUi ? (
          <div className="flex flex-col gap-[16px]">
            <p className="text-[14px] leading-[1.6] break-keep text-gray-800">
              매장 확정이 끝났습니다. 진행을 확정하면 아래 순서로 이어집니다.
            </p>
            {/* 대시보드 단계 칸처럼 위 막대 + 번호 + 이름, 아래 한 줄. 지금 할 일(1)만 보라. */}
            <ol className="grid grid-cols-2 gap-x-[12px] gap-y-[16px] sm:grid-cols-4">
              {steps.map(([name, desc], i) => (
                <li key={name} className="flex min-w-0 flex-col gap-[6px]">
                  <span aria-hidden className={cn("h-[3px] rounded-full", i === 0 ? "bg-primary-500" : "bg-gray-200")} />
                  <span className="flex items-baseline gap-[6px]">
                    <small className={cn("text-[12px] font-bold", i === 0 ? "text-primary-600" : "text-gray-400")}>
                      {i + 1}
                    </small>
                    <b className="text-[14px] font-bold text-gray-900">{name}</b>
                  </span>
                  <span className="text-[12px] leading-[1.5] break-keep text-gray-500">{desc}</span>
                </li>
              ))}
            </ol>
            {/* 확인할 점(테두리 판) 위 · 영수증(진한 바탕) 아래 — 영수증 높이가 줄 수에 따라 달라 나란히 두지 않는다. */}
            <div className="flex flex-col gap-[12px]">
              <div className="flex flex-col gap-[10px] rounded-[14px] border border-gray-200 bg-surface px-[16px] py-[14px] text-[13px]">
                <b className="font-semibold text-gray-900">확정 전 확인</b>
                <dl className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-[12px] gap-y-[6px]">
                  {notes.map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-gray-700">{k}</dt>
                      <dd className="break-keep text-gray-900">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              {receipt}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-[10px]">
            <p className="text-[14px] leading-[1.6] break-keep text-gray-800">
              매장 확정이 끝났습니다. 진행을 확정하면 admix가 집행비용과 입금 기한을 적은 계약서를 보내 드립니다.{" "}
              <b>입금은 계약서를 보낸 날부터 {PAYMENT_NOTICE_DAYS}일 이내입니다.</b>
            </p>
            <ul className="flex list-disc flex-col gap-[3px] pl-[18px] text-[12px] leading-[1.7] break-keep text-gray-500">
              {notes.map(([k, v]) => (
                <li key={k}>
                  {k}: {v}
                </li>
              ))}
            </ul>
          </div>
        ))}
      {/* 매장 금액 · admix 제작 · 합계(12-01 사용자 "매장 총 금액 + admix 제작 비용을 같이 보여줘"). 새 UI는 영수증. */}
      {nextUi ? (
        !canProceed && receipt
      ) : (
        <dl className="grid grid-cols-3 gap-[8px]">
          {cells.map(([k, v, sub]) => (
            <div key={k} className="flex min-w-0 flex-col gap-[2px] rounded-[12px] bg-gray-50 px-[12px] py-[10px] dark:bg-gray-100">
              <dt className="text-[12px] text-gray-500">{k}</dt>
              <dd className="text-[15px] font-bold break-keep text-gray-900">{v}</dd>
              {sub && <dd className="text-[11px] break-keep text-gray-500">{sub}</dd>}
            </div>
          ))}
        </dl>
      )}
      {canProceed &&
        (locked ? (
          <LockedButton className="h-[44px] self-start rounded-[19px] px-[18px] font-bold">
            <MaskIcon src="/icons/square-check.svg" className="size-[16px]" />
            진행 확정 · 집행비용 발행
          </LockedButton>
        ) : (
          <Button onPress={onProceed} className="h-[44px] self-start rounded-[19px] px-[18px] font-bold">
            <MaskIcon src="/icons/square-check.svg" className="size-[16px]" />
            진행 확정 · 집행비용 발행
          </Button>
        ))}
      {b && (
        <InfoRows
          rows={[
            ["진행 확정", kstStamp(b.confirmedAt)],
            // 계약서 — 광고주 · 매장 따로 줄.
            ...(contract?.brand
              ? [
                  // 계약서를 보내기 전엔 admix 차례.
                  [
                    "광고주 계약서",
                    contract.payment.noticedAt ? brandContractLabel(contract.brand) : "admix 준비 중",
                  ] as [string, ReactNode],
                  [
                    "매장 계약서",
                    `전자 서명 ${contract.storeCount.signed}/${contract.storeCount.total}곳`,
                  ] as [string, ReactNode],
                ]
              : []),
            // 계산서 · 입금 기한 · 입금은 비용 탭 계산서 영수증에(12-01).
            // admix 제작(110) — 입금 확인 뒤 admix가 시작 · 완료를 남긴다.
            ...(b.paidAt && b.production?.needed
              ? [
                  [
                    "admix 제작",
                    <span key="make" className="flex flex-wrap items-center gap-x-[10px] gap-y-[2px]">
                      {b.production.doneAt
                        ? `${kstStamp(b.production.doneAt)} 완료`
                        : b.production.startedAt
                          ? `${kstStamp(b.production.startedAt)} 시작 · 제작 중`
                          : "곧 시작"}
                      {onOpenMake && (
                        <Link onPress={onOpenMake} className="text-[13px] font-semibold text-primary-600">
                          항목별로 보기
                        </Link>
                      )}
                    </span>,
                  ] as [string, ReactNode],
                ]
              : []),
            ...(b.cancelledAt
              ? [
                  [
                    "취소",
                    `${kstStamp(b.cancelledAt)} · ${b.refund !== undefined ? `50% 공제 후 ${wonText(b.refund)} 환불` : "환불은 admix와 협의"}`,
                  ] as [string, ReactNode],
                ]
              : []),
          ]}
        />
      )}
    </PanelCard>
  );
}

function Cost({ c, onInvoice }: { c: AdvCollab; onInvoice: () => void }) {
  const cost = costOf(c);
  const b = c.billing;
  const pay = paymentOf(c);
  const cancelled = c.status === "cancelled";
  const confirmed = c.entries
    .filter((e) => e.status === "confirmed")
    .sort((x, y) => (x.confirmedAt ?? "").localeCompare(y.confirmedAt ?? ""));
  // 확정 매장 합계 — 확정 매장이 있거나 진행 확정 · 취소 뒤. 그 전엔 고른 매장(확정 요청 · 확정) 합계.
  const showConfirmed = confirmed.length > 0 || !!b || cancelled;
  const picked = lineup(c.entries).selected;
  // 입금 기한 · 받을 계좌 · 입금은 영수증 밖 카드 — 넓은 화면은 영수증 오른쪽, 좁으면 아래.
  const showPay = Boolean(b && !cancelled);
  return (
    <div className={cn("grid gap-[16px]", showPay && "lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start")}>
      {/* 진행 확정 전엔 카드 제목 없이 영수증만(영수증 머리가 제목 노릇). 확정 뒤엔 "집행비용" — 발행 전이면 그렇다고, 발행되면 번호 · 보기. */}
      <PanelCard className="gap-[12px] p-[14px] sm:p-[22px]">
        {b && (
          <PanelHead
            title="집행비용"
            // 발행 전 안내 · 집행비용 번호는 머리 오른쪽 끝 — 매장 탭 신청 매장 머리 확정 마감과 같은 자리.
            right={
              b.pendingNotice ? (
                <span className="flex items-center gap-[4px] text-[12px] text-gray-500">
                  <MaskIcon src="/icons/info.svg" className="size-[14px] shrink-0" />
                  계약서와 함께 발행
                </span>
              ) : (
                <span className="flex items-center gap-[10px]">
                  <span className="text-[12px] text-gray-500">
                    {b.invoiceNo}
                    {b.issuedAt ? "" : " (예시 번호)"}
                  </span>
                  <Button size="sm" variant="tertiary" onPress={onInvoice} className="font-semibold">
                    <FileText className="size-[14px]" />
                    집행비용 보기
                  </Button>
                </span>
              )
            }
          />
        )}
        {cancelled && !confirmed.length ? (
          <EmptyBox>취소한 콜라보입니다.</EmptyBox>
        ) : (
          <SelectedReceipt
            title={showConfirmed ? "확정 매장" : "고른 매장"}
            items={(showConfirmed ? confirmed : picked).map((e) => {
              const st = storeOf(c, e.storeId);
              const a = storeAmountOf(c, st);
              return {
                id: e.storeId,
                name: st?.name ?? "매장",
                grade: st?.grade ?? null,
                fee: storeFeeOf(c, e.storeId),
                full: a.amount ? a.full : null,
                days: a.days,
                closedDates: a.closedDays,
              };
            })}
            period={{ start: c.startDate, end: c.endDate }}
            target={c.targetStores}
            // 발행된 계산서는 admix가 알린 금액, 그 전엔 확정 매장 금액 합계(금액 협의 매장은 뺀다).
            total={b && !b.pendingNotice ? b.amount : showConfirmed ? cost.confirmed : cost.selected}
            // 제작비 — 알린 계산서면 그 금액, 알리기 전이면 admix 제작 항목만 "금액 미정"으로.
            extras={
              !b
                ? []
                : b.productionCosts?.length
                  ? b.productionCosts
                  : b.pendingNotice && b.production?.needed
                    ? (b.production.items ?? []).map((label) => ({ label, amount: null }))
                    : []
            }
          />
        )}
      </PanelCard>
      {b && showPay && (
        <PanelCard className="gap-[12px] p-[14px] sm:p-[22px]">
          <PanelHead title="입금" />
          <InvoicePayment b={b} pay={pay} />
        </PanelCard>
      )}
    </div>
  );
}

/**
 * 입금 카드 — 입금 기한 · 받을 계좌 · 입금. 이름 위 · 값 아래로 쌓는다.
 * 기한은 admix가 계약서와 함께 정해 보낸다(기본 보내는 날 + 7일) — 보내기 전엔 날짜 대신 글. 입금은 계약서 확인 뒤.
 */
function InvoicePayment({ b, pay }: { b: Billing; pay: ReturnType<typeof paymentOf> }) {
  // 계약서를 받은 뒤(서명 · 확인 중)도 기한은 이미 정해져 있어 같이 강조한다.
  const owing = pay === "awaiting" || pay === "contract";
  const due = b.pendingNotice
    ? { value: `계약서를 보낸 날부터 ${PAYMENT_NOTICE_DAYS}일 이내`, sub: "admix가 계약서와 함께 날짜를 알려 드립니다" }
    : {
        value: `${b.issuedAt ? mdw(kstDate(b.dueAt)) : kstStamp(b.dueAt)}까지`,
        sub: pay === "overdue" ? "기한이 지나 진행이 멈췄습니다 · admix에 연락해 주시기 바랍니다" : undefined,
      };
  const rows: { label: string; value: string; sub?: string; tone?: "error" | "warning" }[] = [
    { label: "입금 기한", ...due, tone: pay === "overdue" ? "error" : owing && !b.pendingNotice ? "warning" : undefined },
    ...(b.account && !b.paidAt
      ? [{ label: "받을 계좌", value: `${b.account.bank} ${b.account.number}`, sub: `예금주 ${b.account.holder}` }]
      : []),
    ...(!b.pendingNotice
      ? [
          {
            label: "입금",
            value: b.paidAt ? `${kstStamp(b.paidAt)} 확인` : pay === "overdue" ? "입금 지연" : pay === "contract" ? "계약서 확인 뒤" : "확인 대기",
            sub: b.paidAt ? "준비 시작" : undefined,
            tone: pay === "overdue" ? ("error" as const) : undefined,
          },
        ]
      : []),
  ];
  return (
    <dl className="flex flex-col">
      {rows.map((r) => (
        <div key={r.label} className="flex flex-col gap-[2px] border-t border-gray-100 py-[12px] first:border-t-0 first:pt-0 last:pb-0">
          <dt className="text-[12px] text-gray-500">{r.label}</dt>
          <dd className={cn("text-[15px] font-bold break-keep text-gray-900", r.tone === "error" && "text-error")}>{r.value}</dd>
          {r.sub && (
            <dd
              className={cn(
                "text-[12px] break-keep text-gray-500",
                r.tone === "warning" && "text-amber-700 dark:text-warning",
                r.tone === "error" && "text-error",
              )}
            >
              {r.sub}
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

/** 일정 조정 요청 — 예전 확정 매장 · 비용 탭 아래 카드, 12-01 탭을 나누며 일정 탭 아래로 옮겼다. 진행 확정 뒤 · 진행 중에만. */
function DelayRequest({ c }: { c: AdvCollab }) {
  const [newStart, setNewStart] = useState("");
  // 새 UI — 요청 거두기는 확인 창 뒤에(제휴사 참여 취소와 같이).
  const nextUi = useUiMode() === "next";
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const withdrawDelay = () => {
    advActions.withdrawDelay(c.id);
    setWithdrawOpen(false);
    say("일정 조정 요청을 거뒀습니다.");
  };
  const s = scheduleOf(c);
  const confirmed = c.entries.filter((e) => e.status === "confirmed");
  const delayOk = canDelay(c);
  const changing = newStart && newStart !== c.startDate;
  const blockers = changing ? delayBlockers(c, newStart) : [];
  const ask = () => {
    if (!changing) return;
    advActions.requestDelay(c.id, newStart);
    say(
      blockers.length
        ? "바뀐 기간에 다른 콜라보가 있는 매장이 있어 조정할 수 없습니다."
        : `일정 조정을 요청했습니다. 확정 매장 ${confirmed.length}곳이 모두 확인하면 새 일정으로 바뀝니다.`,
    );
    setNewStart("");
  };
  if (!c.billing || !isLive(c)) return null;
  return (
        <PanelCard className="gap-[12px] p-[18px] sm:p-[22px]">
          <PanelHead
            title="일정 조정 요청"
            hint={delayOk ? `설치 시작(${mdw(s.installStart)}) 전까지 요청 가능` : c.delay?.status === "pending" ? "매장 확인 중" : "설치가 시작돼 조정 불가"}
          />
          {c.delay && (
            <div className="flex flex-col gap-[8px] rounded-[14px] bg-gray-50 px-[12px] py-[10px] text-[13px] text-gray-800">
              <span className="flex flex-wrap items-center gap-[8px]">
                <StatusChip tone={c.delay.status === "applied" ? "green" : c.delay.status === "blocked" ? "red" : "amber"}>
                  {c.delay.status === "applied" ? "적용 완료" : c.delay.status === "blocked" ? "조정 불가" : `매장 확인 중 ${c.delay.confirmed.length}/${confirmed.length}`}
                </StatusChip>
                시작 {mdw(c.delay.fromStart)} → {mdw(c.delay.newStart)} ({c.delay.days > 0 ? `+${c.delay.days}` : c.delay.days}일)
              </span>
              {c.delay.status === "blocked" && (
                <ul className="list-disc pl-[18px] text-[12px] text-gray-500">
                  {c.delay.blockers.map((id) => (
                    <li key={id}>{storeOf(c, id)?.name} — 바뀐 기간에 다른 콜라보 있음</li>
                  ))}
                </ul>
              )}
              {c.delay.status !== "applied" && (
                <Button
                  size="sm"
                  variant="tertiary"
                  onPress={() => (nextUi ? setWithdrawOpen(true) : withdrawDelay())}
                  className="self-start font-semibold"
                >
                  요청 거두기
                </Button>
              )}
            </div>
          )}
          {c.delay && (
            <ConfirmModal
              isOpen={withdrawOpen}
              onOpenChange={setWithdrawOpen}
              title="일정 조정 요청을 거두시겠습니까?"
              kind="일정 조정 요청 거두기"
              confirmLabel="요청 거두기"
              danger
              example={!c.requestId}
              onConfirm={withdrawDelay}
            >
              <p>거두면 원래 일정대로 {mdw(c.delay.fromStart)}에 시작합니다.</p>
            </ConfirmModal>
          )}
          {delayOk && (
            <div className="flex flex-wrap items-end gap-[10px]">
              <label className="flex flex-col gap-[6px]">
                <span className="text-[13px] font-semibold text-gray-700">새 시작일</span>
                <Input
                  type="date"
                  aria-label="새 시작일"
                  value={newStart}
                  min={addDays(PREVIEW_TODAY, 1)}
                  onChange={(e) => setNewStart(e.target.value)}
                  className="h-[44px] w-[190px] rounded-[19px]"
                />
              </label>
              <Button variant="tertiary" isDisabled={!changing} onPress={ask} className="h-[44px] rounded-[19px] px-[16px] font-semibold">
                조정 요청 보내기
              </Button>
              {changing && (
                <span className={cn("basis-full text-[12px] break-keep", blockers.length ? "font-semibold text-error" : "text-gray-500")}>
                  {blockers.length
                    ? `${blockers.map((id) => storeOf(c, id)?.name).join(", ")} — 바뀐 기간에 다른 콜라보가 있어 조정할 수 없습니다`
                    : `확정 매장 ${confirmed.length}곳이 모두 확인하면 적용됩니다 · 기간 ${periodDays(c.startDate, c.endDate)}일은 그대로`}
                </span>
              )}
            </div>
          )}
          <p className="text-[12px] leading-[1.6] break-keep text-gray-400">
            일정이 밀리면 매장은 그 기간을 비워 둬야 해서 확정 매장 모두의 확인이 필요합니다. 뒤에 다른 콜라보가 잡힌 매장이 하나라도
            있으면 조정하지 않습니다.
          </p>
        </PanelCard>
  );
}

const PAY_CHIP: Record<ReturnType<typeof paymentOf>, ReactNode> = {
  paid: <StatusChip tone="green">입금 완료</StatusChip>,
  awaiting: <StatusChip tone="amber">입금 대기</StatusChip>,
  contract: null,
  overdue: <StatusChip tone="red">입금 지연</StatusChip>,
  cancelled: <StatusChip tone="gray">취소</StatusChip>,
  none: null,
};

/** 문서 한 줄 — 아이콘 · 이름(+칩) · 날짜 줄 · 보기(아직이면 "예정" · "정리 중"). */
function DocRow({
  icon,
  title,
  chip,
  sub,
  ready,
  pending,
  onOpen,
  first,
}: {
  icon: ReactNode;
  title: string;
  chip?: ReactNode;
  sub: string;
  ready: boolean;
  pending?: string;
  onOpen: () => void;
  first?: boolean;
}) {
  return (
    <li className={cn("flex items-center justify-between gap-[10px] px-[4px] py-[12px]", !first && "border-t border-gray-100")}>
      <span className="flex min-w-0 items-center gap-[10px]">
        <span
          className={cn(
            "flex size-[36px] shrink-0 items-center justify-center rounded-[12px]",
            ready ? "bg-primary-50 text-primary-600" : "bg-gray-100 text-gray-400",
          )}
        >
          {icon}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="flex flex-wrap items-center gap-[6px]">
            <b className={cn("text-[14px]", ready ? "text-gray-900" : "text-gray-400")}>{title}</b>
            {chip}
          </span>
          <span className="text-[12px] break-keep text-gray-400">{sub}</span>
        </span>
      </span>
      {ready ? (
        <Button size="sm" variant="tertiary" onPress={onOpen} className="shrink-0 font-semibold">
          보기
          <ArrowRight className="size-[14px]" />
        </Button>
      ) : (
        <span className="shrink-0 text-[12px] text-gray-400">{pending}</span>
      )}
    </li>
  );
}

/**
 * 문서 — 이 콜라보의 계산서 · 보고서(게첨 · 중간 · 결과). 예전 문서함을 콜라보마다 붙였다(11-09 사용자).
 * 열면 창에서 인쇄 · PDF 저장(예시 데이터).
 */
function Documents({
  c,
  onInvoice,
  onReport,
}: {
  c: AdvCollab;
  onInvoice: () => void;
  onReport: (k: ReportKind) => void;
}) {
  const reports = reportsOf(c);
  const b = c.billing;
  // 서버 콜라보의 설치 · 중간 보고는 보고서 대신 확정 매장 사진(admix가 올렸거나 확인한 것)을 설치 순서대로 모아 본다.
  const confirmed = c.entries
    .filter((e) => e.status === "confirmed")
    .sort((x, y) => installOrder(c.entries, x.storeId) - installOrder(c.entries, y.storeId));
  const photoStepOf = (k: ReportKind): PhotoStep | null =>
    !c.requestId ? null : k === "install" ? "install" : k.startsWith("mid") ? (`check${k.slice(3)}` as PhotoStep) : null;
  const shotsOf = (step: PhotoStep) =>
    confirmed.flatMap((e) =>
      (e.photos ?? [])
        .filter((p) => p.step === step)
        .map((p) => ({ p, store: storeOf(c, e.storeId)?.name ?? "매장", storeId: e.storeId })),
    );
  const [zoom, setZoom] = useState<ReturnType<typeof shotsOf> | null>(null);
  return (
    <PanelCard className="gap-[8px] p-[14px] sm:p-[22px]">
      {/* 설명 "열어서 인쇄하거나 PDF로 저장할 수 있어요"는 뺐다(11-26 사용자 "이 문구 없애줘"). */}
      <PanelHead title="문서" />
      <ul className="flex flex-col">
        <DocRow
          first
          icon={<Receipt className="size-[17px]" />}
          title="집행비용"
          chip={b && !b.pendingNotice ? PAY_CHIP[paymentOf(c)] : undefined}
          sub={
            b && !b.pendingNotice
              ? `${b.invoiceNo} · ${wonText(withVat(b.amount))} · ${kstStamp(b.issuedAt ?? b.confirmedAt)} 발행`
              : b
                ? "계약서와 함께 발행"
                : "진행 확정 후 발행"
          }
          ready={Boolean(b && !b.pendingNotice)}
          pending="예정"
          onOpen={onInvoice}
        />
        {reports.map((r) => {
          const step = photoStepOf(r.kind);
          const shots = step ? shotsOf(step) : [];
          const stores = new Set(shots.map((x) => x.storeId)).size;
          return (
            <DocRow
              key={r.kind}
              icon={step ? <Images className="size-[17px]" /> : <FileText className="size-[17px]" />}
              title={r.kind === "install" ? "설치" : r.label}
              sub={shots.length ? `${mdw(r.date)} · 매장 ${stores}곳 · 사진 ${shots.length}장` : `${mdw(r.date)} 기준`}
              ready={step ? shots.length > 0 : r.ready}
              pending={r.date < PREVIEW_TODAY ? "정리 중" : "예정"}
              onOpen={() => (step ? setZoom(shots) : onReport(r.kind))}
            />
          );
        })}
      </ul>
      {zoom && (
        <ImageLightbox
          images={zoom.map((x) => x.p.url)}
          initialIndex={0}
          captions={zoom.map((x) => (
            <div key={x.p.id} className="flex flex-wrap items-center gap-[8px]">
              <span className="shrink-0 rounded-[7px] bg-white/15 px-[8px] text-[13px] leading-[24px] font-semibold text-white">
                {photoStepLabel(x.p.step)}
              </span>
              <span className="text-[14px] leading-[24px] font-medium text-white/90">
                {x.store}
                {x.p.at ? ` · ${kstStamp(x.p.at)}` : ""}
              </span>
            </div>
          ))}
          onClose={() => setZoom(null)}
        />
      )}
    </PanelCard>
  );
}

/** 새로 신청한 매장 · 답할 대체 매장 제안 — 빨간 N(매장 화면 공지 NEW와 같은 빨강). 작은 탭이라 한 글자. */
function FreshChip({ count, label = "새로 신청한 매장", unit = "곳" }: { count: number; label?: string; unit?: string }) {
  return (
    <Chip
      size="sm"
      aria-label={`${label} ${count}${unit}`}
      className="h-[18px] min-w-[18px] justify-center rounded-[6px] bg-red-500 px-[4px] text-[11px] font-bold text-white"
    >
      N
    </Chip>
  );
}

/** admix 제작 탭 — 항목마다 진행 상태와 올린 사진(시안 · 과정 · 완료). */
function Make({ requestId }: { requestId?: string }) {
  const q = useAdvProduction(requestId);
  return (
    <PanelCard className="gap-[12px] p-[14px] sm:p-[22px]">
      <PanelHead title="admix 제작" hint={productionHint(q.data)} />
      {q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <EmptyBox>불러오지 못했습니다. 새로고침을 눌러 다시 시도해 주시기 바랍니다.</EmptyBox>
      ) : !q.data.items.length ? (
        <EmptyBox>admix 제작 항목 없음</EmptyBox>
      ) : (
        <ProductionItems items={q.data.items} />
      )}
    </PanelCard>
  );
}

type PhotoStep = EntryPhoto["step"];
const PHOTO_STEP_ORDER: PhotoStep[] = ["install", "check1", "check2", "check3"];
const photoStepLabel = (step: PhotoStep) => (step === "install" ? "설치" : `${step.slice(5)}차 점검`);

/**
 * 진행 현황 탭 — 확정 매장마다 설치 · 점검 사진(admix가 올렸거나 확인해 올린 것만). 단계는 설치 → 1차 점검 …, 칸마다 첫 장을
 * 보이고 누르면 그 매장 사진을 단계 순서로 넘겨 본다. 새 사진엔 빨간 N — 본 것으로 남기는 건 Detail 이 이 탭을 떠날 때 한다.
 * 매장 줄은 머리를 눌러 접고 편다. 접힌 줄의 새 사진은 머리에 N으로 알린다(접힌 채 떠나도 본 것으로 남으니 새 사진 줄은 펴 둔다).
 */
function Progress({ c }: { c: AdvCollab }) {
  const s = scheduleOf(c);
  const seen = useSeenPhotos(c.id);
  const confirmed = c.entries
    .filter((e) => e.status === "confirmed")
    .map((e) => ({ e, order: installOrder(c.entries, e.storeId) }))
    .sort((a, b) => a.order - b.order);
  const allIds = confirmed.flatMap(({ e }) => (e.photos ?? []).map((p) => p.id));
  const isFresh = (id: string) => seen !== null && !seen.has(id);
  // 크게 보기 — 한 매장의 사진을 단계 순서로.
  const [zoom, setZoom] = useState<{ store: string; photos: EntryPhoto[]; index: number } | null>(null);
  // 단계 — 설치 + 콜라보 점검 수만큼, 올린 사진이 있는 단계는 더한다.
  const checkSteps = s.checks.map((_, i) => `check${i + 1}` as PhotoStep);
  const stepDate = (step: PhotoStep, order: number) =>
    step === "install" ? installDateFor(s, order) : s.checks[Number(step.slice(5)) - 1]?.date;
  const freshCount = allIds.filter(isFresh).length;
  // 매장 줄 접고 펴기 — 누른 줄만 기억하고, 안 누른 줄은 새 사진이 있으면 펴 둔다(없으면 첫 매장만).
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const freshOf = (e: AdvCollab["entries"][number]) => (e.photos ?? []).filter((p) => isFresh(p.id)).length;
  const anyFresh = confirmed.some(({ e }) => freshOf(e) > 0);
  const isOpen = (e: AdvCollab["entries"][number], i: number) =>
    toggled[e.storeId] ?? (anyFresh ? freshOf(e) > 0 : i === 0);

  return (
    <PanelCard className="gap-[12px] p-[14px] sm:p-[22px]">
      <PanelHead
        title="진행 현황"
        right={
          freshCount > 0 ? (
            <span className="text-[13px] font-semibold text-red-500">새 사진 {freshCount}장</span>
          ) : undefined
        }
      />
      {!confirmed.length ? (
        <EmptyBox>확정한 매장 없음</EmptyBox>
      ) : (
        <ul className="flex flex-col">
          {confirmed.map(({ e, order }, i) => {
            const store = storeOf(c, e.storeId);
            const name = store?.name ?? "매장";
            const photos = e.photos ?? [];
            const steps = PHOTO_STEP_ORDER.filter(
              (step) => step === "install" || checkSteps.includes(step) || photos.some((p) => p.step === step),
            );
            const ordered = steps.flatMap((step) => photos.filter((p) => p.step === step));
            const open = isOpen(e, i);
            const fresh = freshOf(e);
            const bodyId = `progress-store-${e.storeId}`;
            return (
              <li key={e.storeId} className={cn("flex flex-col", i > 0 && "border-t border-gray-100")}>
                <Button
                  variant="ghost"
                  aria-expanded={open}
                  aria-controls={open ? bodyId : undefined}
                  onPress={() => setToggled((t) => ({ ...t, [e.storeId]: !open }))}
                  className="flex h-auto w-full min-w-0 transform-none items-center justify-start gap-[12px] rounded-[12px] bg-transparent px-[4px] py-[16px] text-left text-[length:inherit] leading-[inherit] [font-weight:inherit] whitespace-normal text-inherit outline-none focus-visible:ring-2 focus-visible:ring-primary-500 [&_svg]:m-0"
                >
                  <StoreThumb store={store} />
                  <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                    <b className="truncate text-[15px] font-semibold text-gray-900">{name}</b>
                    <span className="truncate text-[12px] text-gray-500">
                      {store?.area}
                      {` · 설치 ${mdw(installDateFor(s, order))}`}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-[6px]">
                    {!open && fresh > 0 && <FreshChip count={fresh} label={`${name} 새 사진`} unit="장" />}
                    <span className="text-[12px] text-gray-500">
                      {photos.length ? `사진 ${photos.length}장` : "아직 사진 없음"}
                    </span>
                    <ChevronDown
                      aria-hidden
                      className={cn("size-[16px] text-gray-400 transition-transform", open && "rotate-180")}
                    />
                  </span>
                </Button>
                {open && (
                  <div id={bodyId} className="grid grid-cols-3 gap-[8px] px-[4px] pb-[16px] sm:flex sm:pl-[56px]">
                    {steps.map((step) => {
                      const shots = photos.filter((p) => p.step === step);
                      const cover = shots[0];
                      const label = photoStepLabel(step);
                      const date = stepDate(step, order);
                      return (
                        <div key={step} className="flex min-w-0 flex-col gap-[6px] sm:w-[96px]">
                          {cover ? (
                            <Button
                              variant="ghost"
                              aria-label={`${name} ${label} 사진 ${shots.length}장 크게 보기`}
                              onPress={() => setZoom({ store: name, photos: ordered, index: ordered.indexOf(cover) })}
                              className="relative aspect-square h-auto w-full transform-none overflow-hidden rounded-[12px] bg-gray-100 px-0 leading-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-primary-500 [&_svg]:m-0"
                            >
                              <MediaImage
                                src={mediaSrc(cover.url)}
                                alt={`${name} ${label} 사진`}
                                width={120}
                                height={120}
                                className="size-full object-cover"
                              />
                              {shots.some((p) => isFresh(p.id)) && (
                                <span className="absolute top-[6px] left-[6px]">
                                  <FreshChip
                                    count={shots.filter((p) => isFresh(p.id)).length}
                                    label={`${label} 새 사진`}
                                    unit="장"
                                  />
                                </span>
                              )}
                              {shots.length > 1 && (
                                <span className="absolute right-[6px] bottom-[6px] flex items-center gap-[3px] rounded-[8px] bg-[rgba(20,22,28,0.66)] px-[6px] py-[2px] text-[12px] font-semibold text-white">
                                  <Images className="size-[12px]" aria-hidden />
                                  {shots.length}장
                                </span>
                              )}
                            </Button>
                          ) : (
                            <span className="flex aspect-square w-full items-center justify-center rounded-[12px] border border-dashed border-gray-200 px-[6px] text-center text-[12px] break-keep text-gray-400">
                              {date && date > PREVIEW_TODAY ? `${md(date)} 예정` : "아직 없음"}
                            </span>
                          )}
                          <b className={cn("px-[2px] text-[12px] font-semibold", cover ? "text-gray-700" : "text-gray-400")}>
                            {label}
                          </b>
                        </div>
                      );
                    })}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {zoom && (
        <ImageLightbox
          images={zoom.photos.map((p) => p.url)}
          initialIndex={zoom.index}
          captions={zoom.photos.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-[8px]">
              <span className="shrink-0 rounded-[7px] bg-white/15 px-[8px] text-[13px] leading-[24px] font-semibold text-white">
                {photoStepLabel(p.step)}
              </span>
              <span className="text-[14px] leading-[24px] font-medium text-white/90">
                {zoom.store}
                {p.at ? ` · ${kstStamp(p.at)}` : ""}
              </span>
              {isFresh(p.id) && <FreshChip count={1} label="새 사진" unit="장" />}
            </div>
          ))}
          onClose={() => setZoom(null)}
        />
      )}
    </PanelCard>
  );
}

/** 매장 변동 한 줄의 상태 칩 · 오른쪽 칸 이름 — 서버 진행(117)이 있으면 그대로, 예시 콜라보는 대체 · 찾는 중. */
function changeView(x: StoreChange): { state: NonNullable<StoreChange["state"]>; tone: Tone; label: string; side: string } {
  const state = x.state ?? (x.replacement ? "replaced" : "none");
  switch (state) {
    case "proposed":
      return { state, tone: "amber", label: "답변 필요", side: "admix 제안" };
    case "rejected":
      return { state, tone: "gray", label: "거절함", side: "거절한 제안" };
    case "requested":
      return { state, tone: "purple", label: "확정 기다림", side: "확정 요청" };
    case "replaced":
      return { state, tone: "green", label: "대체 완료", side: "대체 매장" };
    case "failed":
      return { state, tone: "gray", label: "다시 찾는 중", side: "대체 매장" };
    default:
      return { state, tone: "gray", label: "찾는 중", side: "대체 매장" };
  }
}

/** onStay — 답하면 기본 탭이 바뀌어(답할 제안이 없어지면 매장 변동이 기본이 아님) 다른 탭으로 넘어가지 않게 이 탭에 묶는다. */
function Changes({ c, onStay }: { c: AdvCollab; onStay: () => void }) {
  const answer = useAnswerStoreChange();
  const [asking, setAsking] = useState<{ change: StoreChange; store: StoreRef; accept: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [undoing, setUndoing] = useState<string | null>(null);
  const [undoAsk, setUndoAsk] = useState<{ change: StoreChange; store: StoreRef } | null>(null);
  const [storeView, setStoreView] = useState<PlanStore | null>(null);
  const run = async () => {
    if (!asking || !c.requestId) return;
    onStay();
    setBusy(true);
    try {
      await answer(c.requestId, asking.change.id, asking.accept ? "accept" : "reject");
      say(
        asking.accept
          ? `${asking.store.name}에 확정 요청을 보냈습니다.`
          : "제안을 거절했습니다. admix가 다른 매장을 찾습니다.",
      );
      setAsking(null);
    } catch (err) {
      say(extractApiError(err) || "답하지 못했습니다. 잠시 뒤 다시 시도해 주시기 바랍니다.");
    } finally {
      setBusy(false);
    }
  };
  // 답 되돌리기 — 거절은 확인 창 없이 바로, 수락(매장에 간 확정 요청을 거둠)은 confirmUndo 창을 거친다.
  const undo = async (x: StoreChange) => {
    if (!c.requestId) return;
    onStay();
    setUndoing(x.id);
    try {
      await answer(c.requestId, x.id, "undo");
      say(x.state === "requested" ? "확정 요청을 거뒀습니다. 다시 답할 수 있습니다." : "거절을 되돌렸습니다. 다시 답할 수 있습니다.");
    } catch (err) {
      say(extractApiError(err) || "되돌리지 못했습니다. 잠시 뒤 다시 시도해 주시기 바랍니다.");
    } finally {
      setUndoing(null);
    }
  };
  return (
    <PanelCard className="gap-[12px] p-[14px] sm:p-[22px]">
      <PanelHead title="매장 변동" />
      {!c.changes.length && <EmptyBox>매장 변동 없음</EmptyBox>}
      {/* 한 건 = 상태 칩 · 때 한 줄 + [진행 불가 매장 · 사유] → [대체 매장 · 할 일] 두 칸(휴대폰은 위아래). */}
      <ul className="flex flex-col empty:hidden">
        {c.changes.map((x, i) => {
          const rep = x.replacementStore ?? (x.replacement ? storeOf(c, x.replacement) : undefined);
          const dropped = x.store ?? storeOf(c, x.storeId);
          const v = changeView(x);
          const showRep = !!rep && v.state !== "none" && v.state !== "failed";
          return (
            <li
              key={x.id}
              className={cn("flex flex-col gap-[10px] py-[16px]", i > 0 && "border-t border-gray-100")}
            >
              <div className="flex items-center justify-between gap-[8px]">
                <StatusChip tone={v.tone}>{v.label}</StatusChip>
                <span className="text-[12px] text-gray-400">
                  {kstStamp(x.at)}
                  {x.timing ? ` · ${x.timing}` : ""}
                </span>
              </div>
              <div className="grid gap-[8px] sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.4fr)]">
                <div className="flex min-w-0 flex-col gap-[10px] rounded-[14px] bg-gray-50 p-[14px]">
                  <span className="text-[12px] font-semibold text-gray-500">진행 불가</span>
                  <div className="flex min-w-0 items-center gap-[10px]">
                    <StoreThumb store={dropped} className="size-[36px] rounded-[10px]" />
                    <span className="truncate text-[14px] font-semibold text-gray-900">{dropped?.name ?? "매장"}</span>
                  </div>
                  <p className="text-[13px] leading-[1.5] break-keep text-gray-600 [overflow-wrap:anywhere]">
                    {x.reason}
                  </p>
                </div>
                <ArrowRight className="size-[16px] self-center text-gray-400 max-sm:mx-auto max-sm:rotate-90" aria-hidden />
                <div
                  className={cn(
                    "flex min-w-0 flex-col gap-[10px] rounded-[14px] p-[14px]",
                    showRep ? "bg-gray-50" : "border border-dashed border-gray-200",
                  )}
                >
                  <span className="text-[12px] font-semibold text-gray-500">{v.side}</span>
                  {showRep && rep ? (
                    <div className="flex min-w-0 items-center justify-between gap-[12px] max-sm:flex-col max-sm:items-stretch">
                      <div className="flex min-w-0 items-center gap-[10px]">
                        <StoreThumb store={rep} className="size-[36px] rounded-[10px]" />
                        <div className="flex min-w-0 flex-col">
                          <Link
                            onPress={() =>
                              setStoreView({ id: rep.id, name: rep.name, area: rep.area, grade: rep.grade, fee: rep.fee })
                            }
                            className="self-start truncate text-[14px] font-semibold text-gray-900 no-underline data-[hovered=true]:underline"
                          >
                            {rep.name}
                          </Link>
                          <span className="truncate text-[12px] text-gray-500">
                            {rep.area} · {(() => {
                              const a = storeAmountOf(c, rep).amount;
                              return a ? wonText(a) : "금액 협의";
                            })()}
                          </span>
                        </div>
                      </div>
                      {v.state === "proposed" && (
                        <div className="flex shrink-0 gap-[6px] max-sm:justify-end">
                          <Button
                            size="sm"
                            variant="tertiary"
                            className="h-[36px] rounded-[14px] px-[14px] text-[13px] font-semibold"
                            onPress={() => setAsking({ change: x, store: rep, accept: false })}
                          >
                            거절
                          </Button>
                          <Button
                            size="sm"
                            className="h-[36px] rounded-[14px] bg-primary-500 px-[14px] text-[13px] font-semibold text-white"
                            onPress={() => setAsking({ change: x, store: rep, accept: true })}
                          >
                            수락
                          </Button>
                        </div>
                      )}
                      {v.state === "rejected" && (
                        <Button
                          size="sm"
                          variant="tertiary"
                          isDisabled={undoing === x.id}
                          className="h-[36px] shrink-0 rounded-[14px] px-[14px] text-[13px] font-semibold max-sm:self-end"
                          onPress={() => void undo(x)}
                        >
                          <RotateCcw className="size-[14px]" aria-hidden />
                          되돌리기
                        </Button>
                      )}
                      {v.state === "requested" && (
                        <div className="flex shrink-0 items-center gap-[10px] max-sm:justify-between">
                          {x.replacementDue && (
                            <span className="text-[13px] text-gray-500">{kstStamp(x.replacementDue)}까지 확정</span>
                          )}
                          <Button
                            size="sm"
                            variant="tertiary"
                            isDisabled={undoing === x.id}
                            className="h-[36px] rounded-[14px] px-[14px] text-[13px] font-semibold"
                            onPress={() => setUndoAsk({ change: x, store: rep })}
                          >
                            <RotateCcw className="size-[14px]" aria-hidden />
                            되돌리기
                          </Button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-[13px] leading-[1.5] break-keep text-gray-500">
                      {v.state === "failed" && rep ? `${rep.name} 확정 안 됨 · ` : ""}admix가 대체 매장을 찾고 있습니다.
                    </p>
                  )}
                  {v.state === "rejected" && (
                    <p className="text-[12px] text-gray-400">admix가 다른 매장을 찾고 있습니다.</p>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {storeView && <PlanStoreDetail store={storeView} onClose={() => setStoreView(null)} />}
      <ConfirmModal
        isOpen={!!asking}
        onOpenChange={(o) => !o && setAsking(null)}
        title={
          asking?.accept
            ? `${asking.store.name}에 확정 요청을 보내시겠습니까?`
            : `${asking?.store.name ?? "이 매장"} 제안을 거절하시겠습니까?`
        }
        kind={asking?.accept ? "대체 매장 수락" : "대체 매장 거절"}
        confirmLabel={asking?.accept ? "확정 요청 보내기" : "거절"}
        danger={!asking?.accept}
        isDisabled={busy}
        example={false}
        onConfirm={() => void run()}
      >
        {asking?.accept ? (
          <p>
            매장이 3일 안에 확정하면{" "}
            {(asking.change.store ?? storeOf(c, asking.change.storeId))?.name ?? "진행 불가 매장"} 대신 함께합니다.
          </p>
        ) : (
          <>
            <p>admix가 다른 매장을 찾아 다시 제안합니다.</p>
            <p>다른 매장이 오기 전까지는 거절을 되돌릴 수 있습니다.</p>
          </>
        )}
      </ConfirmModal>
      <ConfirmModal
        isOpen={!!undoAsk}
        onOpenChange={(o) => !o && setUndoAsk(null)}
        title={`${undoAsk?.store.name ?? "이 매장"}에 보낸 확정 요청을 거두시겠습니까?`}
        kind="확정 요청 되돌리기"
        icon={RotateCcw}
        confirmLabel="되돌리기"
        isDisabled={!!undoing}
        example={false}
        onConfirm={() => {
          const x = undoAsk?.change;
          setUndoAsk(null);
          if (x) void undo(x);
        }}
      >
        <p>제안은 다시 답 기다림으로 돌아갑니다.</p>
        <p>매장이 이미 확정했으면 되돌릴 수 없습니다.</p>
      </ConfirmModal>
    </PanelCard>
  );
}

/** 신청 한 건의 열쇠 — 취소했다 다시 신청하면 신청한 때가 달라 다시 새 신청. */
const applicantKey = (e: { storeId: string; appliedAt: string }) => `${e.storeId}@${e.appliedAt}`;
const SEEN_EVENT = "admix:adv-seen-applicants";
const seenKeyOf = (id: string) => `admix:adv-seen-applicants:${id}`;
function readSeen(id: string) {
  try {
    return localStorage.getItem(seenKeyOf(id)) ?? "";
  } catch {
    return "";
  }
}
/** 이 콜라보에서 본 신청(매장 탭을 연 때까지) — 서버 렌더 · 읽기 전엔 null(N을 띄우지 않는다). */
function useSeenApplicants(id: string) {
  const raw = useSyncExternalStore(
    (cb) => {
      window.addEventListener(SEEN_EVENT, cb);
      window.addEventListener("storage", cb);
      return () => {
        window.removeEventListener(SEEN_EVENT, cb);
        window.removeEventListener("storage", cb);
      };
    },
    () => readSeen(id),
    () => null,
  );
  return useMemo(() => {
    if (raw === null) return null;
    try {
      return new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set<string>();
    }
  }, [raw]);
}
function markApplicantsSeen(id: string, keys: string[]) {
  const raw = readSeen(id);
  let prev: string[] = [];
  try {
    prev = raw ? (JSON.parse(raw) as string[]) : [];
  } catch {}
  const next = [...new Set([...prev, ...keys])];
  if (next.length === prev.length) return;
  try {
    localStorage.setItem(seenKeyOf(id), JSON.stringify(next));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(SEEN_EVENT));
}

/** 이 콜라보에서 본 설치 · 점검 사진 id — 진행 현황 탭을 떠날 때 남긴다. 서버 렌더 · 읽기 전엔 null(N을 띄우지 않는다). */
const SEEN_PHOTOS_EVENT = "admix:adv-seen-photos";
const seenPhotosKeyOf = (id: string) => `admix:adv-seen-photos:${id}`;
function readSeenPhotos(id: string) {
  try {
    return localStorage.getItem(seenPhotosKeyOf(id)) ?? "";
  } catch {
    return "";
  }
}
function useSeenPhotos(id: string) {
  const raw = useSyncExternalStore(
    (cb) => {
      window.addEventListener(SEEN_PHOTOS_EVENT, cb);
      window.addEventListener("storage", cb);
      return () => {
        window.removeEventListener(SEEN_PHOTOS_EVENT, cb);
        window.removeEventListener("storage", cb);
      };
    },
    () => readSeenPhotos(id),
    () => null,
  );
  return useMemo(() => {
    if (raw === null) return null;
    try {
      return new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set<string>();
    }
  }, [raw]);
}
function markPhotosSeen(id: string, ids: string[]) {
  const raw = readSeenPhotos(id);
  let prev: string[] = [];
  try {
    prev = raw ? (JSON.parse(raw) as string[]) : [];
  } catch {}
  const next = [...new Set([...prev, ...ids])];
  if (next.length === prev.length) return;
  try {
    localStorage.setItem(seenPhotosKeyOf(id), JSON.stringify(next));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(SEEN_PHOTOS_EVENT));
}

function Detail({ c, from }: { c: AdvCollab; from?: AdvFrom }) {
  const router = useRouter();
  const nextUi = useUiMode() === "next";
  const [tab, setTab] = useState<Tab | null>(null);
  const infoRef = useRef<HTMLElement>(null);
  const [dialog, setDialog] = useState<"proceed" | "cancel" | "decline" | "withdraw" | null>(null);
  const [excluding, setExcluding] = useState<string | null>(null);
  // 확정 요청 취소도 서버에 남긴다(104) — 매장은 신청으로 돌아가 제휴사 화면에도 신청으로 보인다.
  const applicantAction = useApplicantAction();
  const [excludeBusy, setExcludeBusy] = useState(false);
  const exclude = async () => {
    if (!excluding) return;
    const name = storeOf(c, excluding)?.name ?? "매장";
    setExcludeBusy(true);
    try {
      await applicantAction(c, excluding, "exclude");
      setExcluding(null);
      say(`${name}에 보낸 확정 요청을 취소했습니다.`);
    } catch (err) {
      say(extractApiError(err) || "취소하지 못했습니다. 잠시 뒤 다시 시도해 주시기 바랍니다.");
    } finally {
      setExcludeBusy(false);
    }
  };
  // 기획안 탭 동작을 아래 줄에서 부른다(11-26) — 고치는 동안엔 줄 버튼을 숨긴다.
  const planRef = useRef<PlanReviewHandle>(null);
  const [planEditing, setPlanEditing] = useState(false);
  // 의뢰 취소는 서버에도 남긴다(084) — 지우지 않고 "취소"로, 어드민 콜라보 의뢰에도 보인다(11-12 사용자).
  const rememberSent = useRememberSentRequest();
  const [withdrawing, setWithdrawing] = useState(false);
  const withdraw = async () => {
    if (c.requestId) {
      setWithdrawing(true);
      try {
        rememberSent(await partnersApi.cancelCollabRequest(c.requestId));
      } catch (err) {
        say(extractApiError(err) || "의뢰를 취소하지 못했습니다. 잠시 뒤 다시 시도해 주시기 바랍니다.");
        return;
      } finally {
        setWithdrawing(false);
      }
    }
    advActions.withdrawRequest(c.id);
    setDialog(null);
    say("의뢰를 취소했습니다. 내 콜라보에 취소 내역으로 남습니다.");
  };
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [report, setReport] = useState<ReportKind | null>(null);
  // 계약서(110) — 진행 확정은 서버에 남겨 광고주 · 매장 계약서를 연다. 확정하면 계약서 작성 화면으로 넘어간다(12-01 사용자).
  const contract = useMyContract(c.requestId, isLive(c));
  const contractActions = useMyContractActions(c.requestId);
  const contractHref = `/partners/collabs/${encodeURIComponent(c.id)}/contract`;
  // 서버 거래(진행 답 · 진행 확정 · 계약서 · 입금 · 제작)를 이 탭에도 — 다른 탭 · 기기 · 어드민이 바꾼 것도 따라온다.
  useEffect(() => {
    if (contract.data) advActions.syncDeals([contract.data]);
  }, [contract.data]);
  const proceed = async () => {
    if (c.requestId) {
      try {
        advActions.syncDeals([await contractActions.proceed.mutateAsync()]);
      } catch (err) {
        say(extractApiError(err) || "진행을 확정하지 못했습니다. 잠시 뒤 다시 시도해 주시기 바랍니다.");
        return;
      }
      setDialog(null);
      say("진행을 확정했습니다. 이제 계약서를 보내 주시기 바랍니다.");
      router.push(contractHref);
      return;
    }
    // 예시 콜라보는 이 탭에서만(계산서 바로 발행).
    advActions.proceed(c.id);
    setDialog(null);
    setTab("cost");
    say("진행을 확정했습니다. 집행비용이 발행됐고, 정한 기한까지 입금하면 준비가 시작됩니다.");
  };
  // 목표 미달 "이대로 진행" · 캠페인 취소 · 콜라보 취소 — 서버 의뢰면 서버에 남겨 어드민 · 매장 화면도 따라온다(12-01).
  const decide = async () => {
    if (c.requestId) {
      try {
        advActions.syncDeals([await contractActions.decide.mutateAsync()]);
      } catch (err) {
        say(extractApiError(err) || "답을 남기지 못했습니다. 잠시 뒤 다시 시도해 주시기 바랍니다.");
        return;
      }
    } else advActions.decide(c.id, "proceed");
    say("이대로 진행합니다. 이제 매장을 확정할 수 있습니다.");
  };
  const cancelCampaign = async (done: string) => {
    if (c.requestId) {
      try {
        await contractActions.cancel.mutateAsync();
      } catch (err) {
        say(extractApiError(err) || "취소하지 못했습니다. 잠시 뒤 다시 시도해 주시기 바랍니다.");
        return;
      }
    }
    // 환불액 · 매장 줄 정리는 이 탭 계산(cancelCollab)으로 — 서버엔 취소한 때가 남는다.
    advActions.cancel(c.id);
    setDialog(null);
    say(done);
  };

  const s = scheduleOf(c);
  const p = phaseOf(s);
  const live = isLive(c);
  const cancelled = c.status === "cancelled";
  // 승인 전(검토 중 · 보완 요청)에 취소한 의뢰 — 매장 · 비용 · 문서가 없어 의뢰 내용 탭만 보인다.
  const cancelledBeforeApproval = cancelled && !c.approvedAt;
  const st = statsOf(c);
  const cost = costOf(c);
  // 아래 고정 줄도 지금 상황과 같게 — 모집을 다시 열었으면(111) 계약 · 입금 줄 대신 모집 단계.
  const pay = stagePaymentOf(c);
  const canProceed = canConfirmProceed(c);
  const todo = todoOf(c);
  const reports = reportsOf(c);
  const ready = reports.filter((r) => r.ready);
  const confirmedCount = st.confirmed;
  // 확정 매장이 목표보다 적다 — 진행 확정 창이 한 번 더 묻는다.
  const short = confirmedCount < c.targetStores;
  // 목표보다 적게 신청했는데 진행 여부를 아직 안 답했다 — 캠페인명 밑에서 묻고, 그 전엔 확정 버튼을 잠근다(12-01 사용자).
  const deciding = needsDecision(c);
  const refund = c.billing ? refundFor(c.billing, previewNow()) : null;
  // admix와 기획안이 오갔으면(085) "기획안" 탭 — 확정 전엔 기획안부터 연다.
  const planBlock = c.plan?.rounds.length ? c.plan : null;
  // 진행 확정 전 · 진행 확정 뒤 모집을 다시 연 동안(111)은 아직 차례가 아닌 탭(계산서 · 문서 · 매장 변동)을 잠근다.
  // 문서(보고서) · 매장 변동에 이미 내용이 있으면(예시 데이터) 연다. 잠긴 탭을 보고 있었으면 기본 탭으로.
  // 취소한 콜라보는 환불 · 위약금을 봐야 해서 모집 기간이어도 열어 둔다.
  const gated = !c.billing || (!cancelled && isMatchingPhase(c));
  // admix 제작 탭 — 제작 항목이 있는 서버 의뢰만.
  const makeNeeded = !!c.requestId && !!c.billing?.production?.needed;
  // 진행 현황 탭 — 확정 매장의 설치 · 점검 사진. 진행 확정 뒤 확정 매장이 있거나 올린 사진이 있을 때만.
  const photoIds = c.entries.filter((e) => e.status === "confirmed").flatMap((e) => (e.photos ?? []).map((p) => p.id));
  const progressShown = photoIds.length > 0 || (!!c.billing && st.confirmed > 0);
  const tabLocked = (t: Tab) =>
    gated &&
    (t === "cost" ||
      t === "make" ||
      (t === "progress" && !photoIds.length) ||
      (t === "documents" && !ready.length) ||
      (t === "changes" && !c.changes.length));
  // 잠긴 탭 안내 — PC는 Tooltip, 휴대폰은 Popover. HeroUI 비활성 탭은 올림 · 누름까지 막아 안내를 못 띄워서, 잠긴 탭은 흐린 모양만 입히고 고르기만 막는다(LockedButton 과 같은 방식).
  const isDesktop = useIsDesktop();
  const lockAnchor = useRef<Element | null>(null);
  const tabEls = useRef<Partial<Record<Tab | TabGroup, Element | null>>>({});
  // RAC Tab 은 aria-disabled 를 넘기지 않아 잠긴 탭은 안내 문구를 설명(aria-describedby)으로 붙인다.
  const lockTextId = useId();
  const [lockHint, setLockHint] = useState<"tooltip" | "popover" | null>(null);
  const lockText = cancelled
    ? "진행 확정 전 취소로 내용 없음"
    : c.billing
      ? "모집이 다시 마감되면 열림"
      : "진행 확정 후 열림";
  // admix가 제안한 대체 매장(117) 중 답하지 않은 것 — 매장 변동 탭 · 진행 중 묶음에 표시하고 먼저 연다.
  const pendingProposals = c.changes.filter((x) => x.state === "proposed").length;
  // 처음 여는 탭 — 상태에 맞는 묶음: 의뢰 · 기획안 검토 중(모집 시작 전 포함)은 시작 전, 매장 모집부터 진행까지는 진행 중,
  // 콜라보가 끝나면 문서/결과. 진행 중 안에서는 모집 중(진행 확정 전)이면 매장 모집, 그 뒤엔 답할 대체 매장 제안이 있으면 매장 변동,
  // 입금 전이면 집행비용, 제작이 남았으면 admix 제작, 사진이 있으면 진행 현황, 그 밖엔 매장 모집.
  const defaultTab: Tab =
    planBlock && (c.status === "returned" || c.status === "requested")
      ? "plan"
      : cancelledBeforeApproval
        ? "overview"
        : cancelled
          ? c.billing
            ? "cost"
            : "stores"
          : !live || p === "upcoming"
            ? "overview"
            : (p === "removal" || p === "done") && !tabLocked("documents")
              ? "documents"
              : gated || !c.billing
                ? "stores"
                : pendingProposals
                ? "changes"
                : !c.billing.paidAt
                ? "cost"
                : makeNeeded && !c.billing.production?.doneAt
                  ? "make"
                  : photoIds.length
                    ? "progress"
                    : "stores";
  const current: Tab = (tab && !tabLocked(tab) ? tab : null) ?? defaultTab;

  const goBack = () => {
    leaveRef.current();
    if (!from) router.push(advListHref());
    else if (openedHere()) router.push(ADV_FROM[from]);
    else router.back();
  };

  // 의뢰 내용은 늘 마지막 차수 기준 — 기획안을 확정하기 전엔 "현재", 확정한 뒤엔 "최종"(12-01 사용자 "탭 이름을 현재 의뢰 내용,
  // 최종 의뢰 내용 이런 식으로"). 처음 낸 의뢰서는 기획안 탭 "1차 의뢰서"에서 본다.
  const overviewLabel = c.status === "approved" || c.plan?.confirmedAt || c.approvedAt ? "최종 의뢰 내용" : "현재 의뢰 내용";
  const tabs: [Tab, string, number?][] = [
    ["overview", overviewLabel],
    ["plan", "기획안", planBlock?.rounds.length],
    ["schedule", "일정"],
    // 12-01 사용자 "신청 매장과 확정 매장을 합쳐주고, 비용을 따로 분리해 줘".
    ["stores", "매장 모집", st.applied],
    ["cost", "집행비용"],
    ...(makeNeeded ? [["make", "admix 제작", c.billing?.production?.items?.length] as [Tab, string, number?]] : []),
    ["progress", "진행 현황"],
    ["documents", "문서", ready.length + (c.billing && !c.billing.pendingNotice ? 1 : 0)],
    ["changes", "매장 변동", c.changes.length],
  ];
  // 새로 신청한 매장 — 매장 탭 숫자 옆 빨간 N, 매장 탭을 열면 없어진다(12-01 사용자). 본 신청은 이 브라우저에 남긴다.
  const seenApplicants = useSeenApplicants(c.id);
  const freshApplicants =
    seenApplicants === null
      ? 0
      : c.entries.filter((e) => e.status === "applied" && !seenApplicants.has(applicantKey(e))).length;
  useEffect(() => {
    if (current === "stores") markApplicantsSeen(c.id, c.entries.map(applicantKey));
  }, [current, c.id, c.entries]);
  // 새로 올라온 설치 · 점검 사진 — 진행 현황 탭 · 진행 중 묶음 옆 빨간 N, 탭을 떠나면 없어진다.
  const seenPhotos = useSeenPhotos(c.id);
  const freshPhotos = seenPhotos === null ? 0 : photoIds.filter((id) => !seenPhotos.has(id)).length;
  // 보는 동안은 사진마다 N을 그대로 두고, 다른 탭으로 옮기거나 화면을 닫을 때 본 것으로 남긴다.
  const photoKey = photoIds.join(",");
  const prevTab = useRef<Tab>(current);
  useEffect(() => {
    if (prevTab.current === "progress" && current !== "progress")
      markPhotosSeen(c.id, photoKey.split(",").filter(Boolean));
    prevTab.current = current;
  }, [current, c.id, photoKey]);
  const leaveRef = useRef(() => {});
  useEffect(() => {
    leaveRef.current = () => {
      if (current === "progress") markPhotosSeen(c.id, photoKey.split(",").filter(Boolean));
    };
  });
  useEffect(() => {
    const leave = () => leaveRef.current();
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, []);
  const shownTabs = tabs.filter(([t]) =>
    t === "plan"
      ? !!planBlock
      : t === "progress"
        ? progressShown && !cancelledBeforeApproval && (live || cancelled)
        : t === "overview" || t === "schedule" || (!cancelledBeforeApproval && (live || cancelled)),
  );
  const groupTabs = (g: TabGroup) => shownTabs.filter(([t]) => GROUP_OF[t] === g);
  const shownGroups = TAB_GROUPS.filter(([g]) => groupTabs(g).length);
  const currentGroup = GROUP_OF[current];
  // 지금 상황에 해당하는 묶음 — 처음 여는 탭의 묶음. 새 UI는 다른 묶음을 보고 있어도 이 묶음 이름을 굵고 진하게.
  const nowGroup = GROUP_OF[defaultTab];
  const groupLocked = (g: TabGroup) => groupTabs(g).every(([t]) => tabLocked(t));
  // 묶음을 다시 고르면 그 묶음에서 마지막에 본 탭으로(없거나 잠겼으면 첫 탭).
  const lastSub = useRef<Partial<Record<TabGroup, Tab>>>({});
  useEffect(() => {
    lastSub.current[GROUP_OF[current]] = current;
  }, [current]);
  const openGroup = (g: TabGroup) => {
    const open = groupTabs(g)
      .map(([t]) => t)
      .filter((t) => !tabLocked(t));
    const last = lastSub.current[g];
    const next = last && open.includes(last) ? last : open[0];
    if (next) setTab(next);
  };
  const subTabs = groupTabs(currentGroup);

  // 의뢰 취소 — 검토 중이거나 admix 기획안이 왔을 때. 아래 줄 대신 회원 탈퇴처럼 오른쪽 아래 작은 글자 링크로(11-26 사용자).
  const canWithdraw = c.status === "requested" || (c.status === "returned" && !!planBlock);

  // 아래 고정 줄 — 지금 할 일 하나.
  let bar: ReactNode = null;
  if (c.status === "returned" && planBlock)
    // 기획안을 고치는 동안엔 줄째 띄우지 않는다(12-01 사용자 "기획안 고치기 눌렀을 때는 이거 띄우지 말아줘") — 예전엔 제목만 남겼다.
    bar = planEditing ? null : (
      // 설명 줄은 뺐다(11-18 사용자). 의뢰 취소 대신 다시 고치기 · 이대로 확정(11-26 사용자) — 누르면 기획안 탭으로 가서 마지막 차수에 한다.
      // 제목은 차수 번호로(11-26 사용자 "2차 기획안이 도착했어요" — 예전 "admix 기획안이 왔어요").
      <ActionBar title={`${roundNo(latestRound(planBlock))}차 기획안 도착`}>
        <Button
          onPress={() => {
            setTab("plan");
            planRef.current?.edit();
          }}
          className={BAR_GHOST}
        >
          <MaskIcon src="/icons/square-pen.svg" className="size-[16px]" />
          다시 고치기
        </Button>
        <Button
          onPress={() => {
            setTab("plan");
            planRef.current?.confirm();
          }}
          className={BAR_BUTTON}
        >
          <MaskIcon src="/icons/square-check.svg" className="size-[16px]" />
          이대로 확정
        </Button>
      </ActionBar>
    );
  else if (c.status === "requested" && planBlock)
    // 기획안이 오간 뒤엔 의뢰서를 통째로 고치지 않는다 — admix 기획안이 오면 기획안 탭에서 항목별로 고친다.
    bar = (
      // 설명 줄 "검토 중에는 의뢰를 취소할 수 있어요"는 뺐다(11-27 사용자) — 의뢰 취소는 오른쪽 아래 작은 링크.
      <ActionBar title="고친 기획안 admix 검토 중">
        {current !== "plan" && (
          <Button onPress={() => setTab("plan")} className={BAR_BUTTON}>
            기획안 보기
            <ArrowRight className="size-[16px]" />
          </Button>
        )}
      </ActionBar>
    );
  else if (c.status === "returned")
    bar = (
      <ActionBar title="admix 보완 요청 있음" sub={c.reviewNote}>
        <Button onPress={() => router.push(`${ADV_NEW_HREF}?edit=${c.id}`)} className={BAR_BUTTON}>
          <Pencil className="size-[16px]" />
          보완해서 다시 보내기
        </Button>
      </ActionBar>
    );
  else if (c.status === "requested")
    bar = (
      <ActionBar title="admix 의뢰 검토 중" sub="검토 중에는 의뢰를 고치거나 취소할 수 있습니다">
        <Button onPress={() => router.push(`${ADV_NEW_HREF}?edit=${c.id}`)} className={BAR_BUTTON}>
          <MaskIcon src="/icons/square-pen.svg" className="size-[16px]" />
          의뢰 고치기
        </Button>
      </ActionBar>
    );
  else if (deciding)
    // 목표 미달일 때 그래도 진행할지(12-01 사용자) — 위 카드로 묻다가 아래 고정 줄로 옮겼다("아래 플로팅을 저걸로 할까?").
    // 진행하면 확정 버튼 잠금이 풀리고 이 줄은 진행 확정 줄로 바뀐다. 캠페인 취소는 확인 창 뒤 취소.
    // 설명 줄("목표 N곳 중 N곳이 신청했어요 …")은 사용자가 뺐다. 휴대폰은 제목이 길어 버튼을 아래 줄로(stack).
    bar = (
      <ActionBar
        icon={<CircleAlert className="size-[20px] max-sm:size-[18px]" />}
        // 아이콘은 주황(12-01 사용자 "주황 또는 빨강으로 할까?" — 오류가 아닌 주의라 주황, 빨강은 캠페인 취소를 재촉하는 느낌).
        // 판이 다크 모드에서도 어두워 같은 값.
        iconClassName="bg-orange-400/15 text-orange-400 dark:bg-orange-400/15"
        stack
        title={
          <>
            {/* 휴대폰에선 "그래도 / 진행할까요?"로 끊기지 않게 문장마다 줄을 나눈다. */}
            목표 매장을 채우지 못했습니다. <br className="sm:hidden" />
            그래도 진행하시겠습니까?
          </>
        }
      >
        <Button onPress={() => setDialog("decline")} className={BAR_GHOST}>
          캠페인 취소
        </Button>
        <Button onPress={() => void decide()} isDisabled={contractActions.decide.isPending} className={BAR_BUTTON}>
          이대로 진행
        </Button>
      </ActionBar>
    );
  else if (canProceed)
    bar = (
      <ActionBar
        title={`확정 매장 ${confirmedCount}곳, ${wonText(withVat(cost.confirmed))}(부가세 포함)`}
        sub={c.requestId ? "진행을 확정하면 admix가 집행비용과 입금 기한을 적은 계약서를 보내 드립니다." : "진행을 확정하면 집행비용이 발행됩니다"}
      >
        <Button onPress={() => setDialog("proceed")} className={BAR_BUTTON}>
          <MaskIcon src="/icons/square-check.svg" className="size-[16px]" />
          진행 확정
        </Button>
      </ActionBar>
    );
  else if (pay === "contract" && c.billing) {
    // 계약서(110) — admix가 보내기 전엔 알림만, 광고주가 보낼 차례면 "계약서 작성", admix 확인 중엔 계약서 보기만.
    const step = contractStepOf(c.billing);
    bar =
      step === "preparing" ? (
        <ActionBar title="admix 계약서 준비 중" sub="집행비용과 입금 기한을 적어 보내 드립니다" />
      ) : step === "sign" ? (
        <ActionBar
          title="계약서를 보내 주시기 바랍니다"
          sub={`${mdw(kstDate(c.billing.dueAt))}까지 ${wonText(withVat(c.billing.amount))} 입금 · 서명 · 날인해 스캔본으로 올리거나 원본으로 전해 주시기 바랍니다`}
        >
          <Button onPress={() => router.push(contractHref)} className={BAR_BUTTON}>
            <FileText className="size-[16px]" />
            계약서 작성
          </Button>
        </ActionBar>
      ) : (
        <ActionBar
          title="admix 계약서 확인 중"
          sub={`확인되면 ${mdw(kstDate(c.billing.dueAt))}까지 ${wonText(withVat(c.billing.amount))} 입금해 주시기 바랍니다`}
        >
          <Button onPress={() => router.push(contractHref)} className={BAR_GHOST}>
            <FileText className="size-[16px]" />
            계약서 보기
          </Button>
        </ActionBar>
      );
  }
  else if (pay === "awaiting" && c.billing)
    bar = (
      <ActionBar
        title={`${mdw(kstDate(c.billing.dueAt))}까지 ${wonText(withVat(c.billing.amount))} 입금`}
        sub={c.billing.account ? accountText(c.billing.account) : "입금 확인 후 준비 시작"}
      >
        <Button onPress={() => setInvoiceOpen(true)} className={BAR_BUTTON}>
          <FileText className="size-[16px]" />
          집행비용 보기
        </Button>
      </ActionBar>
    );
  else if (pay === "overdue")
    bar = (
      <ActionBar title="입금 기한 지남" sub="위약금이 생기고 진행이 멈췄습니다 — admix에 연락해 주시기 바랍니다">
        {/* 대화는 없앴다(11-09 사용자) — admix 고객센터 1:1 문의로. */}
        <Button onPress={() => router.push("/contact")} className={BAR_BUTTON}>
          문의하기
        </Button>
      </ActionBar>
    );
  // 진행 여부(decide)는 캠페인명 밑에서 바로 묻는다 — 신청 매장으로 보내는 줄은 검토(review) 때만.
  else if (todo?.kind === "review" && current !== "stores")
    bar = (
      <ActionBar title={todo.text} sub={`${mdw(s.reviewEnd)}까지 검토`}>
        <Button onPress={() => setTab("stores")} className={BAR_BUTTON}>
          신청 매장 보기
          <ArrowRight className="size-[16px]" />
        </Button>
      </ActionBar>
    );
  else if (todo?.kind === "change" && current !== "changes")
    bar = (
      <ActionBar title={todo.text} sub="수락하면 그 매장에 확정 요청이 갑니다">
        <Button onPress={() => setTab("changes")} className={BAR_BUTTON}>
          매장 변동 보기
          <ArrowRight className="size-[16px]" />
        </Button>
      </ActionBar>
    );
  else if (todo?.kind === "report" && ready.length)
    bar = (
      <ActionBar title={todo.text}>
        <Button onPress={() => setReport(ready[ready.length - 1].kind)} className={BAR_BUTTON}>
          <FileText className="size-[16px]" />
          보고서 보기
        </Button>
      </ActionBar>
    );

  const exStore = excluding ? storeOf(c, excluding) : undefined;
  // 검토 · 매장 변동 줄은 그 탭을 열면 내려간다 — 탭에 따라 지금 상황 설명이 생겼다 없어지지 않게 이 둘은 설명을 가리지 않는다.
  const barFollowsTab = todo?.kind === "review" || todo?.kind === "change";

  return (
    // 새 UI는 남는 높이까지 채워 아래 고정 줄(ActionBar)이 짧은 화면에서도 맨 아래에 선다.
    <div className={cn("flex flex-col gap-[16px] pb-[24px]", nextUi && "flex-1")}>
      {/* 오른쪽의 "제작형 · 모집 14일" 글은 11-12 사용자가 뺐다 — 의뢰 내용에 같은 값이 있다. */}
      <div className="flex items-center">
        <Button size="sm" variant="ghost" onPress={goBack} className="-ml-[8px] font-semibold text-gray-500">
          <ArrowLeft className="size-[16px]" />
          {from ? "뒤로가기" : "목록으로"}
        </Button>
      </div>

      <header className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-[14px] gap-y-[12px] sm:gap-x-[18px] sm:gap-y-[10px]">
        <BrandAvatar
          src={c.brandImage}
          name={c.brand}
          className="size-[52px] rounded-[16px] border border-gray-200 bg-surface text-[28px] sm:row-span-2 sm:size-[64px] sm:rounded-[20px] sm:text-[34px]"
        />
        <div className="flex min-w-0 flex-col gap-[4px] max-sm:self-center">
          <p className="text-[14px] font-semibold text-gray-700">{c.brand}</p>
          <h1 className="text-[20px] leading-[1.3] font-bold break-keep text-gray-900 sm:text-[26px]">{c.title || "제목 없는 의뢰"}</h1>
        </div>
        {c.summary && (
          <p className="col-span-2 w-fit max-w-full rounded-[18px] rounded-tl-[6px] bg-surface px-[14px] py-[9px] text-[14px] leading-[1.55] break-keep text-gray-700 shadow-[0_1px_3px_rgba(16,24,40,0.06)] ring-1 ring-gray-200 sm:col-span-1 sm:col-start-2">
            <span aria-hidden className="mr-[3px] font-bold text-primary-400">
              “
            </span>
            {c.summary}
            <span aria-hidden className="ml-[3px] font-bold text-primary-400">
              ”
            </span>
          </p>
        )}
      </header>

      {/* 머리 · 지금 상황 · 콜라보 정보 사이 구분선은 뺐다(11-12 사용자 "구분선 없애줘") — 여백으로만 띄운다. */}
      <div className="py-[2px] sm:py-[6px]">
        <StatusPanel c={c} showSub={!bar || barFollowsTab} />
      </div>

      {(canProceed || c.billing) && (
        <ProceedCard
          c={c}
          locked={deciding}
          onProceed={() => setDialog("proceed")}
          contract={contract.data}
          onOpenMake={
            c.requestId && c.billing?.production?.needed
              ? () => {
                  setTab("make");
                  infoRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                }
              : undefined
          }
        />
      )}

      <section ref={infoRef} className="flex scroll-mt-[16px] flex-col gap-[14px]">
        <SectionHead icon="/icons/open-folder.svg" title="콜라보 정보" />
        {/* 묶음 줄 — 휴대폰은 새로고침 버튼 옆 남는 폭을 채운다. */}
        <div className="flex items-center gap-[8px]">
          <Tabs
            selectedKey={currentGroup}
            onSelectionChange={(k) => {
              const g = k as TabGroup;
              if (!groupLocked(g)) return openGroup(g);
              if (!isDesktop) {
                lockAnchor.current = tabEls.current[g] ?? null;
                setLockHint("popover");
              }
            }}
            className="min-w-0 max-sm:flex-1"
          >
            <Tabs.ListContainer className="w-fit min-w-0 max-w-full overflow-x-auto rounded-[17px] max-sm:w-full">
              <Tabs.List aria-label="콜라보 정보 묶음">
                {shownGroups.map(([g, label]) => {
                  const locked = groupLocked(g);
                  const inside = groupTabs(g);
                  // 탭이 하나뿐인 묶음(문서/결과)은 그 탭 숫자를 묶음에.
                  const count = inside.length === 1 ? inside[0][2] : undefined;
                  const fresh = g === "running" && freshApplicants > 0 && current !== "stores";
                  const asked = g === "running" && pendingProposals > 0 && current !== "changes";
                  const shot = g === "running" && freshPhotos > 0 && current !== "progress";
                  return (
                    <Tabs.Tab
                      key={g}
                      id={g}
                      ref={(el: Element | null) => {
                        tabEls.current[g] = el;
                      }}
                      aria-describedby={locked ? lockTextId : undefined}
                      onHoverStart={
                        locked && isDesktop
                          ? (e) => {
                              lockAnchor.current = e.target;
                              setLockHint("tooltip");
                            }
                          : undefined
                      }
                      onHoverEnd={locked ? () => setLockHint((h) => (h === "tooltip" ? null : h)) : undefined}
                      className={cn(
                        "gap-[5px] rounded-[13px] whitespace-nowrap max-sm:flex-1 max-sm:px-[10px] max-sm:text-[13px]",
                        locked && "cursor-not-allowed opacity-[var(--disabled-opacity)]",
                      )}
                    >
                      {nextUi && g === nowGroup ? <b className="font-bold text-gray-900">{label}</b> : label}
                      {!!count && <span className="opacity-60">{count}</span>}
                      {fresh ? (
                        <FreshChip count={freshApplicants} />
                      ) : asked ? (
                        <FreshChip count={pendingProposals} label="답할 대체 매장 제안" unit="건" />
                      ) : (
                        shot && <FreshChip count={freshPhotos} label="새 설치 · 점검 사진" unit="장" />
                      )}
                      <Tabs.Indicator className="rounded-[13px]" />
                    </Tabs.Tab>
                  );
                })}
              </Tabs.List>
            </Tabs.ListContainer>
          </Tabs>
          <span id={lockTextId} hidden>
            {lockText}
          </span>
          {/* 잠긴 탭 안내 — 올리거나 누른 탭 자리(lockAnchor)에 붙는다. 화살표는 LockedButton 과 같게. */}
          <Tooltip isOpen={lockHint === "tooltip"} onOpenChange={(o) => !o && setLockHint(null)} delay={0} closeDelay={0}>
            <Tooltip.Content triggerRef={lockAnchor} placement="top" showArrow>
              <Tooltip.Arrow />
              {lockText}
            </Tooltip.Content>
          </Tooltip>
          <Popover isOpen={lockHint === "popover"} onOpenChange={(o) => !o && setLockHint(null)}>
            <ExternalTrigger />
            <Popover.Content triggerRef={lockAnchor} placement="top" offset={10} className="max-w-[260px] rounded-[14px]">
              <Popover.Arrow />
              <Popover.Dialog aria-label="탭 안내" className="px-[12px] py-[9px] text-[13px] leading-[1.5] break-keep text-gray-800 outline-none">
                {lockText}
              </Popover.Dialog>
            </Popover.Content>
          </Popover>
          <RefreshButton requestId={c.requestId} />
        </div>
        <Tabs
          variant="secondary"
          // 새 UI — 작은 탭이 하나뿐이라 탭 줄을 숨긴 묶음(문서/결과)은 카드가 흰 판과 섞여 그 자리가 빈 탭 줄처럼 보여, 패널 위 여백을 뺀다.
          className={cn(nextUi && subTabs.length < 2 && "[&>[role=tabpanel]]:pt-0")}
          selectedKey={current}
          onSelectionChange={(k) => {
            const t = k as Tab;
            if (!tabLocked(t)) return setTab(t);
            // 휴대폰 — 잠긴 탭을 누르면 Popover(Tab 은 onPress 를 넘기지 않아 고르기 신호로 받는다).
            if (!isDesktop) {
              lockAnchor.current = tabEls.current[t] ?? null;
              setLockHint("popover");
            }
          }}
        >
          {/* 묶음 안 작은 탭 — 하나뿐이면 숨긴다(지금 탭이 목록에 있어야 패널이 그대로 이어진다).
              묶음이 바뀌면 줄만 새로 그린다 — 밑줄이 다른 묶음 탭 자리에서 옮겨 오다 멈추지 않게(패널은 그대로). */}
          <Tabs.ListContainer key={currentGroup} className={cn("overflow-x-auto", subTabs.length < 2 && "hidden")}>
            <Tabs.List aria-label={TAB_GROUPS.find(([g]) => g === currentGroup)?.[1]}>
              {subTabs.map(([id, label, count]) => {
                const locked = tabLocked(id);
                return (
                  <Tabs.Tab
                    key={id}
                    id={id}
                    ref={(el: Element | null) => {
                      tabEls.current[id] = el;
                    }}
                    aria-describedby={locked ? lockTextId : undefined}
                    onHoverStart={
                      locked && isDesktop
                        ? (e) => {
                            lockAnchor.current = e.target;
                            setLockHint("tooltip");
                          }
                        : undefined
                    }
                    onHoverEnd={locked ? () => setLockHint((h) => (h === "tooltip" ? null : h)) : undefined}
                    className={cn(
                      "w-auto flex-none gap-[5px] px-[12px] text-[14px] whitespace-nowrap max-sm:px-[10px] max-sm:text-[13px]",
                      locked && "cursor-not-allowed opacity-[var(--disabled-opacity)]",
                    )}
                  >
                    {label}
                    {!!count && <span className="opacity-60">{count}</span>}
                    {id === "stores" && freshApplicants > 0 && current !== "stores" && (
                      <FreshChip count={freshApplicants} />
                    )}
                    {id === "changes" && pendingProposals > 0 && current !== "changes" && (
                      <FreshChip count={pendingProposals} label="답할 대체 매장 제안" unit="건" />
                    )}
                    {id === "progress" && freshPhotos > 0 && current !== "progress" && (
                      <FreshChip count={freshPhotos} label="새 설치 · 점검 사진" unit="장" />
                    )}
                    <Tabs.Indicator />
                  </Tabs.Tab>
                );
              })}
            </Tabs.List>
          </Tabs.ListContainer>
          {/* 탭 패널 기본 여백(좌우 · 아래 8px)은 뺐다(12-01 사용자 "여백 없애줘!") — 카드가 탭 줄 · 진행 확정 카드와 같은 줄에 선다. */}
          <Tabs.Panel id="overview" className="px-0 pb-0 pt-[14px]">
            <Overview c={c} title={overviewLabel} />
          </Tabs.Panel>
          {planBlock && (
            // 다른 탭에서도 줄 버튼이 부를 수 있게 늘 붙여 두고 숨긴다(고치던 내용도 탭을 오가도 남는다).
            <Tabs.Panel id="plan" shouldForceMount className="px-0 pb-0 pt-[14px] data-[inert=true]:hidden">
              <AdvPlanReview c={c} block={planBlock} ref={planRef} onEditingChange={setPlanEditing} />
            </Tabs.Panel>
          )}
          <Tabs.Panel id="schedule" className="px-0 pb-0 flex flex-col gap-[16px] pt-[14px]">
            <ScheduleTab c={c} />
            <DelayRequest c={c} />
          </Tabs.Panel>
          <Tabs.Panel id="stores" className="px-0 pb-0 pt-[14px]">
            <Stores c={c} locked={deciding} onExclude={setExcluding} />
          </Tabs.Panel>
          <Tabs.Panel id="cost" className="px-0 pb-0 pt-[14px]">
            <Cost c={c} onInvoice={() => setInvoiceOpen(true)} />
          </Tabs.Panel>
          {makeNeeded && (
            <Tabs.Panel id="make" className="px-0 pb-0 pt-[14px]">
              <Make requestId={c.requestId} />
            </Tabs.Panel>
          )}
          <Tabs.Panel id="progress" className="px-0 pb-0 pt-[14px]">
            <Progress c={c} />
          </Tabs.Panel>
          <Tabs.Panel id="documents" className="px-0 pb-0 pt-[14px]">
            <Documents c={c} onInvoice={() => setInvoiceOpen(true)} onReport={setReport} />
          </Tabs.Panel>
          <Tabs.Panel id="changes" className="px-0 pb-0 pt-[14px]">
            <Changes c={c} onStay={() => setTab("changes")} />
          </Tabs.Panel>
        </Tabs>
      </section>

      {canWithdraw && (
        // 회원 탈퇴(ProfileView)와 같은 모양 — 눈에 띄지 않게 작은 밑줄 글자. 자세한 안내는 확인창에서.
        <div className="flex justify-end px-[4px]">
          <Button
            variant="ghost"
            onPress={() => setDialog("withdraw")}
            className="h-auto transform-none rounded-none bg-transparent px-0 text-[12px] leading-[inherit] [font-weight:inherit] text-gray-400 underline underline-offset-[3px] transition-colors hover:text-gray-600 sm:text-[13px]"
          >
            의뢰 취소
          </Button>
        </div>
      )}

      {bar}

      <ConfirmModal
        isOpen={dialog === "proceed"}
        onOpenChange={(o) => !o && setDialog(null)}
        // 목표 매장 수를 못 채웠으면 그래도 진행할지 묻는다(12-01 사용자 "목표 매장만큼 안 채워졌는데도 진행할 거냐고 물어봐 줘").
        title={short ? "목표를 다 채우지 못했는데 진행하시겠습니까?" : "진행을 확정하시겠습니까?"}
        kind="진행 확정"
        icon={CircleCheck}
        confirmLabel="진행 확정"
        isDisabled={contractActions.proceed.isPending}
        onConfirm={() => void proceed()}
        example={!c.requestId}
      >
        {short && (
          <p className="text-[15px] text-gray-900">
            목표 {c.targetStores}곳 중 <b>{confirmedCount}곳</b>이 확정했습니다.
          </p>
        )}
        <p className="text-[15px] text-gray-900">
          확정 매장{" "}
          <b>
            {confirmedCount}곳 · {wonText(cost.confirmed)}
          </b>
        </p>
        {/* 확정 뒤 흐름 · 취소 기준 — 줄마다 이름 | 짧은 문장. */}
        <dl className="mt-[4px] grid grid-cols-[auto_minmax(0,1fr)] gap-x-[14px] gap-y-[8px] rounded-[14px] bg-gray-50 px-[16px] py-[14px] text-[13px] leading-[1.55] dark:bg-gray-100">
          {[
            ...(c.requestId
              ? [
                  ["계약서", "admix가 금액 · 입금 기한을 적어 보냅니다."],
                  ["입금", `계약서를 받은 날부터 ${PAYMENT_NOTICE_DAYS}일 안입니다. 넘기면 위약금이 생깁니다.`],
                  ["준비", "서명한 계약서를 보내고 입금하면 시작합니다."],
                ]
              : [
                  ["집행비용", "확정과 함께 발행됩니다."],
                  ["입금", "admix와 정한 기한까지입니다. 넘기면 위약금이 생깁니다."],
                  ["준비", "입금하면 시작합니다."],
                ]),
            [
              "취소",
              `매장들과의 약속이라 ${CANCEL_HALF_REFUND_DAYS}일 안엔 50%를 빼고 환불합니다. 그 뒤엔 admix와 협의합니다.`,
            ],
          ].map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="font-semibold text-gray-500">{k}</dt>
              <dd className="text-gray-800">{v}</dd>
            </div>
          ))}
        </dl>
      </ConfirmModal>

      {/* 진행 확정 뒤 콜라보 취소 창 — 지금은 여는 버튼이 없다(취소는 어드민에서). */}
      <ConfirmModal
        isOpen={dialog === "cancel"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="콜라보를 취소하시겠습니까?"
        kind="콜라보 취소"
        confirmLabel="취소 확정"
        danger
        isDisabled={contractActions.cancel.isPending}
        onConfirm={() => void cancelCampaign("콜라보를 취소했습니다. 확정 매장에는 admix가 안내하고, 환불은 기준에 따라 처리합니다.")}
      >
        <p>
          확정 매장 {confirmedCount}곳에는 admix가 취소를 안내합니다(매장 책임 없음).{" "}
          {refund !== null
            ? `입금액의 50%를 공제한 ${wonText(refund)}을 환불합니다.`
            : `진행 확정 ${CANCEL_HALF_REFUND_DAYS}일이 지나 환불은 admix와 협의합니다.`}
        </p>
        <p>확정 뒤 취소는 브랜드 신뢰도에 남습니다.</p>
      </ConfirmModal>

      <ConfirmModal
        isOpen={dialog === "decline"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="캠페인을 취소하시겠습니까?"
        confirmLabel="캠페인 취소"
        danger
        isDisabled={contractActions.cancel.isPending}
        onConfirm={() => void cancelCampaign("캠페인을 취소했습니다. 내 콜라보에 취소 내역으로 남습니다.")}
      >
        <p>진행을 확정하기 전이라 비용은 들지 않습니다.</p>
        {st.confirmed + st.requested > 0 && <p>확정 요청을 보낸 매장에는 admix가 취소를 안내합니다.</p>}
        <p>취소한 캠페인은 내 콜라보에 취소 내역으로 남습니다.</p>
      </ConfirmModal>

      <ConfirmModal
        isOpen={dialog === "withdraw"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="의뢰를 취소하시겠습니까?"
        confirmLabel="의뢰 취소"
        danger
        isDisabled={withdrawing}
        example={!c.requestId}
        onConfirm={() => void withdraw()}
      >
        <p>admix 검토 전이라 비용은 들지 않습니다.</p>
        <p>취소한 의뢰는 내 콜라보에 취소 내역으로 남고, 다시 의뢰하려면 새로 작성해야 합니다.</p>
      </ConfirmModal>

      <ConfirmModal
        isOpen={!!excluding}
        onOpenChange={(o) => !o && setExcluding(null)}
        title={`${exStore?.name ?? "이 매장"}에 보낸 확정 요청을 취소하시겠습니까?`}
        kind="확정 요청 취소"
        confirmLabel="취소"
        danger
        isDisabled={excludeBusy}
        example={!c.requestId}
        onConfirm={() => void exclude()}
      >
        <p>취소하면 보낸 확정 요청을 거둡니다. 매장은 신청한 상태로 돌아갑니다.</p>
      </ConfirmModal>

      <InvoiceModal c={c} isOpen={invoiceOpen} onOpenChange={setInvoiceOpen} />
      <ReportModal c={c} kind={report} onOpenChange={(o) => !o && setReport(null)} />
    </div>
  );
}

export function AdvCollabDetail({ id, from }: { id: string; from?: string }) {
  const state = useAdvState();
  const c = state.collabs.find((x) => x.id === id);
  // 다른 탭 · 다시 로그인해 이 탭에 없으면 서버 의뢰를 받아 올 때까지 기다린다(11-12).
  const synced = useAdvServerSync();
  const known = from && Object.hasOwn(ADV_FROM, from) ? (from as AdvFrom) : undefined;
  if (!c && !synced) return <LoadingState />;
  if (!c) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-[12px] text-center">
        <p className="text-[15px] font-semibold text-gray-900">찾는 콜라보 없음</p>
        <Link href="/partners/collabs" className="text-[14px] font-semibold">
          내 콜라보로
        </Link>
      </div>
    );
  }
  return <Detail key={c.id} c={c} from={known} />;
}
