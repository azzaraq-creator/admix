"use client";

import {
  Button,
  Chip,
  ComboBox,
  Link as HeroLink,
  Input,
  ListBox,
  Modal,
  Tabs,
  TextArea,
} from "@heroui/react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Phone,
  Trash2,
  X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { ConfirmDocDialog } from "@/app/(client)/partners/_components/workspace/ConfirmDocModal";
import { HeroSelect } from "@/app/admin/(main)/media/_components/heroFields";
import { AdminPanel } from "@/components/admin/AdminPanel";
import { MaskIcon } from "@/components/common/MaskIcon";
import { LoadingState } from "@/components/common/RouteStates";
import {
  CommonTable,
  type TableColumn,
} from "@/components/common/Table/CommonTable";
import {
  useAddCollabNotice,
  useAddParticipant,
  useAdminCollab,
  useAdminCollabProgress,
  useAdminConfirmDoc,
  useCancelCollab,
  useDeleteCollabNotice,
  useDeleteParticipantPhoto,
  useDropParticipant,
  useEditStoreChange,
  useProposeReplacement,
  usePublishParticipantPhoto,
  useUpdateParticipant,
  useUploadParticipantPhoto,
} from "@/hooks/adminCollab";
import { useAdminPartnersStores } from "@/hooks/adminPartners";
import { useAdminContracts, useAdminDeals } from "@/hooks/collabContract";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useLinkedParam } from "@/hooks/useLinkedParam";
import { useSonner } from "@/hooks/useSonner";
import {
  COLLAB_STATUS_LABEL,
  COLLAB_TYPE_LABEL,
  dotDate,
  dotDateTime,
  ITEM_PREP_LABEL,
  PARTICIPANT_STATUS_LABEL,
  PHOTO_STEP_LABEL,
  PHOTO_STEPS,
  STANDING_LABEL,
} from "@/lib/adminCollab";
import { extractApiError } from "@/lib/apiError";
import { isOptimizable, mediaSrc } from "@/lib/media";
import type {
  AdminCollabDetail,
  AdminCollabParticipant,
  AdminPartnersStore,
  AdminStoreChange,
  CollabPhotoStep,
  CollabVisit,
  ParticipantStatus,
} from "@/lib/partners";
import { visitDaysOf, visitParts, visitWithinDays } from "@/lib/collabVisit";
import { addDays, periodDays, todayKst } from "@/lib/partnersPreview";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";

import {
  CollabPageHead,
  CollabSection,
  DateRange,
  DayText,
  NewMark,
  ParticipantChip,
  PhaseChip,
  TestChip,
} from "../../_components/collabUi";
import {
  COLLAB_STAGES,
  STAGE_OF_PHASE,
  collabsHref,
} from "../../_components/collabStage";
import {
  DEAL_WHO_LABEL,
  TODO_TAB_LABEL,
  admixTodosOf,
  dealTodoCount,
  dealTurnsOf,
  type TodoKind,
  type TodoTab,
} from "../../_components/dealTurns";
import { productionHref } from "../../production/_components/makeState";
import { PhotoGrid } from "../../_components/PhotoGrid";
import { CollabRequestDocView } from "../../collab-requests/_components/CollabRequestDocView";
import { CollabReportPanel } from "../../results/_components/CollabReportView";
import { CollabContractsSection } from "./CollabContractsSection";
import { CollabRemovalButton } from "./CollabRemovalDialog";
import { CollabVisitButton } from "./CollabVisitDialog";
import { ProceedControl } from "./ProceedControl";
import { RecruitControl, confirmStateOf, defaultDueDate, recruitStateOf } from "./RecruitControl";
import { useCollabDateEdit } from "./useCollabDateEdit";

/**
 * 상세 탭 — 개요 | 다섯 단계(의뢰서 → 매장 모집 → 계약 · 준비 → 진행 → 결과) | 광고주 기록.
 * 콜라보 하나의 처음부터 끝까지를 이 화면에서 본다. 처음엔 지금 단계 탭, 주소 ?tab= 로 남겨 돌아와도 보던 탭이 열린다.
 */
const DETAIL_TABS = [
  "overview",
  "request",
  "recruit",
  "prepare",
  "run",
  "result",
  "log",
] as const;
type DetailTab = (typeof DETAIL_TABS)[number];
/** 예전 탭 주소(슬랙 알림 · 북마크) — 그 일이 있는 단계 탭으로. */
const LEGACY_TAB: Record<string, DetailTab> = {
  stores: "recruit",
  deal: "prepare",
  production: "prepare",
  field: "run",
  notices: "run",
};

/** 콜라보 상세 — 일정 · 참여 매장(확정 요청 · 대리 확정 · 사진 · 재입고) · 공지. */
export function CollabDetailView({ id }: { id: string }) {
  const router = useRouter();
  const { data, isLoading, isError } = useAdminCollab(id);
  if (isLoading) return <LoadingState />;
  if (isError || !data)
    return (
      <div className="flex flex-col items-center gap-[12px] py-[80px]">
        <p className="text-sm text-disabled">콜라보를 찾을 수 없습니다.</p>
        <Button
          variant="tertiary"
          onPress={() => router.push("/admin/collab/collabs")}
        >
          목록
        </Button>
      </div>
    );
  return <Detail collab={data} />;
}

function Detail({ collab: c }: { collab: AdminCollabDetail }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const q = searchParams.get("tab");
  // 설치 · 진행 표는 확정 매장이 있을 때만.
  const hasField = c.participants.some((p) => p.status === "confirmed");
  const ended = c.phase === "done" || c.phase === "cancelled";
  const cancelled = c.status === "cancelled";
  const nowStage = STAGE_OF_PHASE[c.phase];
  const asked = q ? (LEGACY_TAB[q] ?? q) : null;
  const tab: DetailTab = DETAIL_TABS.includes(asked as DetailTab)
    ? (asked as DetailTab)
    : nowStage;
  const setTab = (next: DetailTab) => {
    const sp = new URLSearchParams(searchParams.toString());
    if (next === nowStage) sp.delete("tab");
    else sp.set("tab", next);
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  // 지금 할 일 — 목록 "admix 할 일"과 같은 줄(끝나지 않은 콜라보만). 단계 탭 숫자도 이 줄 수.
  const { data: contracts } = useAdminContracts(c.id);
  const { data: progress } = useAdminCollabProgress();
  const { data: deals } = useAdminDeals();
  const progressRow = progress?.find((x) => x.id === c.id);
  const deal = deals?.items.find((d) => d.collabId === c.id);
  const todos =
    progressRow && !cancelled ? admixTodosOf(progressRow, todayKst(), deal) : [];
  const waiting =
    deal && !ended
      ? dealTurnsOf(deal)
          .filter((t) => !t.todo)
          .map((t) => `${DEAL_WHO_LABEL[t.who]} · ${t.text}`)
      : [];
  // 끝난 콜라보는 진행 목록에 없어 탭 숫자를 콜라보 값으로 센다.
  const todoOf = (t: TodoTab) => {
    if (cancelled) return 0;
    if (progressRow) return todos.filter((x) => x.tab === t).length;
    if (t === "recruit") return (c.storeChanges ?? []).filter(needsReproposal).length;
    if (t === "prepare") return dealTodoCount(contracts);
    return c.photoReview ? 1 : 0;
  };
  const nowIndex = COLLAB_STAGES.findIndex((s) => s.key === nowStage);
  const tabs: {
    id: DetailTab;
    label: string;
    todo?: number;
    now?: boolean;
    future?: boolean;
    sep?: boolean;
  }[] = [
    { id: "overview", label: "개요" },
    ...COLLAB_STAGES.map((s, i) => ({
      id: s.key,
      label: s.label,
      todo:
        s.key === "recruit" || s.key === "prepare" || s.key === "run"
          ? todoOf(s.key)
          : 0,
      now: s.key === nowStage,
      future: i > nowIndex,
      sep: i === 0,
    })),
    { id: "log", label: "광고주 기록", sep: true },
  ];
  const cancel = useCancelCollab();
  const { confirm, alert, confirmDialog } = useAdminConfirm();
  const { success } = useSonner();
  const brandSrc = c.brandImageUrl ? mediaSrc(c.brandImageUrl) : null;

  // 광고주 대신 취소 — 지우지 않고 상태만 취소(확정 매장이 있어도 된다). 닫는 버튼은 "취소하기"와 헷갈리지 않게 "닫기".
  const handleCancel = async () => {
    const ok = await confirm({
      title: "콜라보를 취소할까요?",
      description: (
        <div className="flex flex-col gap-[12px] whitespace-normal">
          <p>
            참여 기록 · 사진 · 진행 안내는 그대로 남고 상태만 취소로 바뀌어요.
          </p>
          <p className="rounded-[12px] bg-gray-50 px-[14px] py-[12px]">
            확정한 매장의 회원에게 광고주가 콜라보를 취소했다고 메일 · 카카오톡으로
            바로 알려요.
          </p>
        </div>
      ),
      confirmText: "취소하기",
      cancelText: "닫기",
      destructive: true,
    });
    if (!ok) return;
    try {
      await cancel.mutateAsync(c.id);
      success("콜라보를 취소했어요.");
    } catch (err) {
      await alert({
        title: "취소하지 못했어요",
        description: extractApiError(err),
        confirmText: "확인",
      });
    }
  };

  // 모집 관리 · 진행 확정은 설치 전까지 — 설치를 시작한 뒤엔 모집을 바꿀 일이 없다.
  const beforeInstall = !ended && c.phase !== "running";
  const panelClass =
    "flex flex-col gap-[20px] px-0 pt-[16px] pb-0 md:gap-[24px] md:pt-[20px]";

  return (
    <div className="flex flex-col gap-[20px] md:gap-[24px]">
      {/* 머리 · 탭 · 지금 할 일은 결과 보고서 인쇄(PDF로 저장)에서 빠진다. */}
      <div className="flex flex-col gap-[20px] md:gap-[24px] print:hidden">
      {/* 뒤로가기는 "콜라보 진행" 목록의 이 콜라보 단계 탭. */}
      <Link
        href={collabsHref(nowStage)}
        className="flex w-fit items-center gap-[2px] text-sm font-medium text-tone-4a5565 hover:text-black"
      >
        <ChevronLeft className="size-[16px]" />
        콜라보 진행
      </Link>

      <CollabPageHead
        title={
          <span className="flex items-center gap-[12px]">
            {brandSrc && (
              <span className="relative size-[44px] shrink-0 overflow-hidden rounded-[10px] bg-zinc-100">
                <Image
                  src={brandSrc}
                  alt=""
                  fill
                  sizes="44px"
                  unoptimized={!isOptimizable(brandSrc)}
                  className="object-cover"
                />
              </span>
            )}
            <span className="flex min-w-0 flex-col">
              <span className="text-sm font-medium text-disabled">
                {c.brandName}
              </span>
              {/* 단계 · 상태 칩은 캠페인명 바로 오른쪽(11-26 사용자: "Chip이 캠페인명 우측에 오게"). */}
              <span className="flex flex-wrap items-center gap-x-[8px] gap-y-[4px]">
                {c.title}
                {/* 단계 칩 하나만 — 비공개 · 취소는 단계에도 같은 이름이라 공개 상태 칩을 따로 두면 두 번 뜬다(12-01 사용자 "취소 Chip이 2개가 떠"). */}
                <PhaseChip phase={c.phase} />
                {c.testUsers && <TestChip />}
              </span>
              {c.testUsers && (
                <span className="text-xs font-medium text-disabled">
                  {`받는 회원 ${c.testUsers
                    .map((u) => `${u.name ?? u.email}(${u.partnerCode ?? "-"})`)
                    .join(", ")}에게만 보이고 알림이 가요.`}
                </span>
              )}
            </span>
          </span>
        }
      >
        {/* 수정은 흰 바탕 · 테두리 없이. 모집 관리 · 진행 확정은 매장 모집 탭에. */}
        <Button
          size="sm"
          variant="outline"
          onPress={() => router.push(`/admin/collab/collabs/${c.id}/edit`)}
          className="border-0 [--button-bg:var(--color-surface)]"
        >
          수정
        </Button>
        {!cancelled && (
          <Button
            size="sm"
            variant="danger-soft"
            onPress={handleCancel}
            isDisabled={cancel.isPending}
          >
            취소하기
          </Button>
        )}
      </CollabPageHead>

      {/* 지금 할 일 · 기다리는 중 — 탭 위, 어느 탭을 보든 먼저 보이게. */}
      {(todos.length > 0 || waiting.length > 0) && (
        <TodoStrip
          todos={todos}
          waiting={waiting}
          // 제작 시작은 제작 과정 상세에서 — 나머지는 그 단계 탭으로.
          onTodo={(t) =>
            t.kind === "production" ? router.push(productionHref(c.id)) : setTab(t.tab)
          }
        />
      )}
      </div>

      <Tabs
        selectedKey={tab}
        onSelectionChange={(key) => setTab(String(key) as DetailTab)}
      >
        <Tabs.ListContainer className="w-fit max-w-full overflow-x-auto rounded-[17px] print:hidden">
          <Tabs.List aria-label="콜라보 상세">
            {tabs.map((t) => (
              <Tabs.Tab
                key={t.id}
                id={t.id}
                className={cn(
                  "gap-[4px] whitespace-nowrap rounded-[13px]",
                  // 아직 오지 않은 단계는 옅게 — 눌러 볼 수는 있다.
                  t.future && tab !== t.id && "text-disabled",
                )}
              >
                {/* 개요 | 단계 | 광고주 기록 사이에만 세로선. */}
                {t.sep && <Tabs.Separator />}
                {/* 지금 단계 — 이름 앞 작은 점(강조는 은은하게). */}
                {t.now && (
                  <span aria-hidden className="size-[6px] shrink-0 rounded-full bg-primary-500" />
                )}
                {t.label}
                {t.now && <span className="sr-only">(지금 단계)</span>}
                {!!t.todo && (
                  <Chip
                    size="sm"
                    aria-label={`admix 할 일 ${t.todo}건`}
                    className="h-[18px] min-w-[18px] justify-center rounded-full bg-primary-400 px-[5px] text-[11px] leading-none font-bold text-white"
                  >
                    {t.todo}
                  </Chip>
                )}
                <Tabs.Indicator className="rounded-[13px]" />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel id="overview" className={panelClass}>
          <InfoSection c={c} />
        </Tabs.Panel>
        <Tabs.Panel id="request" className={panelClass}>
          {c.requestId ? (
            <CollabRequestDocView id={c.requestId} embedded />
          ) : (
            <StageNote>의뢰서 없이 만든 콜라보예요.</StageNote>
          )}
        </Tabs.Panel>
        <Tabs.Panel id="recruit" className={panelClass}>
          <RecruitSection c={c} canControl={beforeInstall} />
          <ParticipantsSection c={c} />
        </Tabs.Panel>
        <Tabs.Panel id="prepare" className={panelClass}>
          {/* 계약서 · 입금만 — admix 제작은 "admix 제작" 메뉴의 제작 과정에서 본다(지금 할 일 "제작 시작"도 그리로). */}
          <CollabContractsSection c={c} />
        </Tabs.Panel>
        <Tabs.Panel id="run" className={panelClass}>
          {hasField ? (
            <FieldSection c={c} />
          ) : (
            <StageNote>매장을 확정하면 여기서 설치 · 점검 사진 · 철수를 챙겨요.</StageNote>
          )}
          <NoticesSection c={c} />
        </Tabs.Panel>
        <Tabs.Panel id="result" className={panelClass}>
          {ended ? (
            <CollabReportPanel c={c} />
          ) : (
            <StageNote>콜라보가 끝나면 여기서 결과 보고서를 보고 PDF로 저장해요.</StageNote>
          )}
        </Tabs.Panel>
        <Tabs.Panel id="log" className={panelClass}>
          <AdvertiserLogSection c={c} />
        </Tabs.Panel>
      </Tabs>
      {confirmDialog}
    </div>
  );
}

/** 작은 이름표 — 13~14px 짙은 회색(11-30 사용자 "글씨가 작고 흐려" — 예전 옅은 회색). */
const LABEL = "text-[14px] font-medium text-tone-4a5565";

/** 아직 오지 않은 단계 · 없는 내용 안내 — 흰 카드 한 장에 글 한 줄. */
function StageNote({ children }: { children: ReactNode }) {
  return (
    <AdminPanel>
      <p className="py-[32px] text-center text-sm text-disabled">{children}</p>
    </AdminPanel>
  );
}

/** 지금 할 일 · 기다리는 중 — 탭 바로 아래. 할 일을 누르면 처리할 단계 탭으로. */
function TodoStrip({
  todos,
  waiting,
  onTodo,
}: {
  todos: { text: string; tab: TodoTab; kind: TodoKind }[];
  waiting: string[];
  onTodo: (todo: { tab: TodoTab; kind: TodoKind }) => void;
}) {
  return (
    <AdminPanel contentClassName="gap-0">
      <dl className="flex flex-col gap-[8px]">
        {todos.length > 0 && (
          <div className="flex flex-col gap-[6px] sm:flex-row sm:items-start sm:gap-[12px]">
            {/* 눈에 살짝 띄게 — 이름만 보라 글자 · 굵게, 할 일 글자는 한 단계 크게(색 띠 · 아이콘 없이). */}
            <dt className="shrink-0 text-[14px] font-bold text-primary-800 sm:w-[84px] sm:pt-[6px]">
              지금 할 일
            </dt>
            <dd className="flex min-w-0 flex-wrap gap-[6px]">
              {todos.map((t) => (
                <Button
                  key={t.text}
                  size="sm"
                  variant="tertiary"
                  onPress={() => onTodo(t)}
                  className="text-[14px] font-semibold text-black"
                >
                  {t.text}
                  <span className="font-medium text-tone-4a5565">
                    {t.kind === "production" ? "admix 제작" : TODO_TAB_LABEL[t.tab]}
                  </span>
                  <ChevronRight className="size-[14px] text-tone-4a5565" />
                </Button>
              ))}
            </dd>
          </div>
        )}
        {waiting.length > 0 && (
          <div className="flex flex-col gap-[2px] sm:flex-row sm:gap-[12px]">
            <dt className={cn(LABEL, "shrink-0 sm:w-[84px]")}>기다리는 중</dt>
            <dd className="flex min-w-0 flex-col gap-[2px] text-[14px] text-tone-4a5565">
              {waiting.map((w) => (
                <span key={w}>{w}</span>
              ))}
            </dd>
          </div>
        )}
      </dl>
    </AdminPanel>
  );
}

/** 이름 | 값 한 줄 — 선 · 칸 없이 간격만. */
function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[112px_minmax(0,1fr)] gap-x-[16px] py-[7px]">
      <dt className={LABEL}>{label}</dt>
      <dd className="min-w-0 text-[15px] leading-[1.55] break-keep whitespace-pre-line text-black">
        {children}
      </dd>
    </div>
  );
}

/** 콜라보 내용 한 묶음 — 왼쪽 세로 칸에 묶음 이름, 오른쪽에 이름 | 값 줄. 휴대폰은 묶음 이름이 위로. */
function InfoGroup({
  title,
  desc,
  children,
}: {
  title: string;
  desc?: string;
  children: ReactNode;
}) {
  return (
    <section className="grid grid-cols-1 gap-x-[16px] gap-y-[4px] py-[16px] first:pt-0 last:pb-0 md:grid-cols-[120px_minmax(0,1fr)]">
      <div className="flex flex-wrap items-baseline gap-x-[6px] gap-y-[2px] md:flex-col md:py-[7px]">
        <h3 className="text-[15px] font-bold text-black">{title}</h3>
        {desc && (
          <p className="text-[13px] font-medium text-tone-4a5565">{desc}</p>
        )}
      </div>
      <dl className="flex min-w-0 flex-col">{children}</dl>
    </section>
  );
}

/**
 * 일정 · 내용 — 왼쪽에 콜라보 내용 카드 하나(기본 정보 → 콜라보 기본안 → 매장 운영, 칸 이름은 콜라보 수정 화면 그대로),
 * 오른쪽 좁은 칸에 한눈에 볼 것(매장 현황 숫자 · 일정 목록). 휴대폰은 오른쪽 칸이 먼저.
 * (2026-11-30 사용자 "분류별로 나눠서 보기 쉽게" → 같은 날 "보기 어려워 · 글씨가 작고 흐려 · 칸이 많아 복잡해 · 배치가 헷갈려":
 * 카드 다섯 개 · 테두리 숫자 칸 · 가로 단계 줄 대신 카드 셋, 칸 · 테두리 없이 글자를 크고 진하게.
 * 왼쪽은 소제목 셋 → "좀 더 분리해서" 카드 셋 → "카드로 분리하지 말고" 카드 하나 + 묶음 이름 세로 칸 · 가로선.)
 */
function InfoSection({ c }: { c: AdminCollabDetail }) {
  const n = c.counts;
  const today = todayKst();
  const { pencil, dateDialog } = useCollabDateEdit(c);
  const due = c.confirmDue
    ? dotDateTime(c.confirmDue).slice(0, 10).replaceAll(".", "-")
    : defaultDueDate(c.recruitEnd, c.installDate);
  const kstDay = (iso: string) => dotDateTime(iso).slice(0, 10).replaceAll(".", "-");
  // 실제로 일어난 날이 먼저 — 일찍 마감했으면 모집은 그날 끝나고, 진행을 확정했으면 확정 기한 대신 확정한 때.
  const closedOn = c.recruitClosedAt ? kstDay(c.recruitClosedAt) : null;
  const recruitEnd = closedOn && closedOn < c.recruitEnd ? closedOn : c.recruitEnd;
  const proceedOn = c.proceededAt ? kstDay(c.proceededAt) : null;
  // 확정을 기한 전에 마감했으면(121) 그날까지.
  const confirmClosedOn = c.confirmClosedAt ? kstDay(c.confirmClosedAt) : null;
  const confirmEnd = confirmClosedOn && confirmClosedOn < due ? confirmClosedOn : due;
  const len = periodDays(c.startDate, c.endDate);
  // 설치 · 철수는 방문 안내를 따라간다(어드민 달력과 같은 기준) — 확정 매장이 모두 방문 안내를 받았으면 그 기한들만.
  const confirmed = c.participants.filter((p) => p.status === "confirmed");
  const visitDays = (ats: (string | undefined)[], planned: string[]) => [
    ...visitDaysOf(
      ats.filter((at): at is string => !!at),
      confirmed.length,
      planned,
    ),
  ].sort();
  const plannedInstall: string[] = [];
  for (
    let d = c.installDate;
    d <= (c.startDate > c.installDate ? addDays(c.startDate, -1) : c.installDate);
    d = addDays(d, 1)
  )
    plannedInstall.push(d);
  const installDays = visitDays(
    confirmed.map((p) => p.installVisit?.at),
    plannedInstall,
  );
  const removalDays = visitDays(
    confirmed.map((p) => p.removalVisit?.at),
    [c.removalDate],
  );
  const removed = confirmed.filter((p) => p.removedAt).length;
  // at 시작일 · end 끝날 — 끝난 단계는 옅게, 지금 단계는 진하게 + "지금"(11-30 사용자 "UI가 너무 다 똑같으니까 보기 안 좋아").
  const steps: { label: string; at: string; end: string; value: ReactNode }[] = [
    {
      label: "매장 모집",
      at: c.recruitStart,
      end: recruitEnd,
      // 기간이 남아도 마감했으면(진행 확정 · 어드민) 마감 시각을 옆에.
      value: (
        <>
          <DateRange a={c.recruitStart} b={c.recruitEnd} />
          {c.recruitClosedAt && (
            <span className="ml-[6px] font-medium text-tone-4a5565">
              {recruitStateOf(c)}
            </span>
          )}
          {pencil("recruit", "모집 기간")}
        </>
      ),
    },
    c.proceededAt && proceedOn
      ? {
          label: "진행 확정",
          at: proceedOn,
          end: proceedOn,
          value: (
            <>
              <DayText d={proceedOn} /> {dotDateTime(c.proceededAt).slice(11, 16)}
            </>
          ),
        }
      : {
          label: "최종 확정 기한",
          at: confirmEnd,
          end: confirmEnd,
          // 날짜만 — 그날 밤 12시까지. 마감했으면 마감 시각을 옆에.
          value: (
            <>
              <DayText d={due} />
              {c.confirmClosedAt && (
                <span className="ml-[6px] font-medium text-tone-4a5565">
                  {confirmStateOf(c)}
                </span>
              )}
              {pencil("confirmDue", "최종 확정 기한")}
            </>
          ),
        },
    {
      label: "설치",
      at: installDays[0],
      end: installDays[installDays.length - 1],
      value: (
        <>
          <DaysText days={installDays} />
          {pencil("install", "설치일")}
        </>
      ),
    },
    {
      label: "콜라보 진행",
      at: c.startDate,
      end: c.endDate,
      value: (
        <>
          <DateRange a={c.startDate} b={c.endDate} />
          <span className="ml-[6px] font-medium text-tone-4a5565">{len}일</span>
          {pencil("period", "콜라보 기간")}
        </>
      ),
    },
    ...(c.checks.length
      ? [
          {
            label: "점검일",
            at: c.checks[0].date,
            end: c.checks[c.checks.length - 1].date,
            value: c.checks.map((k, i) => (
              <span key={k.date}>
                {i > 0 && <span className="text-gray-500"> · </span>}
                <DayText d={k.date} />
              </span>
            )),
          },
        ]
      : []),
    {
      label: "철수",
      at: removalDays[0],
      end: removalDays[removalDays.length - 1],
      // 철수를 기록한 매장이 있으면 몇 곳 끝났는지 옆에.
      value: (
        <>
          <DaysText days={removalDays} />
          {removed > 0 && (
            <span className="ml-[6px] font-medium text-tone-4a5565">
              {removed === confirmed.length
                ? "모두 완료"
                : `${removed}/${confirmed.length}곳 완료`}
            </span>
          )}
          {pencil("removal", "철수일")}
        </>
      ),
    },
  ];
  // 지금 단계 — 시작일이 지난(오늘 포함) 마지막 단계. 이름만 진하게(강조는 은은하게).
  const now = steps.reduce((at, st, i) => (today >= st.at ? i : at), -1);
  // 의뢰에서 연 콜라보엔 없는 예전 칸 — 적혀 있을 때만.
  const legacy: [string, string][] = [];
  if (c.task) legacy.push(["할 일", c.task]);
  if (c.quantity)
    legacy.push(["수량(매장당)", `${c.quantity.toLocaleString()}개`]);

  return (
    // PC 두 칸은 높이를 맞춘다 — 왼쪽 카드는 칸 높이만큼, 오른쪽은 일정 카드가 남는 높이를 채운다(11-30 사용자 "둘이 높이를 맞춰줘").
    <div className="grid grid-cols-1 items-start gap-[20px] md:gap-[24px] xl:grid-cols-[minmax(0,1fr)_380px] xl:items-stretch">
      {/*
       * 왼쪽 — "콜라보 내용" 카드 하나(11-30 사용자 "카드로 분리하지 말고, 보기 쉽게" — 바로 전엔 카드 셋).
       * 묶음(기본 정보 · 기본안 · 매장 운영) 이름은 왼쪽 세로 칸에, 묶음 사이엔 가로선 하나 — 소제목만 있던 첫 안보다 또렷하게.
       * 값은 모두 같은 세로줄에서 시작한다. 카드가 칸 높이를 채워 오른쪽 일정 카드와 끝선을 맞춘다.
       */}
      <CollabSection title="콜라보 내용" className="max-xl:order-2">
        <div className="flex flex-col divide-y divide-gray-100">
          <InfoGroup title="기본 정보">
            <InfoRow label="브랜드">{c.brandName}</InfoRow>
            <InfoRow label="캠페인명">{c.title}</InfoRow>
            <InfoRow label="한 줄 소개">{c.summary || "-"}</InfoRow>
            <InfoRow label="공개 상태">{COLLAB_STATUS_LABEL[c.status]}</InfoRow>
            <InfoRow label="관리자 메모">{c.adminMemo || "-"}</InfoRow>
          </InfoGroup>
          <InfoGroup
            title="콜라보 기본안"
            desc={COLLAB_TYPE_LABEL[c.type] ?? c.type}
          >
            {c.items.length ? (
              c.items.map((it) => (
                <InfoRow key={it.label} label={it.label}>
                  <span className="inline-flex flex-wrap items-center gap-x-[8px] gap-y-[2px]">
                    {it.note || "-"}
                    <Chip
                      size="sm"
                      variant="soft"
                      color={it.prep === "admix" ? "accent" : "default"}
                      className="font-semibold"
                    >
                      {it.prep ? ITEM_PREP_LABEL[it.prep] : "미정"}
                    </Chip>
                  </span>
                </InfoRow>
              ))
            ) : (
              <p className="py-[7px] text-[15px] text-tone-4a5565">-</p>
            )}
          </InfoGroup>
          <InfoGroup title="매장 운영" desc="매장이 해야 할 일">
            <InfoRow label="설치 자리">{c.space || "-"}</InfoRow>
            <InfoRow label="직원 안내 멘트">{c.staffScript || "-"}</InfoRow>
            <InfoRow label="점검 사진">{c.checkPhoto || "-"}</InfoRow>
            <InfoRow label="받을 것">{c.benefit || "-"}</InfoRow>
            <InfoRow label="지급 시점">{c.benefitWhen || "-"}</InfoRow>
            {legacy.map(([label, value]) => (
              <InfoRow key={label} label={label}>
                {value}
              </InfoRow>
            ))}
          </InfoGroup>
        </div>
      </CollabSection>

      <div className="flex flex-col gap-[20px] max-xl:order-1 md:gap-[24px]">
        {/*
         * 매장 현황 — 확정 / 목표를 크게 + 채움 막대, 나머지 수는 아래 한 줄로 작게(11-30 사용자 "UI가 너무 다 똑같으니까":
         * 예전엔 여섯 수가 같은 크기로 나란히).
         */}
        <CollabSection title="매장 현황">
          <div className="flex flex-col gap-[16px]">
            <div className="flex flex-col gap-[8px]">
              <span className={LABEL}>확정</span>
              <span className="flex items-baseline gap-[6px]">
                <span className="text-[30px] leading-[34px] font-bold text-black">
                  {n.confirmed ?? 0}
                </span>
                <span className="text-[16px] font-semibold text-tone-4a5565">
                  / 목표 {c.targetStores}곳
                </span>
                {/* 최소 매장 수(109, 12-01) — 정했을 때만. */}
                {c.minStores != null && (
                  <span className="text-[14px] text-tone-4a5565">
                    · 최소 {c.minStores}곳
                  </span>
                )}
              </span>
              <span
                aria-hidden
                className="relative h-[6px] overflow-hidden rounded-full bg-gray-100"
              >
                <span
                  className="block h-full rounded-full bg-gray-800"
                  style={{
                    width: `${Math.min(100, ((n.confirmed ?? 0) / Math.max(1, c.targetStores)) * 100)}%`,
                  }}
                />
                {/* 최소 자리 눈금 — 목표보다 적을 때만. */}
                {c.minStores != null && c.minStores < c.targetStores && (
                  <span
                    className="absolute inset-y-0 w-[2px] bg-gray-400"
                    style={{
                      left: `calc(${(c.minStores / Math.max(1, c.targetStores)) * 100}% - 1px)`,
                    }}
                  />
                )}
              </span>
            </div>
            <dl className="grid grid-cols-4 gap-[8px] border-t border-gray-100 pt-[14px]">
              {(
                [
                  ["신청", n.applied],
                  ["확정 요청", n.requested],
                  ["미참여", n.declined],
                  ["취소", n.cancelled],
                ] as const
              ).map(([label, v]) => (
                <div key={label} className="flex flex-col gap-[2px]">
                  <dt className="text-[13px] font-medium text-tone-4a5565">
                    {label}
                  </dt>
                  <dd className="text-[17px] font-semibold text-black">
                    {v ?? 0}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </CollabSection>
        {/*
         * 일정 — 세로 줄에 점(콜라보 수정 화면 일정과 같은 꼴), 이름 위 · 날짜 아래. 끝난 단계는 옅게,
         * 지금 단계는 점 · 이름을 진하게 + "지금" 칩, 남은 단계는 그대로(11-30 사용자 "UI가 너무 다 똑같으니까").
         */}
        <CollabSection title="일정" className="xl:flex-1">
          <ol className="flex flex-col">
            {steps.map((st, i) => {
              const past = i < now && today > st.end;
              const current = i === now;
              return (
                <li
                  key={st.label}
                  className="relative flex gap-[12px] pb-[16px] last:pb-0"
                >
                  {i < steps.length - 1 && (
                    <span
                      aria-hidden
                      className="absolute top-[16px] bottom-[2px] left-[4.5px] w-px bg-gray-200"
                    />
                  )}
                  <span
                    aria-hidden
                    className={cn(
                      "mt-[6px] size-[10px] shrink-0 rounded-full",
                      current
                        ? "bg-gray-900 ring-4 ring-gray-100"
                        : past
                          ? "bg-gray-300"
                          : "border-2 border-gray-300 bg-surface",
                    )}
                  />
                  <div className="flex min-w-0 flex-col gap-[2px]">
                    <span className="flex items-center gap-[6px]">
                      <span
                        className={cn(
                          "text-[14px]",
                          current
                            ? "font-bold text-black"
                            : "font-medium text-tone-4a5565",
                        )}
                      >
                        {st.label}
                      </span>
                      {current && (
                        <Chip
                          size="sm"
                          variant="soft"
                          className="h-[20px] rounded-[7px] bg-gray-100 px-[6px] text-[11px] font-bold text-black"
                        >
                          지금
                        </Chip>
                      )}
                    </span>
                    <span
                      className={cn(
                        "text-[15px] leading-[1.5] font-semibold",
                        past ? "text-gray-400 [&_*]:text-gray-400" : "text-black",
                      )}
                    >
                      {st.value}
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        </CollabSection>
      </div>
      {dateDialog}
    </div>
  );
}

/** 날짜 여럿 — 이어진 날이면 첫날 ~ 끝날, 떨어진 날은 셋까지 하나씩(넘으면 첫날 ~ 끝날). */
function DaysText({ days }: { days: string[] }) {
  const joined = days.every((d, i) => i === 0 || addDays(days[i - 1], 1) === d);
  if (days.length > 1 && (joined || days.length > 3))
    return <DateRange a={days[0]} b={days[days.length - 1]} />;
  return (
    <>
      {days.map((d, i) => (
        <span key={d}>
          {i > 0 && <span className="text-gray-500"> · </span>}
          <DayText d={d} />
        </span>
      ))}
    </>
  );
}

type Row = AdminCollabParticipant;

/** 표 칸이 좁아도 들어가게 날짜 · 시각을 두 줄로. */
function DateTimeLines({ at }: { at: string | null | undefined }) {
  if (!at) return <>-</>;
  const [d, t] = dotDateTime(at).split(" ");
  return (
    <span className="flex flex-col text-left">
      <span>{d}</span>
      <span className="text-xs">{t}</span>
    </span>
  );
}

/** 방문 안내 — "3일 이내" + 기한 날짜. */
function VisitLines({ v }: { v: CollabVisit | null | undefined }) {
  if (!v) return <>-</>;
  return (
    <span className="flex flex-col text-left">
      <span>{visitWithinDays(v)}일 이내</span>
      <span className="text-xs">{dotDate(visitParts(v.at).date)}까지</span>
    </span>
  );
}

const memoColumn: TableColumn<Row> = {
  name: "memo",
  label: "메모",
  renderer: (p) =>
    p.adminMemo ? (
      <span className="block max-w-[140px] truncate" title={p.adminMemo}>
        {p.adminMemo}
      </span>
    ) : (
      "-"
    ),
};

/** 매장 이름(누르면 매장 상세 새 탭) + 검토 대기 사진 N + 주소 — 참여 매장 · 설치 · 진행 표가 같이 쓴다. */
function StoreCell({ p }: { p: Row }) {
  return (
    <span className="flex flex-col text-left">
      {/* HeroUI Link 라 표 줄 열기로 번지지 않는다. */}
      <span className="flex items-center gap-[6px]">
        <HeroLink
          href={`/admin/collab/stores/${p.storeId}`}
          target="_blank"
          rel="noopener noreferrer"
          className="whitespace-nowrap font-semibold text-black underline underline-offset-2"
        >
          {p.storeName ?? p.storeCode}
        </HeroLink>
        {/* 검토 대기 점검 사진이 있으면 빨간 N — 줄을 눌러 여는 창에서 공개한다. */}
        {!!p.photoReview && <NewMark label={`검토 대기 사진 ${p.photoReview}장`} />}
      </span>
      {/* 주소는 자르지 않고 칸 폭에 맞춰 줄바꿈. */}
      {p.storeAddress && (
        <span className="max-w-[220px] text-xs text-pretty break-keep whitespace-normal text-disabled">
          {p.storeAddress}
        </span>
      )}
    </span>
  );
}

/**
 * 설치 · 진행 — 확정 매장의 현장 일만: 방문 안내 · 설치 사진 · 점검 사진(검토) · 재입고 · 철수 기록.
 * 줄을 누르면 참여 매장과 같은 매장 창(사진 검토 · 올리기 · 메모). 슬랙 바로가기(?participant=)로 오면 그 창을 연 채로.
 */
function FieldSection({ c }: { c: AdminCollabDetail }) {
  const [linked, clearLinked] = useLinkedParam("participant");
  const [openId, setOpenId] = useState<string | null>(linked);
  const open = c.participants.find((p) => p.id === openId) ?? null;
  const rows = c.participants.filter((p) => p.status === "confirmed");
  const today = todayKst();
  const checkSteps = new Set(c.checks.map((k) => k.step));

  const columns: TableColumn<Row>[] = [
    { name: "store", label: "매장", renderer: (p) => <StoreCell p={p} /> },
    {
      name: "installVisit",
      label: "설치 방문",
      className: "whitespace-nowrap",
      renderer: (p) => <VisitLines v={p.installVisit} />,
    },
    {
      name: "installPhoto",
      label: "설치 사진",
      className: "whitespace-nowrap",
      renderer: (p) =>
        p.photos.some((ph) => ph.step === "install") ? (
          "올림"
        ) : today >= c.installDate ? (
          <span className="font-semibold text-black">없음</span>
        ) : (
          "-"
        ),
    },
    {
      name: "checkPhoto",
      label: "점검 사진",
      className: "whitespace-nowrap",
      renderer: (p) =>
        c.checks.length
          ? `${new Set(p.photos.filter((ph) => checkSteps.has(ph.step)).map((ph) => ph.step)).size}/${c.checks.length}`
          : "-",
    },
    {
      name: "restock",
      label: "재입고",
      renderer: (p) =>
        p.restockRequestedAt ? (
          <Chip size="sm" variant="soft" color="warning">
            요청 {dotDate(p.restockRequestedAt)}
          </Chip>
        ) : (
          "-"
        ),
    },
    {
      name: "removal",
      label: "철수",
      className: "whitespace-nowrap",
      // 철수를 기록했으면(119) 완료, 아니면 철수 방문 안내.
      renderer: (p) =>
        p.removedAt ? (
          <span className="flex flex-col text-left" title={dotDateTime(p.removedAt)}>
            <span className="font-semibold text-black">완료</span>
            <span className="text-xs text-disabled">{dotDate(p.removedAt)}</span>
          </span>
        ) : (
          <VisitLines v={p.removalVisit} />
        ),
    },
    memoColumn,
  ];

  return (
    <CollabSection
      title={`설치 · 진행 ${rows.length}곳`}
      right={
        <div className="flex items-center gap-[8px]">
          <CollabVisitButton c={c} />
          <CollabRemovalButton c={c} />
        </div>
      }
    >
      <CommonTable<Row>
        columnList={columns}
        data={rows}
        idKey="id"
        useSearch={false}
        pageSize={200}
        framed={false}
        emptyMessage="확정한 매장이 없어요."
        onRowClick={(p) => setOpenId(p.id)}
      />
      <ParticipantModal
        collab={c}
        participant={open}
        onClose={() => {
          setOpenId(null);
          clearLinked();
        }}
      />
    </CollabSection>
  );
}

/**
 * 매장 모집 탭 맨 위 — 모집 기간 · 확정 기한(진행을 확정했으면 그때) · 매장 수.
 * 오른쪽은 모집 관리 · 진행 확정(설치 전까지).
 */
function RecruitSection({
  c,
  canControl,
}: {
  c: AdminCollabDetail;
  canControl: boolean;
}) {
  const due = c.confirmDue
    ? dotDateTime(c.confirmDue).slice(0, 10).replaceAll(".", "-")
    : defaultDueDate(c.recruitEnd, c.installDate);
  const { pencil, dateDialog } = useCollabDateEdit(c);
  return (
    <CollabSection
      title="모집"
      right={
        canControl ? (
          <div className="flex flex-wrap items-center gap-[8px]">
            <RecruitControl c={c} />
            <ProceedControl c={c} />
          </div>
        ) : undefined
      }
    >
      <dl className="flex flex-col">
        <InfoRow label="모집 기간">
          <DateRange a={c.recruitStart} b={c.recruitEnd} />
          {c.recruitClosedAt && (
            <span className="ml-[6px] font-medium text-tone-4a5565">
              {recruitStateOf(c)}
            </span>
          )}
          {pencil("recruit", "모집 기간")}
        </InfoRow>
        {c.proceededAt ? (
          <InfoRow label="진행 확정">{dotDateTime(c.proceededAt)}</InfoRow>
        ) : (
          <InfoRow label="최종 확정 기한">
            <DayText d={due} />
            {c.confirmClosedAt && (
              <span className="ml-[6px] font-medium text-tone-4a5565">
                {confirmStateOf(c)}
              </span>
            )}
            {pencil("confirmDue", "최종 확정 기한")}
          </InfoRow>
        )}
        <InfoRow label="매장">
          확정 {c.counts.confirmed ?? 0}곳
          <span className="text-tone-4a5565">
            {" "}
            / 목표 {c.targetStores}곳
            {c.minStores != null && ` · 최소 ${c.minStores}곳`}
          </span>
        </InfoRow>
      </dl>
      {dateDialog}
    </CollabSection>
  );
}

function ParticipantsSection({ c }: { c: AdminCollabDetail }) {
  // 슬랙 알림 바로가기(?participant=)로 들어오면 그 매장 창(점검 사진 검토)을 연 채로.
  const [linked, clearLinked] = useLinkedParam("participant");
  const [openId, setOpenId] = useState<string | null>(linked);
  const open = c.participants.find((p) => p.id === openId) ?? null;
  // "미참여"로 답한 매장(11-12)은 표에서 빼고 아래 한 줄로 — 참여 매장 수가 부풀지 않게.
  const rows = c.participants.filter((p) => p.status !== "passed");
  const passed = c.participants.filter((p) => p.status === "passed");

  // 표 위 일괄 버튼 줄(고르기 · 확정 요청 보내기 · 미참여 · 취소 · 신청으로 되돌리기)은 11-30 사용자 "다 없어도 될 것 같아"로 뺐다 —
  // 상태는 줄을 눌러 여는 참여 매장 창에서 한 곳씩 바꾼다.

  const columns = useMemo<TableColumn<Row>[]>(
    () => [
      {
        name: "rank",
        label: "순서",
        className: "text-disabled",
        renderer: (p) => p.rank ?? "-",
      },
      { name: "store", label: "매장", renderer: (p) => <StoreCell p={p} /> },
      {
        name: "owner",
        label: "회원",
        renderer: (p) =>
          p.partnerCode ? (
            <span className="flex flex-col text-left">
              <span className="whitespace-nowrap">
                {p.partnerCode} {p.ownerName}
              </span>
              {p.ownerPhone && (
                <span className="text-xs text-disabled">
                  {formatPhone(p.ownerPhone)}
                </span>
              )}
            </span>
          ) : (
            <span className="text-disabled">연결 전</span>
          ),
      },
      {
        name: "status",
        label: "상태",
        className: "whitespace-nowrap",
        // 매장이 최종 확정 요청을 거절했으면(105) 칩 아래 "매장 거절" — 사유는 마우스를 올리면 · 참여 매장 창에서.
        // 철수를 기록했으면(119) 칩 아래 "철수 완료" — 일시는 마우스를 올리면.
        renderer: (p) =>
          p.removedAt ? (
            <span
              className="flex flex-col items-start gap-[2px]"
              title={`철수 완료 ${dotDateTime(p.removedAt)}`}
            >
              <ParticipantChip status={p.status} />
              <span className="text-xs whitespace-nowrap text-disabled">
                철수 완료
              </span>
            </span>
          ) : p.declinedByStore ? (
            <span
              className="flex flex-col items-start gap-[2px]"
              title={p.declineReason ? `거절 사유: ${p.declineReason}` : undefined}
            >
              <ParticipantChip status={p.status} />
              <span className="text-xs whitespace-nowrap text-disabled">
                매장 거절
              </span>
            </span>
          ) : (
            <ParticipantChip status={p.status} />
          ),
      },
      {
        name: "appliedAt",
        label: "신청",
        className: "whitespace-nowrap text-disabled",
        renderer: (p) => <DateTimeLines at={p.appliedAt} />,
      },
      {
        name: "confirm",
        label: "확정",
        renderer: (p) =>
          p.confirmNo ? (
            <span
              className="flex flex-col whitespace-nowrap text-left"
              title={p.confirmer ? `확정 ${p.confirmer}` : undefined}
            >
              <span className="font-semibold">{p.confirmNo}</span>
              <span className="text-xs text-disabled">
                {p.confirmer && p.confirmer !== p.ownerName && `${p.confirmer} · `}
                {dotDateTime(p.confirmedAt)}
              </span>
            </span>
          ) : (
            "-"
          ),
      },
      memoColumn,
    ],
    [],
  );

  // 방문 안내 · 철수 기록 · 사진 · 재입고는 진행 탭으로 — 매장 모집 탭은 어느 매장이 참여하는지만.
  return (
    <CollabSection
      title={`참여 매장 ${rows.length}곳`}
      right={<AddStorePicker c={c} />}
    >
      <CommonTable<Row>
        columnList={columns}
        data={rows}
        idKey="id"
        useSearch={false}
        pageSize={200}
        framed={false}
        emptyMessage="아직 신청한 매장이 없어요."
        onRowClick={(p) => setOpenId(p.id)}
      />
      {passed.length > 0 && (
        <p className="text-xs leading-[18px] text-disabled">
          미참여로 답한 매장 {passed.length}곳 ·{" "}
          {passed.map((p) => p.storeName ?? p.storeCode).join(", ")}
        </p>
      )}
      {!!c.storeChanges?.length && <StoreChanges c={c} />}

      <ParticipantModal
        collab={c}
        participant={open}
        onClose={() => {
          setOpenId(null);
          clearLinked();
        }}
      />
    </CollabSection>
  );
}

/**
 * 신청 넣기 — 매장 ID · 매장명(주소 · 연결 회원도)으로 찾아 고른 뒤 넣는다(11-30 사용자 "검색해서 선택 가능하게").
 * 회원이 연결된 매장만 찾는다(같은 날 사용자 — 서버도 연결 회원이 없으면 400).
 * 이미 참여 중인 매장 · 매장 ID가 없는 매장은 고를 수 없게 흐리게. 미참여로 답했거나 취소한 매장은 다시 넣을 수 있다(서버가 신청으로 바꿈).
 */
function AddStorePicker({ c }: { c: AdminCollabDetail }) {
  const add = useAddParticipant();
  const { alert, confirmDialog } = useAdminConfirm();
  const { success } = useSonner();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<AdminPartnersStore | null>(null);
  const [keyword, setKeyword] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setKeyword(query.trim()), 250);
    return () => window.clearTimeout(t);
  }, [query]);
  const list = useAdminPartnersStores({
    keyword: keyword || undefined,
    linked: "yes",
    page: 1,
    page_size: 20,
  });
  const found = list.data?.items ?? [];
  // 고른 뒤 칸에 "매장 ID 이름"이 들어가 검색 결과에서 빠져도, 고른 매장은 목록에 남긴다.
  const items =
    picked && !found.some((s) => s.id === picked.id) ? [picked, ...found] : found;
  // 미참여로 답했거나(11-12) 참여를 취소한 매장(11-30)은 다시 넣을 수 있다 — 서버 REOPENABLE 과 같다.
  const joined = new Set(
    c.participants
      .filter((p) => p.status !== "passed" && p.status !== "cancelled")
      .map((p) => p.storeId),
  );
  const labelOf = (s: AdminPartnersStore) =>
    [s.storeCode, s.name].filter(Boolean).join(" ");

  const addStore = async () => {
    if (!picked?.storeCode || !picked.members.length) return;
    try {
      await add.mutateAsync({ collabId: c.id, storeCode: picked.storeCode });
      success("매장을 신청 목록에 넣었어요.", labelOf(picked));
      setPicked(null);
      setQuery("");
    } catch (err) {
      await alert({
        title: "넣지 못했어요",
        description: extractApiError(err),
        confirmText: "확인",
      });
    }
  };

  return (
    <div className="flex w-full gap-[8px] sm:w-auto">
      <ComboBox
        variant="secondary"
        aria-label="신청 넣을 매장 찾기"
        menuTrigger="focus"
        allowsEmptyCollection
        inputValue={query}
        onInputChange={(v) => {
          setQuery(v);
          if (picked && v !== labelOf(picked)) setPicked(null);
        }}
        selectedKey={picked?.id ?? null}
        onSelectionChange={(key) => {
          const s = items.find((x) => x.id === key) ?? null;
          setPicked(s);
          if (s) setQuery(labelOf(s));
        }}
        // 서버가 찾은 목록을 그대로 — 주소 · 연결 회원으로 찾은 줄도 남게 화면에서 다시 거르지 않는다.
        defaultFilter={() => true}
        className="min-w-0 flex-1 sm:w-[300px] sm:flex-none"
      >
        <ComboBox.InputGroup>
          <Input variant="secondary" placeholder="매장 ID · 매장명으로 찾기" />
          <ComboBox.Trigger />
        </ComboBox.InputGroup>
        <ComboBox.Popover>
          <ListBox
            renderEmptyState={() => (
              <p className="px-[12px] py-[8px] text-sm text-disabled">
                {list.isFetching ? "찾는 중이에요." : "찾는 매장이 없어요."}
              </p>
            )}
          >
            {items.map((s) => {
              const isJoined = joined.has(s.id);
              const note = isJoined
                ? "참여 중"
                : !s.members.length
                  ? "회원 연결 전"
                  : !s.storeCode
                    ? "매장 ID 없음"
                    : null;
              return (
                <ListBox.Item
                  key={s.id}
                  id={s.id}
                  textValue={labelOf(s)}
                  isDisabled={!!note}
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm text-black">
                      {labelOf(s)}
                    </span>
                    <span className="truncate text-xs text-disabled">
                      {[s.storeType, s.address].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {note && (
                    <span className="shrink-0 text-xs text-disabled">
                      {note}
                    </span>
                  )}
                </ListBox.Item>
              );
            })}
          </ListBox>
        </ComboBox.Popover>
      </ComboBox>
      <Button
        size="sm"
        variant="secondary"
        className="h-[36px] shrink-0"
        isDisabled={
          !picked?.storeCode || !picked.members.length || add.isPending
        }
        onPress={addStore}
      >
        신청 넣기
      </Button>
      {confirmDialog}
    </div>
  );
}

const storeLabel = (s: Pick<AdminPartnersStore, "storeCode" | "name">) =>
  [s.storeCode, s.name].filter(Boolean).join(" ");

/**
 * 대체 매장 고르기 — 신청 넣기와 같은 찾기(회원이 연결된 매장만). 이 콜라보에 이미 확정됐거나 확정 요청을 받은 매장 · 빠지는 매장은
 * 고를 수 없다. 고른 매장은 광고주에게 제안되고, 광고주가 수락하면 그 매장에 확정 요청이 간다.
 */
function ReplacementPicker({
  c,
  droppedStoreId,
  picked,
  onPick,
}: {
  c: AdminCollabDetail;
  droppedStoreId: string | null;
  picked: AdminPartnersStore | null;
  onPick: (s: AdminPartnersStore | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [keyword, setKeyword] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setKeyword(query.trim()), 250);
    return () => window.clearTimeout(t);
  }, [query]);
  const list = useAdminPartnersStores({
    keyword: keyword || undefined,
    linked: "yes",
    page: 1,
    page_size: 20,
  });
  const found = list.data?.items ?? [];
  const items =
    picked && !found.some((s) => s.id === picked.id) ? [picked, ...found] : found;
  const status = new Map(c.participants.map((p) => [p.storeId, p.status]));
  return (
    <ComboBox
      variant="secondary"
      aria-label="대체 매장 찾기"
      menuTrigger="focus"
      allowsEmptyCollection
      inputValue={query}
      onInputChange={(v) => {
        setQuery(v);
        if (picked && v !== storeLabel(picked)) onPick(null);
      }}
      selectedKey={picked?.id ?? null}
      onSelectionChange={(key) => {
        const s = items.find((x) => x.id === key) ?? null;
        onPick(s);
        if (s) setQuery(storeLabel(s));
      }}
      defaultFilter={() => true}
      className="min-w-0 flex-1"
    >
      <ComboBox.InputGroup>
        <Input
          variant="secondary"
          placeholder="대체 매장"
        />
        <ComboBox.Trigger />
      </ComboBox.InputGroup>
      <ComboBox.Popover>
        <ListBox
          renderEmptyState={() => (
            <p className="px-[12px] py-[8px] text-sm text-disabled">
              {list.isFetching ? "찾는 중이에요." : "찾는 매장이 없어요."}
            </p>
          )}
        >
          {items.map((s) => {
            const note =
              s.id === droppedStoreId
                ? "진행 불가 매장"
                : status.get(s.id) === "confirmed"
                  ? "확정 매장"
                  : status.get(s.id) === "requested"
                    ? "확정 요청 중"
                    : !s.members.length
                      ? "회원 연결 전"
                      : !s.storeCode
                        ? "매장 ID 없음"
                        : null;
            return (
              <ListBox.Item
                key={s.id}
                id={s.id}
                textValue={storeLabel(s)}
                isDisabled={!!note}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm text-black">
                    {storeLabel(s)}
                  </span>
                  <span className="truncate text-xs text-disabled">
                    {[s.storeType, s.address].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {note && (
                  <span className="shrink-0 text-xs text-disabled">{note}</span>
                )}
              </ListBox.Item>
            );
          })}
        </ListBox>
      </ComboBox.Popover>
    </ComboBox>
  );
}

/** 진행 불가 — 사유(필수)와 대체 매장 제안(나중에 해도 됨). 사유 · 제안은 광고주 매장 변동 탭에 그대로 보인다. */
function DropStoreForm({
  c,
  p,
  onClose,
}: {
  c: AdminCollabDetail;
  p: AdminCollabParticipant;
  onClose: () => void;
}) {
  const drop = useDropParticipant();
  const { confirm, confirmDialog } = useAdminConfirm();
  const { success, error } = useSonner();
  const [reason, setReason] = useState("");
  const [picked, setPicked] = useState<AdminPartnersStore | null>(null);
  const name = p.storeName ?? p.storeCode ?? "이 매장";

  const submit = async () => {
    const text = reason.trim();
    if (!text) return;
    const ok = await confirm({
      title: `${name}, 진행 불가로 처리할까요?`,
      description: picked
        ? `참여가 취소돼요. 대신 ${storeLabel(picked)} 매장을 광고주에게 제안해요.`
        : "참여가 취소돼요. 대체 매장은 나중에 제안해도 돼요.",
      confirmText: "진행 불가 처리",
      destructive: true,
    });
    if (!ok) return;
    try {
      await drop.mutateAsync({
        participantId: p.id,
        reason: text,
        proposedStoreCode: picked?.storeCode ?? null,
      });
      success("매장 변동을 남겼어요.");
      onClose();
    } catch (err) {
      error("남기지 못했어요.", extractApiError(err));
    }
  };

  return (
    <div className="flex flex-col gap-[10px] rounded-[12px] border border-gray-100 p-[14px]">
      <p className="text-sm font-semibold text-black">진행 불가</p>
      <TextArea
        variant="secondary"
        fullWidth
        rows={2}
        maxLength={200}
        aria-label="진행 불가한 사유"
        placeholder="진행 불가한 사유"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      <div className="flex flex-col gap-[6px]">
        <ReplacementPicker
          c={c}
          droppedStoreId={p.storeId}
          picked={picked}
          onPick={setPicked}
        />
        <p className="text-xs text-disabled">
          고른 매장은 광고주에게 제안해요. 광고주가 수락하면 그 매장에 확정
          요청이 가요.
        </p>
      </div>
      <div className="flex justify-end gap-[8px]">
        <Button size="sm" variant="secondary" onPress={onClose}>
          닫기
        </Button>
        <Button
          size="sm"
          variant="danger"
          isDisabled={!reason.trim() || drop.isPending}
          onPress={submit}
        >
          매장 변동 남기기
        </Button>
      </div>
      {confirmDialog}
    </div>
  );
}

const refLabel = (r: { storeCode: string | null; storeName: string }) =>
  storeLabel({ storeCode: r.storeCode, name: r.storeName });

/** 대체 매장 제안이 돌아옴(광고주 거절 · 매장 거절 · 기한 지남) — admix가 다시 제안할 일, 메뉴 · 탭 숫자에 든다. */
const needsReproposal = (x: AdminStoreChange) =>
  x.state === "rejected" || x.state === "failed";

/** 매장 변동 진행 한 줄 — 제안 · 광고주 답 · 매장 확정. alert는 다시 제안할 일. */
function changeStatus(x: AdminStoreChange): {
  text: string;
  strong?: boolean;
  alert?: boolean;
} {
  const proposed = x.proposal?.store ? refLabel(x.proposal.store) : "제안한 매장";
  const rep = x.replacement ? refLabel(x.replacement) : proposed;
  switch (x.state) {
    case "proposed":
      return { text: `${proposed} 제안 · 광고주 답 기다림` };
    case "rejected":
      return { text: `광고주가 ${proposed} 제안을 거절했어요`, alert: true };
    case "requested":
      return {
        text: `${rep} 확정 요청 · ${dotDateTime(x.replacement?.confirmDue ?? null)}까지`,
      };
    case "failed":
      return { text: `${rep} 확정 안 됨(매장 거절 · 기한 지남)`, alert: true };
    case "replaced":
      return { text: `${rep} 대체`, strong: true };
    default:
      return { text: "대체 매장 찾는 중" };
  }
}

/** 매장 변동(117) — 빠진 확정 매장 · 사유 · 대체 매장 제안과 진행, 남긴 순. 확정 요청 전이면 여기서 (다시) 제안한다. */
function StoreChanges({ c }: { c: AdminCollabDetail }) {
  const changes = c.storeChanges ?? [];
  return (
    <div className="flex flex-col gap-[4px] rounded-[12px] bg-gray-50 px-[14px] py-[12px]">
      <p className="text-sm font-semibold text-black">
        매장 변동 {changes.length}건
      </p>
      <ul className="flex flex-col">
        {changes.map((x, i) => {
          const st = changeStatus(x);
          const canPropose =
            c.status !== "cancelled" &&
            x.state !== "requested" &&
            x.state !== "replaced";
          return (
            <li
              key={x.id}
              className={cn(
                "flex flex-col gap-[4px] py-[10px] text-sm",
                i > 0 && "border-t border-gray-100",
              )}
            >
              <p className="flex flex-wrap items-center gap-x-[6px]">
                <b className="font-semibold text-black">
                  {x.store ? refLabel(x.store) : "매장"}
                </b>
                <span className="text-tone-4a5565">진행 불가 →</span>
                <span
                  className={cn(
                    st.alert
                      ? "text-[15px] font-semibold text-danger"
                      : st.strong
                        ? "font-semibold text-primary-800"
                        : "text-tone-4a5565",
                  )}
                >
                  {st.text}
                </span>
              </p>
              <p className="break-keep text-tone-4a5565">{x.reason}</p>
              <p className="text-xs text-disabled">
                {dotDateTime(x.at)}
                {x.createdBy ? ` · ${x.createdBy}` : ""}
                {x.proposal?.at && x.proposal.at !== x.at
                  ? ` · 제안 ${dotDateTime(x.proposal.at)}`
                  : ""}
                {x.proposal?.answeredAt
                  ? ` · 광고주 답 ${dotDateTime(x.proposal.answeredAt)}`
                  : ""}
              </p>
              {canPropose && (
                <ProposeReplacement
                  c={c}
                  change={x}
                  again={x.state !== "none"}
                />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ProposeReplacement({
  c,
  change,
  again,
}: {
  c: AdminCollabDetail;
  change: AdminStoreChange;
  again: boolean;
}) {
  const propose = useProposeReplacement();
  const { confirm, confirmDialog } = useAdminConfirm();
  const { success, error } = useSonner();
  const [picked, setPicked] = useState<AdminPartnersStore | null>(null);
  const submit = async () => {
    if (!picked?.storeCode) return;
    const ok = await confirm({
      title: `${storeLabel(picked)}을(를) 대체 매장으로 제안할까요?`,
      description: "광고주가 수락하면 그 매장에 확정 요청이 가요.",
      confirmText: "제안하기",
    });
    if (!ok) return;
    try {
      await propose.mutateAsync({
        changeId: change.id,
        storeCode: picked.storeCode,
      });
      success("대체 매장을 제안했어요.", storeLabel(picked));
      setPicked(null);
    } catch (err) {
      error("제안하지 못했어요.", extractApiError(err));
    }
  };
  return (
    <div className="mt-[4px] flex gap-[8px]">
      <ReplacementPicker
        c={c}
        droppedStoreId={change.store?.storeId ?? null}
        picked={picked}
        onPick={setPicked}
      />
      <Button
        size="sm"
        variant="secondary"
        className="h-[36px] shrink-0"
        isDisabled={!picked?.storeCode || propose.isPending}
        onPress={submit}
      >
        {again ? "다시 제안" : "제안하기"}
      </Button>
      {confirmDialog}
    </div>
  );
}

const STATUS_OPTIONS = (
  ["applied", "requested", "confirmed", "declined", "cancelled"] as const
).map((s) => ({ value: s, label: PARTICIPANT_STATUS_LABEL[s] }));

/** 참여 매장 한 곳 — 상태(대리 확정 포함) · 단계별 사진 · 재입고 처리 · 메모. */
function ParticipantModal({
  collab: c,
  participant: p,
  onClose,
}: {
  collab: AdminCollabDetail;
  participant: AdminCollabParticipant | null;
  onClose: () => void;
}) {
  return (
    <Modal.Backdrop isOpen={!!p} onOpenChange={(v) => !v && onClose()}>
      <Modal.Container placement="center" className="px-[16px] sm:px-0">
        <Modal.Dialog
          aria-label="참여 매장"
          className="max-h-[90dvh] w-full max-w-[640px] gap-0 overflow-y-auto rounded-[20px] bg-surface p-[20px] sm:p-[28px]"
        >
          <Modal.CloseTrigger
            aria-label="닫기"
            className="right-[16px] top-[16px] size-[32px] rounded-[13px] bg-transparent p-0 text-gray-400 data-[hovered=true]:bg-gray-50 data-[hovered=true]:text-black"
          >
            <X className="size-[18px]" />
          </Modal.CloseTrigger>
          {p && <ParticipantBody key={p.id} c={c} p={p} />}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/** 이력(106)이 없을 때 — 참여 줄의 마지막 일시들로(되돌렸다 다시 하면 앞 일시는 덮인 값). */
function derivedLog(
  p: AdminCollabParticipant,
): { at: string; label: string; detail?: string }[] {
  const closed: Partial<Record<ParticipantStatus, string>> = {
    declined: p.declinedByStore ? "매장 거절" : "미참여 처리",
    cancelled: "취소",
    passed: "미참여 답",
  };
  // 11-30부터 광고주 "확정 요청 보내기"는 고른 때 · 확정 요청을 한순간에 찍는다 — 몇 초 안이면 한 줄로.
  // 고르기만 해 둔 예전 매장(확정 요청 없음)이나 어드민이 따로 보낸 확정 요청만 두 줄.
  const byBrand =
    !!p.pickedAt &&
    !!p.requestedAt &&
    Math.abs(Date.parse(p.requestedAt) - Date.parse(p.pickedAt)) < 10_000;
  const log = [
    { at: p.appliedAt, label: "신청" },
    { at: byBrand ? null : p.pickedAt, label: "광고주 고름" },
    {
      at: p.requestedAt,
      label: byBrand ? "광고주가 확정 요청" : "확정 요청",
    },
    {
      at: p.confirmedAt,
      label: "확정",
      detail: [p.confirmNo, p.confirmer].filter(Boolean).join(" · "),
    },
    {
      at: p.closedAt,
      label: closed[p.status] ?? "닫힘",
      detail: p.declinedByStore
        ? `사유: ${p.declineReason || "사유 없음"}`
        : undefined,
    },
  ]
    .filter((e): e is typeof e & { at: string } => !!e.at)
    .sort((a, b) => a.at.localeCompare(b.at));
  return log;
}

/** 이력 한 줄 이름 — 무엇을(kind) · 누가(actor: store 매장 · admix · brand 광고주, 비면 예전 기록). */
function logLabel(kind: string, actor: string | null): string {
  switch (kind) {
    case "applied":
      return actor === "admix" ? "신청으로 되돌림" : "신청";
    case "added":
      return "신청(admix가 대신 넣음)";
    case "picked":
      return "광고주 고름";
    case "unpicked":
      return "광고주가 고름 취소";
    // 광고주가 확정 요청을 취소 → 매장은 신청으로 돌아감(12-02).
    case "unrequested":
      return "광고주가 확정 요청 취소";
    case "requested":
      return actor === "brand" ? "광고주가 확정 요청" : "확정 요청";
    case "confirmed":
      return actor === "admix" ? "확정(admix 대리)" : "확정";
    case "declined":
      return actor === "store"
        ? "매장 거절"
        : actor === "brand"
          ? "광고주가 제외"
          : "미참여 처리";
    case "cancelled":
      return "취소";
    // 콜라보 자체 취소(12-01) — 참여 중이던 매장마다 남는다.
    case "collab_cancelled":
      return actor === "admix" ? "admix가 콜라보 취소" : "광고주가 콜라보 취소";
    case "install_visit":
      return "설치 방문 안내";
    case "removal_visit":
      return "철수 방문 안내";
    case "removed":
      return "철수 완료";
    case "removal_undone":
      return "철수 기록 되돌림";
    case "passed":
      return "미참여 답";
    case "withdrawn":
      return "신청 취소(매장)";
    default:
      return kind;
  }
}

/**
 * 참여 기록 — 신청 → 광고주 고름 → 확정 요청 → 확정 또는 거절 · 미참여 · 취소를 일시 순서로(11-30 사용자 "로그로 보여줘").
 * 같은 날 "거절한 걸 신청으로 바꿨는데 이전 로그들이 다 지워졌어. 안 지워지고, 로그로 이어서 적어줘" → 서버 이력(106 p.log)을
 * 그대로 — 되돌려도 앞 줄은 남는다. 이력이 없는 응답(106 전 서버)만 참여 줄의 마지막 일시로 만든다.
 * 매장 거절(105)은 사유(선택, 없으면 "사유 없음")를 같은 줄에.
 */
function ParticipantLog({
  c,
  p,
}: {
  c: AdminCollabDetail;
  p: AdminCollabParticipant;
}) {
  // 고치는 중인 진행 불가 줄(매장 변동 id).
  const [editing, setEditing] = useState<string | null>(null);
  const canEdit = c.status !== "cancelled";
  const reasons = new Map((c.storeChanges ?? []).map((x) => [x.id, x.reason]));
  const log: {
    at: string;
    label: string;
    detail?: string;
    changeId?: string | null;
    by?: string | null;
  }[] = [
    // 최신이 위.
    ...(p.log?.length
      ? p.log.map((g) => ({
          at: g.at,
          label: logLabel(g.kind, g.actor),
          detail:
            g.kind === "declined" && g.actor === "store"
              ? `사유: ${g.detail || "사유 없음"}`
              : (g.detail ?? undefined),
          changeId: g.changeId,
          // 확정 줄은 사유 칸에 확정한 사람이 이미 있다.
          by: g.kind === "confirmed" ? null : g.by,
        }))
      : derivedLog(p)),
  ].reverse();
  if (!log.length) return null;
  return (
    <ol aria-label="참여 기록" className="flex flex-col">
      {log.map((e, i) => (
        <li
          key={`${e.at}-${i}`}
          className="relative grid grid-cols-[10px_minmax(0,1fr)] gap-x-[10px] pb-[8px] last:pb-0 sm:grid-cols-[10px_124px_minmax(0,1fr)]"
        >
          {i < log.length - 1 && (
            <span
              aria-hidden
              className="absolute top-[16px] -bottom-[6px] left-[4.5px] w-px bg-gray-200"
            />
          )}
          {/* 최신 줄(맨 위)만 진한 점. */}
          <span
            aria-hidden
            className={cn(
              "mt-[6px] size-[10px] rounded-full",
              i === 0 ? "bg-gray-800" : "bg-gray-300",
            )}
          />
          <span className="text-[13px] leading-[22px] text-tone-4a5565 max-sm:col-start-2">
            {dotDateTime(e.at)}
          </span>
          <div className="min-w-0 text-[14px] leading-[22px] break-keep wrap-break-word text-black max-sm:col-start-2">
            <div className="flex items-start gap-[8px]">
              <span className="min-w-0 flex-1">
                <b className="font-semibold">{e.label}</b>
                {e.by && (
                  <span className="ml-[6px] text-tone-4a5565">{e.by}</span>
                )}
                {e.detail && (
                  <span className="ml-[6px] text-tone-4a5565">
                    {/* 고치는 동안 사유는 아래 칸에만. */}
                    {e.changeId && editing === e.changeId
                      ? "매장 변동"
                      : e.detail}
                  </span>
                )}
              </span>
              {canEdit && e.changeId && editing !== e.changeId && (
                <Button
                  isIconOnly
                  variant="ghost"
                  aria-label="진행 불가 사유 고치기"
                  onPress={() => setEditing(e.changeId ?? null)}
                  className="-my-[2px] size-[26px] min-w-0 shrink-0 rounded-[9px] p-0 text-gray-500 data-[hovered=true]:bg-white data-[hovered=true]:text-black"
                >
                  <MaskIcon src="/icons/square-pen.svg" className="size-[16px]" />
                </Button>
              )}
            </div>
            {e.changeId && editing === e.changeId && (
              <ChangeReasonEditor
                changeId={e.changeId}
                initial={reasons.get(e.changeId) ?? ""}
                onDone={() => setEditing(null)}
              />
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** 진행 불가 사유 고치기 — 매장 변동 사유와 이 이력 줄이 같이 바뀐다. */
function ChangeReasonEditor({
  changeId,
  initial,
  onDone,
}: {
  changeId: string;
  initial: string;
  onDone: () => void;
}) {
  const edit = useEditStoreChange();
  const { success, error } = useSonner();
  const [text, setText] = useState(initial);
  const save = async () => {
    try {
      await edit.mutateAsync({ changeId, reason: text.trim() });
      success("사유를 고쳤어요.");
      onDone();
    } catch (err) {
      error("고치지 못했어요.", extractApiError(err));
    }
  };
  return (
    <div className="mt-[6px] mb-[4px] flex flex-col gap-[8px]">
      <TextArea
        variant="primary"
        fullWidth
        rows={2}
        maxLength={200}
        autoFocus
        aria-label="진행 불가한 사유"
        placeholder="진행 불가한 사유"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex gap-[8px]">
        <Button
          size="sm"
          onPress={save}
          isDisabled={
            edit.isPending || !text.trim() || text.trim() === initial
          }
        >
          저장
        </Button>
        <Button size="sm" variant="tertiary" onPress={onDone}>
          취소
        </Button>
      </div>
    </div>
  );
}

/** 참여 매장 창의 "확정서 보기" — 매장이 보는 확정서와 같은 창(ConfirmDocDialog, PDF 다운로드 포함). */
function ConfirmDocButton({ participantId }: { participantId: string }) {
  const [open, setOpen] = useState(false);
  // 창을 열면 미리 받아 둔다 — 누르면 바로 뜨게.
  const doc = useAdminConfirmDoc(participantId, true);
  return (
    <>
      {/* 높이 32 → 곡률 13. */}
      <Button
        size="sm"
        variant="tertiary"
        isDisabled={!doc.data}
        onPress={() => setOpen(true)}
        className="ml-auto h-[32px] rounded-[13px] bg-white px-[12px] text-[13px] font-semibold dark:bg-gray-200"
      >
        <MaskIcon src="/icons/file-text.svg" className="size-[15px]" />
        확정서 보기
      </Button>
      {doc.data && (
        <ConfirmDocDialog
          c={doc.data}
          storeName={doc.data.storeName}
          isOpen={open}
          onOpenChange={setOpen}
        />
      )}
    </>
  );
}

function ParticipantBody({
  c,
  p,
}: {
  c: AdminCollabDetail;
  p: AdminCollabParticipant;
}) {
  const update = useUpdateParticipant();
  const { success, error } = useSonner();
  const [status, setStatus] = useState<ParticipantStatus>(p.status);
  const [confirmer, setConfirmer] = useState("");
  const [memo, setMemo] = useState(p.adminMemo ?? "");
  // 매장 변동(117) — 진행 확정 뒤 확정 매장만.
  const canDrop =
    p.status === "confirmed" && !!c.proceededAt && c.status !== "cancelled";
  const [dropping, setDropping] = useState(false);

  const patch = async (
    payload: Parameters<typeof update.mutateAsync>[0]["payload"],
    done: string,
  ) => {
    try {
      await update.mutateAsync({ id: p.id, payload });
      success(done);
    } catch (err) {
      error("저장하지 못했어요.", extractApiError(err));
    }
  };

  const stepDate = (step: CollabPhotoStep) =>
    step === "install"
      ? c.installDate
      : (c.checks.find((k) => k.step === step)?.date ?? null);

  return (
    <div className="flex flex-col gap-[20px]">
      <Modal.Header className="flex flex-col gap-[4px] p-0 pr-[36px]">
        <Modal.Heading className="text-lg font-bold leading-[26px] text-black">
          {p.storeCode} {p.storeName}
        </Modal.Heading>
        <p className="flex flex-wrap items-center gap-x-[8px] text-sm text-tone-4a5565">
          {p.partnerCode ? (
            <span>
              {p.partnerCode} {p.ownerName}
            </span>
          ) : (
            <span className="text-disabled">회원 연결 전</span>
          )}
          {p.ownerPhone && (
            <HeroLink
              href={`tel:${p.ownerPhone}`}
              className="flex items-center gap-[2px] text-xs text-primary-800 no-underline"
            >
              <Phone className="size-[12px]" />
              {formatPhone(p.ownerPhone)}
            </HeroLink>
          )}
        </p>
        <p className="text-xs text-disabled">{p.storeAddress}</p>
      </Modal.Header>

      <div className="flex flex-col gap-[10px] rounded-[12px] bg-gray-50 p-[14px]">
        <div className="flex flex-wrap items-center gap-[8px] text-sm">
          <ParticipantChip status={p.status} />
          {p.status === "applied" && (
            <span className="text-tone-4a5565">
              {STANDING_LABEL[p.standing] ?? p.standing}
            </span>
          )}
          {/* 확정서 보기(11-30 사용자 "어드민에서도 볼 수 있게") — 확정 번호가 있을 때만, 줄 오른쪽 끝. */}
          {p.confirmNo && <ConfirmDocButton participantId={p.id} />}
        </div>
        <ParticipantLog c={c} p={p} />
        <div className="flex flex-wrap items-end gap-[8px]">
          <div className="w-[150px]">
            <HeroSelect
              ariaLabel="상태"
              allowEmpty={false}
              value={status}
              onChange={(v) => setStatus(v as ParticipantStatus)}
              options={STATUS_OPTIONS}
            />
          </div>
          {status === "confirmed" && p.status !== "confirmed" && (
            <Input
              variant="secondary"
              aria-label="확정한 사람"
              placeholder="확정한 사람(비우면 admix 대리 확정)"
              className="min-w-[200px] flex-1"
              value={confirmer}
              onChange={(e) => setConfirmer(e.target.value)}
            />
          )}
          <Button
            size="sm"
            variant="primary"
            className="h-[36px]"
            isDisabled={status === p.status || update.isPending}
            onPress={() =>
              patch(
                {
                  status,
                  ...(status === "confirmed"
                    ? { confirmer: confirmer.trim() || null }
                    : {}),
                },
                `${PARTICIPANT_STATUS_LABEL[status]}(으)로 바꿨어요.`,
              )
            }
          >
            상태 바꾸기
          </Button>
          {canDrop && !dropping && (
            <Button
              size="sm"
              variant="danger-soft"
              className="h-[36px]"
              onPress={() => setDropping(true)}
            >
              진행 불가
            </Button>
          )}
        </div>
      </div>
      {canDrop && dropping && (
        <DropStoreForm c={c} p={p} onClose={() => setDropping(false)} />
      )}

      {p.restockRequestedAt && (
        <div className="flex items-center justify-between gap-[8px] rounded-[12px] bg-tone-fdf6e3 px-[14px] py-[10px] text-sm">
          <span>
            재입고 요청 <b>{dotDateTime(p.restockRequestedAt)}</b>
          </span>
          <Button
            size="sm"
            variant="secondary"
            isDisabled={update.isPending}
            onPress={() =>
              patch({ restock_done: true }, "재입고 요청을 처리했어요.")
            }
          >
            처리 완료
          </Button>
        </div>
      )}

      {/* 취소 · 미참여로 끝난 매장은 설치 · 점검을 하지 않는다. */}
      {!PARTICIPANT_ENDED.has(p.status) && (
        <div className="flex flex-col gap-[12px]">
          <div className="flex flex-col gap-[2px]">
            <p className="text-sm font-semibold text-black">설치 · 점검 사진</p>
            <p className="text-xs text-disabled">
              매장 점검 사진은 검토 후 광고주 공개 · admix 사진은 바로 공개
            </p>
          </div>
          {PHOTO_STEPS.filter(
            (s) => s === "install" || c.checks.some((k) => k.step === s),
          ).map((step) => (
            <PhotoStepGroup
              key={step}
              participantId={p.id}
              step={step}
              date={stepDate(step)}
              photos={p.photos.filter((ph) => ph.step === step)}
            />
          ))}
        </div>
      )}

      <div className="flex flex-col gap-[8px]">
        <p className="text-sm font-semibold text-black">관리자 메모</p>
        <TextArea
          variant="secondary"
          fullWidth
          rows={2}
          aria-label="관리자 메모"
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
        />
        <Button
          size="sm"
          variant="secondary"
          className="self-end"
          isDisabled={memo.trim() === (p.adminMemo ?? "") || update.isPending}
          onPress={() =>
            patch({ admin_memo: memo.trim() || null }, "메모를 저장했어요.")
          }
        >
          메모 저장
        </Button>
      </div>
    </div>
  );
}

/** 단계마다 올릴 수 있는 사진 수 — 서버 COLLAB_PHOTO_MAX_PER_STEP 과 같다(107). */
const PHOTO_MAX_PER_STEP = 10;

/** 참여가 끝난 상태(취소 · 미참여) — 참여 매장 창에서 설치 · 점검 사진 칸을 그리지 않는다. */
const PARTICIPANT_ENDED: ReadonlySet<ParticipantStatus> = new Set(["cancelled", "declined", "passed"]);

type ParticipantPhoto = AdminCollabParticipant["photos"][number];

/**
 * 설치 · 점검 한 단계의 사진들(11-30 사용자 "설치, 점검별로 사진 여러 장") — 단계 이름 · 날짜 줄 아래 작은 사진 칸,
 * 마지막 칸이 "올리기"(여러 장을 한 번에 골라 차례로 올린다). 사진을 누르면 새 탭에서 크게.
 */
function PhotoStepGroup({
  participantId,
  step,
  date,
  photos,
}: {
  participantId: string;
  step: CollabPhotoStep;
  date: string | null;
  photos: ParticipantPhoto[];
}) {
  const upload = useUploadParticipantPhoto();
  const remove = useDeleteParticipantPhoto();
  const publish = usePublishParticipantPhoto();
  const { success, error } = useSonner();
  const pending = photos.filter((ph) => !ph.publishedAt).length;
  const setPublished = async (photoId: string, published: boolean) => {
    try {
      await publish.mutateAsync({ photoId, published });
      success(published ? "광고주에게 공개했어요." : "공개를 취소했어요.");
    } catch (err) {
      error("바꾸지 못했어요.", extractApiError(err));
    }
  };
  return (
    <section className="flex flex-col gap-[8px]">
      <div className="flex items-baseline gap-[6px] text-xs">
        <span className="font-semibold text-black">
          {PHOTO_STEP_LABEL[step]}
        </span>
        {date && <span className="text-disabled">{dotDate(date).slice(5)}</span>}
        {photos.length > 0 && (
          <span className="text-disabled">· {photos.length}장</span>
        )}
        {pending > 0 && (
          <span className="font-semibold text-danger">· 검토 대기 {pending}장</span>
        )}
      </div>
      <PhotoGrid
        label={PHOTO_STEP_LABEL[step]}
        max={PHOTO_MAX_PER_STEP}
        photos={photos.map((ph) => {
          const by = ph.by === "admix" ? "admix" : "매장";
          return {
            id: ph.id,
            url: ph.url,
            caption: `${by} · ${dotDateTime(ph.at).slice(5)}`,
            title: `${by} · ${dotDateTime(ph.at)}`,
            badge: !ph.publishedAt && (
              <span className="rounded-[6px] bg-black/60 px-[6px] py-[2px] text-[11px] font-semibold text-white">
                검토 대기
              </span>
            ),
            // admix 사진은 올리는 순간 공개라 버튼이 없다.
            action:
              ph.by !== "cafe" ? undefined : ph.publishedAt ? (
                <Button
                  variant="ghost"
                  isDisabled={publish.isPending}
                  onPress={() => void setPublished(ph.id, false)}
                  className="h-auto min-w-0 self-start p-0 text-[11px] font-medium text-tone-4a5565 data-[hovered=true]:bg-transparent data-[hovered=true]:underline"
                >
                  공개 취소
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  isDisabled={publish.isPending}
                  onPress={() => void setPublished(ph.id, true)}
                  className="h-[28px] w-full min-w-0 px-[6px] text-xs font-semibold"
                >
                  광고주 공개
                </Button>
              ),
          };
        })}
        onUpload={(file) => upload.mutateAsync({ participantId, step, file })}
        onDelete={(id) => remove.mutateAsync(id)}
        deleting={remove.isPending}
      />
    </section>
  );
}

/**
 * 공지 확인 — 받는 매장(확정) 중 "확인했어요"를 누른 곳 · 안 누른 곳(11-30 사용자 "누가 확인하고, 확인 안 했는지도").
 * 공지 글 아래 옅은 선 뒤 한 줄: 요약 문장 + 확인 n/전체 + 채움 막대(매장 현황 막대와 같은 회색). 누르면 매장 줄을 펼친다 —
 * 안 확인한 곳이 먼저(챙길 곳), 확인한 곳은 확인 때와 함께 옅게. 108 전에 확인한 곳은 때를 몰라 "확인"만.
 * (11-30 "UI를 보기 좋게" — 처음 안은 두 칸 목록 + "없어요."였다.)
 */
function NoticeReads({
  reads,
  targets,
}: {
  reads: { participantId: string; at: string | null }[];
  targets: AdminCollabParticipant[];
}) {
  const [open, setOpen] = useState(false);
  if (!targets.length)
    return (
      <p className="mt-[8px] border-t border-gray-200 pt-[10px] text-xs text-disabled">
        확정한 매장이 아직 없어 진행 안내를 받은 곳이 없어요.
      </p>
    );
  const at = new Map(reads.map((r) => [r.participantId, r.at]));
  const read = targets
    .filter((p) => at.has(p.id))
    .sort((a, b) => (at.get(a.id) ?? "").localeCompare(at.get(b.id) ?? ""));
  const unread = targets.filter((p) => !at.has(p.id));
  const total = targets.length;
  const summary = unread.length
    ? `${unread.length}곳이 아직 확인하지 않았어요`
    : `${total}곳 모두 확인했어요`;

  return (
    <div className="mt-[8px] flex flex-col gap-[10px] border-t border-gray-200 pt-[10px]">
      <Button
        variant="ghost"
        aria-expanded={open}
        onPress={() => setOpen((v) => !v)}
        className="h-auto w-full min-w-0 justify-start gap-[10px] rounded-none bg-transparent p-0 text-left data-[hovered=true]:bg-transparent data-[pressed=true]:bg-transparent"
      >
        <span
          className={cn(
            "text-[13px] font-semibold",
            unread.length ? "text-black" : "text-tone-4a5565",
          )}
        >
          {summary}
        </span>
        <span className="flex items-center gap-[6px] text-xs font-medium text-disabled">
          확인 {read.length}/{total}
          <span
            aria-hidden
            className="h-[4px] w-[48px] overflow-hidden rounded-full bg-gray-200"
          >
            <span
              className="block h-full rounded-full bg-gray-800"
              style={{ width: `${(read.length / total) * 100}%` }}
            />
          </span>
        </span>
        <ChevronDown
          aria-hidden
          className={cn(
            "ml-auto size-[16px] shrink-0 text-disabled transition-transform",
            open && "rotate-180",
          )}
        />
      </Button>
      {open && (
        <ul className="flex flex-col divide-y divide-gray-100 overflow-hidden rounded-[10px] bg-surface">
          {[...unread, ...read].map((p) => {
            const isRead = at.has(p.id);
            const when = at.get(p.id);
            return (
              <li
                key={p.id}
                className="flex min-w-0 items-center gap-[10px] px-[12px] py-[9px]"
              >
                {/* 휴대폰은 매장 ID 위 · 이름 아래 두 줄(한 줄이면 이름이 잘렸다), sm 부터 한 줄. */}
                <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-baseline sm:gap-[6px]">
                  <span className="shrink-0 text-xs text-disabled">
                    {p.storeCode}
                  </span>
                  <span
                    className={cn(
                      "min-w-0 text-[13px] break-keep sm:truncate",
                      isRead ? "text-tone-4a5565" : "font-semibold text-black",
                    )}
                  >
                    {p.storeName}
                  </span>
                </span>
                {isRead ? (
                  // 확인은 square-check(11-30 사용자) — 제휴사 화면 "확인함"과 같은 흐린 초록. 때를 아는 기록은 앞에 확인 때.
                  <span className="flex shrink-0 items-center gap-[6px] text-xs text-disabled">
                    {when && dotDateTime(when).slice(5)}
                    <MaskIcon
                      src="/icons/square-check.svg"
                      className="size-[14px] text-emerald-500/60 dark:text-emerald-600/60"
                    />
                    <span className="sr-only">확인</span>
                  </span>
                ) : (
                  // 안 확인은 같은 모양의 회색 점선 네모(11-30 사용자 — 예전 글자 "안 확인").
                  <span className="flex shrink-0 items-center">
                    <MaskIcon
                      src="/icons/square-dashed.svg"
                      className="size-[14px] text-gray-400"
                    />
                    <span className="sr-only">안 확인</span>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

type AdvLog = NonNullable<AdminCollabDetail["advertiserLog"]>[number];

const ADV_LOG_LABEL: Record<AdvLog["kind"], string> = {
  submitted: "의뢰서 보냄",
  round: "기획안 고쳐 보냄",
  confirmed: "기획안 확정",
  cancelled: "의뢰 취소",
  store_requested: "확정 요청 보냄",
  store_unpicked: "확정 요청 뺌",
  store_unrequested: "확정 요청 취소",
  store_declined: "매장 제외",
  store_picked: "매장 고름",
  decision: "이대로 진행 답함",
  proceeded: "진행 확정",
  contract_upload: "계약서 올림",
  contract_direct: "계약서 원본 직접 전달",
  campaign_cancelled: "캠페인 취소",
  collab_cancelled: "콜라보 취소",
  paid: "입금 확인",
  recruit_reopened: "모집 다시 열기",
  recruit_closed: "모집 마감",
  confirm_closed: "확정 마감",
  confirm_reopened: "확정 다시 받기",
};
/** 처음엔 최근 몇 줄만 — 나머지는 "전체 보기". */
const ADV_LOG_PREVIEW = 6;

/**
 * 광고주 기록(12-01 사용자 "위에 광고주의 로그를 찍어줘. 상태 변경, 확정, 등등") — 서버에 남는 광고주 행동만.
 * 의뢰서 · 고쳐 보낸 기획안 · 확정 · 취소, 신청 매장에 한 일(확정 요청 · 빼기 · 제외),
 * 계약 · 입금(110) — 진행 여부 답 · 진행 확정 · 계약서 · 광고주 취소 · 입금 확인. 최근 것이 위.
 * 한꺼번에 누른 매장 일(같은 일, 1분 안)은 한 줄로 묶어 매장 이름을 늘어놓는다.
 */
function AdvertiserLogSection({ c }: { c: AdminCollabDetail }) {
  const [all, setAll] = useState(false);
  const rows = useMemo(() => {
    const out: { at: string | null; label: string; detail?: string }[] = [];
    let last: { kind: AdvLog["kind"]; t: number; stores: string[] } | null =
      null;
    for (const e of c.advertiserLog ?? []) {
      const store = e.storeName
        ? e.storeCode
          ? `${e.storeName}(${e.storeCode})`
          : e.storeName
        : null;
      const t = e.at ? new Date(e.at).getTime() : 0;
      if (store && last && last.kind === e.kind && t - last.t < 60_000) {
        last.stores.push(store);
        const row = out[out.length - 1];
        row.label = `${ADV_LOG_LABEL[e.kind]} ${last.stores.length}곳`;
        row.detail = last.stores.join(", ");
        continue;
      }
      last = store ? { kind: e.kind, t, stores: [store] } : null;
      out.push({
        at: e.at,
        label:
          (e.kind === "confirmed" ||
            e.kind === "proceeded" ||
            e.kind === "collab_cancelled" ||
            e.kind === "campaign_cancelled") &&
          e.actor === "admix"
            ? `${ADV_LOG_LABEL[e.kind]}(admix 대리)`
            : (ADV_LOG_LABEL[e.kind] ?? e.kind),
        detail: store ?? e.detail ?? undefined,
      });
    }
    return out.reverse();
  }, [c.advertiserLog]);
  const shown = all ? rows : rows.slice(0, ADV_LOG_PREVIEW);

  return (
    <CollabSection
      title={`광고주 기록 ${rows.length}건`}
      right={
        rows.length > ADV_LOG_PREVIEW && (
          <Button size="sm" variant="tertiary" onPress={() => setAll((v) => !v)}>
            {all ? "최근만 보기" : "전체 보기"}
          </Button>
        )
      }
    >
      {rows.length === 0 ? (
        <p className="text-[14px] text-tone-4a5565">
          아직 광고주 기록이 없어요.
        </p>
      ) : (
        <ol aria-label="광고주 기록" className="flex flex-col">
          {shown.map((e, i) => (
            <li
              key={`${e.at}-${i}`}
              className="relative grid grid-cols-[10px_minmax(0,1fr)] gap-x-[10px] pb-[10px] last:pb-0 sm:grid-cols-[10px_124px_minmax(0,1fr)]"
            >
              {i < shown.length - 1 && (
                <span
                  aria-hidden
                  className="absolute top-[16px] -bottom-[6px] left-[4.5px] w-px bg-gray-200"
                />
              )}
              {/* 맨 위(가장 최근) 줄만 진한 점. */}
              <span
                aria-hidden
                className={cn(
                  "mt-[6px] size-[10px] rounded-full",
                  i === 0 ? "bg-gray-800" : "bg-gray-300",
                )}
              />
              <span className="text-[13px] leading-[22px] text-tone-4a5565 max-sm:col-start-2">
                {dotDateTime(e.at)}
              </span>
              <span className="min-w-0 text-[14px] leading-[22px] break-keep text-black max-sm:col-start-2">
                <b className="font-semibold">{e.label}</b>
                {e.detail && (
                  <span className="ml-[6px] text-tone-4a5565">{e.detail}</span>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
    </CollabSection>
  );
}

function NoticesSection({ c }: { c: AdminCollabDetail }) {
  const add = useAddCollabNotice();
  const remove = useDeleteCollabNotice();
  const { confirm, alert, confirmDialog } = useAdminConfirm();
  const { success } = useSonner();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  // 공지를 받는 매장 = 확정한 매장(11-27) — 확인 · 안 확인은 이 매장들로 센다.
  const targets = c.participants.filter((p) => p.status === "confirmed");

  const submit = async () => {
    if (!title.trim() || !body.trim()) return;
    try {
      await add.mutateAsync({
        collabId: c.id,
        payload: { title: title.trim(), body: body.trim() },
      });
      success("진행 안내를 올렸어요.");
      setTitle("");
      setBody("");
    } catch (err) {
      await alert({
        title: "올리지 못했어요",
        description: extractApiError(err),
        confirmText: "확인",
      });
    }
  };

  const del = async (id: string, t: string) => {
    const ok = await confirm({
      title: "진행 안내를 지울까요?",
      description: t,
      confirmText: "지우기",
    });
    if (!ok) return;
    try {
      await remove.mutateAsync(id);
      success("진행 안내를 지웠어요.");
    } catch (err) {
      await alert({
        title: "지우지 못했어요",
        description: extractApiError(err),
        confirmText: "확인",
      });
    }
  };

  return (
    // 받는 쪽은 신청 · 확정한 매장의 제휴사뿐(광고주 X) — 설명 줄 대신 제목으로 크게(11-27 사용자).
    <CollabSection title={`제휴사 진행 안내 ${c.notices.length}건`}>
      {c.notices.length > 0 && (
        <ul className="flex flex-col gap-[8px]">
          {c.notices.map((n) => (
            <li
              key={n.id}
              className="flex items-start gap-[12px] rounded-[12px] bg-gray-50 p-[14px]"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-[4px]">
                <p className="text-sm font-semibold text-black">{n.title}</p>
                <p className="whitespace-pre-wrap text-sm text-tone-4a5565">
                  {n.body}
                </p>
                <p className="text-xs text-disabled">
                  {n.author} · {dotDateTime(n.createdAt)}
                </p>
                <NoticeReads reads={n.reads ?? []} targets={targets} />
              </div>
              <Button
                isIconOnly
                size="sm"
                variant="tertiary"
                aria-label="진행 안내 지우기"
                onPress={() => del(n.id, n.title)}
              >
                <Trash2 className="size-[14px]" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-[8px]">
        <Input
          variant="secondary"
          fullWidth
          aria-label="진행 안내 제목"
          placeholder="제목 예: 설치를 마쳤어요"
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <TextArea
          variant="secondary"
          fullWidth
          rows={3}
          aria-label="진행 안내 내용"
          placeholder="내용"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <Button
          variant="primary"
          size="sm"
          className="self-end"
          isDisabled={!title.trim() || !body.trim() || add.isPending}
          onPress={submit}
        >
          진행 안내 올리기
        </Button>
      </div>
      {confirmDialog}
    </CollabSection>
  );
}
