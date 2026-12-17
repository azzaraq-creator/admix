"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

import { LOGIN_HREF } from "@/app/(client)/(main)/_components/useLoginModal";
import type { WithdrawingAccount } from "@/hooks/auth/apis";
import { useAlertConfirm } from "@/hooks/useAlertConfirm";

import { isCollabSignup } from "./CategoryStep";

const PARTNERS_LOGIN_HREF = "/partners?login=1";

const METHOD_LABEL: Record<string, string> = {
  email: "이메일",
  kakao: "카카오",
  naver: "네이버",
  google: "구글",
};

/** YYYY-MM-DD → 1월 13일 */
export function monthDay(ymd: string) {
  const [, m, d] = ymd.split("-").map(Number);
  return `${m}월 ${d}일`;
}

/** 이 칸 아래 글 — 복구하지 않고 닫았을 때. */
export function withdrawingFieldError(kind: "email" | "phone", hint: WithdrawingAccount) {
  return `탈퇴를 신청한 계정의 ${kind === "email" ? "이메일" : "전화번호"}입니다. ${monthDay(hint.dueDate)} 이후에 다시 가입할 수 있습니다.`;
}

/**
 * 가입하다 탈퇴 신청(30일 유예 중) 계정의 이메일 · 전화번호를 만났을 때 — 복구할지 묻는다.
 * 복구는 그 계정으로 로그인해야 돼서 로그인 창으로 보낸다(로그인하면 서버가 되살린다).
 * canContinue — 이 계정과 상관없이 가입을 이어 갈 수 있나(같은 이메일의 소셜 계정처럼 아이디가 겹치지 않을 때).
 * 돌려주는 값: restore(로그인으로 감) · continue(새로 가입) · close(닫음 — 이 칸에서 멈춤).
 */
export function useWithdrawingPrompt() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const collab = isCollabSignup(searchParams);
  const { confirm, confirmDialog } = useAlertConfirm();

  const ask = useCallback(
    async (
      hint: WithdrawingAccount,
      { kind, canContinue }: { kind: "email" | "phone"; canContinue: boolean },
    ): Promise<"restore" | "continue" | "close"> => {
      const method = METHOD_LABEL[hint.method] ?? hint.method;
      const ok = await confirm({
        title: "탈퇴를 신청한 계정이 있습니다",
        description: (
          <span className="break-keep">
            {kind === "phone" ? "이 전화번호로 가입한 " : ""}
            <span className="text-gray-800">
              {hint.loginId ?? "계정"}({method} 가입)
            </span>{" "}
            계정은 {monthDay(hint.dueDate)}에 삭제될 예정입니다.
            <br />
            그 전에 로그인하면 계정이 그대로 복구됩니다. 복구하시겠습니까?
          </span>
        ),
        confirmText: "로그인해서 복구하기",
        cancelText: canContinue ? "새로 가입하기" : "닫기",
      });
      if (ok) {
        router.push(collab ? PARTNERS_LOGIN_HREF : LOGIN_HREF);
        return "restore";
      }
      return canContinue ? "continue" : "close";
    },
    [collab, confirm, router],
  );

  return { ask, dialog: confirmDialog };
}
