/**
 * 제휴사(콜라보) 매장 화면 — 콜라보 모양 · 이름표 · 날짜 계산.
 * 2026-11-09부터 매장 콜라보는 서버 값이다(069, GET /partners/me/collabs — 같은 모양 PreviewCollab 으로 내려온다).
 * 광고주 화면(lib/advertiserPreview.ts)은 아직 예시 데이터라 PREVIEW_TODAY 와 날짜 도우미를 여기서 같이 쓴다.
 */
import type { StoreContractBrief } from "@/lib/collabContract";

/** 오늘(KST) "YYYY-MM-DD" — 매장 화면의 단계(모집 중 · 예정 · 진행 중 · 완료)를 이 날짜로 나눈다. */
export const todayKst = () =>
  new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);

/**
 * 광고주 예시 화면의 기준일 — 11-11부터 실제 오늘(KST)이다(사용자: "오늘이 11일인데 달력엔 6일").
 * 예전엔 2026-11-06 고정. 화면을 연 때 한 번 정해진다(자정을 넘기면 새로 고쳐야 바뀜).
 */
export const PREVIEW_TODAY = todayKst();

export type CollabType = "ready" | "made";
export type PhotoStep = "install" | "check1" | "check2" | "check3";
/**
 * 이 매장의 입장 — 신청 전 · 신청함 · 확정 요청 받음 · 확정 · 기간 겹침 · 미참여 · 광고주 취소.
 * 11-26 사용자: 선착순 · 예비(대기 신청)를 뺐다 — 신청 순으로 광고주에게 보이고 광고주가 직접 고른다. candidate = 신청함.
 */
export type Standing =
  | "none"
  | "candidate"
  | "requested"
  | "confirmed"
  | "blocked"
  | "declined"
  | "cancelled"
  // 모집 기간에 "미참여"로 답함(11-12 사용자) — 마감 전까지는 "참여"로 바꿀 수 있다.
  | "passed";
/** 콜라보 목록의 칸 — 모집 중 · 예정(신청·확정, 설치 전) · 진행 중(설치~철수) · 완료. */
export const COLLAB_CATEGORIES = [
  "recruiting",
  "upcoming",
  "ongoing",
  "done",
] as const;
export type CollabCategory = (typeof COLLAB_CATEGORIES)[number];
export type Tone = "purple" | "blue" | "amber" | "green" | "gray" | "red";

export interface PreviewNotice {
  id: string;
  title: string;
  body: string;
  author: string;
  at: string;
}

export interface PreviewPhoto {
  step: PhotoStep;
  at: string;
  by: "admix" | "cafe";
  /** 올린 사진 주소(/uploads/collab/…) — mediaSrc 로 그린다. */
  thumb?: string | null;
}

/**
 * 매장 운영 칸이 비었을 때 매장 화면에 나가는 문구(2026-11-27 — 예전엔 늘 이 고정 문구).
 * 기획안 "매장 운영"(collabPlan OPS_DEFAULT) · 어드민 콜라보 수정 placeholder 도 같은 글.
 */
export const COLLAB_OPS_DEFAULT = {
  checkPhoto: "남은 수량이 보이게 사진 한 장",
  benefitWhen: "콜라보 시작 전 지급",
} as const;
export const checkPhotoOf = (c: { checkPhoto?: string | null }) =>
  c.checkPhoto?.trim() || COLLAB_OPS_DEFAULT.checkPhoto;
export const benefitWhenOf = (c: { benefitWhen?: string | null }) =>
  c.benefitWhen?.trim() || COLLAB_OPS_DEFAULT.benefitWhen;

export interface PreviewCollab {
  id: string;
  brand: string;
  /** 광고주 브랜드 사진(내 브랜드, advertiser_brands.image_url) — 없으면 기본 "C". 예시 데이터는 비워 둔다. */
  brandImage?: string | null;
  title: string;
  summary: string;
  type: CollabType;
  recruitStart: string;
  recruitEnd: string;
  /** 최종 확정 기한(KST 날짜·시각). */
  confirmDue: string;
  installDate: string;
  startDate: string;
  endDate: string;
  removalDate: string;
  /** 1~3차 점검일과 몇 일차인지. */
  checks: { step: Exclude<PhotoStep, "install">; date: string; day: number }[];
  task: string;
  items: { label: string; note: string }[];
  space: string;
  quantity: number;
  benefit: string;
  /** 지급 시점 · 점검 사진 요청(102, 기획안 "매장 운영") — 비면(예시 데이터 포함) 예전 고정 문구. */
  benefitWhen?: string;
  checkPhoto?: string;
  staffScript: string;
  targetStores: number;
  appliedStores: number;
  standing: Standing;
  /** 신청 순서(광고주에게 보이는 순서) — 매장 화면엔 따로 보이지 않는다. */
  slotNo?: number;
  confirmNo?: string;
  confirmedAt?: string;
  confirmer?: string;
  checkedItems?: number;
  notices: PreviewNotice[];
  photos: PreviewPhoto[];
  /** 재입고를 요청했는지(서버). */
  restockRequested?: boolean;
  /** 최종 확정 요청을 이 매장이 거절했는지 · 적은 사유(105, 선택). */
  declinedByStore?: boolean;
  declineReason?: string | null;
  /** 이 매장이 확인한 공지 id(서버). */
  readNoticeIds?: string[];
  /** 매장 계약서(110, 12-01) — 확정 매장 · 브랜드 진행 확정 뒤에만(서명 링크 token). 예시 데이터는 비워 둔다. */
  contract?: StoreContractBrief | null;
  /**
   * 콜라보 취소(12-01) — 참여 중에 광고주(brand)나 admix가 콜라보를 취소한 때 · 누가(서버 참여 이력 collab_cancelled).
   * 최근 활동 · 알림 · 참여 이력이 쓴다. 예전에 취소된 콜라보는 비어 있다.
   */
  collabCancelledAt?: string;
  collabCancelledBy?: "brand" | "admix" | null;
}

/** 콜라보 취소 알림을 확인한 표시 — 공지 확인 기록(readNoticeIds)에 콜라보마다 이 값을 남긴다(서버는 아무 id나 받는다). */
export const COLLAB_CANCEL_SEEN = "collab-cancelled";
/** 콜라보를 취소한 쪽 이름 — 광고주 · admix. */
export const cancellerOf = (c: Pick<PreviewCollab, "collabCancelledBy">) =>
  c.collabCancelledBy === "admix" ? "admix" : "광고주";

/** 매장 하나가 보는 콜라보 묶음 — 화면들이 같이 쓰는 모양. */
export interface PreviewState {
  collabs: PreviewCollab[];
  /** 확인한 공지 id. */
  reads: string[];
  /** 재입고를 요청한 콜라보 id. */
  restocks: string[];
}

export const TYPE_LABEL: Record<CollabType, string> = {
  ready: "준비형",
  made: "제작형",
};
export const STEP_LABEL: Record<PhotoStep, string> = {
  install: "설치 완료(게첨)",
  check1: "1차 점검",
  check2: "2차 점검",
  check3: "3차 점검",
};
export const CONFIRM_SENTENCE =
  "확정 즉시 브랜드사가 매장별 집행 물량을 확정하고 준비에 착수합니다.";

// ── 날짜 ─────────────────────────────────────────────

const toDate = (d: string) => new Date(`${d}T00:00:00Z`);
export const addDays = (d: string, n: number) => {
  const t = toDate(d);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
export const diffDays = (a: string, b: string) =>
  Math.round((toDate(a).getTime() - toDate(b).getTime()) / 86_400_000);
/** 11.06 */
export const md = (d: string) => d.slice(5, 10).replace("-", ".");
/** 2026.11.03 — 11.14 */
export const range = (a: string, b: string) =>
  `${a.replaceAll("-", ".")} — ${md(b)}`;
/** KST 날짜·시각 → ISO */
export const kst = (date: string, time = "09:00") =>
  new Date(`${date}T${time}:00+09:00`).toISOString();
/** ISO → "11.06 14:20"(KST) */
export const kstStamp = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 9 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
};
export const periodDays = (a: string, b: string) => diffDays(b, a) + 1;
/** 요일 한 글자 — "2026-11-05" → "목". */
export const dow = (d: string) =>
  "일월화수목금토"[toDate(d.slice(0, 10)).getUTCDay()];
/** 확정 일시 등 ISO → "2026.10.26 14:20"(KST, 연도까지). */
export const kstFullStamp = (iso: string) =>
  `${new Date(new Date(iso).getTime() + 9 * 3_600_000).getUTCFullYear()}.${kstStamp(iso)}`;

// ── 화면에서 쓰는 계산 ─────────────────────────────────

/** 설치: 매장 5곳당 1일, 시작 전날까지(광고주 일정 · 제휴사 화면 공용 — advertiserPreview 가 다시 내보낸다). */
export const STORES_PER_INSTALL_DAY = 5;
export const installDays = (stores: number) =>
  Math.max(1, Math.ceil(Math.max(1, stores) / STORES_PER_INSTALL_DAY));

/**
 * 콜라보 설치 기간 — 목표 매장 5곳당 하루, 진행 시작 전날까지(11-26 사용자 "5개당 하루씩 추가야").
 * 어드민이 그보다 이른 설치일을 넣었으면 그날부터.
 */
export function installSpanOf(
  c: Pick<PreviewCollab, "installDate" | "startDate" | "targetStores">,
) {
  const rule = addDays(c.startDate, -installDays(c.targetStores));
  const start = c.installDate && c.installDate < rule ? c.installDate : rule;
  const end = addDays(c.startDate, -1);
  return { start, end: end < start ? start : end };
}

/** "12.30 ~ 12.31"(하루면 "12.30"). */
export function installLabelOf(
  c: Pick<PreviewCollab, "installDate" | "startDate" | "targetStores">,
) {
  const s = installSpanOf(c);
  return s.start === s.end ? md(s.start) : `${md(s.start)} ~ ${md(s.end)}`;
}

/** 목록 칸 — 미참여·취소, 마감했는데 신청 안 한 콜라보는 목록에 없다(참여 이력에만). */
export function categoryOf(
  c: PreviewCollab,
  today = todayKst(),
): CollabCategory | null {
  if (c.standing === "declined" || c.standing === "cancelled") return null;
  if (c.standing === "confirmed") {
    if (today > c.removalDate) return "done";
    if (today >= c.installDate) return "ongoing";
    return "upcoming";
  }
  if (["candidate", "requested"].includes(c.standing))
    return "upcoming";
  return today <= c.recruitEnd ? "recruiting" : null;
}

/**
 * 모집 중 콜라보에서 "이 매장이 지금 무엇을 할 수 있나" — 대시보드 · 콜라보 목록 카드가 같은 기준을 쓴다.
 *   open 신청 가능 · closing 3일 안 마감 · blocked 기간이 겹쳐 신청 불가 · passed 미참여로 답함
 * 목표 매장이 차도 신청을 받는다(광고주가 고름, 11-26) — 예전 waitlist(대기 신청)는 뺐다.
 */
export type RecruitKind =
  "open" | "closing" | "blocked" | "passed";
export function recruitKindOf(
  c: PreviewCollab,
  today = todayKst(),
): RecruitKind {
  if (c.standing === "blocked") return "blocked";
  if (c.standing === "passed") return "passed";
  return diffDays(c.recruitEnd, today) <= 3 ? "closing" : "open";
}

/** 모집 상태 배지 글자. */
export function recruitBadgeOf(c: PreviewCollab, today = todayKst()) {
  const left = diffDays(c.recruitEnd, today);
  return {
    blocked: "신청 불가",
    passed: "미참여",
    closing: left === 0 ? "오늘 마감" : `마감 임박 D-${left}`,
    open: `모집 중 · D-${left}`,
  }[recruitKindOf(c, today)];
}

/** 카드·상세 위 상태 칩. */
export function chipOf(
  c: PreviewCollab,
  today = todayKst(),
): { label: string; tone: Tone } {
  const cat = categoryOf(c, today);
  switch (c.standing) {
    case "declined":
      return { label: "미참여", tone: "gray" };
    case "passed":
      return {
        label: cat === "recruiting" ? "미참여로 답함" : "미참여",
        tone: "gray",
      };
    case "cancelled":
      return { label: c.collabCancelledBy === "admix" ? "admix 취소" : "광고주 취소", tone: "red" };
    case "blocked":
      return { label: "기간이 겹쳐요", tone: "gray" };
    case "candidate":
      return { label: "신청함", tone: "blue" };
    case "requested":
      return { label: "확정 요청 도착", tone: "amber" };
    case "confirmed":
      if (cat === "done") return { label: "완료", tone: "green" };
      if (cat === "ongoing") return { label: "진행 중", tone: "purple" };
      return { label: `설치 ${installLabelOf(c)}`, tone: "green" };
    default: {
      const left = diffDays(c.recruitEnd, today);
      return {
        label: `모집 중 · ${left === 0 ? "오늘 마감" : `D-${left}`}`,
        tone: "purple",
      };
    }
  }
}

/** 오늘 올려야 하는 점검 사진(가장 이른 것). */
export function dueStepOf(c: PreviewCollab, today = todayKst()) {
  if (c.standing !== "confirmed") return undefined;
  return c.checks.find(
    (k) => k.date <= today && !c.photos.some((p) => p.step === k.step),
  );
}

/** 다음 할 일 한 줄. */
export function nextActionOf(c: PreviewCollab, today = todayKst()) {
  const cat = categoryOf(c, today);
  const due = dueStepOf(c, today);
  if (due) return `${STEP_LABEL[due.step]} 사진을 올려 주세요`;
  switch (c.standing) {
    case "blocked":
      return "진행 중인 콜라보와 기간(설치~철수)이 겹쳐 신청할 수 없어요";
    case "candidate":
      return "광고주가 신청 매장을 보고 고르면 확정 요청을 드려요";
    case "requested":
      return `${kstStamp(c.confirmDue)}까지 진행 항목을 확인하고 최종 확정해 주세요`;
    case "declined":
      return c.declinedByStore
        ? "최종 확정 요청을 거절했어요"
        : "이번 콜라보에는 참여하지 않았어요";
    case "passed":
      return cat === "recruiting"
        ? `미참여로 답했어요. 모집 마감(${md(c.recruitEnd)}) 전까지 참여로 바꿀 수 있어요`
        : "이번 콜라보에는 참여하지 않았어요";
    case "cancelled":
      return "광고주 사정으로 취소됐어요. 매장 책임은 없어요";
    case "confirmed":
      if (cat === "done") return "결과 보고서를 브랜드에 전달했어요";
      if (cat === "ongoing") {
        const next = c.checks.find((k) => k.date > today);
        return next
          ? `다음 점검 ${md(next.date)} · ${next.day}일차 사진`
          : `철수 ${md(c.removalDate)} · admix가 회수해요`;
      }
      return `admix가 방문 세팅해요`;
    default:
      return `${md(c.recruitEnd)}까지 참여 · 미참여를 알려 주세요`;
  }
}

/** 최종 확정 때 하나씩 확인하는 항목. */
export function confirmItemsOf(c: PreviewCollab) {
  return [
    {
      id: "period",
      label: "기간",
      value: `${range(c.startDate, c.endDate)} · 설치 ${installLabelOf(c)} · 철수 ${md(c.removalDate)}`,
    },
    { id: "task", label: "해야 할 일", value: c.task },
    { id: "space", label: "사용 공간", value: c.space },
    {
      id: "quantity",
      label: "초기 수량",
      value: `${c.quantity.toLocaleString("ko-KR")}개 · 소진이 빠르면 admix가 재입고`,
    },
    {
      id: "report",
      label: "사진 보고",
      value: `${c.checks.map((k) => k.day).join("·")}일차에 ${checkPhotoOf(c)}`,
    },
    {
      id: "benefit",
      label: "매장 혜택",
      value: `${c.benefit} · ${benefitWhenOf(c)}`,
    },
    {
      id: "duty",
      label: "확정 후 책임",
      value: "확정 후 진행이 어려우면 금전 책임은 없지만 이후 매칭에 참고돼요",
    },
  ];
}

/** 참여 이력의 상태 — 확정된 콜라보 + 미참여 · 취소. */
export type HistoryStatus =
  "active" | "scheduled" | "completed" | "declined" | "cancelled";
export const HISTORY_LABEL: Record<HistoryStatus, string> = {
  active: "진행 중",
  scheduled: "진행 예정",
  completed: "완료",
  declined: "미참여",
  cancelled: "취소",
};
export const HISTORY_TONE: Record<HistoryStatus, Tone> = {
  active: "purple",
  scheduled: "blue",
  completed: "green",
  declined: "gray",
  cancelled: "red",
};
export function historyStatusOf(
  c: PreviewCollab,
  today = todayKst(),
): HistoryStatus | null {
  if (c.standing === "declined") return "declined";
  // 미참여로 답한 콜라보 — 모집이 끝난 뒤에 참여 이력에 "미참여"로 남는다(모집 중엔 아직 바꿀 수 있어 목록에).
  if (c.standing === "passed") return today > c.recruitEnd ? "declined" : null;
  if (c.standing === "cancelled") return "cancelled";
  if (c.standing !== "confirmed") return null;
  const cat = categoryOf(c, today);
  return cat === "done"
    ? "completed"
    : cat === "ongoing"
      ? "active"
      : "scheduled";
}

/** 최근 활동 — 확정 · 설치 · 사진 · 공지를 시간 순으로. */
export function activityOf(state: PreviewState) {
  const out: {
    id: string;
    collabId: string;
    title: string;
    collab: string;
    /** 브랜드 · 콜라보 이름 따로 — 최근 활동이 둘을 나눠 보여 준다(11-30 사용자 "브랜드명이랑 캠페인명을 구분해서"). */
    brand: string;
    collabTitle: string;
    at: string;
  }[] = [];
  for (const c of state.collabs) {
    const name = `${c.brand} ${c.title}`;
    const names = { brand: c.brand, collabTitle: c.title };
    if (c.confirmedAt)
      out.push({
        id: `${c.id}-cf`,
        collabId: c.id,
        title: "최종 확정",
        collab: name,
        ...names,
        at: c.confirmedAt,
      });
    // 단계마다 사진이 여러 장일 수 있어(107, 11-30) 단계의 첫 장만 한 줄로 — id 가 겹치지 않게.
    for (const p of c.photos.filter(
      (ph, i, all) => all.findIndex((x) => x.step === ph.step) === i,
    ))
      out.push({
        id: `${c.id}-${p.step}`,
        collabId: c.id,
        title:
          p.step === "install"
            ? "설치 완료"
            : `${STEP_LABEL[p.step]} 사진 제출`,
        collab: name,
        ...names,
        at: p.at,
      });
    for (const n of c.notices)
      out.push({
        id: n.id,
        collabId: c.id,
        title: `공지 · ${n.title}`,
        collab: name,
        ...names,
        at: n.at,
      });
    // 콜라보 취소(12-01 사용자 "제휴사 대시보드의 최근 활동 … 에 남게").
    if (c.standing === "cancelled" && c.collabCancelledAt)
      out.push({
        id: `${c.id}-cancel`,
        collabId: c.id,
        title: `콜라보 취소 · ${cancellerOf(c)}`,
        collab: name,
        ...names,
        at: c.collabCancelledAt,
      });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/** 지금 확인할 일 — 점검 사진 · 확정 요청 · 안 읽은 공지. */
export function todosOf(state: PreviewState, today = todayKst()) {
  const todos: {
    id: string;
    collabId: string;
    kind: "photo" | "confirm" | "cancelled" | "contract" | "answer" | "notice";
    title: string;
    /** 브랜드 · 콜라보 이름 — 알림 목록이 콜라보 이름만 한 단계 진하게 보여 준다(11-27 사용자 "조금 임팩트"). */
    brand: string;
    collabTitle: string;
    /** 이름 뒤에 " · "로 붙는 설명(없으면 이름만). */
    detail: string;
    /** 마감 날짜(11.06) — 알림 목록이 detail 뒤에 Chip + "마감"으로 붙인다(11-27 사용자). */
    due?: string;
  }[] = [];
  for (const c of state.collabs) {
    const due = dueStepOf(c, today);
    if (due && categoryOf(c, today) === "ongoing")
      todos.push({
        id: `photo-${c.id}`,
        collabId: c.id,
        kind: "photo",
        title: `${STEP_LABEL[due.step]} 사진을 올려 주세요`,
        brand: c.brand,
        collabTitle: c.title,
        detail: `${due.day}일차 남은 수량`,
      });
    // 새로 열린 콜라보 — 참여 / 미참여를 묻는다(11-12 사용자). 마감까지 답이 없으면 무응답.
    if (c.standing === "none" && categoryOf(c, today) === "recruiting")
      todos.push({
        id: `answer-${c.id}`,
        collabId: c.id,
        kind: "answer",
        title: "새 콜라보에 참여할까요?",
        // 예전 "· 11.06까지 답해 주세요" → 날짜 Chip + "마감"(11-27 사용자).
        brand: c.brand,
        collabTitle: c.title,
        detail: "",
        due: md(c.recruitEnd),
      });
    // 콜라보 취소 — 알림을 누르면(확인) 빠진다(12-01 사용자 "… 알림에 남게").
    if (
      c.standing === "cancelled" &&
      c.collabCancelledAt &&
      !c.readNoticeIds?.includes(COLLAB_CANCEL_SEEN)
    )
      todos.push({
        id: `cancelled-${c.id}`,
        collabId: c.id,
        kind: "cancelled",
        title: `${cancellerOf(c)}가 콜라보를 취소했어요`,
        brand: c.brand,
        collabTitle: c.title,
        detail: kstStamp(c.collabCancelledAt),
      });
    if (c.standing === "requested")
      todos.push({
        id: `confirm-${c.id}`,
        collabId: c.id,
        kind: "confirm",
        title: "최종 확정 요청이 도착했어요",
        brand: c.brand,
        collabTitle: c.title,
        detail: `${kstStamp(c.confirmDue)}까지`,
      });
    // 매장 계약서(110) — 브랜드가 진행을 확정하면 확정 매장에 서명 요청(12-01 사용자 흐름 "각 확정 매장 계약서 작성").
    if (c.contract?.status === "pending" && c.standing === "confirmed")
      todos.push({
        id: `contract-${c.id}`,
        collabId: c.id,
        kind: "contract",
        title: "매장 계약서에 서명해 주세요",
        brand: c.brand,
        collabTitle: c.title,
        detail: "",
      });
    const unread = c.notices.filter((n) => !state.reads.includes(n.id)).length;
    if (unread && c.standing === "confirmed")
      todos.push({
        id: `notice-${c.id}`,
        collabId: c.id,
        kind: "notice",
        title: `새 공지 ${unread}건`,
        brand: c.brand,
        collabTitle: c.title,
        detail: "진행 안내함에서 확인",
      });
  }
  // 확정 요청은 기한이 있으니 맨 위 — 대시보드 "확정할 콜라보" 구역을 알림으로 옮겼다(2026-11-09 사용자).
  return todos.sort((a, b) => TODO_ORDER[a.kind] - TODO_ORDER[b.kind]);
}
const TODO_ORDER = { confirm: 0, cancelled: 1, contract: 2, photo: 3, answer: 4, notice: 5 } as const;
