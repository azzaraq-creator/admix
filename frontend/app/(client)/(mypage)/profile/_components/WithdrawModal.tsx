"use client";

import { Label, TextArea, TextField } from "@heroui/react";
import { useState } from "react";

import { WITHDRAW_REASON_MAX } from "@/lib/withdrawal";

import { ProfileModalShell } from "./ProfileModalShell";

/**
 * 회원 탈퇴 창 — 탈퇴 사유는 적고 싶은 회원만 적는다(비워 둬도 탈퇴할 수 있다).
 * 신청하면 30일 유예 뒤 확정(계정 삭제), 그 전에 로그인하면 복구.
 */
export function WithdrawModal({
  open,
  onOpenChange,
  pending,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pending: boolean;
  onSubmit: (body: { reason?: string }) => void;
}) {
  const [reason, setReason] = useState("");

  const close = (next: boolean) => {
    if (!next) setReason("");
    onOpenChange(next);
  };

  return (
    <ProfileModalShell
      open={open}
      onOpenChange={close}
      title="정말 탈퇴하시겠어요?"
      description={
        <span className="break-keep">
          탈퇴를 신청하면 <span className="text-gray-800">30일 뒤</span>에
          계정과 모든 데이터가{" "}
          <span className="text-danger">완전히 지워져요.</span> 그 전에 다시
          로그인하면 계정이 그대로 복구돼요.
        </span>
      }
      submitLabel="탈퇴하기"
      submitVariant="danger"
      submitPending={pending}
      onSubmit={() => onSubmit({ reason: reason.trim() || undefined })}
    >
      <TextField
        value={reason}
        onChange={setReason}
        maxLength={WITHDRAW_REASON_MAX}
        fullWidth
        className="flex flex-col gap-[6px]"
      >
        <Label>탈퇴 사유 (선택)</Label>
        <TextArea
          rows={3}
          placeholder="탈퇴하시는 이유를 적어 주세요."
          className="resize-none rounded-[16px] text-[14px] leading-[1.6] max-sm:text-[13px]"
        />
      </TextField>
    </ProfileModalShell>
  );
}
