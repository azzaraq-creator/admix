"use client";

import {
  useMemberWithdrawalRecords,
  useMemberWithdrawals,
} from "@/hooks/members";
import { MEMBER_CATEGORIES } from "@/lib/memberCategory";

import { WithdrawalBoard } from "../../_components/WithdrawalBoard";

/** admix 회원 관리와 같은 회원 유형 전부. */
const CATEGORY_OPTIONS = MEMBER_CATEGORIES.map((c) => ({
  value: c.value,
  label: c.label,
}));

/** admix 관리자 탈퇴 회원 — 모든 회원 유형. 탈퇴 중 회원은 기록 창에서 회원 관리 상세로. */
export function MemberWithdrawalsView() {
  return (
    <WithdrawalBoard
      categoryOptions={CATEGORY_OPTIONS}
      useWithdrawals={useMemberWithdrawals}
      useRecords={useMemberWithdrawalRecords}
      hrefOf={(item) => `/admin/members/${item.userId}`}
    />
  );
}
