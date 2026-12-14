"use client";

import { PHONE } from "@/app/(client)/(main)/contact/_components/ContactChannels";

import { ProfileModalShell } from "./ProfileModalShell";

/** 설명은 문장마다 한 줄 — 좁은 화면에서 끝말만 따로 넘어가지 않게 줄을 고르게 나눈다. */
const LINE = "block text-balance";

/** 목록 한 줄 — 값이 길어 줄이 넘어가도 이름 칸 아래로 파고들지 않게. */
const ROW = "inline-flex max-w-full align-top";
/** 목록 이름 칸 — 값이 같은 자리에서 시작하게 너비를 고정한다. */
const LABEL = "w-[6em] shrink-0 text-gray-500";

/** "2026-12-15" → "12월 15일" */
const monthDay = (ymd: string) => {
  const [, m, d] = ymd.split("-").map(Number);
  return `${m}월 ${d}일`;
};

/**
 * 협약 중인 제휴사 회원이 "회원 탈퇴"를 누르면 — 탈퇴 창 대신 이 안내.
 * 협약은 관리자가 해지하고, 해지한 다음 날 0시에 끝나 그날부터 탈퇴할 수 있다.
 */
export function WithdrawBlockedModal({
  open,
  onOpenChange,
  agreementNo,
  endsOn,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agreementNo?: string | null;
  /** 해지해 끝나는 날(YYYY-MM-DD) — 있으면 그날부터 탈퇴할 수 있다고 알려 준다. */
  endsOn?: string | null;
}) {
  return (
    <ProfileModalShell
      open={open}
      onOpenChange={onOpenChange}
      title="탈퇴 불가 안내"
      description={
        <span className="-mr-[32px] block break-keep text-[14px] leading-[22px] text-gray-700 max-sm:text-[13px] max-sm:leading-[20px]">
          {endsOn ? (
            <>
              <span className={LINE}>
                협약이{" "}
                <span className="font-semibold text-gray-900">
                  {monthDay(endsOn)}
                </span>
                에 종료됩니다.
              </span>
              <span className={LINE}>종료일부터 탈퇴하실 수 있습니다.</span>
            </>
          ) : (
            <>
              <span className={LINE}>유지 중인 협약이 있습니다.</span>
              <span className={LINE}>
                관리자에게 문의해 협약을 해지한 뒤 <br className="sm:hidden" />
                탈퇴해 주시기 바랍니다.
              </span>
            </>
          )}
        </span>
      }
      submitLabel="확인"
      onSubmit={() => onOpenChange(false)}
    >
      <ul className="flex list-disc flex-col gap-[6px] pl-[18px] text-[14px] leading-[22px] text-gray-700 marker:text-gray-300 max-sm:text-[13px] max-sm:leading-[20px]">
        {agreementNo && (
          <li>
            <span className={ROW}>
              <span className={LABEL}>협약서 번호</span>
              <span className="min-w-0 break-all text-gray-900">
                {agreementNo}
              </span>
            </span>
          </li>
        )}
        <li>
          <span className={ROW}>
            <span className={LABEL}>문의 전화</span>
            <a href={`tel:${PHONE}`} className="text-gray-900 hover:underline">
              {PHONE}
            </a>
          </span>
        </li>
      </ul>
    </ProfileModalShell>
  );
}
