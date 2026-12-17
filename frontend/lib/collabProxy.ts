/**
 * 관리자 대신 신청 · 신청 취소 — 협업 확정 매장을 콜라보에 대신 신청하고, 신청을 취소한다.
 * 협약 · 사업자 인증은 보지 않는다. 매장 화면엔 "admix가 대신 …"으로 보인다.
 */
import type {
  AdminCollab,
  CollabScope,
  ParticipantStatus,
} from "@/lib/partners";

/** ok 신청할 수 있음 · overlap 기간이 겹치는 콜라보에 잡혀 있음(확인 뒤 신청) · 나머지는 신청할 수 없음. */
export type ProxyApplyState =
  | "ok"
  | "overlap"
  | "joined"
  | "closed"
  | "test"
  | "unpartnered";

export const PROXY_BLOCK_LABEL: Partial<Record<ProxyApplyState, string>> = {
  joined: "참여 중",
  closed: "폐업",
  test: "테스트 대상 아님",
  unpartnered: "협업 확정 전",
};

export interface ProxyCollabRef {
  id: string;
  brandName: string;
  title: string;
}

export const overlapText = (o: ProxyCollabRef) =>
  `기간 겹침 · ${o.brandName} ${o.title}`;

/** 매장이 지금 잡혀 있는 다른 콜라보 — 확정 요청 · 확정, 아직 철수 전. overlap 은 이 콜라보와 기간이 겹치는지. */
export interface EngagedCollab extends ProxyCollabRef {
  status: ParticipantStatus;
  overlap: boolean;
}

/** 대신 신청 창의 매장 한 곳 — 협업 확정 매장. */
export interface ApplyCandidate {
  id: string;
  storeCode: string | null;
  name: string;
  address: string | null;
  storeType: string | null;
  /** 비공개 매장 — 매장이 스스로 신청하지 못해 관리자가 넣는다. */
  hidden: boolean;
  members: string[];
  /** 연결 회원이 있는지. */
  linked: boolean;
  scope: CollabScope;
  state: ProxyApplyState;
  overlap: ProxyCollabRef | null;
  engaged: EngagedCollab[];
  /** 이 콜라보에서의 참여 상태 — 처음이면 null. */
  status: ParticipantStatus | null;
  participantId: string | null;
}

export interface ApplyCandidates {
  total: number;
  items: ApplyCandidate[];
}

/** 매장 상세 "모집 중인 콜라보" 한 줄. */
export interface StoreRecruitingItem {
  collabId: string;
  brandName: string;
  title: string;
  recruitEnd: string;
  installDate: string;
  removalDate: string;
  state: ProxyApplyState;
  overlap: ProxyCollabRef | null;
  status: ParticipantStatus | null;
  participantId: string | null;
  withdrawable: boolean;
}

export interface StoreRecruiting {
  partnered: boolean;
  items: StoreRecruitingItem[];
}

/** 대신 신청할 수 있는 콜라보 — 공개했고 모집을 마감하기 전(모집 기간이 지나도). */
export const canProxyApply = (c: Pick<AdminCollab, "status" | "recruitClosedAt">) =>
  c.status === "published" && !c.recruitClosedAt;

export const WITHDRAW_NOTE =
  "미참여로 바뀝니다. 매장 화면엔 admix가 대신 취소한 것으로 보입니다.";
