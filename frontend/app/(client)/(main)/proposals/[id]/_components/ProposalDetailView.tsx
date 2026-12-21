"use client";

import {
  Button as HeroButton,
  Input,
  Spinner,
  TextField,
  Tooltip,
} from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import { LogIn } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  continuePageTour,
  type TourStep,
  useActivePageTourStep,
  usePageTour,
  useShownPageTourStep,
} from "@/components/common/PageTour";
import { useMe } from "@/hooks/auth";
import {
  CircleAlertIcon,
  CircleQuestionIcon,
  SaveIcon,
  TrashOutlineIcon,
} from "@/components/icons";
import {
  isMember,
  proposalsClientApi,
  proposalsKeys,
  useCancelSubmitProposal,
  useDeleteProposal,
  useProposalDetail,
  useRemoveProposalItem,
  proposalErrorReason,
  useRenameProposal,
  useReorderProposal,
  useSubmitProposal,
  type ProposalItem,
} from "@/hooks/proposals";
import { useModalConfirm } from "@/hooks/useModalConfirm";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import { useSonner } from "@/hooks/useSonner";
import { formatDateTime } from "@/lib/date";

import { SpinningSymbol } from "@/components/common/SpinningSymbol";
import { CoverSlide, CoverThumb } from "@/components/proposals/CoverTemplate";
import { MediaSlide, MediaThumb } from "@/components/proposals/MediaTemplate";
import {
  campaignEndDate,
  SummarySlide,
  SummaryThumb,
} from "@/components/proposals/SummaryTemplate";
import {
  ThanksSlide,
  ThanksThumb,
} from "@/components/proposals/ThanksTemplate";

import { openLoginModal } from "../../../_components/useLoginModal";
import {
  GUIDE_DEMO_DETAIL_ID,
  GUIDE_DEMO_FAVORITES,
  GUIDE_DEMO_PROPOSAL_DETAIL,
  isGuideDemoProposal,
} from "../../_components/guideDemo";
import { StatusBadge } from "../../_components/ProposalTable";
import { toStatus } from "../../_components/proposalTypes";
import {
  AddFromFavoritesModal,
  FavoritesPickPreview,
} from "./AddFromFavoritesModal";
import { CounterProposalDeckView } from "./CounterProposalDeckView";
import { type Slide } from "./SlideLightbox";
import { SlideSidebar } from "./SlideSidebar";

const SUMMARY_PAGE_SIZE = 5;
/** 실제 기획안에서 가이드를 열었을 때, 예시 기획안 가이드가 끝나면 돌아갈 주소. */
const TOUR_RETURN_KEY = "admix-tour:proposal-detail-return";

// 기획안 상세 가이드 — 예시 기획안(guideDemo, PC 전용 화면)에서만 연다. 단계에 맞춰 서머리·매체 슬라이드를
// 고르고, 관심 매체 추가 창(예시 관심 매체)을 띄운다. 곡률은 대상 곡률 + 밝힌 자리 여백(6px).
const TOUR_STEPS: TourStep[] = [
  {
    id: "rename",
    target: "detail-title",
    title: "이름 수정",
    body: "연필 아이콘을 눌러 기획안 이름을 바꿉니다.",
    radius: 16,
  },
  {
    id: "tools",
    target: "detail-tools",
    title: "PPT 다운로드·삭제",
    body: "기획안을 PPT로 내려받거나 삭제합니다.",
    radius: 21,
  },
  {
    id: "summary",
    target: "detail-preview",
    title: "서머리에서 바로 수정",
    body: "상품명, 개월 수, 집행 기간을 표에서 바로 고칩니다. 집행 기간은 비워 둬도 됩니다.",
    radius: 6,
  },
  {
    id: "slides",
    target: "detail-media-slides",
    targetAll: true,
    title: "슬라이드 편집",
    body: "매체 순서를 끌어서 바꾸고 휴지통으로 뺍니다. 매체 슬라이드에서도 상품을 고를 수 있습니다.",
    radius: 14,
  },
  {
    id: "favorites",
    target: "detail-favorites",
    title: "관심 매체에서 추가",
    body: "관심 매체에 담아 둔 매체를 골라 바로 추가합니다.",
    radius: 30,
  },
  {
    id: "save",
    target: "detail-save",
    title: "자동 저장",
    body: "고친 내용은 2초 뒤 자동으로 저장됩니다. 저장 아이콘으로 바로 저장할 수도 있습니다.",
    radius: 14,
  },
  {
    id: "submit",
    target: "detail-submit",
    title: "제출하기",
    body: "다 되면 제출합니다. 검토 후 맞춤 제안이나 집행 가능 여부를 알려 드립니다.",
    radius: 21,
  },
];
// 자동 저장 — 마지막으로 바꾼 뒤 이만큼 더 바꾸지 않으면 저장한다.
const AUTOSAVE_DELAY_MS = 2000;
// "저장 중..."이 너무 빨리 사라져 깜빡이지 않게, 저장이 끝난 뒤에도 잠깐 더 보여 준다.
const SAVING_LINGER_MS = 600;

// 저장한 값과 지금 값이 같은 항목은 지우고, 저장하는 사이 다시 바꾼 항목만 남긴다.
function keepUnsaved<T>(
  current: Record<string, T>,
  saved: Record<string, T>,
  same: (a: T, b: T) => boolean = Object.is,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(current).filter(
      ([key, value]) => !(key in saved && same(value, saved[key])),
    ),
  );
}

export function ProposalDetailView({ id }: { id: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { error } = useSonner();
  const { data: me } = useMe();
  // 가이드의 예시 기획안은 서버에 묻지 않고 예시 데이터를 쓴다.
  const {
    data: proposal,
    isLoading,
    isError,
  } = useProposalDetail(
    id,
    isGuideDemoProposal(id) ? GUIDE_DEMO_PROPOSAL_DETAIL : null,
  );

  // 로그인/계정 전환 후 이 기획안을 회원 토큰으로 재조회 (detail 키가 정적이라 수동 무효화).
  useEffect(() => {
    if (me) {
      queryClient.invalidateQueries({ queryKey: proposalsKeys.detail(id) });
    }
  }, [me, id, queryClient]);

  // 조회 실패 처리: 비로그인 → 로그인 모달(성공 시 위 무효화로 재조회),
  // 타계정 로그인(접근 불가) → 권한 없음 안내 후 내 기획안 목록으로 이동.
  useEffect(() => {
    if (isLoading || proposal) return;
    if (!me) {
      openLoginModal();
    } else if (isError) {
      error("접근 권한이 없습니다.");
      router.replace("/proposals");
    }
    // error/router 는 안정적이지 않거나 재실행 불필요 — 상태값 변화에만 반응.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, isError, proposal, me]);

  // 기획안 불러오는 중 — 제목·슬라이드가 빈 채로 잠깐 보이지 않게 가운데 스피너만.
  if (isLoading && !proposal) {
    return (
      <div
        role="status"
        className="flex min-h-0 flex-1 flex-col items-center justify-center gap-[12px] bg-gray-50"
      >
        <SpinningSymbol className="size-[40px]" />
        <p className="text-[13px] text-tone-8c8c94">
          기획안 불러오는 중
        </p>
      </div>
    );
  }

  if (
    proposal?.status === "custom" &&
    (proposal.counter_proposal_slides?.length ?? 0) > 0
  ) {
    return <CounterProposalDeckView id={id} />;
  }
  return <ProposalEditorView id={id} />;
}

/**
 * 기획안 상세(편집) — 시안 "03. 제안서 - 상세 (제출 전)".
 * 위: 뒤로 가기·기획안명(수정)·상태 배지·최종 수정일시, 오른쪽 제출하기.
 * 아래 카드: 도구 줄(슬라이드 수·선택된 매체 수, 다운로드·삭제) + 왼쪽 슬라이드 목록 + 오른쪽 미리보기.
 * 미리보기·목록 썸네일은 기획안 템플릿(표지·서머리·매체·THANK YOU) 그대로 — 서머리에서 개월 수·시작일,
 * 매체 슬라이드에서 상품(플랜)을 고르면 바로 반영되고, 몇 초 뒤 자동 저장된다(머리의 저장 아이콘으로 바로 저장도 가능).
 */
// 기획안명 최대 글자 수 — 새 기획안 만들기 창과 같다.
const MAX_TITLE_LENGTH = 50;

function ProposalEditorView({ id }: { id: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useModalConfirm();
  const { success, error, deleted } = useSonner();

  const isDemo = isGuideDemoProposal(id);
  const { data: proposal } = useProposalDetail(
    id,
    isDemo ? GUIDE_DEMO_PROPOSAL_DETAIL : null,
  );
  const renameMutation = useRenameProposal();
  const deleteMutation = useDeleteProposal();
  const [deleting, setDeleting] = useState(false);
  const submitMutation = useSubmitProposal();
  const cancelSubmitMutation = useCancelSubmitProposal();
  const reorderMutation = useReorderProposal();
  const removeItemMutation = useRemoveProposalItem();

  const [editing, setEditing] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [draft, setDraft] = useState("");
  const [selectedSlideId, setSelectedId] = useState("cover");
  const [mediaOrder, setMediaOrder] = useState<string[] | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  // 가이드 — 예시 기획안에서만 연다. 실제 기획안에서 가이드 버튼을 누르면 예시 기획안으로 옮겨 가서 연다.
  // 닫으면 내 기획안 목록으로 돌아간다(예시 기획안에 남아 고치지 않게).
  usePageTour("proposal-detail", TOUR_STEPS, {
    autoOpen: isDemo ? "always" : false,
    onStart: () => {
      if (isDemo) {
        setAddOpen(false);
        return;
      }
      // 끝나면 이 기획안으로 돌아오게 적어 둔다.
      sessionStorage.setItem(TOUR_RETURN_KEY, `/proposals/${id}`);
      continuePageTour("proposal-detail");
      router.push(`/proposals/${GUIDE_DEMO_DETAIL_ID}`);
      return false;
    },
    // 실제 기획안에서 열었으면 그 기획안으로, 기획안 목록 가이드에서 이어 왔으면 목록으로 돌아간다.
    onClose: isDemo
      ? () => {
          const back = sessionStorage.getItem(TOUR_RETURN_KEY);
          sessionStorage.removeItem(TOUR_RETURN_KEY);
          router.push(back ?? "/proposals");
        }
      : undefined,
  });
  const tourStep = useActivePageTourStep();
  // 예시 화면은 밝힌 자리가 옮겨 갈 때(보이는 단계) 같이 바꾼다.
  const shownStep = useShownPageTourStep();
  // 저장 전 편집 — 매체별 상품(플랜)·시작일/종료일·개월 수. 자동 저장(또는 저장 아이콘)으로 한꺼번에 저장한다.
  // 종료일은 직접 고르지 않고 시작일·개월 수가 바뀔 때 함께 계산해 넣는다.
  const [selectedPlans, setSelectedPlans] = useState<Record<string, number>>(
    {},
  );
  const [selectedDates, setSelectedDates] = useState<
    Record<string, { start_date?: string | null; end_date?: string | null }>
  >({});
  const [selectedMonths, setSelectedMonths] = useState<
    Record<string, number | null>
  >({});
  const [selectedProductionCounts, setSelectedProductionCounts] = useState<
    Record<string, number>
  >({});
  const dirty =
    Object.keys(selectedPlans).length > 0 ||
    Object.keys(selectedDates).length > 0 ||
    Object.keys(selectedMonths).length > 0 ||
    Object.keys(selectedProductionCounts).length > 0;

  const orderedItems = useMemo<ProposalItem[]>(() => {
    const items = proposal?.items ?? [];
    if (!mediaOrder) return items;
    const byId = new Map(items.map((item) => [item.media_id, item]));
    const ordered = mediaOrder
      .map((mediaId) => byId.get(mediaId))
      .filter((item): item is ProposalItem => Boolean(item));
    const extras = items.filter((item) => !mediaOrder.includes(item.media_id));
    return [...ordered, ...extras];
  }, [proposal?.items, mediaOrder]);

  // 고른 상품(플랜)·날짜·수량을 반영한 표시용 items — 서머리·매체 슬라이드·썸네일이 바로 따라 바뀐다.
  const displayItems = useMemo<ProposalItem[]>(() => {
    return orderedItems.map((item) => {
      const planNo =
        selectedPlans[item.media_id] ??
        item.selected_plan_no ??
        item.plans[0]?.plan_no ??
        null;
      const plan = item.plans.find((p) => p.plan_no === planNo);
      const withPlan =
        planNo != null && plan
          ? {
              ...item,
              selected_plan_no: planNo,
              product: plan.product_display_name,
              price: plan.advertisement_fee,
              production_fee: plan.production_fee,
            }
          : item;
      const dateOverride = selectedDates[item.media_id];
      const withDate = dateOverride
        ? {
            ...withPlan,
            // 비운 값(null)도 그대로 쓴다 — ?? 를 쓰면 저장된 날짜로 되돌아간다.
            start_date:
              dateOverride.start_date !== undefined
                ? dateOverride.start_date
                : withPlan.start_date,
            end_date:
              dateOverride.end_date !== undefined
                ? dateOverride.end_date
                : withPlan.end_date,
          }
        : withPlan;
      const withMonths =
        item.media_id in selectedMonths
          ? { ...withDate, months: selectedMonths[item.media_id] ?? undefined }
          : withDate;
      return item.media_id in selectedProductionCounts
        ? {
            ...withMonths,
            production_count: selectedProductionCounts[item.media_id],
          }
        : withMonths;
    });
  }, [
    orderedItems,
    selectedPlans,
    selectedDates,
    selectedMonths,
    selectedProductionCounts,
  ]);

  const handleProductionCountChange = (mediaId: string, value: number) => {
    setSelectedProductionCounts((prev) => ({ ...prev, [mediaId]: value }));
  };
  const handlePlanChange = (mediaId: string, planNo: number) => {
    setSelectedPlans((prev) => ({ ...prev, [mediaId]: planNo }));
  };
  // 빈 값("")은 "미정으로 되돌리기" — 시작일·종료일을 모두 비운다.
  const handleStartDateChange = (mediaId: string, value: string) => {
    const item = displayItems.find((it) => it.media_id === mediaId);
    setSelectedDates((prev) => ({
      ...prev,
      [mediaId]: {
        start_date: value || null,
        end_date: value ? campaignEndDate(value, item?.months) : null,
      },
    }));
  };
  // 개월 수를 바꾸면 시작일이 있는 매체는 종료일도 다시 계산한다(빈칸은 1개월로 본다).
  const handleMonthsChange = (mediaId: string, value: string) => {
    const months = value === "" ? null : Number(value);
    setSelectedMonths((prev) => ({ ...prev, [mediaId]: months }));
    const item = displayItems.find((it) => it.media_id === mediaId);
    if (item?.start_date) {
      setSelectedDates((prev) => ({
        ...prev,
        [mediaId]: {
          start_date: item.start_date,
          end_date: campaignEndDate(item.start_date, months),
        },
      }));
    }
  };

  // 서머리 1장당 매체 5개, 초과 시 페이지 분할 (매체가 없어도 빈 서머리 1장 유지)
  const summaryPages = useMemo<ProposalItem[][]>(() => {
    if (displayItems.length === 0) return [[]];
    const pages: ProposalItem[][] = [];
    for (let i = 0; i < displayItems.length; i += SUMMARY_PAGE_SIZE) {
      pages.push(displayItems.slice(i, i + SUMMARY_PAGE_SIZE));
    }
    return pages;
  }, [displayItems]);

  // 합계·서머리 셀이 고른 값을 반영하도록 items 를 displayItems 로 교체
  const displayProposal =
    proposal != null ? { ...proposal, items: displayItems } : null;

  const slides = useMemo<Slide[]>(() => {
    const summarySlides = summaryPages.map((_, index) => ({
      id: `summary-${index}`,
      name: summaryPages.length > 1 ? `서머리 ${index + 1}` : "서머리",
    }));
    const mediaSlides = orderedItems.map((item) => ({
      id: item.media_id,
      name: item.media_name ?? item.name ?? "이름 없음",
    }));
    return [
      { id: "cover", name: "표지" },
      ...summarySlides,
      ...mediaSlides,
      { id: "thanks", name: "THANK YOU" },
    ];
  }, [summaryPages, orderedItems]);

  // 고정 슬라이드: 표지(0) + 서머리(1..N). 매체 슬라이드는 그 다음부터 순서변경 가능
  const firstMediaIndex = 1 + summaryPages.length;
  const parseSummaryPage = (slideId: string): number | null =>
    slideId.startsWith("summary-")
      ? Number(slideId.slice("summary-".length))
      : null;
  // 가이드 중엔 단계에 맞춘 슬라이드를 보여 준다 — 서머리 단계는 서머리, 슬라이드 단계는 첫 매체.
  const selectedId =
    shownStep === "summary"
      ? "summary-0"
      : shownStep === "slides" && orderedItems[0]
        ? orderedItems[0].media_id
        : selectedSlideId;
  const selectedSummaryPage = parseSummaryPage(selectedId);
  const selectedMediaItem =
    orderedItems.find((item) => item.media_id === selectedId) ?? null;
  const currentPlanNo = selectedMediaItem
    ? (selectedPlans[selectedMediaItem.media_id] ??
      selectedMediaItem.selected_plan_no ??
      selectedMediaItem.plans[0]?.plan_no ??
      null)
    : null;
  const previewMediaItem =
    displayItems.find((item) => item.media_id === selectedId) ?? null;

  const title = proposal?.title ?? "";
  const submitted = proposal?.status === "execution_requested";
  // 제출(집행 요청)·계약 완료 상태는 편집 불가
  const locked = submitted || proposal?.status === "contracted";

  // 아직 저장되지 않은 수정(자동 저장 전 몇 초·저장 실패)이 있으면 뒤로 가기(화면 버튼·브라우저) 전에 묻는다.
  const { leave } = useUnsavedChangesGuard(!locked && dirty, () =>
    confirm({
      title: "수정한 내용이 저장되지 않았습니다.",
      description:
        "페이지를 나가면 수정한 내용이 사라집니다.\n저장하지 않고 나가시겠습니까?",
      confirmText: "나가기",
      kind: "나가기",
      kindIcon: "/icons/exit.svg",
      icon: <SaveIcon className="size-[22px]" />,
      iconTone: "danger",
      compactActions: true,
      width: 478,
    }),
  );

  // 왼쪽 목록 썸네일 — 기획안 템플릿 그대로(고른 상품·개월 수·기간 반영).
  const renderSidebarThumb = (slide: Slide) => {
    const summaryPage = parseSummaryPage(slide.id);
    if (summaryPage !== null)
      return displayProposal ? (
        <SummaryThumb
          proposal={displayProposal}
          rows={summaryPages[summaryPage] ?? []}
          startIndex={summaryPage * SUMMARY_PAGE_SIZE}
        />
      ) : null;
    if (slide.id === "cover")
      return (
        <CoverThumb
          title={proposal?.title}
          updatedAt={proposal?.updated_at ?? null}
        />
      );
    if (slide.id === "thanks") return <ThanksThumb />;
    const item = displayItems.find((it) => it.media_id === slide.id);
    return item ? <MediaThumb item={item} /> : null;
  };

  const startRename = () => {
    setDraft(title);
    setRenameError(null);
    setEditing(true);
  };

  const cancelRename = () => {
    setEditing(false);
    setRenameError(null);
  };

  // 저장 — 비었거나 그대로면 그냥 닫는다. 이름이 겹치면 칸을 열어 둔 채 아래에 알려 준다.
  const commitRename = async () => {
    if (renameMutation.isPending) return; // Enter 뒤 blur처럼 두 번 불려도 한 번만 저장
    const next = draft.trim();
    if (!next || !proposal || next === proposal.title) {
      cancelRename();
      return;
    }
    try {
      await renameMutation.mutateAsync({ id, title: next });
      cancelRename();
    } catch (err) {
      if (proposalErrorReason(err) === "duplicate_name") {
        setRenameError(
          "이미 사용 중인 이름입니다. 다른 이름을 입력해 주시기 바랍니다.",
        );
      } else {
        cancelRename();
        error("이름 변경 실패");
      }
    }
  };

  // 매체 슬라이드 순서 바꾸기 — 시안에 저장 버튼이 없어 놓는 즉시 저장한다(실패하면 되돌린다).
  // 서머리도 같은 순서(orderedItems)를 쓰므로 바로 따라 바뀐다. 저장 뒤 새 순서를 다시 받을 때까지
  // 화면 순서(mediaOrder)를 유지해, 잠깐 예전 순서로 돌아갔다 바뀌는 깜빡임을 막는다.
  const handleReorder = (from: number, dropIndex: number) => {
    if (from === dropIndex) return;
    const lastIndex = slides.length - 1;
    // 표지·서머리·마지막 슬라이드는 고정, 중간 매체 슬라이드만 순서변경
    const isReorderable = (i: number) => i >= firstMediaIndex && i < lastIndex;
    if (!isReorderable(from) || !isReorderable(dropIndex)) return;
    const next = slides.slice(firstMediaIndex, lastIndex).map((s) => s.id);
    const [moved] = next.splice(from - firstMediaIndex, 1);
    next.splice(dropIndex - firstMediaIndex, 0, moved);
    setMediaOrder(next);
    reorderMutation.mutate(
      { id, mediaIds: next },
      {
        onSuccess: async () => {
          await queryClient.invalidateQueries({
            queryKey: proposalsKeys.detail(id),
          });
          setMediaOrder(null);
        },
        onError: () => {
          setMediaOrder(null);
          error("순서 변경 실패", "잠시 후 다시 시도해 주시기 바랍니다.");
        },
      },
    );
  };

  // 저장 — 고른 상품(플랜)·날짜·개월 수를 지금 순서와 함께 저장한다. 보내는 동안 새로 바꾼 값은
  // 지우지 않고 남겨 다음 저장으로 넘긴다. 응답(최종 수정일시 포함)으로 바로 화면을 갱신한다.
  const saving = reorderMutation.isPending;
  const [savingLinger, setSavingLinger] = useState(false);
  const handleSave = async () => {
    if (saving) return;
    const plans = selectedPlans;
    const dates = selectedDates;
    const months = selectedMonths;
    const productionCounts = selectedProductionCounts;
    const mediaIds = slides
      .slice(firstMediaIndex, slides.length - 1)
      .map((slide) => slide.id);
    const dateEntries: Record<
      string,
      { start_date: string | null; end_date: string | null }
    > = {};
    Object.keys(dates).forEach((mediaId) => {
      const item = displayItems.find((it) => it.media_id === mediaId);
      if (item) {
        dateEntries[mediaId] = {
          start_date: item.start_date,
          end_date: item.end_date,
        };
      }
    });
    try {
      const saved = await reorderMutation.mutateAsync({
        id,
        mediaIds,
        plans: Object.keys(plans).length > 0 ? plans : undefined,
        dates: Object.keys(dateEntries).length > 0 ? dateEntries : undefined,
        months:
          Object.keys(months).length > 0
            ? Object.fromEntries(
                Object.entries(months).map(([mediaId, value]) => [
                  mediaId,
                  value && value > 0 ? value : 1,
                ]),
              )
            : undefined,
        productionCounts:
          Object.keys(productionCounts).length > 0
            ? productionCounts
            : undefined,
      });
      queryClient.setQueryData(proposalsKeys.detail(id), saved);
      setSelectedPlans((prev) => keepUnsaved(prev, plans));
      setSelectedDates((prev) =>
        keepUnsaved(
          prev,
          dates,
          (a, b) => a.start_date === b.start_date && a.end_date === b.end_date,
        ),
      );
      setSelectedMonths((prev) => keepUnsaved(prev, months));
      setSelectedProductionCounts((prev) =>
        keepUnsaved(prev, productionCounts),
      );
    } catch {
      error("저장 실패", "잠시 후 다시 시도해 주시기 바랍니다.");
    } finally {
      setSavingLinger(true);
      window.setTimeout(() => setSavingLinger(false), SAVING_LINGER_MS);
    }
  };
  const saveRef = useRef(handleSave);
  useEffect(() => {
    saveRef.current = handleSave;
  });

  // 자동 저장 — 마지막 변경 뒤 AUTOSAVE_DELAY_MS 동안 더 바꾸지 않으면 저장한다. 저장 중엔 기다렸다가
  // 끝나면(saving 이 false 로 바뀌면) 남은 변경을 다시 잰다. 개월 수 칸이 빈 동안은 저장하지 않는다
  // (지금 저장하면 1로 바뀌어 입력 중인 칸이 튄다). 실패하면 다음 변경이나 저장 아이콘으로 다시 시도.
  const hasEmptyMonths = Object.values(selectedMonths).some((m) => m == null);
  useEffect(() => {
    if (isDemo || locked || !dirty || saving || hasEmptyMonths) return;
    const timer = window.setTimeout(
      () => void saveRef.current(),
      AUTOSAVE_DELAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [
    isDemo,
    locked,
    dirty,
    saving,
    hasEmptyMonths,
    selectedPlans,
    selectedDates,
    selectedMonths,
    selectedProductionCounts,
  ]);

  const savingVisible = saving || savingLinger;

  const handleDeleteSlide = async (
    slideNumber: number,
    mediaId: string,
    name: string,
  ) => {
    const ok = await confirm({
      title: "슬라이드를 삭제하시겠습니까?",
      description: (
        <>
          <span className="font-semibold text-zinc-900">
            {slideNumber}-{name}
          </span>
          가 기획안에서 삭제됩니다.
        </>
      ),
      confirmText: "삭제",
      destructive: true,
    });
    if (!ok) return;
    await removeItemMutation.mutateAsync({ id, mediaId });
    if (selectedId === mediaId) setSelectedId("cover");
  };

  const handleDownload = async () => {
    if (!isMember()) {
      const ok = await confirm({
        title: "로그인 후 다운로드 가능",
        description:
          "기획안 다운로드는 회원 전용 기능입니다.\n로그인 후 기획안을 저장하고 관리하시기 바랍니다.",
        confirmText: "로그인 화면으로",
        kind: "로그인",
        kindIcon: LogIn,
      });
      if (ok) openLoginModal();
      return;
    }
    if (downloading) return;
    setDownloading(true);
    try {
      const res = await proposalsClientApi.exportPpt(id);
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${proposal?.title || "기획안"}.pptx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      error("다운로드 실패", "잠시 후 다시 시도해 주시기 바랍니다.");
    } finally {
      setDownloading(false);
    }
  };

  const handleSubmit = async () => {
    if (!isMember()) {
      const ok = await confirm({
        title: "기획안 제출은 로그인 후 이용 가능",
        description:
          "기획안을 제출하고 맞춤 제안을 받으시려면 회원가입을 진행해 주시기 바랍니다.",
        confirmText: "로그인 화면으로",
        kind: "로그인",
        kindIcon: LogIn,
      });
      if (ok) openLoginModal();
      return;
    }
    // 시안 "03. 제안서 - 상세 (제출 컨펌)" — 굵은 강조. 종이비행기는 버튼 대신 제목 위 아이콘 칸에.
    const ok = await confirm({
      title: "기획안을 제출하시겠습니까?",
      description: (
        <>
          관리자 검토 후 <b>맞춤 제안</b> 또는 <b>집행 가능 여부</b>가 안내되며,
          {"\n"}제출 후에는 기획안 내용을 수정할 수 없습니다.
        </>
      ),
      confirmText: "제출하기",
      kind: "기획안 제출",
      kindIcon: "/icons/stroke-send.svg",
      // 제목 위 연보라 아이콘 칸에 제출하기 버튼의 종이비행기 — 원본(send.svg)이 흰색이라 마스크로 칸 글자색(메인 컬러)을 입힌다.
      icon: (
        <span className="h-[17px] w-[22px] bg-current [mask:url(/icons/proposal-detail/send.svg)_center/contain_no-repeat]" />
      ),
      iconTone: "primary",
      compactActions: true,
      width: 478,
    });
    if (!ok) return;
    await submitMutation.mutateAsync(id);
    // 시안 "제출 완료" — 완료 알림.
    success(
      "제출이 완료되었습니다.",
      "담당자가 검토한 뒤 빠른 시일 내에 연락드리겠습니다.",
    );
  };

  const handleCancelSubmit = async () => {
    // 시안 "03. 제안서 - 상세 (제출 취소 컨펌)".
    const ok = await confirm({
      title: "제출을 취소하시겠습니까?",
      description: (
        <>
          제출이 취소되면 다시 <b>작성 중</b> 상태로 돌아가며,
          {"\n"}기획안 내용을 수정할 수 있습니다.
        </>
      ),
      confirmText: "제출 취소하기",
      // 제목 위 연보라 아이콘 칸에 되묻는 물음표(메인 컬러).
      icon: <CircleQuestionIcon className="size-[22px]" />,
      iconTone: "primary",
      compactActions: true,
      width: 380,
    });
    if (ok) await cancelSubmitMutation.mutateAsync(id);
  };

  const handleDelete = async () => {
    const ok = await confirm({
      title: "기획안을 삭제하시겠습니까?",
      description: (
        <>
          <span className="font-semibold text-zinc-900">{title}</span>가 내
          기획안에서 영구히 삭제됩니다.
        </>
      ),
      confirmText: "삭제",
      destructive: true,
    });
    if (!ok) return;
    // 목록으로 넘어갈 때까지 화면을 덮는 스피너를 띄운다(이동 중 상세가 다시 보이지 않게, 실패하면 거둔다).
    setDeleting(true);
    try {
      await deleteMutation.mutateAsync(id);
      // 알림은 화면 전체(Toast.Provider)에 떠서 목록으로 넘어가도 이어서 보인다.
      deleted("기획안 삭제 완료", title);
      router.push("/proposals");
    } catch {
      setDeleting(false);
      error("기획안 삭제 실패", "잠시 후 다시 시도해 주시기 바랍니다.");
    }
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-[20px] overflow-y-auto bg-gray-50 p-[20px]">
      {deleting && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-[12px] bg-surface/80">
          <SpinningSymbol className="size-[40px]" />
          <p className="text-[13px] text-tone-8c8c94">
            기획안 삭제 중
          </p>
        </div>
      )}

      {/* 머리 — 뒤로 가기·기획안명·수정 / 상태 배지·최종 수정일시, 오른쪽 제출하기. */}
      <header className="flex shrink-0 items-center justify-between gap-[20px]">
        <div className="flex min-w-0 flex-col gap-[10px]">
          {/* 제목 줄 높이 고정 — 제목 ↔ 이름 수정칸을 오가도 아래 줄이 움직이지 않는다. */}
          <div
            data-tour="detail-title"
            className="flex h-[34px] min-w-0 items-center gap-[10px]"
          >
            <HeroButton
              variant="ghost"
              onPress={() => leave("/proposals")}
              aria-label="내 기획안으로 돌아가기"
              className="h-auto shrink-0 rounded-[10px] bg-transparent px-0 transition-opacity transform-none hover:opacity-80"
            >
              {/* 40×28 흰 칸 + 회색 테두리·화살표 — 다크 모드에서 어둡게 바뀌도록 그림 파일 대신 토큰 색으로 그린다. */}
              <span className="flex h-[28px] w-[40px] items-center justify-center rounded-[12px] border border-gray-200 bg-surface text-gray-500">
                {/* HeroUI 버튼이 안쪽 svg 크기 · 여백을 바꾸므로 크기를 클래스로 다시 적는다. */}
                <svg
                  width="11"
                  height="10"
                  viewBox="14.5 9.5 11 10"
                  fill="none"
                  aria-hidden
                  className="m-0 h-[10px] w-[11px] translate-y-[0.5px]"
                >
                  <path
                    d="M25 14.5H15M19.2857 10L15 14.5L19.2857 19"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
            </HeroButton>
            {editing ? (
              // 이름 수정 — 새 기획안 만들기 창과 같은 HeroUI 기본 입력칸.
              // 높이는 제목 줄(24px × 1.4 ≈ 34px)과 같게 해 수정을 눌러도 아래 줄이 움직이지 않는다.
              // 칸 안 오른쪽에 글자 수, 옆에 취소·저장. Enter 저장 / Esc 취소, 칸 밖을 누르면 저장.
              <TextField
                value={draft}
                onChange={(value) => {
                  setDraft(value);
                  if (renameError) setRenameError(null);
                }}
                isInvalid={!!renameError}
                maxLength={MAX_TITLE_LENGTH}
                aria-label="기획안명"
                autoFocus
                className="w-[min(440px,100%)] min-w-0"
              >
                <div className="flex items-center gap-[6px]">
                  <div className="relative min-w-0 flex-1">
                    <Input
                      onFocus={(event) => event.currentTarget.select()}
                      onBlur={() => void commitRename()}
                      onKeyDown={(event) => {
                        if (event.nativeEvent.isComposing) return;
                        if (event.key === "Enter") void commitRename();
                        if (event.key === "Escape") cancelRename();
                      }}
                      fullWidth
                      // 오른쪽 안에 겹쳐 둔 글자 수 자리만큼 비운다.
                      className="h-[34px] rounded-[14px] pr-[56px]"
                    />
                    <span className="pointer-events-none absolute top-1/2 right-[14px] -translate-y-1/2 text-[12px] text-gray-400">
                      {draft.length}/{MAX_TITLE_LENGTH}
                    </span>
                  </div>
                  {/* 버튼을 눌러도 칸의 포커스가 빠지지 않게(빠지면 blur 저장이 먼저 돈다) 막는다. */}
                  <div
                    className="flex shrink-0 gap-[6px]"
                    onMouseDown={(event) => event.preventDefault()}
                  >
                    <HeroButton
                      variant="ghost"
                      onPress={cancelRename}
                      className="h-[34px] min-w-0 rounded-[13px] bg-tone-eeeeee px-[14px] text-[13px] font-medium text-zinc-900"
                    >
                      취소
                    </HeroButton>
                    <HeroButton
                      onPress={() => void commitRename()}
                      isPending={renameMutation.isPending}
                      className="h-[34px] min-w-0 rounded-[13px] bg-primary-500 px-[14px] text-[13px] font-medium text-white"
                    >
                      저장
                    </HeroButton>
                  </div>
                </div>
              </TextField>
            ) : (
              <h1 className="truncate text-[24px] leading-[1.4] font-semibold text-black">
                {title}
              </h1>
            )}
            {!locked && !editing && (
              <HeroButton
                isIconOnly
                variant="ghost"
                onPress={startRename}
                aria-label="기획안명 수정"
                className="size-auto shrink-0 rounded-none bg-transparent transition-opacity transform-none hover:opacity-70"
              >
                <Image
                  src="/icons/proposal-detail/edit.svg"
                  alt=""
                  width={14}
                  height={16.8}
                />
              </HeroButton>
            )}
          </div>
          {/* 이름이 겹치면 이 줄 자리에 안내를 띄운다(칸 아래 따로 띄우면 이 줄과 겹친다). */}
          {editing && renameError ? (
            <p
              role="alert"
              className="flex h-[24px] items-center pl-[54px] text-[12px] whitespace-nowrap text-danger"
            >
              {renameError}
            </p>
          ) : (
            <div
              data-tour="detail-save"
              className="flex items-center gap-[10px]"
            >
              <StatusBadge status={toStatus(proposal?.status ?? "new")} />
              {!locked && savingVisible ? (
                <p
                  role="status"
                  className="flex items-center gap-[6px] text-[12px] leading-[1.4] whitespace-nowrap text-gray-500"
                >
                  <Spinner
                    size="sm"
                    color="current"
                    className="size-[12px] shrink-0"
                  />
                  저장 중...
                </p>
              ) : (
                <p className="text-[12px] leading-[1.4] whitespace-nowrap text-gray-500">
                  {/* 제출 완료(시안)는 제출일 — 제출 뒤엔 편집이 막혀 최종 수정 시각이 곧 제출 시각이다. */}
                  {submitted ? "제출일시" : "최종 수정일시"}:{" "}
                  {formatDateTime(proposal?.updated_at, { withSeconds: true })}
                </p>
              )}
              {/* 지금 저장 — 자동 저장을 기다리지 않고 바로 저장. 바뀐 게 없어도 늘 누를 수 있다(지금 순서로 다시 저장). */}
              {!locked && (
                <Tooltip delay={300}>
                  <HeroButton
                    isIconOnly
                    variant="ghost"
                    aria-label="지금 저장"
                    onPress={() => void handleSave()}
                    className="size-[24px] min-w-0 rounded-[8px] p-0 text-gray-700 data-[hovered=true]:bg-gray-200"
                  >
                    <SaveIcon className="size-[16px]" />
                  </HeroButton>
                  <Tooltip.Content>지금 저장</Tooltip.Content>
                </Tooltip>
              )}
            </div>
          )}
        </div>

        {submitted ? (
          // 제출 취소 — 시안: 회색(#dde0ea) 45px · 곡률 15px, X 아이콘 + 진회색 글자.
          <HeroButton
            variant="ghost"
            onPress={handleCancelSubmit}
            isPending={cancelSubmitMutation.isPending}
            className="h-[45px] min-w-[171px] shrink-0 gap-[10px] rounded-[15px] bg-gray-200 px-[20px] text-[14px] font-bold text-gray-600 data-[hovered=true]:bg-gray-300"
          >
            <Image
              src="/icons/proposal-detail/cancel-submit.svg"
              alt=""
              width={12}
              height={12}
            />
            제출 취소
          </HeroButton>
        ) : !locked ? (
          // 제출하기 — 45px → 곡률 15px(시안 값), 보라 그림자.
          <HeroButton
            data-tour="detail-submit"
            variant="primary"
            onPress={handleSubmit}
            isPending={submitMutation.isPending}
            className="h-[45px] min-w-[171px] shrink-0 gap-[10px] rounded-[15px] bg-primary-500 px-[20px] text-[14px] font-bold text-white shadow-[0px_4px_10px_0px_rgba(163,59,209,0.2)]"
          >
            <Image
              src="/icons/proposal-detail/send.svg"
              alt=""
              width={14}
              height={11}
            />
            제출하기
          </HeroButton>
        ) : null}
      </header>

      {/* 본문 카드 — 도구 줄 + 슬라이드 목록 + 미리보기. 화면 아래까지 채우되, 최소 높이를 두지 않아
          iPad Safari처럼 보이는 높이가 낮아도 페이지 전체엔 스크롤이 생기지 않는다(목록·미리보기만 안에서 스크롤). */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[20px] border border-gray-200 bg-gray-50 shadow-[0px_2px_10px_0px_rgba(0,0,0,0.05)]">
        <div className="flex h-[56px] shrink-0 items-center justify-between border-b border-gray-200 pr-[10px] pl-[20px]">
          <p className="flex items-center gap-[10px] text-[12px] whitespace-nowrap">
            <span className="font-semibold text-black">
              슬라이드 {slides.length}
            </span>
            <span className="text-gray-500">
              선택된 매체 {orderedItems.length}개
            </span>
          </p>
          <div
            data-tour="detail-tools"
            className="flex items-center gap-[10px]"
          >
            {/* 도구 버튼 35px → 곡률 15px(시안 값). */}
            <HeroButton
              variant="outline"
              size="sm"
              onPress={() => void handleDownload()}
              isPending={downloading}
              className="h-[35px] gap-[5px] rounded-[15px]"
            >
              {/* HeroUI isPending은 누름만 막고 스피너는 그리지 않아, 받는 동안 아이콘 자리에 직접 돌린다. */}
              {downloading ? (
                <Spinner
                  size="sm"
                  color="current"
                  className="size-[16px] shrink-0"
                />
              ) : (
                <Image
                  src="/icons/proposal-detail/powerpoint.svg"
                  alt=""
                  width={16}
                  height={14.45}
                />
              )}
              다운로드
            </HeroButton>
            {/* 제출 완료(시안)엔 다운로드만 — 제출·계약된 기획안은 지우지 않는다. */}
            {!locked && (
              <HeroButton
                variant="danger-soft"
                size="sm"
                onPress={() => void handleDelete()}
                className="h-[35px] gap-[5px] rounded-[15px]"
              >
                <TrashOutlineIcon className="size-[18px]" />
                삭제
              </HeroButton>
            )}
          </div>
        </div>

        <div data-tour="detail-slides" className="flex min-h-0 flex-1">
          <SlideSidebar
            slides={slides}
            firstMediaIndex={firstMediaIndex}
            locked={locked}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onReorder={handleReorder}
            onDeleteSlide={handleDeleteSlide}
            renderThumb={renderSidebarThumb}
            onAddFromFavorites={() => setAddOpen(true)}
          />

          {/* 미리보기 — 회색 바탕 가운데에 기획안 템플릿 슬라이드. 미리보기 칸의 너비·높이 중 먼저 닿는
              쪽에 맞춰 16:9 그대로 줄이고 늘린다(가로로 넓고 낮은 iPad에서도 잘리거나 스크롤되지 않게).
              서머리는 날짜·수량, 매체 슬라이드는 상품(플랜)을 바로 고칠 수 있다(제출·계약 뒤엔 보기만). */}
          <section
            data-tour="detail-preview"
            className="flex min-w-0 flex-1 [align-items:safe_center] [justify-content:safe_center] overflow-auto bg-gray-100 p-[40px]"
          >
            <div className="flex min-w-0 flex-1 items-center justify-center self-stretch [container-type:size]">
              <div className="w-[min(100cqw,calc(100cqh*16/9))]">
                {selectedSummaryPage !== null && displayProposal ? (
                  <SummarySlide
                    proposal={displayProposal}
                    rows={summaryPages[selectedSummaryPage] ?? []}
                    startIndex={selectedSummaryPage * SUMMARY_PAGE_SIZE}
                    zoom={100}
                    interactive={!locked}
                    onPlanChange={locked ? undefined : handlePlanChange}
                    onStartDateChange={
                      locked ? undefined : handleStartDateChange
                    }
                    onMonthsChange={locked ? undefined : handleMonthsChange}
                    onProductionCountChange={
                      locked ? undefined : handleProductionCountChange
                    }
                  />
                ) : previewMediaItem ? (
                  <MediaSlide
                    item={previewMediaItem}
                    zoom={100}
                    plans={previewMediaItem.plans}
                    selectedPlanNo={currentPlanNo}
                    onPlanChange={
                      locked
                        ? undefined
                        : (planNo) =>
                            handlePlanChange(previewMediaItem.media_id, planNo)
                    }
                  />
                ) : selectedId === "thanks" ? (
                  <ThanksSlide zoom={100} />
                ) : (
                  <CoverSlide
                    title={proposal?.title}
                    updatedAt={proposal?.updated_at ?? null}
                    zoom={100}
                  />
                )}
              </div>
            </div>
          </section>
        </div>
      </div>

      {addOpen && (
        <AddFromFavoritesModal
          proposalId={id}
          existingIds={orderedItems.map((item) => item.media_id)}
          onClose={() => setAddOpen(false)}
        />
      )}
      {tourStep === "favorites" && (
        <FavoritesPickPreview
          rows={GUIDE_DEMO_FAVORITES}
          existingIds={orderedItems.map((item) => item.media_id)}
          selectedIds={[GUIDE_DEMO_FAVORITES[1].id]}
          visible={shownStep === "favorites"}
        />
      )}
      {confirmDialog}

      <div className="fixed inset-0 z-[60] flex items-center justify-center bg-scrim/70 px-[16px] sm:hidden">
        <div className="flex w-[343px] flex-col overflow-hidden rounded-[12px] bg-surface">
          <div className="flex flex-col items-center gap-[16px] px-[24px] py-[16px]">
            <CircleAlertIcon className="size-[32px] text-disabled" />
            <p className="text-center text-base font-semibold leading-[24px] text-black">
              해당 기능은 모바일에서 지원되지 않습니다.
              <br />
              데스크톱으로 이용해주시기 바랍니다.
            </p>
          </div>
          <HeroButton
            variant="ghost"
            onPress={() => router.push("/proposals")}
            className="h-auto w-full rounded-none border-t border-stroke bg-transparent px-0 py-[12px] text-center text-base font-semibold text-black transform-none"
          >
            닫기
          </HeroButton>
        </div>
      </div>
    </div>
  );
}
