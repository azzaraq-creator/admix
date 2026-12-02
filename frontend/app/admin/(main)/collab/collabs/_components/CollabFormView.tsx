"use client";

import {
  Button,
  Chip,
  Input,
  Label,
  Radio,
  RadioGroup,
  TextArea,
} from "@heroui/react";
import { ArrowLeft, ChevronDown, ImagePlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { HEROUI_ACCENT_SCOPE } from "@/app/(client)/(auth)/signup/_components/signupUi";
import {
  BaseItemCard,
  Field,
  INPUT,
  Section,
} from "@/app/(client)/partners/_components/advertiser/AdvRequestForm";
import { ScheduleCalendar } from "@/app/(client)/partners/_components/advertiser/ScheduleCalendar";
import {
  PageHead,
  PanelCard,
} from "@/app/(client)/partners/_components/workspace/workspaceUi";
import { BrandAvatar } from "@/components/common/BrandAvatar";
import { MaskIcon } from "@/components/common/MaskIcon";
import { LoadingState } from "@/components/common/RouteStates";
import {
  useAdminCollab,
  useSaveCollab,
  useUploadCollabImage,
} from "@/hooks/adminCollab";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useSonner } from "@/hooks/useSonner";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import { COLLAB_STATUS_LABEL, toLocalInput } from "@/lib/adminCollab";
import {
  ITEM_EXAMPLE,
  ITEM_HINT,
  ITEM_LABEL,
  mdw,
  type BaseItem,
  type PrepKey,
  type Schedule,
} from "@/lib/advertiserPreview";
import { extractApiError } from "@/lib/apiError";
import { OPS_DEFAULT, OPS_MAX } from "@/lib/collabPlan";
import type { AdminCollabDetail, AdminCollabPayload } from "@/lib/partners";
import { addDays, diffDays, periodDays } from "@/lib/partnersPreview";
import { shrinkImage } from "@/lib/shrinkImage";
import { cn } from "@/lib/utils";

import { CollabDateInput, CollabTimeInput } from "../../_components/CollabDateInput";
import { DateRange, DayText } from "../../_components/collabUi";
import { defaultDueDate } from "./RecruitControl";

/*
 * 어드민 콜라보 수정 — 의뢰서 작성(추가) 화면과 같은 모양 · 같은 칸 이름(2026-11-30 사용자: "수정 화면이 추가 화면과 다르니까
 * 헷갈리는 부분들이 많아. 추가 화면과 동일하게"). 맨 위 석 달 달력에서 진행 기간을 고르고, 번호 칸
 * (콜라보 기본 → 콜라보 기본안 → 매장 운영 → 콜라보 기간 및 모집 일정 → 관리), 오른쪽에 일정 요약 · 저장.
 * - 유형(준비형 · 제작형)은 고르지 않고 기본안 준비 상태로 센다(의뢰서 · 매장 모집 시작과 같은 규칙).
 * - 예전 칸 "할 일 한 줄" · "수량"은 의뢰서에 없어 뺐다 — 보내지 않으니 이미 적힌 값은 서버에 그대로 남는다.
 * - 기본안 6개 밖의 예전 진행 항목(샘플링 등)은 체크된 카드로 함께 보이고, 체크를 풀면 빠진다.
 * 날짜 순서(모집 → 설치 → 기간 → 철수)는 서버가 한 번 더 본다.
 */

const ITEMS: BaseItem[] = ["promo", "consumable", "goods", "display", "menu", "space"];
const ITEM_LABELS = new Set<string>(ITEMS.map((k) => ITEM_LABEL[k]));
/** 기본안 조건 — 의뢰서는 100자, 콜라보 칸(서버)은 200자라 예전 값이 잘리지 않게 200자. */
const NOTE_MAX = 200;
const TITLE_MAX = 30;
const SUMMARY_MAX = 100;
/** 오른쪽 요약 칸 — 스크롤하면 위에 붙는 기간 줄(높이 약 51px) 아래에 붙어 따라온다(의뢰서 작성과 같은 값). */
const ASIDE_TOP = 68;
const ASIDE_CARD =
  "gap-[10px] p-[18px] sm:p-[20px] border-gray-200 bg-gray-100/50 backdrop-blur-none hover:border-gray-200 dark:border-gray-100 dark:bg-gray-100 dark:hover:border-gray-100";

type Status = "draft" | "published" | "cancelled";

/** 기본안 카드 한 줄 — key 가 없으면 기본안 6개 밖의 예전 진행 항목. 체크를 풀어도 준비 상태 · 조건은 남겨 둔다. */
type ItemRow = {
  key: BaseItem | null;
  label: string;
  on: boolean;
  prep: PrepKey | null;
  note: string;
};

type FormState = {
  brandName: string;
  brandImageUrl: string;
  title: string;
  summary: string;
  status: Status;
  targetStores: number;
  /** 최소 매장 수(109, 12-01) — 0이면 비움(정하지 않음). */
  minStores: number;
  recruitStart: string;
  recruitEnd: string;
  confirmDue: string;
  installDate: string;
  startDate: string;
  endDate: string;
  removalDate: string;
  items: ItemRow[];
  space: string;
  staffScript: string;
  checkPhoto: string;
  benefit: string;
  benefitWhen: string;
  adminMemo: string;
};

type ErrorKey =
  | "brandName"
  | "title"
  | "period"
  | "targetStores"
  | "items"
  | `prep-${number}`
  | `note-${number}`;

const itemRowsOf = (c: AdminCollabDetail): ItemRow[] => [
  ...ITEMS.map((key) => {
    const it = c.items.find((x) => x.label === ITEM_LABEL[key]);
    return {
      key,
      label: ITEM_LABEL[key],
      on: !!it,
      prep: it?.prep ?? null,
      note: it?.note ?? "",
    };
  }),
  ...c.items
    .filter((x) => !ITEM_LABELS.has(x.label))
    .map((x) => ({
      key: null,
      label: x.label,
      on: true,
      prep: x.prep ?? null,
      note: x.note ?? "",
    })),
];

const toForm = (c: AdminCollabDetail): FormState => ({
  brandName: c.brandName,
  brandImageUrl: c.brandImageUrl ?? "",
  title: c.title,
  summary: c.summary ?? "",
  status: c.status,
  targetStores: c.targetStores,
  minStores: c.minStores ?? 0,
  recruitStart: c.recruitStart,
  recruitEnd: c.recruitEnd,
  confirmDue: toLocalInput(c.confirmDue),
  installDate: c.installDate,
  startDate: c.startDate,
  endDate: c.endDate,
  removalDate: c.removalDate,
  items: itemRowsOf(c),
  space: c.space ?? "",
  staffScript: c.staffScript ?? "",
  checkPhoto: c.checkPhoto ?? "",
  benefit: c.benefit ?? "",
  benefitWhen: c.benefitWhen ?? "",
  adminMemo: c.adminMemo ?? "",
});

const orNull = (v: string) => v.trim() || null;
const num = (v: string) =>
  Math.min(200, Math.max(0, Math.round(Number(v.replace(/[^\d]/g, "")) || 0)));
/** 제작(직접 · admix 대행)이 하나라도 있으면 제작형 — 의뢰서 typeOfPrep · 서버 매장 모집 시작과 같은 규칙. */
const typeOf = (rows: ItemRow[]): "ready" | "made" =>
  rows.some((r) => r.on && (r.prep === "made" || r.prep === "admix"))
    ? "made"
    : "ready";

/** 달력에 칠할 일정 — 지금 폼 값으로. 설치 · 철수가 비면 시작 전날 · 종료 다음 날, 확정 기한이 비면 모집 마감 다음 날. */
function scheduleOf(
  f: FormState,
  checks: AdminCollabDetail["checks"],
): Schedule | null {
  if (!f.recruitStart || !f.recruitEnd || !f.startDate || !f.endDate)
    return null;
  const install = f.installDate || addDays(f.startDate, -1);
  const removal = f.removalDate || addDays(f.endDate, 1);
  const due = f.confirmDue
    ? f.confirmDue.slice(0, 10)
    : defaultDueDate(f.recruitEnd, install);
  return {
    noticeDate: f.recruitStart,
    midShareDate: f.recruitEnd,
    recruitEnd: f.recruitEnd,
    reviewEnd: due,
    confirmStart: due,
    confirmDue: due,
    installStart: install,
    installDays: Math.max(1, diffDays(f.startDate, install)),
    startDate: f.startDate,
    endDate: f.endDate,
    removalDate: removal,
    // 점검일은 서버가 기간으로 다시 센다 — 고르는 동안엔 새 기간 안의 날만.
    checks: checks
      .filter((k) => k.date >= f.startDate && k.date <= f.endDate)
      .map((k) => ({ day: k.day, date: k.date, pct: 0 })),
  };
}

export function CollabFormView({ id }: { id: string }) {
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
  // key 는 id 만 — updatedAt 이면 창을 오가다 다시 받아 온 값이 바뀌었을 때 폼이 처음부터 다시 그려져
  // 고치던 글이 사라진다(11-30 사용자 "점검 사진 수정했는데 반영이 안 돼"). 저장하면 상세로 나가니 새 값은 그때 본다.
  return (
    // 의뢰서 작성 화면과 같은 accent(HeroUI 라디오 · 체크가 보라로).
    <div className={HEROUI_ACCENT_SCOPE}>
      <CollabForm key={id} id={id} detail={data} />
    </div>
  );
}

function CollabForm({
  id,
  detail,
}: {
  id: string;
  detail: AdminCollabDetail;
}) {
  const save = useSaveCollab();
  const { confirm, alert, confirmDialog } = useAdminConfirm();
  const { success, error } = useSonner();
  const [form, setForm] = useState<FormState>(() => toForm(detail));
  const [errors, setErrors] = useState<Partial<Record<ErrorKey, string>>>({});
  const [calOpen, setCalOpen] = useState(true);
  // 달력 카드가 스크롤로 위로 다 지나가면 위 가장자리에 얇은 줄(고른 기간 + 달력 펼치기)을 붙인다 — 의뢰서 작성과 같은 방식
  // (11-30 사용자 "스크롤 내릴 때 위에 고정시켜줘"). 카드가 다시 보이면 줄과 줄의 펼친 달력을 닫는다. 어드민은 창이 스크롤한다.
  const calCardRef = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(false);
  const [barOpen, setBarOpen] = useState(false);
  useEffect(() => {
    const el = calCardRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        const out =
          !e.isIntersecting &&
          e.boundingClientRect.bottom <= (e.rootBounds?.top ?? 0) + 1;
        setPinned(out);
        if (!out) setBarOpen(false);
      },
      { threshold: 0 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const detailHref = `/admin/collab/collabs/${id}`;

  // 고친 게 있으면 뒤로가기 · 다른 메뉴 · 새로고침 전에 묻는다(의뢰서 작성과 같이). 저장하면 풀린다.
  const [base] = useState(() => JSON.stringify(toForm(detail)));
  const [saved, setSaved] = useState(false);
  const dirty = !saved && JSON.stringify(form) !== base;
  const { leave } = useUnsavedChangesGuard(
    dirty,
    () =>
      confirm({
        title: "고치던 내용이 있어요",
        description: "지금 나가면 고친 내용이 사라져요.\n그래도 나갈까요?",
        cancelText: "계속 고치기",
        confirmText: "나가기",
      }),
    { interceptLinks: true },
  );

  const set = <K extends keyof FormState>(
    key: K,
    value: FormState[K],
    err?: ErrorKey,
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (err) setErrors((e) => ({ ...e, [err]: undefined }));
  };
  const setItem = (idx: number, patch: Partial<ItemRow>) => {
    setForm((f) => ({
      ...f,
      items: f.items.map((r, i) => (i === idx ? { ...r, ...patch } : r)),
    }));
    setErrors((e) => ({
      ...e,
      items: undefined,
      ...("prep" in patch || patch.on === false
        ? { [`prep-${idx}`]: undefined }
        : {}),
      ...("note" in patch || patch.on === false
        ? { [`note-${idx}`]: undefined }
        : {}),
    }));
  };

  const s = scheduleOf(form, detail.checks);
  const make = typeOf(form.items) === "made";
  const len =
    form.startDate && form.endDate ? periodDays(form.startDate, form.endDate) : 0;

  const validate = () => {
    const e: Partial<Record<ErrorKey, string>> = {};
    if (!form.brandName.trim()) e.brandName = "브랜드를 적어 주세요.";
    if (!form.title.trim()) e.title = "캠페인명을 적어 주세요.";
    if (!form.startDate || !form.endDate) e.period = "진행 기간을 골라 주세요.";
    if (form.targetStores < 1) e.targetStores = "1곳 이상 적어 주세요.";
    else if (form.minStores > form.targetStores)
      e.targetStores = "최소 매장 수는 목표보다 많을 수 없어요.";
    if (!form.items.some((r) => r.on))
      e.items = "콜라보 기본안을 하나 이상 골라 주세요.";
    form.items.forEach((r, i) => {
      if (!r.on) return;
      if (!r.prep) e[`prep-${i}`] = `${r.label} 준비 상태를 골라 주세요.`;
      if (!r.note.trim()) e[`note-${i}`] = `${r.label} 조건을 적어 주세요.`;
    });
    setErrors(e);
    const first = Object.values(e).find(Boolean);
    if (first) {
      const n = Object.values(e).filter(Boolean).length;
      error(n > 1 ? `${first} 외 ${n - 1}칸을 확인해 주세요.` : first);
    }
    return !first;
  };

  const handleSave = async () => {
    if (!validate()) return;
    const payload: AdminCollabPayload = {
      brand_name: form.brandName.trim(),
      brand_image_url: orNull(form.brandImageUrl),
      title: form.title.trim(),
      summary: orNull(form.summary),
      collab_type: typeOf(form.items),
      status: form.status,
      target_stores: form.targetStores,
      min_stores: form.minStores || null,
      recruit_start: form.recruitStart,
      recruit_end: form.recruitEnd,
      confirm_due: form.confirmDue || null,
      install_date: form.installDate || null,
      start_date: form.startDate,
      end_date: form.endDate,
      removal_date: form.removalDate || null,
      items: form.items
        .filter((r) => r.on)
        .map((r) => ({
          label: r.label,
          note: r.note.trim(),
          ...(r.prep ? { prep: r.prep } : {}),
        })),
      space: orNull(form.space),
      benefit: orNull(form.benefit),
      benefit_when: orNull(form.benefitWhen),
      check_photo: orNull(form.checkPhoto),
      staff_script: orNull(form.staffScript),
      admin_memo: orNull(form.adminMemo),
    };
    try {
      const res = await save.mutateAsync({ id, payload });
      success(
        "콜라보를 저장했어요.",
        res.status === "draft"
          ? "비공개 상태라 제휴사 화면에는 아직 보이지 않아요."
          : undefined,
      );
      setSaved(true);
      void leave(`/admin/collab/collabs/${res.id}`, { force: true });
    } catch (err) {
      await alert({
        title: "저장하지 못했어요",
        description: extractApiError(err),
        confirmText: "확인",
      });
    }
  };

  const calendar = (
    <ScheduleCalendar
      s={s}
      prepLabel={make ? "제작 · 준비" : "준비"}
      months={3}
      select={{
        start: form.startDate,
        end: form.endDate,
        // 고치기라 막는 날 없이 — 순서는 저장할 때 서버가 본다.
        min: "",
        minDays: 1,
        // 기간을 옮기면 설치 · 철수도 같은 간격으로 따라간다(시작 n일 전 설치 · 종료 n일 뒤 철수).
        onChange: (startDate, endDate) => {
          setForm((f) => ({
            ...f,
            startDate,
            endDate,
            installDate:
              f.installDate && f.startDate
                ? addDays(startDate, -diffDays(f.startDate, f.installDate))
                : f.installDate,
            removalDate:
              f.removalDate && f.endDate
                ? addDays(endDate, diffDays(f.removalDate, f.endDate))
                : f.removalDate,
          }));
          setErrors((e) => ({ ...e, period: undefined }));
        },
      }}
    />
  );

  const saveButton = (
    <Button
      onPress={() => void handleSave()}
      isPending={save.isPending}
      className="h-[48px] w-full rounded-[21px] text-[15px] font-bold"
    >
      저장하기
    </Button>
  );

  return (
    <div className="flex flex-col gap-[16px] pb-[24px]">
      <Button
        size="sm"
        variant="ghost"
        onPress={() => void leave(detailHref)}
        className="-ml-[8px] self-start font-semibold text-gray-500"
      >
        <ArrowLeft className="size-[16px]" />
        뒤로가기
      </Button>
      <PageHead title="콜라보 수정" />

      {/* 진행 기간 — 의뢰서 작성처럼 맨 위 석 달 달력에서 시작일 → 끝날을 눌러 고른다. 모집 · 확정 · 설치 · 철수도 같이 칠한다. */}
      <div ref={calCardRef}>
      <PanelCard
        className={cn(
          "gap-0 p-[16px] sm:p-[20px]",
          !calOpen && "py-[12px] sm:py-[14px]",
          errors.period && "border-error hover:border-error",
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[2px]">
          <h2 className="flex items-center gap-[8px] text-[16px] font-bold text-gray-900">
            <MaskIcon
              src="/icons/calendar.svg"
              className="size-[16px] text-gray-500"
            />
            진행 기간 · 일정
            <span className="-ml-[6px] text-danger">*</span>
          </h2>
          <Button
            size="sm"
            variant="tertiary"
            aria-expanded={calOpen}
            aria-controls="collab-edit-calendar"
            onPress={() => setCalOpen((o) => !o)}
            className="ml-auto h-[30px] min-w-0 gap-[2px] rounded-[11px] px-[10px] text-[13px] font-semibold text-gray-700"
          >
            {calOpen ? "접기" : "펼치기"}
            <ChevronDown
              aria-hidden
              className={cn(
                "size-[15px] transition-transform",
                calOpen && "rotate-180",
              )}
            />
          </Button>
        </div>
        <div
          id="collab-edit-calendar"
          inert={!calOpen}
          className={cn(
            "grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
            calOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
          )}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="pt-[10px]">{calendar}</div>
          </div>
        </div>
        {errors.period && (
          <span
            role="alert"
            className="mt-[10px] text-[12px] font-semibold text-error"
          >
            {errors.period}
          </span>
        )}
      </PanelCard>
      </div>
      {/*
       * 위 달력 카드가 지나가면 위 가장자리에 붙는 얇은 줄 — 의뢰서 작성과 같은 모양(높이 0인 sticky 자리라 아래 칸이 밀리지 않고,
       * 펼친 달력은 아래 칸 위로 겹쳐 내려온다). 모바일은 붙이지 않는다.
       */}
      <div className="sticky top-0 z-20 -mt-[16px] h-0 max-sm:hidden">
        {pinned && (
          <div className="absolute inset-x-0 top-0 animate-in rounded-b-[20px] border border-t-0 border-gray-200 bg-surface/90 px-[20px] py-[10px] shadow-[0_14px_24px_-14px_rgba(0,0,0,0.22)] backdrop-blur-md duration-200 fade-in slide-in-from-top-2 dark:border-gray-100">
            <div className="flex items-center gap-[12px]">
              <span className="flex shrink-0 items-center gap-[8px] text-[14px] font-bold text-gray-900">
                <MaskIcon
                  src="/icons/calendar.svg"
                  className="size-[15px] text-gray-500"
                />
                진행 기간
              </span>
              <span
                className={cn(
                  "min-w-0 truncate text-[13px] text-gray-600",
                  errors.period && "font-semibold text-error",
                )}
              >
                {errors.period ??
                  (len
                    ? `${mdw(form.startDate)} ~ ${mdw(form.endDate)} · ${len}일`
                    : "아직 고르지 않았어요.")}
              </span>
              <Button
                size="sm"
                variant="tertiary"
                aria-expanded={barOpen}
                aria-controls="collab-edit-calendar-pinned"
                onPress={() => setBarOpen((o) => !o)}
                className="ml-auto h-[30px] min-w-0 shrink-0 gap-[2px] rounded-[11px] px-[10px] text-[13px] font-semibold text-gray-700"
              >
                {barOpen ? "접기" : "달력 펼치기"}
                <ChevronDown
                  aria-hidden
                  className={cn(
                    "size-[15px] transition-transform",
                    barOpen && "rotate-180",
                  )}
                />
              </Button>
            </div>
            <div
              id="collab-edit-calendar-pinned"
              inert={!barOpen}
              className={cn(
                "grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
                barOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
              )}
            >
              <div className="min-h-0 overflow-hidden">
                <div className="pt-[10px] pb-[6px]">{calendar}</div>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="grid items-start gap-[16px] lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-[16px]">
          <Section step={1} title="콜라보 기본">
            <div className="grid gap-[14px] sm:grid-cols-2">
              <Field label="브랜드" required error={errors.brandName}>
                <Input
                  aria-label="브랜드"
                  aria-required
                  aria-invalid={!!errors.brandName}
                  className={INPUT}
                  value={form.brandName}
                  maxLength={100}
                  onChange={(e) =>
                    set("brandName", e.target.value, "brandName")
                  }
                />
              </Field>
              <BrandImageField
                url={form.brandImageUrl}
                name={form.brandName}
                onChange={(url) => set("brandImageUrl", url)}
              />
              <Field
                label="캠페인명"
                required
                error={errors.title}
                className="sm:col-span-2"
              >
                <Input
                  aria-label="캠페인명"
                  aria-required
                  aria-invalid={!!errors.title}
                  className={INPUT}
                  value={form.title}
                  maxLength={Math.max(TITLE_MAX, form.title.length)}
                  placeholder={`최대 ${TITLE_MAX}자`}
                  onChange={(e) => set("title", e.target.value, "title")}
                />
              </Field>
              <Field label="한 줄 소개" className="sm:col-span-2">
                <Input
                  aria-label="한 줄 소개"
                  className={INPUT}
                  value={form.summary}
                  maxLength={Math.max(SUMMARY_MAX, form.summary.length)}
                  placeholder={`최대 ${SUMMARY_MAX}자`}
                  onChange={(e) => set("summary", e.target.value)}
                />
              </Field>
            </div>
          </Section>

          <Section step={2} title="콜라보 기본안" hint="1개 이상 선택">
            <div className="flex flex-col gap-[8px]">
              {form.items.map((r, i) => (
                <BaseItemCard
                  key={r.key ?? `old-${r.label}`}
                  label={r.label}
                  hint={r.key ? ITEM_HINT[r.key] : "예전 진행 항목"}
                  on={r.on}
                  onToggle={(on) => setItem(i, { on })}
                  prep={r.prep}
                  onPrep={(prep) => setItem(i, { prep })}
                  note={r.note}
                  onNote={(note) => setItem(i, { note })}
                  noteMax={NOTE_MAX}
                  notePlaceholder={
                    r.key ? `예) ${ITEM_EXAMPLE[r.key]}` : undefined
                  }
                  prepError={errors[`prep-${i}`]}
                  noteError={errors[`note-${i}`]}
                />
              ))}
              {errors.items && (
                <span
                  role="alert"
                  className="text-[12px] font-semibold text-error"
                >
                  {errors.items}
                </span>
              )}
            </div>
          </Section>

          {/* 매장 운영 — 기획안 고치기의 "매장 운영"과 같은 칸 · 이름. 비면 매장 화면은 기본 문구. */}
          <Section step={3} title="매장 운영" hint="매장이 해야 할 일">
            <div className="grid gap-[14px] sm:grid-cols-2">
              <Field label="설치 자리" className="sm:col-span-2">
                <Input
                  aria-label="설치 자리"
                  className={INPUT}
                  value={form.space}
                  maxLength={OPS_MAX.space}
                  placeholder="예: 계산대 옆 선반"
                  onChange={(e) => set("space", e.target.value)}
                />
              </Field>
              <Field label="직원 안내 멘트" className="sm:col-span-2">
                <TextArea
                  aria-label="직원 안내 멘트"
                  rows={2}
                  className="resize-none rounded-[19px]"
                  value={form.staffScript}
                  maxLength={OPS_MAX.staffScript}
                  placeholder="예: 음료를 사시면 티백 샘플을 하나 드려요"
                  onChange={(e) => set("staffScript", e.target.value)}
                />
              </Field>
              <Field label="점검 사진" className="sm:col-span-2">
                <Input
                  aria-label="점검 사진"
                  className={INPUT}
                  value={form.checkPhoto}
                  maxLength={OPS_MAX.checkPhoto}
                  placeholder={`예: ${OPS_DEFAULT.checkPhoto}`}
                  onChange={(e) => set("checkPhoto", e.target.value)}
                />
              </Field>
              <Field label="받을 것">
                <Input
                  aria-label="받을 것"
                  className={INPUT}
                  value={form.benefit}
                  maxLength={OPS_MAX.benefit}
                  placeholder="예: 브랜드 티 세트 1박스"
                  onChange={(e) => set("benefit", e.target.value)}
                />
              </Field>
              <Field label="지급 시점">
                <Input
                  aria-label="지급 시점"
                  className={INPUT}
                  value={form.benefitWhen}
                  maxLength={OPS_MAX.benefitWhen}
                  placeholder={`예: ${OPS_DEFAULT.benefitWhen}`}
                  onChange={(e) => set("benefitWhen", e.target.value)}
                />
              </Field>
            </div>
          </Section>

          <Section step={4} title="콜라보 기간 및 모집 일정">
            <div className="grid gap-[14px] sm:grid-cols-2">
              {/* 모집 시작 · 마감 칸은 뺐다(11-30 사용자 "위에 진행 기간에서 선택하니까") — 값은 그대로 보내고 달력 · 오른쪽 일정에만 보인다. */}
              <Field label="최종 확정 기한" hint="비우면 모집 마감 4일 뒤 18시">
                <div className="flex gap-[8px]">
                  <DateInput
                    label="최종 확정 기한 날짜"
                    value={form.confirmDue.slice(0, 10)}
                    min={form.recruitEnd || undefined}
                    onChange={(d) =>
                      set(
                        "confirmDue",
                        d ? `${d}T${form.confirmDue.slice(11, 16) || "18:00"}` : "",
                      )
                    }
                    className="min-w-0 flex-1"
                  />
                  {/* 날짜를 고른 뒤에만 — 비우면 서버 기본값(날짜 · 시각 모두). */}
                  <CollabTimeInput
                    label="최종 확정 기한 시각"
                    value={form.confirmDue.slice(11, 16)}
                    onChange={(t) =>
                      set("confirmDue", `${form.confirmDue.slice(0, 10)}T${t || "18:00"}`)
                    }
                    isDisabled={!form.confirmDue}
                    variant="primary"
                    groupClassName={INPUT}
                    className="w-[112px] shrink-0"
                  />
                </div>
              </Field>
              <Field label="매장 수" required error={errors.targetStores}>
                {/* 최소 매장 수(12-01 사용자 "최소 매장 수도 만들어 줘") — 의뢰서와 같은 "최소 □곳 · 목표 □곳". 최소는 비워도 된다. */}
                <div className="flex flex-wrap items-center gap-[8px] text-[13px] text-gray-500">
                  최소
                  <Input
                    aria-label="최소 매장 수"
                    aria-invalid={!!errors.targetStores}
                    inputMode="numeric"
                    className={cn(INPUT, "w-[60px] px-[8px] text-center")}
                    value={String(form.minStores || "")}
                    onChange={(e) =>
                      set("minStores", num(e.target.value), "targetStores")
                    }
                  />
                  곳 · 목표
                  <Input
                    aria-label="목표 매장 수"
                    aria-invalid={!!errors.targetStores}
                    inputMode="numeric"
                    className={cn(INPUT, "w-[60px] px-[8px] text-center")}
                    value={String(form.targetStores || "")}
                    onChange={(e) =>
                      set("targetStores", num(e.target.value), "targetStores")
                    }
                  />
                  곳
                </div>
              </Field>
              <Field label="설치일" hint="비우면 시작 전날">
                <DateInput
                  label="설치일"
                  value={form.installDate}
                  onChange={(v) => set("installDate", v)}
                />
              </Field>
              <Field label="철수일" hint="비우면 종료 다음 날">
                <DateInput
                  label="철수일"
                  value={form.removalDate}
                  onChange={(v) => set("removalDate", v)}
                />
              </Field>
            </div>
          </Section>

          <Section step={5} title="관리">
            <Field label="공개 상태" required>
              <RadioGroup
                aria-label="공개 상태"
                value={form.status}
                onChange={(v) => set("status", v as Status)}
                className="grid gap-[8px] sm:grid-cols-3"
              >
                {(["draft", "published", "cancelled"] as const).map((k) => (
                  <Radio key={k} value={k} className="group mt-0 w-full">
                    <Radio.Content className="flex w-full cursor-pointer items-center gap-[10px] rounded-[16px] border border-gray-200 bg-surface px-[14px] py-[11px] transition-colors data-[hovered=true]:border-gray-300 group-data-[selected=true]:border-primary-200 group-data-[selected=true]:bg-primary-50 group-data-[selected=true]:data-[hovered=true]:border-primary-200">
                      <Radio.Control>
                        <Radio.Indicator />
                      </Radio.Control>
                      {/* 아래 설명 줄은 뺐다(11-30 사용자). */}
                      <Label className="min-w-0 cursor-pointer text-[14px] font-semibold text-gray-900">
                        {COLLAB_STATUS_LABEL[k]}
                      </Label>
                    </Radio.Content>
                  </Radio>
                ))}
              </RadioGroup>
            </Field>
            <Field label="관리자 메모" hint="제휴사에게는 보이지 않아요.">
              <TextArea
                aria-label="관리자 메모"
                rows={3}
                className="resize-none rounded-[19px]"
                value={form.adminMemo}
                onChange={(e) => set("adminMemo", e.target.value)}
              />
            </Field>
          </Section>
        </div>

        {/* 오른쪽 — 의뢰서 작성의 "준비 기간" 카드 자리에 일정 요약, 아래 저장. PC 두 칸일 때 따라 내려온다. */}
        <aside
          className="flex flex-col gap-[16px] lg:sticky"
          style={{ top: ASIDE_TOP }}
        >
          <PanelCard className={ASIDE_CARD}>
            <h2 className="flex items-center gap-[8px] text-[15px] font-bold text-gray-900">
              <MaskIcon
                src="/icons/calendar.svg"
                className="size-[16px] text-gray-500"
              />
              일정
            </h2>
            {/* 모집 · 확정 | 설치 · 진행 두 묶음으로 나눠 본다(11-30 사용자 "좀 더 보기 편하게"). */}
            <ScheduleTimeline
              groups={[
                [
                  {
                    label: "매장 모집",
                    value:
                      form.recruitStart && form.recruitEnd ? (
                        <DateRange a={form.recruitStart} b={form.recruitEnd} />
                      ) : null,
                  },
                  {
                    label: "최종 확정 기한",
                    value: form.confirmDue ? (
                      <>
                        <DayText d={form.confirmDue.slice(0, 10)} />{" "}
                        {form.confirmDue.slice(11, 16)}
                      </>
                    ) : form.recruitEnd ? (
                      <>
                        <DayText d={addDays(form.recruitEnd, 1)} /> 18:00
                      </>
                    ) : null,
                  },
                ],
                [
                  {
                    label: "설치",
                    value: s ? <DayText d={s.installStart} /> : null,
                  },
                  {
                    label: "콜라보 진행",
                    value: len ? (
                      <>
                        <DateRange a={form.startDate} b={form.endDate} />
                        {/* 일수는 칩(11-30 사용자 "이건 Chip으로"). 높이 20 → 곡률 7. */}
                        <Chip
                          size="sm"
                          variant="soft"
                          className="ml-[6px] h-[20px] rounded-[7px] bg-gray-100 px-[6px] align-[1px] text-[11px] font-semibold text-gray-600"
                        >
                          {len}일
                        </Chip>
                      </>
                    ) : null,
                  },
                  ...(s?.checks.length
                    ? [
                        {
                          label: "점검일",
                          value: s.checks.map((k, i) => (
                            <span key={k.date}>
                              {i > 0 && <span className="text-gray-400"> · </span>}
                              <DayText d={k.date} />
                            </span>
                          )),
                        },
                      ]
                    : []),
                  {
                    label: "철수",
                    value: s ? <DayText d={s.removalDate} /> : null,
                  },
                ],
              ]}
            />
          </PanelCard>
          {saveButton}
        </aside>
      </div>
      {confirmDialog}
    </div>
  );
}

/**
 * 오른쪽 일정 — 날짜 순서대로 세로 줄에 회색 점 · 이름 · 날짜, 모집 · 확정과 설치 · 진행을 두 묶음으로 나눈다
 * (11-30 사용자 "날짜를 보기 쉽게" → "좀 더 보기 편하게" — 예전: 흰 줄마다 이름 왼쪽 · 날짜 오른쪽). 점은 처음에 달력 막대 색이었는데
 * "너무 화려해"(같은 날)라 모두 같은 회색.
 */
function ScheduleTimeline({
  groups,
}: {
  groups: { label: string; value: ReactNode }[][];
}) {
  return (
    <div className="flex flex-col rounded-[14px] bg-surface px-[14px]">
      {groups.map((rows, g) => (
        <ol
          key={g}
          className="flex flex-col border-gray-100 py-[14px] not-first:border-t"
        >
          {rows.map((r, i) => (
            <li
              key={r.label}
              className="relative flex gap-[12px] pb-[14px] last:pb-0"
            >
              {i < rows.length - 1 && (
                <span
                  aria-hidden
                  className="absolute top-[16px] bottom-[2px] left-[3.5px] w-px bg-gray-200"
                />
              )}
              <span
                aria-hidden
                className="mt-[6px] size-[8px] shrink-0 rounded-full bg-gray-300"
              />
              <div className="flex min-w-0 flex-col gap-[3px]">
                <span className="text-[12px] leading-[1.4] font-medium text-gray-500">
                  {r.label}
                </span>
                <span className="text-[14px] leading-[1.45] font-bold text-gray-900">
                  {r.value ?? "-"}
                </span>
              </div>
            </li>
          ))}
        </ol>
      ))}
    </div>
  );
}

/** 날짜 칸 — HeroUI DatePicker, 다른 칸(INPUT)과 같은 높이 · 둥글기. */
function DateInput({
  label,
  value,
  min,
  className,
  onChange,
}: {
  label: string;
  value: string;
  min?: string;
  className?: string;
  onChange: (v: string) => void;
}) {
  return (
    <CollabDateInput
      label={label}
      value={value}
      min={min}
      onChange={onChange}
      variant="primary"
      groupClassName={INPUT}
      className={className}
    />
  );
}

/** 브랜드 사진 — 올리기 전에 줄이고(서버는 긴 변 1200px), 받은 주소를 저장에 담는다. 의뢰서 브랜드 칸처럼 둥근 사각 사진. */
function BrandImageField({
  url,
  name,
  onChange,
}: {
  url: string;
  name: string;
  onChange: (url: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const upload = useUploadCollabImage();
  const [err, setErr] = useState<string | null>(null);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setErr("이미지 파일만 올릴 수 있어요.");
      return;
    }
    setErr(null);
    try {
      const small = await shrinkImage(file, { maxSide: 1200 });
      onChange(await upload.mutateAsync(small));
    } catch (e) {
      setErr(extractApiError(e, "사진을 올리지 못했어요."));
    }
  };

  return (
    <Field label="브랜드 사진" error={err ?? undefined}>
      <div className="flex h-[44px] items-center gap-[8px]">
        <BrandAvatar
          src={url || null}
          name={name}
          className="size-[44px] rounded-[14px] border border-gray-200 bg-surface text-[18px]"
        />
        <Button
          size="sm"
          variant="tertiary"
          isPending={upload.isPending}
          onPress={() => inputRef.current?.click()}
          className="font-semibold"
        >
          <ImagePlus className="size-[14px]" />
          {url ? "바꾸기" : "올리기"}
        </Button>
        {url && (
          <Button
            size="sm"
            variant="ghost"
            onPress={() => onChange("")}
            className="font-semibold text-gray-500"
          >
            빼기
          </Button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </Field>
  );
}
