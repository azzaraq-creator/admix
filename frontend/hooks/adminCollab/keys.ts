import type {
  AdvCollabRequestListParams,
  CollabAdvertiserListParams,
  CollabListParams,
  CollabMemberListParams,
  CollabRequestListParams,
} from "@/lib/adminCollab";
import type { BizLicenseParams } from "@/lib/bizLicense";
import type { SignedDocumentParams } from "@/lib/signedDocument";
import type { WithdrawalParams } from "@/lib/withdrawal";

export const adminCollabKeys = {
  all: ["adminCollab"] as const,
  summary: () => [...adminCollabKeys.all, "summary"] as const,
  storeTypes: () => [...adminCollabKeys.all, "storeTypes"] as const,
  members: (params?: CollabMemberListParams) =>
    [...adminCollabKeys.all, "members", params ?? {}] as const,
  member: (id: string) => [...adminCollabKeys.all, "member", id] as const,
  bizLicenses: (params: BizLicenseParams) =>
    [...adminCollabKeys.all, "bizLicenses", params] as const,
  withdrawals: (params: WithdrawalParams) =>
    [...adminCollabKeys.all, "withdrawals", params] as const,
  withdrawalRecords: (userId: string) =>
    [...adminCollabKeys.all, "withdrawalRecords", userId] as const,
  documents: (params: SignedDocumentParams) =>
    [...adminCollabKeys.all, "documents", params] as const,
  document: (id: string) => [...adminCollabKeys.all, "document", id] as const,
  memberLogins: (id: string, page: number) =>
    [...adminCollabKeys.all, "memberLogins", id, page] as const,
  lookup: (code: string) => [...adminCollabKeys.all, "lookup", code] as const,
  advertisers: (params?: CollabAdvertiserListParams) =>
    [...adminCollabKeys.all, "advertisers", params ?? {}] as const,
  advertiser: (id: string) =>
    [...adminCollabKeys.all, "advertiser", id] as const,
  advRequests: (params?: AdvCollabRequestListParams) =>
    [...adminCollabKeys.all, "advRequests", params ?? {}] as const,
  advRequest: (id: string) =>
    [...adminCollabKeys.all, "advRequest", id] as const,
  requests: (params?: CollabRequestListParams) =>
    [...adminCollabKeys.all, "requests", params ?? {}] as const,
  collabs: (params?: CollabListParams) =>
    [...adminCollabKeys.all, "collabs", params ?? {}] as const,
  collab: (id: string) => [...adminCollabKeys.all, "collab", id] as const,
  confirmDoc: (participantId: string) =>
    [...adminCollabKeys.all, "confirmDoc", participantId] as const,
  calendar: (start: string, end: string) =>
    [...adminCollabKeys.all, "collabs", "calendar", start, end] as const,
  // "collabs" 아래 — 콜라보를 고치거나 취소하면 결과 탭도 다시 불러온다.
  results: (params?: CollabListParams) =>
    [...adminCollabKeys.all, "collabs", "results", params ?? {}] as const,
  // "collabs" 아래 — 콜라보를 고치면(collabs 무효화) 진행 화면도 다시 불러온다.
  progress: () => [...adminCollabKeys.all, "collabs", "progress"] as const,
  // 매장 모집(11-26) — "collabs" 아래라 콜라보를 고치거나 모집을 열면 같이 다시 불러온다.
  recruitBoard: () => [...adminCollabKeys.all, "collabs", "recruiting"] as const,
};
