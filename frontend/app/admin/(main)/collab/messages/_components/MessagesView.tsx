"use client";

import { Tabs } from "@heroui/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useSyncExternalStore } from "react";

import { cn } from "@/lib/utils";

import { CollabPageHead } from "../../_components/collabUi";
import { KakaoTemplatesView } from "./KakaoTemplatesView";
import { MailTemplatesView } from "./MailTemplatesView";

type Channel = "mail" | "kakao";

const noop = () => () => {};

/**
 * 메일 · 카카오톡(/admin/collab/messages) — 회원에게 가는 메일 · 카카오톡의 상황별 문구.
 * 탭은 처음 열 때 그리고, 그 뒤엔 숨기기만 한다 — 탭을 오가도 저장 전 글이 남게.
 * 처음부터 숨긴 채 그리면 에디터 안 눌리는 요소가 포커스를 못 받아 react-aria 경고가 난다.
 */
export function MessagesView() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab: Channel = searchParams.get("tab") === "kakao" ? "kakao" : "mail";
  const [opened, setOpened] = useState<Channel[]>([tab]);
  if (!opened.includes(tab)) setOpened([...opened, tab]);
  // 서버에서 그린 탭 표시는 첫 탭 자리에 남아 있어, 브라우저에서 한 번 새로 그려 고른 탭으로 옮긴다.
  const hydrated = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );

  return (
    <div className="flex flex-col gap-[20px] md:gap-[24px]">
      <CollabPageHead
        title="메일 · 카카오톡"
        desc="저장하면 다음 발송부터 바뀌어요."
      />
      <div className="flex flex-col gap-[8px]">
        <Tabs
          key={hydrated ? "client" : "server"}
          selectedKey={tab}
          onSelectionChange={(key) =>
            router.replace(key === "kakao" ? `${pathname}?tab=kakao` : pathname, {
              scroll: false,
            })
          }
        >
          <Tabs.ListContainer className="w-fit rounded-[17px]">
            <Tabs.List aria-label="보내는 방법">
              {(
                [
                  ["mail", "메일"],
                  ["kakao", "카카오톡"],
                ] as const
              ).map(([id, label]) => (
                <Tabs.Tab
                  key={id}
                  id={id}
                  className="rounded-[13px] whitespace-nowrap"
                >
                  {label}
                  <Tabs.Indicator className="rounded-[13px]" />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>
        {tab === "kakao" && (
          <p className="text-xs text-disabled">카카오톡은 제휴사 전용이에요.</p>
        )}
      </div>
      {opened.includes("mail") && (
        <div className={cn(tab !== "mail" && "hidden")}>
          <MailTemplatesView />
        </div>
      )}
      {opened.includes("kakao") && (
        <div className={cn(tab !== "kakao" && "hidden")}>
          <KakaoTemplatesView />
        </div>
      )}
    </div>
  );
}
