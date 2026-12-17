"use client";

import {
  Button,
  Chip,
  Modal,
  Popover,
  ScrollShadow,
  Skeleton,
  Tabs,
  ToggleButton,
} from "@heroui/react";
import { MousePointerClick } from "lucide-react";
import dynamic from "next/dynamic";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";

import { formatAdFee } from "@/lib/media";
import {
  AgeRankBadge,
  RANK_IN_BAR_MIN_HEIGHT,
  ageRanks as getAgeRanks,
} from "@/components/common/AgeBarChart";
import { ExternalTrigger } from "@/components/common/ExternalTrigger";
import { ImageLightbox } from "@/components/common/ImageLightbox";
import { MediaImageCarousel } from "@/components/common/MediaImageCarousel";
import { MediaThumbnail } from "@/components/common/MediaThumbnail";
import {
  ChevronLeftIcon,
  ChevronRightBoldIcon,
  ChevronRightIcon,
  CloseMediumIcon,
  FolderAddIcon,
  LocationFilledIcon,
  Logo,
  LoveIcon,
  ProfileFilledIcon,
  TrendingUpIcon,
} from "@/components/icons";
import { useFavorite } from "@/hooks/favorites";
import { cn } from "@/lib/utils";
import { MediaBadgeChip } from "@/components/common/MediaBadgeChip";
import { MovingChip } from "@/components/common/MovingChip";
import { SkeletonLoading } from "@/components/common/SkeletonLoading";
import { SalesTypeChip } from "@/components/common/SalesTypeChip";

import { MediaLocationMapModal } from "./media-detail/MediaLocationMapModal";
import { NearbyStations } from "./media-detail/NearbyStations";
import { PackageMembers } from "./media-detail/PackageMembers";
import {
  DEFAULT_MEDIA_OPTIONS,
  isOohMedia,
  MediaOptionsPriceBox,
  type MediaOptionsValue,
  mediaOptionTotals,
} from "./media-detail/MediaOptions";
import {
  type MediaDetailAgeRatio,
  type MediaDetailPopulationVM,
  type MediaDetailViewModel,
  useMediaDetailViewModel,
} from "./media-detail/useMediaDetailViewModel";

// 금액 — 광고비가 없으면 "별도 문의"(제작비는 없으면 칸째 숨기므로 여기 오지 않는다).
const formatKrw = formatAdFee;

/** 백엔드 연령 라벨("10"+under, "20대", "60"+over) → 시안 표기("10대", "60대+"). */
function ageLabel(age: MediaDetailAgeRatio): string {
  if (age.bound === "under") return `${age.label}대`;
  if (age.bound === "over") return `${age.label}대+`;
  return age.label;
}

/** 인구 카드 제목 — 요일별 그래프가 메인이면 "요일별 유동인구"/"요일별 역 승하차", 아니면 그대로(모바일 탭 이름도 같게). */
function populationHeading(population: MediaDetailPopulationVM): string {
  if (population.bandAverages) return "시간대별 유동인구";
  return population.weekdayDaily
    ? population.title.replace(/^[월일]평균/, "요일별")
    : population.title;
}

// 카테고리·판매 유형·매체 유형은 상단 칩/태그로 따로 보여주므로 스펙 칸에서는 뺀다.
// 고정/이동은 매체 찾기의 고정·이동 탭으로 이미 나뉘어 있어 굳이 보여 주지 않는다.
const SPEC_EXCLUDED_LABELS = new Set([
  "매체 카테고리",
  "타입",
  "판매 형태",
  "고정/이동",
]);

/** 매체 상세 팝업 — 목록/마커에서 매체를 고르면 띄운다. 페이지로 이동하지 않으므로 검색 결과·지도 상태가 유지된다.
 *
 * 닫히면 부모가 바로 언마운트한다(열림 상태를 안에서 들고 있지 않음) — 프로젝트의 다른
 * 모달과 같은 방식이고, 닫는 순간 상세 데이터가 사라져 내용이 비는 것도 막는다.
 */
export function MediaDetailModal({
  mediaId,
  onClose,
  onAddProposal,
}: {
  mediaId: string;
  onClose: () => void;
  /**
   * 기획안 담기 — 부모가 이 모달을 연 채로 담기 모달(AddToProposalModal)을 위에 띄운다.
   * 담기 모달도 HeroUI Modal이라 react-aria가 모달 겹침(포커스·바깥 클릭)을 알아서 처리한다.
   */
  onAddProposal?: (
    mediaId: string,
    planNo?: number,
    options?: { months: number; productionCount: number },
  ) => void;
}) {
  const { vm } = useMediaDetailViewModel(mediaId);
  // 상품·개월 수·제작 수 — 가격 칸 금액과 "기획안 담기"에 같이 쓴다.
  const [options, setOptions] = useState<MediaOptionsValue>(
    DEFAULT_MEDIA_OPTIONS,
  );
  // 관심 매체 — 회원은 서버에 저장(저장되면 위쪽 알림), 비회원은 로그인 안내 알림.
  const { liked, setLiked } = useFavorite(mediaId, {
    notifyName: vm?.name ?? "",
  });

  return (
    <DetailModalShell
      ariaLabel="매체 상세"
      title="매체 정보"
      hint="매체 상세 정보를 확인하고 기획안에 담을 수 있습니다."
      onClose={onClose}
      footer={
        vm && (
          <DetailActions
            liked={liked}
            onLikedChange={setLiked}
            onClose={onClose}
            onAddProposal={() => {
              const totals = mediaOptionTotals(vm, options);
              onAddProposal?.(vm.id, totals.plan?.planNo, {
                months: totals.months,
                productionCount: totals.productionCount,
              });
            }}
          />
        )
      }
    >
      {vm ? (
        <MediaDetailBody
          vm={vm}
          options={{ value: options, onChange: setOptions }}
          locationHint
        />
      ) : (
        <MediaDetailSkeleton />
      )}
    </DetailModalShell>
  );
}

/**
 * 상세 팝업 틀 — 매체 정보 팝업과 콜라보 매장 정보 팝업(StoreDetailModal, 11-16 사용자: "admix처럼 상세 팝업")이 같이 쓴다.
 * 닫기 · 머리 줄(제목 + 짧은 설명) · 본문 · 아래 고정 버튼 줄.
 */
export function DetailModalShell({
  ariaLabel,
  title,
  hint,
  onClose,
  footer,
  narrow = false,
  children,
}: {
  ariaLabel: string;
  title: string;
  hint: string;
  onClose: () => void;
  /** 버튼 줄 — 불러오는 동안은 비워 둔다. */
  footer?: ReactNode;
  /**
   * 좁은 팝업(860px) — 매장 정보 팝업: 가로 사진(440px, 4:3) 옆 칸 360px.
   * 처음엔 정사각형 사진(360px)에 맞춰 780px(11-16 사용자: "너비를 좁혀도 될 듯") → 11-19 사진을 가로로 바꾸며 넓혔다.
   */
  narrow?: boolean;
  children: ReactNode;
}) {
  return (
    <Modal.Backdrop
      isOpen
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      variant="opaque"
    >
      {/* 시안 팝업 폭 940px(좁은 팝업 780px). HeroUI 기본 사이즈(max-w-lg)는 좁아서 덮어쓴다. */}
      <Modal.Container
        placement="center"
        className={cn(
          "sm:w-full sm:p-[20px]",
          narrow ? "sm:max-w-[900px]" : "sm:max-w-[980px]",
        )}
      >
        <Modal.Dialog
          aria-label={ariaLabel}
          className="w-full max-w-full gap-[10px] rounded-[20px] bg-surface p-[20px] shadow-[0px_4px_60px_0px_rgba(0,0,0,0.25)] max-sm:gap-[12px] max-sm:p-[16px]"
        >
          <Modal.CloseTrigger className="top-[20px] right-[20px] z-10 size-[28px] rounded-[11px] border border-tone-ececef bg-tone-eaeaeb p-0 text-tone-70707a max-sm:top-[16px] max-sm:right-[16px]">
            <CloseMediumIcon className="size-[24px]" />
          </Modal.CloseTrigger>

          {/* 제목은 줄바꿈되지 않게 고정 폭으로 둔다. 모바일은 설명 문구를 빼고 닫기 버튼(28px)과
              같은 높이의 헤더 줄로 둔다. */}
          <div className="flex h-[39px] shrink-0 items-center gap-[8px] pr-[40px] pb-[10px] max-sm:h-[28px] max-sm:pb-0">
            <p className="shrink-0 text-[16px] font-semibold whitespace-nowrap text-black">
              {title}
            </p>
            <p className="truncate text-[12px] text-tone-888888 max-sm:hidden">
              {hint}
            </p>
          </div>

          <Modal.Body className="m-0 flex flex-col gap-[10px] p-0">
            {children}
          </Modal.Body>

          {/* 버튼 줄은 본문 스크롤 밖에 두어 헤더처럼 아래에 고정한다. */}
          {footer && (
            <Modal.Footer className="mt-0 gap-[8px]">{footer}</Modal.Footer>
          )}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/**
 * 가이드용 매체 정보 창 — 예시 데이터(vm)를 팝업과 똑같은 모양으로 띄운다. 데이터를 불러오지 않고,
 * 모달이 아니라서(포커스 가두기·바깥 클릭 닫기 없음) 가이드 판 아래에 보여 주기만 한다.
 * 가이드 판(z-70)보다 아래, 화면(LNB z-40·AI 믹시 패널 z-50)보다 위.
 */
export function MediaDetailPreview({
  vm,
  visible,
}: {
  vm: MediaDetailViewModel;
  /** 먼저 그려 자리를 재고, 밝힌 자리가 옮겨 갈 때 드러낸다. */
  visible: boolean;
}) {
  const [options, setOptions] = useState<MediaOptionsValue>({
    ...DEFAULT_MEDIA_OPTIONS,
    months: 3,
    productionCount: 2,
  });
  return (
    <div
      aria-hidden
      className={cn(
        "fixed inset-0 z-[60] flex items-center justify-center p-[20px] transition-opacity duration-300 ease-out max-sm:p-[12px] motion-reduce:transition-none",
        !visible && "opacity-0",
      )}
    >
      <div className="flex max-h-full w-full max-w-[940px] flex-col gap-[10px] rounded-[20px] bg-surface p-[20px] shadow-[0px_4px_60px_0px_rgba(0,0,0,0.25)] max-sm:gap-[12px] max-sm:p-[16px]">
        <div className="flex h-[39px] shrink-0 items-center gap-[8px] pb-[10px] max-sm:h-[28px] max-sm:pb-0">
          <p className="shrink-0 text-[16px] font-semibold whitespace-nowrap text-black">
            매체 정보
          </p>
          <p className="truncate text-[12px] text-tone-888888 max-sm:hidden">
            매체 상세 정보를 확인하고 기획안에 담을 수 있습니다.
          </p>
        </div>
        <div className="flex min-h-0 flex-col gap-[10px] overflow-y-auto">
          <MediaDetailBody
            vm={vm}
            options={{ value: options, onChange: setOptions }}
          />
        </div>
        <div className="flex shrink-0 justify-end gap-[8px]">
          <DetailActions
            liked={false}
            onLikedChange={() => {}}
            onClose={() => {}}
            onAddProposal={() => {}}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * 매체 정보 본문만 — 팝업 틀 없이 다른 화면(기획안 상세의 매체 슬라이드 자리 등)에 끼워 쓴다.
 * 사진·이름·주소·칩·가격·설명·유동인구·스펙(모바일은 탭)을 팝업과 똑같이 보여 준다.
 */
export function MediaDetailInfo({ mediaId }: { mediaId: string }) {
  const { vm } = useMediaDetailViewModel(mediaId);
  return vm ? <MediaDetailBody vm={vm} /> : <MediaDetailSkeleton />;
}

/** 상세를 불러오는 동안 본문 자리를 채우는 뼈대 — 이미지·이름·주소·칩·가격 칸 배치를 따른다.
 *  흐리게 깔고 그 위에 빙글빙글 도는 심볼을 띄운다. 매장 정보 팝업도 같은 뼈대. */
export function MediaDetailSkeleton() {
  return (
    <SkeletonLoading>
      <div className="flex flex-col gap-[20px]">
        <div className="flex flex-col gap-[20px] md:flex-row">
          <div className="flex w-full shrink-0 flex-col gap-[10px] md:w-[440px]">
            <Skeleton className="h-[240px] w-full rounded-[10px]" />
            <div className="flex gap-[8px]">
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton
                  key={i}
                  className="h-[60px] w-[104px] rounded-[10px]"
                />
              ))}
            </div>
          </div>
          <div className="flex w-full min-w-0 flex-1 flex-col gap-[10px]">
            <Skeleton className="h-[26px] w-[70%] rounded-[6px]" />
            <Skeleton className="h-[16px] w-[55%] rounded-[6px]" />
            <Skeleton className="h-[24px] w-[160px] rounded-[10px]" />
            <Skeleton className="h-[98px] w-full rounded-[12px]" />
            <Skeleton className="h-[16px] w-full rounded-[6px]" />
            <Skeleton className="h-[16px] w-[80%] rounded-[6px]" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-[12px]">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-[62px] rounded-[10px]" />
          ))}
        </div>
      </div>
    </SkeletonLoading>
  );
}

type OptionsControl = {
  value: MediaOptionsValue;
  onChange: (next: MediaOptionsValue) => void;
};

// 위치 말풍선 — 팝업이 자리 잡은 뒤 띄우고, 잠깐 보여 준 뒤 저절로 닫는다.
const LOCATION_HINT_DELAY_MS = 400;
const LOCATION_HINT_SHOW_MS = 3000;

/**
 * 매체 정보 팝업을 열면 주소를 가리키며 "눌러서 매체 위치와 방향을 확인해 보세요"를 잠깐 띄운다 — 주소를 누르면
 * 위치 지도가 뜬다는 걸 알린다. 담기 알림 말풍선(ProposalCallout)과 같은 어두운 모양이고, 화면을 막지 않는다
 * (isNonModal). 3초 뒤나 아무 데나 누르면 닫히고, 말풍선을 누르면 지도를 연다.
 */
function LocationHintCallout({
  triggerRef,
  onPress,
}: {
  triggerRef: RefObject<HTMLButtonElement | null>;
  onPress: () => void;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const show = window.setTimeout(() => setOpen(true), LOCATION_HINT_DELAY_MS);
    const hide = window.setTimeout(
      () => setOpen(false),
      LOCATION_HINT_DELAY_MS + LOCATION_HINT_SHOW_MS,
    );
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(hide);
    };
  }, []);

  // 아무 데나 누르면 닫는다(말풍선 자체를 누른 건 onPress 가 받는다).
  const calloutRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (calloutRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, [open]);

  return (
    <Popover isOpen={open} onOpenChange={setOpen}>
      <ExternalTrigger />
      <Popover.Content
        triggerRef={triggerRef}
        isNonModal
        placement="bottom start"
        offset={10}
        className="max-w-[min(320px,calc(100vw-24px))] rounded-[20px] border-0 bg-scrim/75 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.35)] backdrop-blur-[8px] [&_[data-slot=popover-overlay-arrow]]:fill-scrim/75"
      >
        <Popover.Arrow />
        {/* 좁은 화면에서 말풍선 글이 줄바꿈되게 whitespace-normal(HeroUI 기본은 줄바꿈 막기). */}
        <Button
          ref={calloutRef}
          variant="ghost"
          onPress={() => {
            setOpen(false);
            onPress();
          }}
          className="flex h-auto w-auto items-center justify-start gap-[6px] bg-transparent px-[14px] py-[10px] text-left whitespace-normal [font:inherit] outline-none transform-none [&_svg]:m-0"
        >
          <MousePointerClick
            aria-hidden
            className="size-[15px] shrink-0 text-white/80"
          />
          <span className="text-[13px] font-medium break-keep text-white">
            눌러서 매체 위치와 방향 확인
          </span>
        </Button>
      </Popover.Content>
    </Popover>
  );
}

/**
 * options가 있으면(매체 정보 팝업) 상품·개월 수·제작 수를 고르고 가격 칸이 그 금액으로 바뀐다.
 * 없으면(기획안 슬라이드 자리 등) 기존처럼 단가만 보여 준다.
 */
function MediaDetailBody({
  vm,
  options,
  locationHint = false,
}: {
  vm: MediaDetailViewModel;
  options?: OptionsControl;
  /** 열자마자 주소에 "눌러서 매체 위치와 방향을 확인해 보세요" 말풍선을 잠깐 띄운다(매체 정보 팝업만). */
  locationHint?: boolean;
}) {
  const specs: [string, string][] = [
    ...vm.features.filter(([label]) => !SPEC_EXCLUDED_LABELS.has(label)),
    ...(vm.sizeText ? [["매체 크기", vm.sizeText] as [string, string]] : []),
  ];

  // 모바일 크게 보기 — 연 장 번호(닫혀 있으면 null). PC는 ImageGallery 가 따로 연다.
  const [mobileLightbox, setMobileLightbox] = useState<number | null>(null);
  // 주소를 누르면 여는 위치 지도.
  const [mapOpen, setMapOpen] = useState(false);
  const addressRef = useRef<HTMLButtonElement>(null);

  return (
    <>
      {/* PC(가로 배치)는 이미지 칸을 오른쪽 정보 칸 높이에 맞춰 늘린다 — 위·아래 끝이 나란하다. */}
      <div className="flex flex-col items-center gap-[20px] max-sm:gap-[16px] md:flex-row md:items-stretch">
        <ImageGallery images={vm.images} />
        {/* 모바일은 목록 카드처럼 끌어서 넘기고(점으로 장 수), 누르면 PC처럼 크게 보기(보고 있던 장부터). */}
        <MediaImageCarousel
          slides={vm.images.length > 0 ? vm.images : [undefined]}
          sizes="100vw"
          className="h-[200px] w-full shrink-0 rounded-[10px] sm:hidden"
          onSlideClick={setMobileLightbox}
        />
        {mobileLightbox != null && (
          <ImageLightbox
            images={vm.images}
            initialIndex={mobileLightbox}
            onClose={() => setMobileLightbox(null)}
          />
        )}

        <div className="flex w-full min-w-0 flex-1 flex-col items-start gap-[10px]">
          {/* 칩은 매체명 첫 줄에 맞춘다(매체명이 두 줄이 돼도 가운데로 내려가지 않게).
              모바일에서 정류장 번호가 있으면 매체명은 다음 줄로 내린다. */}
          <div className="flex min-w-0 items-start gap-[8px] max-sm:flex-wrap max-sm:gap-y-[6px]">
            {vm.badge && (
              <MediaBadgeChip
                badge={vm.badge}
                size="md"
                explain
                className="mt-[2px] max-sm:mt-0"
              />
            )}
            {vm.stopNo && (
              // 쉘터 정류장 번호 — 현장에서 정류장을 찾을 때 쓰는 번호라 매체명 앞에 진한 알약으로. 다크는 zinc 가 뒤집혀 밝아지므로 어두운 회색을 hex 로 고정.
              <span className="mt-[3px] inline-flex shrink-0 items-center gap-[5px] rounded-[6px] bg-zinc-900 px-[7px] dark:bg-[#3f3f46] py-[2px] text-[12px] leading-[18px] whitespace-nowrap text-white max-sm:mt-[1px]">
                <span className="font-medium text-white/70">정류장 번호</span>
                <span className="font-bold">{vm.stopNo}</span>
              </span>
            )}
            <p
              className={cn(
                "text-[20px] leading-[28px] font-bold text-black max-sm:text-[17px] max-sm:leading-[24px]",
                vm.stopNo && "max-sm:basis-full",
              )}
            >
              {vm.name}
            </p>
          </div>

          {/* 좌표가 있는 고정 매체는 주소를 누르면 위치 지도(매체 자리·방향)를 띄운다. */}
          {vm.location ? (
            // data-tour — 매체 찾기 가이드 "위치·방향 지도" 단계가 밝히는 자리.
            // 긴 주소는 줄바꿈되게 whitespace-normal, 글자 굵기 · 줄 높이는 HeroUI 기본 대신 물려받는다.
            <Button
              ref={addressRef}
              variant="ghost"
              data-tour="detail-location"
              onPress={() => setMapOpen(true)}
              className="group flex h-auto items-center justify-start gap-[3px] bg-transparent px-0 text-left whitespace-normal [font:inherit] transform-none [&_svg]:m-0"
            >
              <LocationFilledIcon className="size-[14px] shrink-0 text-tone-6c757d group-hover:text-black" />
              <span className="text-[12px] text-tone-6c757d underline underline-offset-2 group-hover:text-black">
                {vm.address ?? "지도에서 위치 보기"}
              </span>
            </Button>
          ) : (
            <div className="flex items-center gap-[3px]">
              {/* 이동 매체는 주소 대신 운행 지역이라 목록 카드처럼 "이동" 칩을 앞에 붙인다. */}
              {vm.isMoving ? (
                <MovingChip className="mr-[2px]" />
              ) : (
                <LocationFilledIcon className="size-[14px] shrink-0 text-tone-6c757d" />
              )}
              <span className="text-[12px] text-tone-6c757d">
                {vm.address ?? "-"}
              </span>
            </div>
          )}
          {locationHint && vm.location && (
            <LocationHintCallout
              triggerRef={addressRef}
              onPress={() => setMapOpen(true)}
            />
          )}
          {mapOpen && vm.location && (
            <MediaLocationMapModal
              name={vm.name}
              address={vm.address}
              lat={vm.location.lat}
              lng={vm.location.lng}
              direction={vm.location.direction}
              spread={vm.location.spread}
              members={packageMembers(vm.packages)}
              onClose={() => setMapOpen(false)}
            />
          )}

          <NearbyStations stations={vm.nearbyStations} />

          {(vm.categoryLarge || vm.salesType) && (
            <div className="flex items-center gap-[10px]">
              {/* 정렬·shrink-0·가로 패딩(8px)은 HeroUI Chip 기본값이라 색·모서리·세로 여백만 준다. */}
              {vm.categoryLarge && (
                <Chip className="gap-0 rounded-[8px] bg-tone-ededef py-[3px] text-[11px] leading-[16.5px] text-zinc-500">
                  {vm.categoryLarge}
                  {vm.categorySmall && (
                    <>
                      <ChevronRightBoldIcon className="size-[16px] shrink-0" />
                      {vm.categorySmall}
                    </>
                  )}
                </Chip>
              )}
              {vm.salesType && (
                <SalesTypeChip
                  salesType={vm.salesType}
                  className="rounded-[10px]"
                />
              )}
            </div>
          )}

          {/* 팝업은 가격 칸 안에서 상품·개월 수·제작 수를 고른다(PC·모바일 같음). */}
          {options ? (
            // data-tour — 매체 찾기 가이드가 상품·개월 수·제작 수를 밝히는 자리.
            <div data-tour="detail-options" className="w-full">
              <MediaOptionsPriceBox
                vm={vm}
                value={options.value}
                onChange={options.onChange}
              />
            </div>
          ) : (
            <PriceBox vm={vm} />
          )}

          <PackageMembers
            packages={vm.packages}
            current={
              vm.location
                ? { name: vm.name, lat: vm.location.lat, lng: vm.location.lng }
                : null
            }
          />

          {vm.description && (
            <div className="w-full max-sm:hidden">
              <Description text={vm.description} />
            </div>
          )}
        </div>
      </div>

      <MobileDetailTabs vm={vm} specs={specs} />

      {/* data-tour — 매체 찾기 가이드가 유동인구·매체 정보를 밝히는 자리(모바일은 위 탭). */}
      <div
        data-tour="detail-info"
        className="flex flex-col gap-[10px] pb-[10px] max-sm:hidden md:flex-row md:items-start"
      >
        {vm.population && <PopulationCard population={vm.population} />}

        {/* 인구 카드가 있으면 오른쪽을 카드 높이(315px)에 맞추고, 넘치는 항목은 안에서 스크롤한다. */}
        <div
          className={cn(
            "flex w-full min-w-0 flex-1 flex-col gap-[10px] md:pl-[10px]",
            vm.population && "md:h-[315px]",
          )}
        >
          <SpecSection
            oohType={vm.oohType}
            specs={specs}
            showTitle
            scrollable={!!vm.population}
          />
        </div>
      </div>
    </>
  );
}

/** 이 매체가 든 패키지들에 함께 묶인 매체 — 패키지가 여럿이면 한 번씩만. */
function packageMembers(packages: MediaDetailViewModel["packages"]) {
  const seen = new Set<string>();
  return packages.flatMap((p) =>
    p.members.filter((m) => !seen.has(m.id) && seen.add(m.id)),
  );
}

/** 매체 정보 값이 이보다 길면 PC 반 칸에서 줄이 바뀐다 — 한 줄을 다 쓰게 한다. */
const LONG_SPEC_VALUE = 14;

/** 매체 정보(스펙) — 매체 유형 칩, 안내 문구, 항목 격자. */
function SpecSection({
  oohType,
  specs,
  showTitle,
  scrollable = false,
}: {
  oohType: string | null;
  specs: [string, string][];
  /** 모바일 탭은 탭 이름이 제목을 대신해 뺀다. */
  showTitle?: boolean;
  /** 부모 높이가 정해져 있을 때 — 항목 격자만 남은 높이 안에서 스크롤(위아래 그림자). */
  scrollable?: boolean;
}) {
  const grid = (
    // 모바일도 반 칸씩 — 반 칸에 이름·값이 나란히 안 들어가 이름 아래 값을 둔다.
    <div className="grid grid-cols-2 gap-[12px] max-sm:gap-[8px]">
      {specs.map(([label, value]) => (
        // PC는 이름과 값을 한 줄에. 값이 길면 한 줄을 다 쓴다.
        <div
          key={label}
          className={cn(
            "flex min-w-0 items-baseline justify-between gap-[8px] rounded-[10px] border border-tone-ececef bg-gray-50 px-[12px] py-[9px] font-semibold max-sm:flex-col max-sm:items-start max-sm:justify-start max-sm:gap-[2px] max-sm:px-[10px] max-sm:py-[8px]",
            value.length > LONG_SPEC_VALUE && "col-span-2",
          )}
        >
          <p className="shrink-0 text-[11px] tracking-[0.6px] whitespace-nowrap text-zinc-400">
            {label}
          </p>
          <p className="min-w-0 text-right text-[13px] break-keep text-zinc-900 max-sm:text-left">
            {value}
          </p>
        </div>
      ))}
    </div>
  );
  return (
    <>
      <div className="flex items-center justify-between">
        {showTitle && (
          <p className="text-[14px] font-bold text-black">매체 정보</p>
        )}
        {/* HeroUI Chip 기본값(회색 배경·20px 행간·font-medium)은 시안 값으로 덮는다. */}
        {oohType && (
          <Chip className="rounded-[12.5px] border border-tone-ececef bg-surface px-[12px] py-[6px] text-[12px] leading-[1.43] font-semibold text-tone-8c8c94">
            {/* 글자만 넣으면 Chip이 라벨(좌우 2px 여백)로 감싸 폭이 늘어나서 직접 0으로 둔다. */}
            <Chip.Label className="px-0">{oohType}</Chip.Label>
          </Chip>
        )}
      </div>
      <p className="text-[12px] text-tone-888888">
        매체 유형별로 항목이 달라집니다.
      </p>
      {specs.length > 0 &&
        (scrollable ? (
          <ScrollShadow size={24} className="min-h-0 flex-1 pr-[4px]">
            {grid}
          </ScrollShadow>
        ) : (
          grid
        ))}
    </>
  );
}

// 모바일 상세 탭 — 선택 표시는 밑줄. HeroUI 탭의 알약 모양(배경·둥근 모서리)은 덮어쓴다.
const MOBILE_TAB =
  "-mb-px h-[40px] flex-1 rounded-none border-b-2 border-transparent bg-transparent px-[4px] text-[13px] font-medium whitespace-nowrap text-tone-8c8c94 data-[selected=true]:border-gray-900 data-[selected=true]:font-semibold data-[selected=true]:text-gray-900";

/** 모바일 전용 — 매체 설명·인구(실시간/직접 입력)·매체 정보를 탭으로 나눠 본다. 내용이 없는 탭은 뺀다. */
function MobileDetailTabs({
  vm,
  specs,
}: {
  vm: MediaDetailViewModel;
  specs: [string, string][];
}) {
  const tabs = [
    ...(vm.description ? [{ key: "description", label: "매체 설명" }] : []),
    ...(vm.population
      ? [{ key: "population", label: populationHeading(vm.population) }]
      : []),
    { key: "specs", label: "매체 정보" },
  ];
  const [tab, setTab] = useState(tabs[0].key);

  return (
    <Tabs
      data-tour="detail-info"
      selectedKey={tab}
      onSelectionChange={(key) => setTab(String(key))}
      className="w-full gap-0 sm:hidden"
    >
      <Tabs.List
        aria-label="매체 상세 항목"
        className="w-full rounded-none border-b border-tone-ececef bg-transparent p-0"
      >
        {tabs.map(({ key, label }) => (
          <Tabs.Tab key={key} id={key} className={MOBILE_TAB}>
            {label}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {vm.description && (
        <Tabs.Panel id="description" className="pt-[14px]">
          <p className="text-[13px] leading-[20px] whitespace-pre-wrap text-black">
            {vm.description}
          </p>
        </Tabs.Panel>
      )}
      {vm.population && (
        <Tabs.Panel id="population" className="pt-[14px]">
          <PopulationCard population={vm.population} />
        </Tabs.Panel>
      )}
      <Tabs.Panel id="specs" className="flex flex-col gap-[10px] pt-[14px]">
        <SpecSection oohType={vm.oohType} specs={specs} />
      </Tabs.Panel>
    </Tabs>
  );
}

/**
 * 닫기·관심 매체·기획안 담기. 모바일은 세 버튼이 폭을 나눠 채운다.
 * 매장 정보 팝업은 기획안 담기 없이 닫기 · 하트(관심 매장)만.
 */
export function DetailActions({
  liked,
  onLikedChange: setLiked,
  onClose,
  onAddProposal,
  likeLabel = "관심 매체",
  likeSlot,
}: {
  liked: boolean;
  onLikedChange: (liked: boolean) => void;
  onClose: () => void;
  /** 없으면 기획안 담기 버튼을 뺀다. */
  onAddProposal?: () => void;
  likeLabel?: string;
  /** 하트 자리에 대신 둘 버튼 — 광고주가 아닌 회원의 매장 정보 팝업은 "콜라보 바로 가기"(11-19). */
  likeSlot?: ReactNode;
}) {
  return (
    <>
      <Button
        variant="ghost"
        onPress={onClose}
        className={cn(
          "h-auto rounded-[17px] bg-tone-eeeeee px-[14px] py-[10px] text-[13px] font-medium max-sm:text-[12px] text-zinc-900",
          "w-[96px] max-sm:w-auto max-sm:min-w-0 max-sm:flex-1 max-sm:px-[8px]",
        )}
      >
        닫기
      </Button>
      {/* 꺼짐: 흰 바탕 + 회색 하트(아직 안 담김), 마우스를 올리면 바탕만 살짝 어두워진다. 켜짐: 연분홍 바탕·붉은 테두리 + 빨간 하트·글자.
            켜는 순간 하트가 살짝 튀어 눌렸다는 걸 알려 준다. 폭은 고정이라 상태가 바뀌어도 버튼이 흔들리지 않는다. */}
      {likeSlot ?? (
      <ToggleButton
        variant="ghost"
        aria-label={likeLabel}
        isSelected={liked}
        onChange={setLiked}
        className={cn(
          "h-auto gap-[9px] rounded-[18px] border px-[14px] py-[10px] text-[13px] transition-colors max-sm:text-[12px]",
          "w-[120px] max-sm:w-auto max-sm:min-w-0 max-sm:flex-1 max-sm:gap-[6px] max-sm:px-[8px]",
          liked
            ? "border-tone-ffccc7 bg-tone-fff1f0 font-semibold text-red data-[hovered=true]:bg-tone-ffe7e5 data-[selected=true]:bg-tone-fff1f0 data-[selected=true]:data-[hovered=true]:bg-tone-ffe7e5"
            : "border-tone-ececef bg-surface font-medium text-zinc-900 data-[hovered=true]:bg-zinc-50",
        )}
      >
        <LoveIcon
          key={liked ? "on" : "off"}
          className={cn(
            "size-[14px] shrink-0 transition-colors max-sm:size-[13px]",
            liked
              ? "animate-[admix-like-pop_280ms_ease-out] text-red"
              : "text-placeholder",
          )}
        />
        {likeLabel}
      </ToggleButton>
      )}
      {onAddProposal && (
        <Button
          variant="primary"
          onPress={onAddProposal}
          className={cn(
            "h-auto gap-[6px] rounded-[17px] bg-primary-500 px-[14px] py-[10px] text-[13px] font-medium text-white max-sm:text-[12px]",
            "w-[150px] max-sm:w-auto max-sm:min-w-0 max-sm:flex-[1.3] max-sm:px-[8px]",
          )}
        >
          <FolderAddIcon className="shrink-0 text-zinc-50 dark:text-white" />
          기획안 담기
        </Button>
      )}
    </>
  );
}

// 썸네일 줄(440px)에 다 들어가는 장 수 — 이보다 많으면 줄을 옆으로 넘길 수 있게(화살표·마우스 휠) 한다.
const THUMBS_PER_VIEW = 4;
const THUMB_W = 104;
const THUMB_GAP = 8;
// 가로 사진(매장 정보 팝업) — 칸 440px에 큰 사진 4:3(330px), 썸네일도 4:3(104 × 78)으로 4장이 꼭 맞게.

export function ImageGallery({
  images,
  landscape = false,
  captions,
  thumbLabels,
  onOpen,
  initialIndex = 0,
}: {
  images: string[];
  /**
   * 큰 사진 · 썸네일을 가로 4:3으로 고정(매장 정보 팝업, 2026-11-19 사용자: "가로로 사진을 찍거든").
   * 11-16엔 정사각형("매장 사진을 정사각형으로 보여줘")이었다. 매체 정보 팝업은 칸 높이에 맞춰 늘어난다(그대로).
   */
  landscape?: boolean;
  /** 큰 사진 위에 겹칠 것(images 와 같은 순서) — 매장 정보 팝업의 사진 분류 · 설명 · 펼쳐보기 버튼(누를 것만 pointer-events-auto). */
  captions?: (ReactNode | undefined)[];
  /** 썸네일 왼쪽 아래 작은 이름표(images 와 같은 순서) — 매장 사진 분류(외관 · 내관 …). */
  thumbLabels?: (string | undefined)[];
  /** 큰 사진을 누르면 — 주면 안의 크게 보기 대신 이걸 부른다(매장: 설명이 붙은 크게 보기). */
  onOpen?: (index: number) => void;
  /**
   * 처음 고를 장 — 썸네일 줄도 그 장이 왼쪽 끝에 오게 옮겨 둔다(뒤로 이어지는 장이 보이게).
   * 매장 정보 팝업은 분류를 펼치거나 접을 때 key 를 바꿔 새로 그리며 대표 사진 자리를 준다.
   */
  initialIndex?: number;
}) {
  const thumbW = THUMB_W;
  const [index, setIndex] = useState(initialIndex);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const current = images[index];
  const slidable = images.length > THUMBS_PER_VIEW;
  const stripRef = useRef<HTMLDivElement>(null);
  // 양 끝에 더 넘길 썸네일이 남았는지 — 남은 쪽에만 화살표를 띄운다.
  const [edge, setEdge] = useState({ left: false, right: false });

  useEffect(() => {
    const strip = stripRef.current;
    if (!slidable || !strip) return;
    const update = () =>
      setEdge({
        left: strip.scrollLeft > 1,
        right: strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1,
      });
    // 마우스 휠(위아래)로도 옆으로 넘긴다 — 썸네일 줄에 스크롤바가 없어 마우스만으로는 넘길 방법이 없다.
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const max = strip.scrollWidth - strip.clientWidth;
      const next = Math.max(0, Math.min(max, strip.scrollLeft + e.deltaY));
      if (next === strip.scrollLeft) return; // 끝에 닿으면 모달 스크롤로 넘긴다
      e.preventDefault();
      strip.scrollLeft = next;
    };
    update();
    strip.addEventListener("scroll", update, { passive: true });
    strip.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("resize", update);
    return () => {
      strip.removeEventListener("scroll", update);
      strip.removeEventListener("wheel", onWheel);
      window.removeEventListener("resize", update);
    };
  }, [slidable]);

  // 처음 고른 장을 줄 왼쪽 끝으로(끝을 넘으면 브라우저가 맨 끝에 멈춘다) — 아래 "보이게 옮기기"보다 먼저.
  // 처음 한 번만이라 의존성을 비워 둔다(새로 그릴 땐 부모가 key 를 바꾼다).
  useEffect(() => {
    const strip = stripRef.current;
    if (strip && initialIndex > 0)
      strip.scrollLeft = initialIndex * (thumbW + THUMB_GAP);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 고른 장이 줄 밖에 있으면 보이도록 옮긴다(크게 보기에서 넘기고 돌아온 경우 등).
  useEffect(() => {
    const strip = stripRef.current;
    if (!slidable || !strip) return;
    const left = index * (thumbW + THUMB_GAP);
    if (left < strip.scrollLeft) {
      strip.scrollTo({ left, behavior: "smooth" });
    } else if (left + thumbW > strip.scrollLeft + strip.clientWidth) {
      strip.scrollTo({
        left: left + thumbW - strip.clientWidth,
        behavior: "smooth",
      });
    }
  }, [index, slidable, thumbW]);

  // 화살표 — 한 화면(4장)씩 넘긴다.
  const slide = (dir: -1 | 1) =>
    stripRef.current?.scrollBy({
      left: dir * THUMBS_PER_VIEW * (thumbW + THUMB_GAP),
      behavior: "smooth",
    });

  return (
    <div
      className={cn(
        "flex w-full shrink-0 flex-col gap-[10px] max-sm:hidden",
        landscape ? "max-w-[440px] md:w-[440px]" : "md:w-[440px]",
      )}
    >
      {/* 큰 이미지는 최소 240px, PC에선 남는 높이만큼 늘어난다(썸네일 줄은 그대로). 가로 사진이면 4:3 고정(330px). */}
      {/* 누르면 크게 보기(지금 보고 있는 장부터). 이미지가 없으면 누를 게 없다. */}
      {/* 겹칠 것(captions)에 버튼이 있을 수 있어 크게 보기 버튼과 나란히 둔다(버튼 안에 버튼은 안 된다). */}
      {current ? (
        <div
          className={cn(
            "relative w-full shrink-0 overflow-hidden rounded-[10px]",
            landscape
              ? "aspect-[4/3]"
              : "h-[240px] md:h-auto md:min-h-[240px] md:flex-1",
          )}
        >
          <Button
            variant="ghost"
            aria-label="이미지 크게 보기"
            onPress={() => (onOpen ? onOpen(index) : setLightboxOpen(true))}
            className="group absolute inset-0 h-auto w-auto cursor-zoom-in rounded-none bg-transparent px-0 transform-none"
          >
            <MediaThumbnail
              src={current}
              sizes="440px"
              className="size-full transition-transform duration-300 group-hover:scale-[1.02]"
            />
          </Button>
          {captions?.[index]}
        </div>
      ) : (
        <MediaThumbnail
          className={cn(
            "w-full shrink-0 rounded-[10px]",
            landscape
              ? "aspect-[4/3]"
              : "h-[240px] md:h-auto md:min-h-[240px] md:flex-1",
          )}
          fallback={<Logo className="size-[40px] opacity-30" />}
        />
      )}
      {images.length > 1 && (
        <div className="relative">
          <div
            ref={stripRef}
            className={cn(
              "flex snap-x snap-mandatory items-center gap-[8px] overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
              landscape ? "h-[78px]" : "h-[60px]",
            )}
          >
            {images.map((src, i) => {
              const selected = i === index;
              return (
                <Button
                  key={`${src}-${i}`}
                  variant="ghost"
                  aria-label={`${i + 1}번째 이미지`}
                  aria-pressed={selected}
                  onPress={() => setIndex(i)}
                  // 선택 표시는 색 없이 — 고른 장은 그대로, 나머지만 흐리게 둔다(화면에 보라가 많아서).
                  className={cn(
                    "relative shrink-0 snap-start overflow-hidden rounded-[10px] bg-transparent px-0 transition-opacity transform-none",
                    landscape ? "h-[78px] w-[104px]" : "h-[60px] w-[104px]",
                    selected ? "opacity-100" : "opacity-40 hover:opacity-70",
                  )}
                >
                  <MediaThumbnail
                    src={src}
                    sizes={`${thumbW}px`}
                    className="size-full"
                  />
                  {thumbLabels?.[i] && (
                    <span className="pointer-events-none absolute bottom-[4px] left-[4px] max-w-[calc(100%-8px)] truncate rounded-[5px] bg-black/55 px-[4px] text-[10px] leading-[15px] font-semibold text-white">
                      {thumbLabels[i]}
                    </span>
                  )}
                </Button>
              );
            })}
          </div>
          {/* 5장 이상 — 남은 쪽 끝에 화살표(흰 그라데이션 위). */}
          {slidable && edge.left && (
            <StripArrow side="left" onPress={() => slide(-1)} />
          )}
          {slidable && edge.right && (
            <StripArrow side="right" onPress={() => slide(1)} />
          )}
        </div>
      )}

      {lightboxOpen && (
        <ImageLightbox
          images={images}
          initialIndex={index}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </div>
  );
}

/** 썸네일 줄 양 끝의 넘기기 화살표 — 끝 쪽을 흰색으로 흐려 썸네일이 더 있다는 것도 함께 보여 준다. */
function StripArrow({
  side,
  onPress,
}: {
  side: "left" | "right";
  onPress: () => void;
}) {
  const Icon = side === "left" ? ChevronLeftIcon : ChevronRightIcon;
  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-y-0 flex w-[48px] items-center from-surface via-surface/80 to-transparent",
        side === "left"
          ? "left-0 justify-start bg-gradient-to-r"
          : "right-0 justify-end bg-gradient-to-l",
      )}
    >
      <Button
        isIconOnly
        variant="ghost"
        aria-label={side === "left" ? "이전 이미지들" : "다음 이미지들"}
        onPress={onPress}
        className="pointer-events-auto flex size-[28px] items-center justify-center rounded-[11px] border border-tone-ececef bg-surface text-zinc-700 shadow-[0px_2px_6px_rgba(0,0,0,0.12)] transform-none hover:bg-tone-f7f7f8 [&_svg]:m-0"
      >
        <Icon className="size-[16px]" />
      </Button>
    </div>
  );
}

/** 가격 칸(단가) — 옵션 없이 끼워 쓰는 곳(기획안 슬라이드 자리 등). */
function PriceBox({ vm }: { vm: MediaDetailViewModel }) {
  return (
    <div className="flex w-full flex-col gap-[10px] rounded-[12px] border border-tone-ececef bg-tone-f7f7f8 p-[12px]">
      <PriceRow label="광고비" unit="/ 1개월" value={vm.adFeeKrw} />
      {/* 제작비는 OOH이고 금액이 있을 때만. */}
      {isOohMedia(vm.oohType) && vm.productionFeeKrw != null && (
        <>
          <div className="h-px w-full bg-tone-ececef" />
          <PriceRow label="제작비" unit="/ 1회" value={vm.productionFeeKrw} />
        </>
      )}
    </div>
  );
}

function PriceRow({
  label,
  unit,
  value,
}: {
  label: string;
  unit: string;
  value: number | null;
}) {
  return (
    <div className="flex items-center justify-between whitespace-nowrap">
      <div className="flex items-center gap-[3px] text-[12px] text-zinc-400">
        <span className="font-semibold">{label}</span>
        <span>{unit}</span>
      </div>
      <span className="text-[18px] font-bold text-zinc-900 max-sm:text-[15px]">
        {formatKrw(value)}
      </span>
    </div>
  );
}

// 펼친 설명 카드의 안쪽 여백. 카드를 설명 블록보다 이만큼 바깥으로 키워, 카드 안 글자가
// 원래 설명 글자와 같은 자리에 오게 한다.
const DESC_POP_PAD = 14;

/**
 * 매체 설명 — 2줄까지만 보여 주고, 실제로 넘칠 때만 "더보기"를 띄운다. 더보기를 누르면 모달을
 * 늘이지 않고 설명 자리에 그대로 겹쳐 전문을 띄운다(HeroUI Popover — 바깥 클릭·Esc·접기로 닫힘).
 */
function Description({ text }: { text: string }) {
  const blockRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLParagraphElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  const [open, setOpen] = useState(false);
  const [blockHeight, setBlockHeight] = useState(0);

  // 2줄(line-clamp)에서 잘리는지 잰다. 모달 폭이 바뀌면 줄 수도 바뀌어 다시 잰다.
  useEffect(() => {
    const el = textRef.current;
    const block = blockRef.current;
    if (!el || !block) return;
    const measure = () => {
      setOverflowing(el.scrollHeight > el.clientHeight + 1);
      setBlockHeight(block.offsetHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(block);
    return () => observer.disconnect();
  }, [text]);

  return (
    <div
      ref={blockRef}
      className="flex w-full flex-col items-start gap-[4px] text-[12px]"
    >
      {/* 펼친 카드의 제목과 줄 높이를 맞춰야 본문이 같은 자리에서 펼쳐진다. */}
      <p className="leading-[18px] text-tone-555555">매체 설명</p>
      <p
        ref={textRef}
        className="line-clamp-2 w-full whitespace-pre-wrap leading-[18px] text-black"
      >
        {text}
      </p>
      {overflowing && (
        <Popover isOpen={open} onOpenChange={setOpen}>
          <Button
            variant="ghost"
            size="sm"
            className="h-auto min-w-0 p-0 text-[12px] font-normal text-tone-888888 underline data-[hovered=true]:bg-transparent data-[hovered=true]:text-black"
          >
            더보기
          </Button>
          {/* 설명 블록(triggerRef)의 윗변에 카드 윗변을 맞추고(아래 방향 기준 −블록 높이), 사방으로
              DESC_POP_PAD만큼 키운다 → 카드 안 "매체 설명"·본문이 원래 자리에서 그대로 펼쳐진다.
              뒤집히면 자리가 어긋나므로 뒤집지 않는다. */}
          <Popover.Content
            triggerRef={blockRef}
            placement="bottom start"
            offset={-Math.round(blockHeight + DESC_POP_PAD)}
            crossOffset={-DESC_POP_PAD}
            shouldFlip={false}
            // 설명이 제자리에서 펼쳐지는 느낌이 나도록 HeroUI 기본 등장·퇴장(확대·페이드) 효과는 끈다.
            className="max-w-[calc(100vw-32px)] rounded-[16px] animate-none! transition-none!"
            style={{
              width: `calc(var(--trigger-width) + ${DESC_POP_PAD * 2}px)`,
            }}
          >
            <Popover.Dialog
              className="flex max-h-[min(360px,60vh)] flex-col items-start gap-[4px] text-[12px]"
              style={{ padding: DESC_POP_PAD }}
            >
              <Popover.Heading className="shrink-0 text-[12px] leading-[18px] font-normal text-tone-555555">
                매체 설명
              </Popover.Heading>
              <ScrollShadow
                size={18}
                className="min-h-0 w-full leading-[18px] whitespace-pre-wrap text-black"
              >
                {text}
              </ScrollShadow>
              <Button
                variant="ghost"
                size="sm"
                onPress={() => setOpen(false)}
                className="h-auto min-w-0 shrink-0 p-0 text-[12px] font-normal text-tone-888888 underline data-[hovered=true]:bg-transparent data-[hovered=true]:text-black"
              >
                접기
              </Button>
            </Popover.Dialog>
          </Popover.Content>
        </Popover>
      )}
    </div>
  );
}

const AGE_MAX_BAR_HEIGHT = 40;

// 차트 라이브러리(Recharts)는 요일별 값이 있는 매체를 열 때만 불러온다.
const WeekdayPopulationChart = dynamic(
  () => import("@/components/common/WeekdayPopulationChart"),
  { ssr: false, loading: () => <div className="h-[88px]" /> },
);

/** 서울시 혼잡도 4단계 → 칩 색. */
const CONGEST_CHIP: Record<string, string> = {
  여유: "bg-success-bg text-success",
  보통: "bg-sky-50 text-sky-700",
  "약간 붐빔": "bg-warning-bg text-warning",
  붐빔: "bg-error-bg text-error",
};

/**
 * 인구 카드 — 요일별 값이 있으면 요일별 하루 평균 그래프를 크게 보이고 월평균은 버튼 팝업으로,
 * 없으면 예전처럼 인구수를 크게. 아래에 성별·연령대 비율을 좌우로, 맨 아래에 출처.
 */
function PopulationCard({
  population,
}: {
  population: MediaDetailPopulationVM;
}) {
  const topAge = population.ageRatios.reduce((top, cur) =>
    cur.value > top.value ? cur : top,
  );
  const topGender = population.femalePct > population.malePct ? "여성" : "남성";
  // 위 칩 — 연령대 1·2위(비율 높은 순, 0%는 뺀다)와 많은 성별. 예: "30대·20대 남성"
  const topAges = [...population.ageRatios]
    .filter((a) => a.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 2)
    .map(ageLabel)
    .join("·");
  const weekday = population.weekdayDaily;
  // 격자 인구 — 인구수(지도 칸 숫자와 같다)를 크게, 아래에 시간대별 그래프.
  const bands = population.bandAverages;

  return (
    // 격자 인구는 모바일에서 높이를 내용만큼 늘린다(고정 315px면 출처 줄이 넘친다).
    <div
      className={cn(
        "flex h-[315px] w-full shrink-0 flex-col justify-between gap-[6px] rounded-[16px] border border-tone-f1f1f4 bg-surface px-[20px] py-[12px] drop-shadow-[0px_4px_10px_rgba(0,0,0,0.02)] md:w-[440px]",
        bands && "max-sm:h-auto",
      )}
    >
      <div className="flex items-start justify-between gap-[8px] max-sm:gap-[6px]">
        {bands ? (
          <div className="flex min-w-0 flex-col gap-[2px]">
            {/* 제목(무엇을 센 숫자인지) → 큰 숫자 → 기준(동·기간) 순으로 세 줄. 모바일도 같다. */}
            {/* 모바일은 오른쪽 위 칩과 한 줄에 들어가게 제목을 12px로 줄이고, 더 좁은 폰은 자르지 않고 줄을 넘긴다. */}
            <p className="text-[13px] leading-[1.4] font-semibold break-keep text-zinc-500 sm:truncate max-sm:text-[12px]">
              {population.title}
            </p>
            <p className="text-[22px] leading-[1.25] font-bold text-zinc-900 max-sm:text-[20px]">
              {population.populationText}명
            </p>
            {population.caption && (
              <p className="text-[11px] leading-[1.4] font-medium break-keep text-gray-400 sm:truncate">
                {population.caption}
              </p>
            )}
          </div>
        ) : weekday ? (
          <div className="flex min-w-0 flex-col gap-[2px] whitespace-nowrap">
            {/* 모바일은 탭 이름이 이미 "요일별 …"이라 제목·칩을 빼고, 기준(상권·분기) 아래에 월평균 버튼. */}
            <div className="flex min-w-0 items-center gap-[6px] max-sm:hidden">
              <p className="text-[14px] leading-[1.4] font-semibold text-zinc-900">
                {populationHeading(population)}
              </p>
              <Chip className="rounded-[7px] bg-zinc-100 px-[8px] py-[2px] text-[11px] leading-[1.43] font-semibold text-zinc-700">
                하루 평균
              </Chip>
            </div>
            <div className="flex min-w-0 items-baseline gap-[6px] max-sm:flex-col max-sm:items-start max-sm:gap-[4px]">
              {population.caption && (
                <p className="truncate text-[11px] leading-[1.4] font-medium text-gray-400 max-sm:max-w-full">
                  {population.caption}
                </p>
              )}
              <PopulationTotalPopover population={population} />
            </div>
          </div>
        ) : (
          <div className="flex min-w-0 flex-col gap-[2px] whitespace-nowrap">
            <div className="flex min-w-0 items-baseline gap-[6px]">
              <p className="text-[14px] leading-[1.4] font-semibold text-zinc-500">
                {population.title}
              </p>
              {population.caption && (
                <p className="truncate text-[11px] leading-[1.4] font-medium text-gray-400">
                  {population.caption}
                </p>
              )}
            </div>
            <p className="text-[22px] leading-[1.2] font-bold text-zinc-900 max-sm:text-[18px]">
              {population.populationText}명
            </p>
            {population.note && (
              <p className="truncate text-[11px] leading-[1.4] font-medium text-gray-400">
                {population.note}
              </p>
            )}
          </div>
        )}
        <div className="flex shrink-0 items-center gap-[4px]">
          {population.congestLevel && (
            <Chip
              className={cn(
                "rounded-[9px] px-[10px] py-[4px] text-[11px] leading-[1.43] font-semibold",
                CONGEST_CHIP[population.congestLevel] ??
                  "bg-gray-100 text-gray-600",
              )}
            >
              {population.congestLevel}
            </Chip>
          )}
          <Chip
            className={cn(
              "gap-[4px] rounded-[9px] border border-zinc-200 bg-surface px-[9px] py-[3px] text-[11px] leading-[1.43] font-semibold text-zinc-900",
              // 격자 인구는 모바일에서 긴 제목과 한 줄에 서도록 칩을 줄인다.
              bands && "max-sm:gap-[3px] max-sm:px-[7px] max-sm:text-[10px]",
            )}
          >
            <TrendingUpIcon className="size-[10px]" />
            {topAges || ageLabel(topAge)} {topGender}
          </Chip>
        </div>
      </div>

      {bands ? (
        <WeekdayPopulationChart data={bands} height={84} labelSuffix="" />
      ) : (
        weekday && <WeekdayPopulationChart data={weekday} height={88} />
      )}

      <div className="h-px w-full shrink-0 bg-tone-f1f1f4" />

      <div className="grid grid-cols-[2fr_3fr] gap-[16px]">
        <GenderRatio population={population} topGender={topGender} />
        <AgeRatio ageRatios={population.ageRatios} topAge={topAge} />
      </div>

      <div className="flex shrink-0 flex-col gap-[2px]">
        {/* 지하철역 안 매체 — 칸 인구와 따로, 역에서 타고 내린 사람 수를 한 줄로 덧붙인다. */}
        {population.stationText && (
          <p className="truncate text-[11px] leading-[1.4] font-semibold text-zinc-600">
            {population.stationText}
          </p>
        )}
        <PopulationSources sources={population.sources} />
      </div>
    </div>
  );
}

/** 성별 색 — 비율이 높은 쪽만 성별 색, 낮은 쪽은 회색. 분홍은 흰 바탕 대비가 낮아 옆에 글자·%를 꼭 둔다. */
const GENDER_COLOR: Record<string, string> = {
  여성: "#e87ba4",
  남성: "#2a78d6",
};

const GENDER_MUTED = "#a1a1aa";

/** 연령대 1~3위 막대 색 — 남색 한 색의 진하기로(1위가 가장 진하게). 4위 아래는 회색. */
const AGE_RANK_BAR: Record<number, string> = {
  1: "bg-tone-3b45b0",
  2: "bg-[#8d95dc]",
  3: "bg-tone-d3d7f4",
};

/** 성별 비율 — 비율이 더 높은 쪽만 성별 색·진한 글씨, 낮은 쪽은 회색(위 칩의 성별과 같은 기준). */
function GenderRatio({
  population,
  topGender,
}: {
  population: MediaDetailPopulationVM;
  topGender: string;
}) {
  const genders = [
    { label: "여성", pct: population.femalePct },
    { label: "남성", pct: population.malePct },
  ].map((g) => ({ ...g, top: g.label === topGender }));

  return (
    <div className="flex min-w-0 flex-col gap-[8px]">
      <p className="text-[13px] font-semibold text-zinc-900">성별 비율</p>
      <div className="flex flex-1 flex-col justify-center gap-[10px]">
        {genders.map((g) => (
          <div
            key={g.label}
            className="flex items-center gap-[6px] max-sm:gap-[4px]"
          >
            {/* 좁은 모바일에선 막대 자리를 위해 아이콘을 뺀다. */}
            <ProfileFilledIcon
              className="size-[12px] shrink-0 max-sm:hidden"
              style={{ color: g.top ? GENDER_COLOR[g.label] : GENDER_MUTED }}
            />
            <span className="text-[11px] leading-[1.4] font-medium whitespace-nowrap text-zinc-900">
              {g.label}
            </span>
            <div className="relative h-[6px] min-w-0 flex-1 overflow-hidden rounded-[3px] bg-zinc-100">
              <div
                className="absolute inset-y-0 left-0 rounded-[3px]"
                style={{
                  width: `${g.pct}%`,
                  background: g.top ? GENDER_COLOR[g.label] : GENDER_MUTED,
                }}
              />
            </div>
            <span
              className={cn(
                "w-[28px] text-right text-[12px] leading-[1.4]",
                g.top ? "font-bold text-zinc-900" : "font-medium text-zinc-500",
              )}
            >
              {g.pct}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** 연령대 비율 막대 — 1~3위는 남색 단계로, 순위는 막대 안(짧으면 위)에. */
function AgeRatio({
  ageRatios,
  topAge,
}: {
  ageRatios: MediaDetailAgeRatio[];
  topAge: MediaDetailAgeRatio;
}) {
  const ageRanks = getAgeRanks(ageRatios);
  return (
    <div className="flex min-w-0 flex-col gap-[4px]">
      <p className="text-[13px] font-semibold text-zinc-900">연령대 비율</p>
      <div className="flex h-[80px] items-end gap-[3px] max-sm:gap-[1px]">
        {ageRatios.map((age, i) => {
          const rank = ageRanks[i];
          // 공동 1위도 모두 1위 색으로(흰 순위 글씨가 회색 막대에 묻히지 않게).
          const top = rank === 1;
          const height = topAge.value
            ? Math.round((age.value / topAge.value) * AGE_MAX_BAR_HEIGHT)
            : 0;
          return (
            <div
              key={age.label}
              className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-[2px] text-[10px] leading-[1.3] whitespace-nowrap max-sm:text-[9px] max-sm:tracking-[-0.03em]"
            >
              {rank != null && height < RANK_IN_BAR_MIN_HEIGHT && (
                <AgeRankBadge
                  rank={rank}
                  className={
                    rank === 1
                      ? "bg-tone-3b45b0 text-white"
                      : "bg-tone-e8eaf8 text-tone-232a78"
                  }
                />
              )}
              <span
                className={
                  top ? "font-bold text-zinc-900" : "font-medium text-zinc-500"
                }
              >
                {Math.round(age.value)}%
              </span>
              <div
                className={cn(
                  "flex w-full max-w-[24px] justify-center rounded-t-[4px]",
                  (rank != null && AGE_RANK_BAR[rank]) || "bg-zinc-100",
                )}
                style={{ height }}
              >
                {rank != null && height >= RANK_IN_BAR_MIN_HEIGHT && (
                  <span
                    className={cn(
                      "pt-[4px] text-[10px] leading-[14px] font-bold whitespace-nowrap",
                      rank === 1 ? "text-white" : "text-tone-232a78",
                    )}
                  >
                    {rank}위
                  </span>
                )}
              </div>
              <span
                className={
                  top
                    ? "font-semibold text-zinc-900"
                    : "font-medium text-zinc-500"
                }
              >
                {ageLabel(age)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 출처 — 인구수와 성별·연령 출처가 같으면 한 줄로, 다르면(지하철역) 항목별로. 직접 입력이면 안 보인다. */
function PopulationSources({
  sources,
}: {
  sources: MediaDetailPopulationVM["sources"];
}) {
  const { traffic, demographic } = sources;
  if (!traffic && !demographic) return null;
  const lines =
    traffic === demographic
      ? [`출처: ${traffic}`]
      : [
          traffic && `승하차 출처: ${traffic}`,
          demographic && `성별·연령 출처: ${demographic}`,
        ].filter((line): line is string => !!line);
  return (
    <div className="flex shrink-0 flex-col text-[10px] leading-[1.4] font-medium text-gray-400">
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}

/**
 * 요일별 그래프가 있는 카드의 "월평균 유동인구"(역은 "월평균 역 승하차") 버튼 — 누르면 인구수를
 * 작은 어두운 팝업(HeroUI Popover)으로 띄운다 — 흰 카드·팝업 위에서 떠 보이게. 바깥 클릭·Esc로 닫힌다.
 */
function PopulationTotalPopover({
  population,
}: {
  population: MediaDetailPopulationVM;
}) {
  return (
    <Popover>
      <Button
        variant="ghost"
        size="sm"
        className="h-auto min-w-0 shrink-0 p-0 text-[11px] font-medium text-tone-888888 underline data-[hovered=true]:bg-transparent data-[hovered=true]:text-black"
      >
        {population.title}
      </Button>
      {/* --overlay 를 바꿔 바탕과 꼬리(popover-overlay-arrow)를 함께 어둡게. */}
      <Popover.Content
        placement="bottom start"
        className="max-w-[min(300px,calc(100vw-32px))] rounded-[16px] bg-[#27272a] [--overlay:#27272a]"
      >
        {/* 버튼을 가리키는 꼬리. */}
        <Popover.Arrow />
        <Popover.Dialog className="flex flex-col gap-[2px] px-[16px] py-[12px]">
          <Popover.Heading className="text-[13px] font-semibold text-white/60">
            {population.title}
          </Popover.Heading>
          <p className="text-[22px] leading-[1.2] font-bold whitespace-nowrap text-white">
            {population.populationText}명
          </p>
          {population.caption && (
            <p className="text-[11px] leading-[1.4] font-medium text-white/50">
              {population.caption}
            </p>
          )}
          {population.note && (
            <p className="mt-[6px] border-t border-white/10 pt-[8px] text-[11px] leading-[1.5] font-medium text-white/80">
              {population.note}
            </p>
          )}
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
