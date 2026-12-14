"use client";

import {
  useCollabWithdrawalRecords,
  useCollabWithdrawals,
} from "@/hooks/adminCollab";

import { WithdrawalBoard } from "../../../_components/WithdrawalBoard";

/** 콜라보 관리자 탈퇴 회원 — 제휴사 회원만(회원 유형 조건 없음). 탈퇴 중 회원은 기록 창에서 제휴사 회원 상세로. */
export function CollabWithdrawalsView() {
  return (
    <WithdrawalBoard
      useWithdrawals={useCollabWithdrawals}
      useRecords={useCollabWithdrawalRecords}
      hrefOf={(item) => `/admin/collab/members/${item.userId}`}
    />
  );
}
