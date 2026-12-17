"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

import { SignupShell } from "@/app/(client)/(auth)/signup/_components/SignupShell";
import {
  CardHeading,
  PrimaryAction,
  SignupCard,
} from "@/app/(client)/(auth)/signup/_components/signupUi";
import { LoadingState } from "@/components/common/RouteStates";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  MailIcon,
} from "@/components/icons";
import { api } from "@/lib/api";

type UnsubscribeState = { email: string; subscribed: boolean };

/**
 * 광고 메일 수신거부 — 광고 메일(새 콜라보 소식) 바닥의 [수신거부] 링크(?t=)로 온다. 로그인 없이.
 * 링크를 열기만 해서는 바꾸지 않는다(메일 검사기가 미리 열 수 있다) — 버튼을 눌러야 끈다.
 */
export function UnsubscribeView() {
  const router = useRouter();
  const token = useSearchParams().get("t") ?? "";
  const status = useQuery({
    queryKey: ["marketing-unsubscribe", token],
    queryFn: async () =>
      (
        await api.get<UnsubscribeState>("/marketing/unsubscribe", {
          params: { t: token },
        })
      ).data,
    enabled: !!token,
    retry: false,
  });
  const turnOff = useMutation({
    mutationFn: async () =>
      (
        await api.post<UnsubscribeState>("/marketing/unsubscribe", null, {
          params: { t: token },
        })
      ).data,
  });

  const goHome = () => router.push("/partners");
  const state = turnOff.data ?? status.data;

  if (token && status.isPending) return <LoadingState />;

  if (!token || status.isError || !state) {
    return (
      <Notice
        tone="error"
        icon={<CircleAlertIcon className="size-[24px]" />}
        title="링크를 다시 확인해 주시기 바랍니다"
        description="광고 메일 아래의 수신거부 링크로 들어와 주시기 바랍니다."
        action="콜라보 화면으로"
        onAction={goHome}
      />
    );
  }

  if (!state.subscribed) {
    return (
      <Notice
        icon={<CircleCheckIcon className="size-[24px]" />}
        title="광고 메일 수신거부 완료"
        description={
          <>
            {state.email} 주소로 광고 메일을 보내지 않습니다.
            <br />
            다시 받으시려면 [내 정보]에서 켤 수 있습니다.
          </>
        }
        action="콜라보 화면으로"
        onAction={goHome}
      />
    );
  }

  return (
    <Notice
      icon={<MailIcon className="size-[24px]" />}
      title="광고 메일을 그만 받으시겠습니까?"
      description={
        <>
          {state.email} 주소로 오는 광고 메일을 멈춥니다.
          <br />
          인증 결과 · 확정 요청 같은 안내 메일은 계속 받습니다.
        </>
      }
      action="수신거부하기"
      pending={turnOff.isPending}
      error={turnOff.isError ? "잠시 뒤 다시 눌러 주시기 바랍니다." : undefined}
      onAction={() => turnOff.mutate()}
    />
  );
}

/** 비밀번호 재설정 완료 · 링크 오류 안내와 같은 모양(가운데 아이콘 + 제목 + 아래 버튼). */
function Notice({
  tone = "primary",
  icon,
  title,
  description,
  action,
  pending,
  error,
  onAction,
}: {
  tone?: "primary" | "error";
  icon: ReactNode;
  title: string;
  description: ReactNode;
  action: string;
  pending?: boolean;
  error?: string;
  onAction: () => void;
}) {
  return (
    <SignupShell collab hideLoginLink>
      <SignupCard className="items-center">
        <div className="flex w-full flex-col items-center gap-[16px] max-sm:flex-1 max-sm:justify-center max-sm:gap-[12px]">
          <span
            className={
              tone === "error"
                ? "flex size-[56px] items-center justify-center rounded-[25px] bg-tone-fef2f2 text-[#dc2626]"
                : "flex size-[56px] items-center justify-center rounded-[25px] bg-primary-50 text-primary-500"
            }
          >
            {icon}
          </span>
          <CardHeading center title={title} description={description} />
        </div>
        <PrimaryAction
          label={action}
          note={error}
          pending={pending}
          onPress={onAction}
        />
      </SignupCard>
    </SignupShell>
  );
}
