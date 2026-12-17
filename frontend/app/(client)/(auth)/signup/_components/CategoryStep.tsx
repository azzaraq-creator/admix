"use client";

import {
  Button,
  Description,
  Label,
  Radio,
  RadioGroup,
  Tooltip,
} from "@heroui/react";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

import { openMemberPlanModal } from "@/components/common/MemberPlanModal";
import { CircleQuestionIcon } from "@/components/icons";
import {
  MEMBER_CATEGORIES,
  PARTNERS_CATEGORIES,
  isMemberCategory,
  type MemberCategory,
} from "@/lib/memberCategory";
import { cn } from "@/lib/utils";

import {
  CardHeading,
  HEROUI_ACCENT_SCOPE,
  PrimaryAction,
  SignupCard,
} from "./signupUi";

/** 가입 화면 유형 묶음 — 일반 | 광고주 · 대행사 | 매체사 · 제휴사(콜라보). 묶음 사이에 구분선. 내 정보 "회원 유형 바꾸기" 창도 같이 쓴다. */
export const CATEGORY_GROUPS: MemberCategory[][] = [
  ["general"],
  ["advertiser", "agency"],
  ["media_owner", "partner"],
];

/** 고르면 다음 버튼 위 말풍선으로 알려 주는 유형. */
const CATEGORY_HINT: Partial<Record<MemberCategory, string>> = {
  general: "회원 유형은 나중에 변경할 수 있습니다.",
};

/**
 * 콜라보에서 시작한 회원가입 — 1단계(유형)부터 하고, 광고주 · 제휴사(콜라보)만 고를 수 있다(11-10 사용자).
 * 다른 유형은 흐리게 막고 마우스를 올리면 "콜라보 전용" 툴팁. 소셜 가입(/signup/sns)도 같은 표시를 이어 받는다.
 */
export const COLLAB_SIGNUP_QUERY = "from=collab";
export const COLLAB_SIGNUP_HREF = `/signup?${COLLAB_SIGNUP_QUERY}`;
/** 제휴사(콜라보) 가입·협약 소개의 시작하기 — 같은 콜라보 가입에 제휴사(콜라보)를 골라 둔다(1단계부터). */
export const PARTNER_SIGNUP_HREF = `${COLLAB_SIGNUP_HREF}&category=partner`;

/** 주소가 콜라보에서 시작한 회원가입인지. */
export function isCollabSignup(search: { get(name: string): string | null }) {
  return search.get("from") === "collab";
}

/** 콜라보 가입에서 고를 수 있는 유형인지 — 아닌 유형은 미리 골라 두지도 않는다. */
export function collabAllows(category: MemberCategory | null) {
  return !!category && PARTNERS_CATEGORIES.includes(category);
}

const COLLAB_ONLY_TIP =
  "콜라보 전용 가입이라 광고주 · 제휴사(콜라보)만 고를 수 있습니다.";
/** 제휴사(콜라보) 기본협약 동의 — 가입 완료 화면의 "기본협약 하기"로 간다. */
export const PARTNER_AGREEMENT_HREF = "/partners/join/agreement";

/**
 * 1단계 — 시안(00. 회원가입 - 회원 유형 선택).
 * HeroUI RadioGroup/Radio 구조 그대로: Radio.Content(누르는 영역) 안에 Label·Description·Radio.Control.
 * 시안처럼 카드 전체를 누를 수 있게 Radio.Content를 카드 모양으로 만든다.
 */
export function CategoryStep({
  value,
  onChange,
  onNext,
  collab = false,
}: {
  value: MemberCategory | null;
  onChange: (next: MemberCategory) => void;
  onNext: () => void;
  /** 콜라보에서 시작한 가입 — 광고주 · 제휴사(콜라보)만 고르고 나머지는 막는다. */
  collab?: boolean;
}) {
  const hint = value ? CATEGORY_HINT[value] : undefined;
  return (
    <SignupCard>
      {/* "유형 비교"는 제목 줄 오른쪽 끝(11-13 사용자, 모바일 · PC 같이). */}
      <CardHeading
        title="회원 유형 선택"
        description="가입 후에도 회원 정보에서 언제든 회원 유형을 바꿀 수 있습니다."
        titleAside={<PlanCompareButton className="shrink-0" />}
      />

      <RadioGroup
        aria-label="회원 유형"
        value={value}
        onChange={(next) => {
          if (isMemberCategory(next)) onChange(next);
        }}
        // 라디오 색은 globals.css 대신 HeroUI 기본값(HEROUI_ACCENT_SCOPE)을 쓴다.
        className={`flex w-full flex-col gap-[12px] sm:gap-[14px] ${HEROUI_ACCENT_SCOPE}`}
      >
        {/* 한 줄에 한 유형씩 세로로 — 일반 | 광고주 · 대행사 | 매체사 · 제휴사(콜라보), 묶음 사이는 구분선. */}
        {CATEGORY_GROUPS.map((group, i) => (
          <Fragment key={group.join("-")}>
            {i > 0 && (
              <div
                role="separator"
                className="h-px w-full shrink-0 bg-gray-200"
              />
            )}
            <div className="flex w-full flex-col gap-[8px] sm:gap-[10px]">
              {group.map((value) => {
                const category = MEMBER_CATEGORIES.find(
                  (c) => c.value === value,
                );
                if (!category) return null;
                return collab && !collabAllows(value) ? (
                  <LockedCategoryCard key={value} category={category} />
                ) : (
                  <CategoryCard key={value} category={category} />
                );
              })}
            </div>
          </Fragment>
        ))}
      </RadioGroup>

      {/* 일반 · 제휴사(콜라보)를 고르면 다음 버튼 바로 위에 HeroUI 툴팁으로 알려 준다
          (일반: 나중에 바꿀 수 있음. 제휴사 안내는 가입 완료 화면 버튼 "기본협약 하기"로 옮겼다).
          누르는 창이 아닌 안내라 Popover 대신 Tooltip — 마우스와 상관없이 고른 동안 열어 둔다(isOpen 고정).
          툴팁 자리를 따로 비우지 않는다 — 툴팁이 위 카드에 겹쳐도 버튼은 유형 목록 가까이(11-13 사용자: "겹쳐도 되니까 좁혀줘", 34px → 8px). */}
      <div className="flex w-full flex-col max-sm:mt-auto sm:mt-[8px]">
        <Tooltip isOpen={!!hint} delay={0} closeDelay={0}>
          <PrimaryAction label="다음" disabled={!value} onPress={onNext} />
          <Tooltip.Content showArrow placement="top">
            <Tooltip.Arrow />
            {hint}
          </Tooltip.Content>
        </Tooltip>
      </div>
    </SignupCard>
  );
}

/** 유형별로 쓸 수 있는 기능 — 플랜 비교 표 창을 여는 알약(아이콘 + 짧은 문구). 자리는 className으로. */
function PlanCompareButton({ className }: { className?: string }) {
  return (
    <Button
      variant="ghost"
      onPress={openMemberPlanModal}
      className={cn(
        // h-auto · leading-[inherit] · transform-none · [&_svg]:m-0 — HeroUI 버튼 기본 높이 · 줄 높이 · 누를 때 줄어듦 · 아이콘 여백을 끈다.
        "inline-flex h-auto transform-none items-center gap-[4px] rounded-[10px] bg-gray-100 py-[5px] pr-[10px] pl-[8px] text-[12px] leading-[inherit] font-semibold text-gray-600 transition-colors hover:bg-gray-200 [&_svg]:m-0",
        className,
      )}
    >
      <CircleQuestionIcon aria-hidden className="size-[14px]" />
      유형 비교
    </Button>
  );
}

/**
 * 회원 유형 카드(한 줄) — 왼쪽 라디오 · 이름, 오른쪽 끝 설명. 카드 전체를 누를 수 있게 Radio.Content를 카드 모양으로 만든다.
 * 내 정보 "회원 유형 바꾸기" 창도 이 카드를 쓴다(11-09 사용자: "회원가입 유형 단계랑 같은 UI로").
 * - stacked: 창이 가입 카드보다 좁아 PC에서도 이름 아래 설명(가입 화면 모바일 모양)으로 둔다.
 * - badge: 이름 옆 작은 글씨(예: "지금 유형").
 */
export function CategoryCard({
  category,
  stacked = false,
  badge,
  isDisabled = false,
}: {
  category: (typeof MEMBER_CATEGORIES)[number];
  stacked?: boolean;
  badge?: ReactNode;
  /** 고를 수 없는 유형(콜라보 가입) — HeroUI 비활성 모양(흐리게 · 누를 수 없음). */
  isDisabled?: boolean;
}) {
  return (
    // HeroUI 세로 RadioGroup은 항목마다 위 여백을 준다 — 간격은 묶음(gap)이 맡으므로 없앤다.
    <Radio
      value={category.value}
      isDisabled={isDisabled}
      className="group mt-0 w-full"
    >
      {/* 카드 높이 약 60px → 곡률 (60/2)-3 ≈ 16px(컨테이너라 시안 곡률 그대로). */}
      <Radio.Content className="flex w-full cursor-pointer items-center gap-[12px] rounded-[16px] border border-gray-200 bg-surface px-[16px] py-[12px] shadow-[0px_6px_10px_rgba(0,0,0,0.04)] transition-colors group-data-[selected=true]:border-gray-900 data-[hovered=true]:border-gray-300 group-data-[selected=true]:data-[hovered=true]:border-gray-900 max-sm:px-[14px] max-sm:py-[10px] sm:px-[20px] sm:py-[14px]">
        {/* 라디오 표시는 HeroUI 기본 스타일 — 맨 왼쪽. HeroUI 기본은 테두리 두께가 0이라 안 고른 원이 흰 카드에서 안 보여서 회색 테두리를 준다. */}
        <Radio.Control className="shrink-0 border-[1.5px] border-gray-300 group-data-[selected=true]:border-transparent">
          <Radio.Indicator />
        </Radio.Control>
        {/* PC는 이름 왼쪽 · 설명 오른쪽 끝, 모바일은 이름 아래 설명. */}
        <div
          className={cn(
            "flex min-w-0 flex-1 flex-col gap-[2px]",
            !stacked &&
              "sm:flex-row sm:items-baseline sm:justify-between sm:gap-[10px]",
          )}
        >
          <Label className="shrink-0 cursor-pointer text-[16px] font-bold whitespace-nowrap text-gray-900 max-sm:text-[15px]">
            {category.label}
            {badge && (
              <span className="ml-[6px] text-[12px] font-medium text-gray-400">
                {badge}
              </span>
            )}
          </Label>
          {/* 설명은 한 줄로 이어 쓰되, 좁으면 단어 단위로 내려간다. */}
          <Description
            className={cn(
              "ps-0 text-[13px] leading-[1.5] break-keep text-gray-500 max-sm:text-[12px]",
              !stacked && "sm:text-right",
            )}
          >
            {category.description.join(" ")}
          </Description>
        </div>
      </Radio.Content>
    </Radio>
  );
}

/**
 * 콜라보 가입에서 막은 유형 — 카드는 흐리게 못 고르게 두고, 마우스를 올리면 "콜라보 전용" 툴팁(11-10 사용자).
 * 비활성 라디오는 마우스 이벤트를 받지 않아(HeroUI pointer-events: none) 툴팁은 바깥 칸(Tooltip.Trigger)이 받는다.
 * 터치는 마우스 올리기가 없어 누르면 잠깐 띄운다.
 */
function LockedCategoryCard({
  category,
}: {
  category: (typeof MEMBER_CATEGORIES)[number];
}) {
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <Tooltip isOpen={open} onOpenChange={setOpen} delay={0} closeDelay={0}>
      <Tooltip.Trigger
        // 라디오를 감싸기만 하는 칸 — 버튼으로 읽히지 않게(HeroUI 기본 role="button").
        role="presentation"
        className="w-full cursor-not-allowed"
        onPointerUp={(e) => {
          if (e.pointerType === "mouse") return;
          setOpen(true);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setOpen(false), 2500);
        }}
      >
        <CategoryCard category={category} isDisabled />
      </Tooltip.Trigger>
      <Tooltip.Content showArrow placement="top">
        <Tooltip.Arrow />
        {COLLAB_ONLY_TIP}
      </Tooltip.Content>
    </Tooltip>
  );
}
