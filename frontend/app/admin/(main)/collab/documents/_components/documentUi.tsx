"use client";

import { dotDate } from "@/lib/adminCollab";
import { kstDate } from "@/lib/advertiserPreview";
import type { SignedDocumentItem } from "@/lib/signedDocument";

/** 협약서 · 계약서 목록 · 상세 창이 같이 쓰는 글 조각. */

export const NONE = <span className="text-disabled">-</span>;

/** 서버 시각(UTC) → 한국 날짜 2026.12.14 */
export const kstDot = (iso: string | null | undefined) =>
  iso ? dotDate(kstDate(iso)) : null;

const MEMBER_STATUS_LABEL: Partial<Record<string, string>> = {
  withdrawing: "탈퇴 중",
  withdrawn: "탈퇴",
};

/** 탈퇴 중 · 탈퇴면 그 말, 아니면 null */
export const memberStatusLabel = (item: SignedDocumentItem) =>
  MEMBER_STATUS_LABEL[item.memberStatus] ?? null;

/** 회원 고유번호 + 탈퇴했으면 옆에 작게 */
export function MemberCell({ item }: { item: SignedDocumentItem }) {
  const status = memberStatusLabel(item);
  if (!item.partnerCode) return NONE;
  return (
    <span className="whitespace-nowrap">
      {item.partnerCode ?? "-"}
      {status && <span className="text-disabled"> · {status}</span>}
    </span>
  );
}

/** 진행 중 · 끝남(끝난 날) · 담당자 정보 지움 */
export function StateText({ item }: { item: SignedDocumentItem }) {
  if (item.state === "purged") {
    return <span className="text-disabled">담당자 정보 지움</span>;
  }
  if (item.state === "ended") {
    return <span>끝남 · {kstDot(item.endedAt)}</span>;
  }
  return (
    <span>
      <span className="font-medium text-primary">진행 중</span>
      {item.terminationEffectiveOn && (
        <span className="text-disabled">
          {" "}
          · {dotDate(item.terminationEffectiveOn)} 종료
        </span>
      )}
    </span>
  );
}

/** 담당자 정보를 지우는 날 — 진행 중이면 끝난 날부터 10년 */
export function KeepText({ item }: { item: SignedDocumentItem }) {
  if (item.state === "purged") {
    return <span className="text-disabled">{kstDot(item.personPurgedAt)}</span>;
  }
  if (!item.keepUntil) {
    return <span className="text-disabled">끝난 날부터 10년</span>;
  }
  return <span>{dotDate(item.keepUntil)}까지</span>;
}
