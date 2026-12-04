"use client";

import { ArrowRight } from "lucide-react";

import {
  fieldLabel,
  fieldText,
  filesOf,
  type PlanContent,
  type PlanFieldKey,
} from "@/lib/collabPlan";

/**
 * 기획안 보내기 확인 창 — 고친 항목마다 카드 하나: 위에 항목 이름, 아래에 지금 → 수정 두 칸.
 * 옅은 회색 카드 안에 흰 칸 두 개(어드민 기획안 보내기 · 광고주 고쳐 보내기 공용).
 * 긴 글은 세 줄까지, 추가 기획은 글이 바뀐 때만 글을, 첨부는 더한 · 뺀 파일 이름을 카드 아래에 따로 적는다.
 */
export function ChangeSummary({
  keys,
  before,
  after,
}: {
  keys: PlanFieldKey[];
  before: PlanContent;
  after: PlanContent;
}) {
  const partsOf = (k: PlanFieldKey) => {
    if (k !== "extraPlan")
      return { pair: { b: fieldText(before, k), a: fieldText(after, k) }, files: [] as string[] };
    const b = (before.extraPlan ?? "").trim();
    const a = (after.extraPlan ?? "").trim();
    const ids = (c: PlanContent) => new Set(filesOf(c).map((f) => f.id));
    const added = filesOf(after).filter((f) => !ids(before).has(f.id));
    const removed = filesOf(before).filter((f) => !ids(after).has(f.id));
    return {
      pair: b !== a ? { b: b || "-", a: a || "-" } : null,
      files: [
        ...(added.length ? [`${added.map((f) => f.name).join(", ")} 더함`] : []),
        ...(removed.length ? [`${removed.map((f) => f.name).join(", ")} 뺌`] : []),
      ],
    };
  };
  return (
    <ul className="-mx-[2px] flex max-h-[min(62dvh,560px)] flex-col gap-[10px] overflow-y-auto px-[2px] whitespace-normal">
      {keys.map((k) => {
        const { pair, files } = partsOf(k);
        return (
          <li key={k} className="flex shrink-0 flex-col gap-[10px] rounded-[16px] bg-gray-50 p-[14px]">
            <p className="text-sm font-bold text-gray-900">{fieldLabel(k)}</p>
            {pair && (
              <div className="grid gap-[6px] sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-stretch">
                <div className="flex flex-col gap-[2px] rounded-[12px] bg-surface px-[12px] py-[10px]">
                  <span className="text-xs text-disabled">지금</span>
                  <span className="line-clamp-3 text-sm leading-[20px] break-keep text-gray-500">{pair.b}</span>
                </div>
                <ArrowRight aria-hidden className="hidden size-[14px] self-center text-gray-400 sm:block" />
                <div className="flex flex-col gap-[2px] rounded-[12px] bg-surface px-[12px] py-[10px]">
                  <span className="text-xs font-semibold text-primary-700">수정</span>
                  <span className="line-clamp-3 text-sm leading-[20px] font-semibold break-keep text-gray-900">
                    {pair.a}
                  </span>
                </div>
              </div>
            )}
            {files.map((f) => (
              <p key={f} className="flex items-baseline gap-[6px] text-xs leading-[18px]">
                <span className="shrink-0 font-semibold text-primary-700">첨부</span>
                <span className="min-w-0 break-all text-gray-700">{f}</span>
              </p>
            ))}
          </li>
        );
      })}
    </ul>
  );
}
