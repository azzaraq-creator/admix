"use client";

import { useState } from "react";

import { Button, Card, Chip, ScrollShadow, ToggleButton } from "@heroui/react";

import { PersonStanding } from "lucide-react";

import { PARTNERS_MEDIA_CATEGORY } from "@/lib/partners";
import {
  CollabFeeCell,
  CollabFeeLine,
  type CollabPick,
} from "./collabPick";
import { StorePinButton } from "./StorePinButton";
import { formatAdFee } from "@/lib/media";
import {
  PartnersCardDetails,
  PartnersHoursLine,
} from "@/components/common/PartnersCardDetails";
import {
  PartnersAccessMark,
  PartnersLinkButton,
  isCardLocked,
  type PartnersCardAccess,
} from "@/components/common/PartnersAccessMark";
import { kakaoRoadviewUrl } from "@/components/common/RoadviewView";
import { StopNoChip } from "@/components/common/StopNoChip";
import { SimpleViewToggle } from "@/components/common/SimpleViewToggle";
import { MediaImageCarousel } from "@/components/common/MediaImageCarousel";
import {
  ChevronRightBoldIcon,
  FolderAddIcon,
  LocationFilledIcon,
  LoveIcon,
} from "@/components/icons";
import { useFavorite } from "@/hooks/favorites";
import type { MediaCardRow } from "@/hooks/media";
import { cn } from "@/lib/utils";

/** 팝업 바탕색 — MapArea의 꼬리(화살표)도 같은 색으로 칠한다. */
export const POPUP_BG_CLASS = "bg-tone-f1f1f3";

// 금액 — 광고비가 없으면 "별도 문의"(제작비는 없으면 칸째 숨기므로 여기 오지 않는다).
const formatKrw = formatAdFee;

function PriceCell({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="flex flex-col gap-[2px]">
      {/* 이름표(광고비·제작비)는 모바일에서 13px로 조금 크게. */}
      <span className="text-[11px] font-medium text-gray-400 max-sm:text-[13px]">
        {label}
      </span>
      {/* 모바일은 매체명과 같은 14px. */}
      <span className="text-[14px] leading-[18px] font-bold text-tone-2d264b">
        {formatKrw(value)}
      </span>
    </div>
  );
}

/** 간략히 보기의 금액 — 이름표와 금액을 한 줄에 나란히(카드를 납작하게). */
function InlinePrice({
  label,
  value,
}: {
  label: string;
  value: number | null;
}) {
  return (
    <span className="flex items-baseline gap-[4px] whitespace-nowrap">
      <span className="text-[11px] font-medium text-gray-400 max-sm:text-[12px]">
        {label}
      </span>
      <span className="text-[13px] font-bold text-tone-2d264b">
        {formatKrw(value)}
      </span>
    </span>
  );
}

function LikeButton({
  liked,
  onToggle,
  label,
  isDisabled = false,
}: {
  liked: boolean;
  onToggle: () => void;
  label: string;
  /** 승인 전 광고주 — 관심(하트)을 못 누른다(11-17). */
  isDisabled?: boolean;
}) {
  return (
    // onChange(press)는 카드 클릭(상세 열기)으로 번지지 않는다.
    <ToggleButton
      isIconOnly
      variant="ghost"
      size="sm"
      aria-label={label}
      isSelected={liked}
      onChange={onToggle}
      isDisabled={isDisabled}
      className={cn(
        "size-[28px] min-w-0 shrink-0 rounded-[11px] p-0",
        // 꺼짐도 밝은 회색 바탕을 깔아 하트만 떠 보이지 않게 한다.
        liked
          ? "bg-tone-fff1f0 data-[selected=true]:bg-tone-fff1f0"
          : "bg-gray-100 data-[hovered=true]:bg-gray-200",
      )}
    >
      <LoveIcon
        key={liked ? "on" : "off"}
        className={cn(
          "size-[15px] transition-colors",
          liked
            ? "animate-[admix-like-pop_280ms_ease-out] text-red-500"
            : "text-gray-400",
        )}
      />
    </ToggleButton>
  );
}

/** 지도 팝업의 매체 카드 한 장 — 믹시 채팅의 추천 목록(ChatMediaList)도 같은 카드를 쓴다. */
export function MediaPopupCard({
  row,
  simple,
  selected = false,
  rank,
  tag,
  onSelect,
  onAddProposal,
  roadview = false,
  partnersAccess,
  collabPick,
}: {
  row: MediaCardRow;
  simple: boolean;
  /** 지금 지도·상세에서 보고 있는 매체면 테두리를 강조한다. */
  selected?: boolean;
  /** 추천 순위 — 있으면 매체명 앞에 번호 배지를 붙인다(믹시 추천 목록). */
  rank?: number;
  /** 카드 맨 위 보라 칩(예: "검색한 매체") + 2px 보라 테두리 — 매체 찾기 목록 카드(MediaFindCard)와 같은 모양. */
  tag?: string;
  onSelect?: () => void;
  onAddProposal?: () => void;
  /** 매체 자리 카카오맵 로드뷰를 새 탭으로 여는 버튼을 단다(지도 팝업). 좌표가 없으면 안 단다. */
  roadview?: boolean;
  /**
   * 콜라보 매장 카드를 누를 수 있는지(지도 팝업) — 기획안 담기 자리에 표시를 두고, 카드에 마우스를 올리면 툴팁.
   * open: 누르면 매장 정보 팝업, preview: 광고주가 아닌 회원 — 누르면 간단한 매장 정보 팝업, 하트 자리는 "콜라보 바로 가기"(11-19),
   * locked: 비회원 · unverified: 승인 전 광고주 — 보이기만 하고 눌리지 않는다(자물쇠).
   * 믹시 추천 목록은 주지 않는다(표시 없음, 전처럼 눌림).
   */
  partnersAccess?: PartnersCardAccess;
  /** 광고주 콜라보 매장 찾기 — 등급 · 1건 금액, 하트 자리는 매장 고정. collabPick.tsx 참고. */
  collabPick?: CollabPick;
}) {
  const slides =
    row.images.length > 0 ? row.images : [row.thumbnailUrl ?? undefined];
  // 콜라보 매장은 금액 · 기획안 담기 대신 운영 시간(목록 카드와 같다). 누르면 매장 정보 팝업.
  const partners = row.categoryLarge === PARTNERS_MEDIA_CATEGORY;
  const pick = partners ? collabPick : undefined;
  const access = partners ? partnersAccess : undefined;
  const locked = isCardLocked(access);
  // 승인 전 광고주 — 금액을 흐리게 가리고 관심(하트)도 못 누른다(11-17 사용자).
  const concealed = access === "unverified";
  // 카드에 마우스를 올렸는지 — 콜라보 표시의 툴팁을 띄운다.
  const [hovered, setHovered] = useState(false);
  const hoverProps = access
    ? {
        onMouseEnter: () => setHovered(true),
        onMouseLeave: () => setHovered(false),
      }
    : {};
  // 못 여는 콜라보 카드는 눌리지 않는다(매장명 버튼도).
  const select = locked ? undefined : onSelect;
  const accessMark = access && (
    <PartnersAccessMark
      access={access}
      hovered={hovered}
      // 옆 관심 버튼과 같은 밝은 회색 칸.
      className="size-[28px] rounded-[10px] bg-gray-100"
    />
  );
  // 관심 매체 — 회원은 서버에 저장(저장되면 위쪽 알림), 비회원은 로그인 안내 알림.
  // 지도 팝업과 믹시 추천 목록(ChatMediaList)이 이 카드를 같이 쓴다. 광고주 매장 찾기(pick)에선 하트 대신 매장 고정.
  const likeLabel = "관심 매체";
  const { liked, toggle: toggleLiked } = useFavorite(row.id, {
    notifyName: row.name,
    label: likeLabel,
  });
  // 광고주가 아닌 회원(preview)의 콜라보 카드는 하트 대신 "콜라보 바로 가기"(export.svg, 11-19 사용자) — 같은 칸.
  const like =
    access === "preview" ? (
      <PartnersLinkButton
        target={{ mediaId: row.id, lat: row.lat, lng: row.lng }}
        className="size-[28px] shrink-0 rounded-[11px] bg-gray-100 text-gray-400 data-[hovered=true]:bg-gray-200 data-[hovered=true]:text-gray-600"
        iconClassName="size-[13px]"
      />
    ) : pick ? (
      <StorePinButton
        mediaId={row.id}
        name={row.name}
        variant="compact"
        isDisabled={concealed}
      />
    ) : (
      <LikeButton
        liked={liked}
        onToggle={toggleLiked}
        label={likeLabel}
        isDisabled={concealed}
      />
    );
  // 카테고리 칩 오른쪽 — 콜라보 매장은 매장 유형(카페 · 식당 …, 11-19). 유형이 없으면 "매장".
  const categorySmall =
    (partners && row.partners?.storeType) || row.categorySmall;

  // 안에 버튼(찜·담기)이 있어 카드 자체는 버튼이 될 수 없으므로, 키보드는 매체명 버튼으로 상세를 연다.
  // HeroUI Button의 기본 높이·패딩·가운데 정렬을 풀어 글자처럼 보이게 한다.
  const name = (
    // 매체명은 늘 한 줄 — 넘치면 말줄임(...), 전체 이름은 마우스를 올리면(title) 보인다.
    <Button
      variant="ghost"
      onPress={() => select?.()}
      className={cn(
        "h-auto min-h-0 min-w-0 flex-1 justify-start rounded-[4px] bg-transparent p-0 text-left text-[15px] leading-[20px] font-bold whitespace-nowrap text-black data-[hovered=true]:bg-transparent max-sm:text-[14px]",
        locked && "cursor-default",
      )}
    >
      <span className="min-w-0 truncate" title={row.name}>
        {row.name}
      </span>
    </Button>
  );

  // 매체명 첫 줄(20px)에 맞춰 세로 가운데에 놓인다.
  // "검색한 매체" 칩 — 매체 찾기 목록 카드와 같은 모양(보라 바탕·흰 글자).
  const tagChip = tag && (
    <Chip className="shrink-0 rounded-[6.5px] bg-primary-500 px-[6px] py-[2px] text-[11px] leading-[15px] font-bold text-white max-sm:text-[10px]">
      {tag}
    </Chip>
  );
  // 카드를 누르면 상세가 열리므로, 로드뷰 링크 클릭은 카드로 번지지 않게 막는다.
  // 콜라보 매장은 로드뷰를 달지 않는다(11-16 사용자: "지도에서 매장 눌렀을 때 로드뷰 없애줘") — 매체만.
  const roadviewAt =
    roadview && !partners && row.lat != null && row.lng != null
      ? { lat: row.lat, lng: row.lng }
      : null;
  const rankBadge = rank != null && (
    <span className="mt-[1px] inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-primary px-[5px] text-[11px] leading-none font-bold text-white">
      {rank}
    </span>
  );

  return (
    <Card
      onClick={select}
      {...hoverProps}
      className={cn(
        "gap-0 rounded-[12px] border bg-surface shadow-none transition-colors",
        locked ? "cursor-default" : "cursor-pointer",
        simple ? "px-[10px] py-[8px]" : "p-[10px]",
        selected
          ? "border-primary"
          : cn("border-gray-200", !locked && "hover:border-gray-300"),
        // 2px 보라 테두리를 카드 안쪽에 — 테두리 1px + 안쪽 1px 선(after). 팝업 스크롤 칸에 잘리지 않는다.
        tag &&
          "relative border-primary-500 hover:border-primary-500 after:pointer-events-none after:absolute after:inset-0 after:rounded-[11px] after:border after:border-primary-500 after:content-['']",
      )}
    >
      {/* "검색한 매체" 칩은 카드 맨 위(사진 위) 한 줄에 — 사진 옆 칸이 좁아 매체명 쪽에 두면 이름이 틀어진다. */}
      {tagChip && (
        <div className={cn("flex", simple ? "mb-[4px]" : "mb-[8px]")}>
          {tagChip}
        </div>
      )}
      {simple ? (
        // 납작한 한 장 — 매체명 한 줄 + 금액 한 줄, 버튼 두 개.
        // PC: 버튼을 오른쪽에 두 줄 높이로 세로 가운데. 모바일: 폭이 좁아 버튼은 매체명 줄 오른쪽에 두고
        // 금액 줄이 카드 폭 전체를 쓰게 해 한 줄에 들어가게 한다.
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[4px] gap-y-[2px]">
          <div className="flex min-w-0 items-center gap-[4px]">
            {rankBadge && <span className="mr-[2px] flex">{rankBadge}</span>}
            {row.stopNo && <StopNoChip stopNo={row.stopNo} />}
            {name}
          </div>
          <div className="col-start-2 row-start-1 flex gap-[4px] sm:row-span-2">
            {like}
            {roadviewAt && (
              // 간략히 보기는 아이콘만 — 옆 버튼들과 같은 밝은 회색 바탕.
              <a
                href={kakaoRoadviewUrl(roadviewAt.lat, roadviewAt.lng)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="카카오 로드뷰로 보기"
                title="카카오 로드뷰로 보기"
                onClick={(e) => e.stopPropagation()}
                className="flex size-[28px] shrink-0 items-center justify-center rounded-[11px] bg-gray-100 text-gray-500 transition-colors hover:bg-gray-200 hover:text-gray-700"
              >
                <PersonStanding className="size-[16px]" />
              </a>
            )}
            {!partners && (
              <Button
                isIconOnly
                variant="ghost"
                aria-label="기획안 담기"
                onPress={() => onAddProposal?.()}
                // 옆 관심 버튼과 같은 밝은 회색 바탕.
                className="size-[28px] min-w-0 shrink-0 rounded-[11px] bg-gray-100 p-0 data-[hovered=true]:bg-gray-200"
              >
                <FolderAddIcon className="size-[16px] text-primary" />
              </Button>
            )}
            {/* 콜라보는 기획안 담기 자리에 못 열면 자물쇠. */}
            {accessMark}
          </div>
          {/* 그래도 좁으면 제작비가 다음 줄로 내려간다(잘리지 않게). */}
          <div className="flex flex-wrap items-baseline gap-x-[10px] max-sm:col-span-2">
            {pick ? (
              <CollabFeeLine pick={pick} concealed={concealed} />
            ) : partners ? (
              <PartnersHoursLine businessHours={row.partners?.businessHours} />
            ) : (
              <>
                <InlinePrice
                  label="광고비"
                  value={row.minAdvertisementFeeKrw}
                />
                {row.minProductionFeeKrw != null && (
                  <InlinePrice label="제작비" value={row.minProductionFeeKrw} />
                )}
              </>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="flex gap-[12px]">
            <MediaImageCarousel
              slides={slides}
              sizes="96px"
              logoClassName="size-[24px]"
              className="size-[96px] shrink-0 rounded-[10px]"
            >
              {roadviewAt && (
                // 사진 왼쪽 위 작은 칩 — 아래쪽은 사진 넘김 점 자리라 위에 둔다. 누르면 카카오맵 로드뷰가 새 탭으로.
                <a
                  href={kakaoRoadviewUrl(roadviewAt.lat, roadviewAt.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="카카오 로드뷰로 보기"
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  className="absolute top-[5px] left-[5px] flex h-[20px] items-center gap-[2px] rounded-[7px] bg-black/55 pr-[7px] pl-[5px] text-[10px] font-semibold text-white backdrop-blur-[4px] transition-colors hover:bg-black/75"
                >
                  <PersonStanding className="size-[12px] shrink-0" />
                  로드뷰
                </a>
              )}
            </MediaImageCarousel>
            <div className="flex min-w-0 flex-1 flex-col gap-[5px]">
              {/* 매체명은 한 줄이라 순위 번호·정류장 번호·하트를 모두 세로 가운데에 맞춘다. */}
              <div className="flex items-center gap-[4px]">
                {rankBadge && (
                  <span className="mr-[2px] flex [&>span]:mt-0">
                    {rankBadge}
                  </span>
                )}
                {/* 쉘터 정류장 번호 — 매체명 바로 앞. */}
                {row.stopNo && (
                  <StopNoChip stopNo={row.stopNo} className="self-center" />
                )}
                {name}
                {like}
              </div>
              {row.address && (
                <div className="flex items-start gap-[3px]">
                  <LocationFilledIcon className="mt-[2px] size-[12px] shrink-0 text-tone-6c757d" />
                  {/* 긴 주소는 가로로 넘치지 않고 아래로 내려간다 — 남은 폭 안에서 줄어들고(min-w-0),
                      단어 단위 줄바꿈(break-keep)은 지키되 폭보다 긴 단어는 그 안에서도 넘긴다. */}
                  <span className="min-w-0 flex-1 text-[12px] max-sm:text-[11px] leading-[16px] break-keep wrap-anywhere text-tone-6c757d">
                    {row.address}
                  </span>
                </div>
              )}
              {row.categoryLarge && (
                <Chip className="min-w-0 self-start gap-0 rounded-[7px] bg-tone-ededef py-[2px] text-[11px] max-sm:text-[10px] leading-[16px] text-zinc-500">
                  {row.categoryLarge}
                  {categorySmall && (
                    <>
                      <ChevronRightBoldIcon className="size-[14px] shrink-0" />
                      {categorySmall}
                    </>
                  )}
                </Chip>
              )}
            </div>
          </div>

          {pick ? (
            // 광고주 매장 찾기 — 광고비 칸 자리에 1건 금액, 기획안 담기 자리는 비워 둔다(못 열면 자물쇠).
            <div className="mt-[10px] flex items-end justify-between gap-[8px] border-t border-gray-200 pt-[8px]">
              <CollabFeeCell pick={pick} align="start" concealed={concealed} />
              {accessMark}
            </div>
          ) : partners ? (
            // 콜라보는 기획안 담기 자리(아래 칸 오른쪽)에 못 열면 자물쇠.
            <div className="mt-[10px] flex items-end justify-between gap-[8px] border-t border-gray-200 pt-[8px]">
              <PartnersCardDetails
                businessHours={row.partners?.businessHours}
                className="min-w-0 flex-1"
              />
              {accessMark}
            </div>
          ) : (
            <div className="mt-[10px] flex items-end justify-between gap-[8px] border-t border-gray-200 pt-[8px]">
              <div className="flex gap-[16px]">
                <PriceCell
                  label="광고비 / 1개월"
                  value={row.minAdvertisementFeeKrw}
                />
                {/* 제작비가 없으면(DOOH 등) 칸째 뺀다. */}
                {row.minProductionFeeKrw != null && (
                  <PriceCell
                    label="제작비 / 1회"
                    value={row.minProductionFeeKrw}
                  />
                )}
              </div>
              <Button
                variant="outline"
                size="sm"
                onPress={() => onAddProposal?.()}
                className="h-[30px] shrink-0 gap-[5px] rounded-[12px] border-gray-200 px-[10px]"
              >
                <FolderAddIcon className="shrink-0 text-[12px] text-primary max-sm:text-[11px]" />
                <span className="text-[12px] max-sm:text-[11px] font-bold text-zinc-900">
                  기획안 담기
                </span>
              </Button>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

/**
 * 지도 핀/겹침핀을 눌렀을 때 뜨는 매체 요약. 왼쪽 목록 카드(MediaFindCard)와 글꼴·칩·금액
 * 표기는 맞추되, 지도를 덜 가리게 작은 이미지 + 핵심 정보만 담는다. 누르면 상세가 열린다.
 * 매체마다 흰 카드로 떼어 회색 바탕 위에 쌓아, 겹친 매체가 여럿이어도 경계가 분명하게 한다.
 * 간략히 보기는 이미지·주소·분류를 빼고 이름·금액·아이콘 버튼만 남긴다.
 * 그림자·꼬리는 지도 쪽(MapArea)이 그린다.
 */
export function MarkerMediaPopup({
  rows,
  simple,
  onSimpleChange,
  onSelect,
  onAddProposal,
  highlightId,
  partnersAccess,
  pickOf,
}: {
  rows: MediaCardRow[];
  simple: boolean;
  onSimpleChange: (simple: boolean) => void;
  onSelect?: (row: MediaCardRow) => void;
  onAddProposal?: (row: MediaCardRow) => void;
  /** 검색해서 고른 매체 — 같은 주소 묶음 팝업에서 맨 위로 올리고 테두리·"검색한 매체" 표시. */
  highlightId?: string | null;
  /** 콜라보 매장 카드를 누를 수 있는지 — MediaPopupCard 참고. */
  partnersAccess?: PartnersCardAccess;
  /** 광고주 콜라보 매장 찾기 — 카드마다 등급 · 1건 금액(MediaFindOnly.pickOf). */
  pickOf?: (row: MediaCardRow) => CollabPick | undefined;
}) {
  if (rows.length === 0) return null;
  const ordered = highlightId
    ? [
        ...rows.filter((r) => r.id === highlightId),
        ...rows.filter((r) => r.id !== highlightId),
      ]
    : rows;

  return (
    <div
      className={cn(
        "flex max-h-[var(--map-popup-max-h,420px)] w-[var(--map-popup-w,min(360px,calc(100vw-24px)))] flex-col rounded-[16px] border border-gray-200",
        POPUP_BG_CLASS,
      )}
    >
      <div className="flex shrink-0 items-center justify-between gap-[8px] px-[12px] pt-[10px] pb-[8px]">
        <span className="text-[13px] max-sm:text-[12px] font-medium text-gray-500">
          {rows.length > 1
            ? pickOf
              ? `매장 ${rows.length}곳`
              : `매체 ${rows.length}개`
            : ""}
        </span>
        {/* 모바일은 왼쪽 "매체 N개"와 같은 12px로 작게. */}
        <SimpleViewToggle
          simple={simple}
          onChange={onSimpleChange}
          labelClassName="max-sm:text-[12px] max-sm:leading-[16px]"
        />
      </div>
      {/* 겹친 핀처럼 매체가 여러 개면 위아래 가장자리를 흐리게(HeroUI ScrollShadow) 한다. */}
      <ScrollShadow
        size={24}
        className="flex min-h-0 flex-col gap-[8px] px-[8px] pb-[8px]"
      >
        {ordered.map((row) => (
          <MediaPopupCard
            key={row.id}
            row={row}
            simple={simple}
            selected={row.id === highlightId}
            tag={row.id === highlightId ? "검색한 매체" : undefined}
            onSelect={() => onSelect?.(row)}
            onAddProposal={() => onAddProposal?.(row)}
            roadview
            partnersAccess={partnersAccess}
            collabPick={pickOf?.(row)}
          />
        ))}
      </ScrollShadow>
    </div>
  );
}
