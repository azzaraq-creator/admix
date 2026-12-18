import { CollabScopeLines } from "@/components/common/CollabScope";
import { Concealed } from "@/components/common/PartnersAccessMark";
import type { CollabScope } from "@/lib/partners";
import { cn } from "@/lib/utils";

/**
 * 콜라보 매장 카드 아래 칸 — 운영 시간, (scope 를 넘기면) 가능 범위.
 * 매체 찾기 목록 · 지도 팝업 · 관심 매체 카드와 제휴사 "내 매장"의 광고주 미리보기가 같이 써서 모양이 하나다.
 * 매장 특징(매장 어필) 칩 줄은 2026-11-17 사용자 요청으로 뺐다.
 * 11-17 사용자: 관심 매장 카드에서 운영 시간이 금액 칸 옆에 끼어 "(월요일 / 휴무)"로 잘려 보여 → 카드에선 이 칸이 한 줄을 다 쓰고
 *   금액은 아래 줄로(MediaFindCard). 가능 범위도 보여 달라고 해서 운영 시간 아래에 "가능 … / 불가능 …"(CollabScopeLines).
 */
/** 운영 시간 줄을 이만큼만 — 넘치면 "외 n개". */
const HOURS_SHOWN = 3;

/**
 * 운영 시간 글(서버 hours_text: "평일 10:00 ~ 18:00 · 주말(공휴일) 10:00 ~ 20:00 (수요일 휴무)")을
 * 요일 구분마다 한 줄 · 휴무일로 나눈다. 시간 꼴이 아닌 글(영업 기록에 적은 글)은 한 줄 그대로.
 */
export function splitHoursText(text: string): {
  slots: { label: string; time: string | null }[];
  closed: string | null;
} {
  let rest = text.trim();
  let closed: string | null = null;
  const tail = /\s*\(([^()]+) 휴무\)$/.exec(rest);
  if (tail) {
    closed = tail[1];
    rest = rest.slice(0, tail.index).trim();
  } else {
    const only = /^([^:]+) 휴무$/.exec(rest);
    if (only) {
      closed = only[1];
      rest = "";
    }
  }
  const slots = rest
    ? rest.split(" · ").map((part) => {
        const m = /^(.*?)\s*(\d{1,2}:\d{2}\s*~\s*\d{1,2}:\d{2})$/.exec(part);
        return m ? { label: m[1], time: m[2] } : { label: part, time: null };
      })
    : [];
  return { slots, closed };
}

/** 승인 전 광고주 카드의 흐린 가능 범위 — 진짜 값 대신 늘 같은 예시(11-17, 가능 항목만 보인다). */
const CONCEALED_SCOPE: CollabScope = { print: "ok", goods: "ok" };

export function PartnersCardDetails({
  businessHours,
  scope,
  concealed = false,
  className,
}: {
  businessHours: string | null | undefined;
  /** 가능 범위 — 넘기지 않으면(undefined) 줄째 안 그린다, 고른 게 없으면 "-". */
  scope?: CollabScope | null;
  /** 승인 전 광고주 — 가능 범위를 흐린 예시로 가린다(운영 시간은 그대로, 11-17 사용자). */
  concealed?: boolean;
  className?: string;
}) {
  return (
    <dl
      className={cn(
        "grid grid-cols-[50px_minmax(0,1fr)] gap-x-[10px] gap-y-[6px] text-[12px] leading-[18px] max-sm:text-[11px]",
        className,
      )}
    >
      <HoursRows businessHours={businessHours} />
      {scope !== undefined && (
        <>
          <dt className="text-gray-400">가능 범위</dt>
          <dd className="min-w-0">
            {concealed ? (
              <Concealed>
                <CollabScopeLines scope={CONCEALED_SCOPE} />
              </Concealed>
            ) : (
              <CollabScopeLines scope={scope} />
            )}
          </dd>
        </>
      )}
    </dl>
  );
}

/**
 * 운영 시간 · 휴무일 — 요일 구분이 여럿이면(평일 · 주말 …) 한 줄씩 3줄까지, 더 있으면 "외 n개".
 * 휴무일은 따로 한 줄(없으면 줄째 안 그린다).
 */
function HoursRows({ businessHours }: { businessHours: string | null | undefined }) {
  const { slots, closed } = businessHours
    ? splitHoursText(businessHours)
    : { slots: [], closed: null };
  const shown = slots.slice(0, HOURS_SHOWN);
  const more = slots.length - shown.length;
  return (
    <>
      <dt className="text-gray-400">운영 시간</dt>
      <dd className="min-w-0 break-keep">
        {shown.length ? (
          <ul className="flex flex-col gap-[2px]">
            {shown.map((slot, i) => (
              <li key={i} className="flex min-w-0 flex-wrap gap-x-[6px]">
                {slot.time ? (
                  <>
                    <span className="text-gray-500">{slot.label}</span>
                    <span className="font-medium whitespace-nowrap text-gray-800">{slot.time}</span>
                  </>
                ) : (
                  <span className="font-medium text-gray-800">{slot.label}</span>
                )}
              </li>
            ))}
            {more > 0 && <li className="text-gray-400">외 {more}개</li>}
          </ul>
        ) : (
          <span className="text-gray-300">-</span>
        )}
      </dd>
      {closed && (
        <>
          <dt className="text-gray-400">휴무일</dt>
          <dd className="min-w-0 font-medium break-keep text-gray-800">{closed}</dd>
        </>
      )}
    </>
  );
}

/** 좁은 카드(간략히 보기 · 지도 간단 팝업)용 — 운영 시간 한 줄만. */
export function PartnersHoursLine({
  businessHours,
  className,
}: {
  businessHours: string | null | undefined;
  className?: string;
}) {
  return (
    <p
      className={cn(
        "flex min-w-0 items-baseline gap-[6px] text-[12px] max-sm:text-[11px]",
        className,
      )}
    >
      <span className="shrink-0 text-gray-400">운영 시간</span>
      <span
        className={cn(
          "truncate",
          businessHours ? "font-medium text-gray-800" : "text-gray-300",
        )}
      >
        {businessHours || "-"}
      </span>
    </p>
  );
}
