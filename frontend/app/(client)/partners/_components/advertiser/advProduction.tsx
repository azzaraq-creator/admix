"use client";

import { Button } from "@heroui/react";
import { useQuery } from "@tanstack/react-query";
import { Images } from "lucide-react";
import { useState } from "react";

import { ImageLightbox } from "@/components/common/ImageLightbox";
import { MediaImage } from "@/components/common/MediaImage";
import { api } from "@/lib/api";
import {
  PRODUCTION_PHOTO_STEP_LABEL,
  PRODUCTION_PHOTO_STEPS,
  type ProductionPhotoStep,
} from "@/lib/collabContract";
import { mediaSrc } from "@/lib/media";
import { kstStamp, type Tone } from "@/lib/partnersPreview";
import { cn } from "@/lib/utils";

import { StatusChip } from "../workspace/workspaceUi";

/*
 * 광고주 admix 제작 — 항목마다 시작 · 완료와 시안 · 과정 · 완료 사진.
 * 서버 GET /partners/me/collab-requests/{id}/production(routers/collab_contracts.py). admix 내부 메모 · 올린 사람은 오지 않는다.
 */

export interface AdvProductionPhoto {
  id: string;
  step: ProductionPhotoStep;
  url: string;
  at: string;
}

export interface AdvProductionItem {
  /** 조건이 있으면 조건 — 제작비 줄과 같은 이름. */
  label: string;
  /** 진행 항목 이름(예: 브랜딩 소모품). label 과 같으면 null. */
  kind: string | null;
  cost: number | null;
  startedAt: string | null;
  doneAt: string | null;
  photos: AdvProductionPhoto[];
}

export interface AdvProduction {
  collabId: string;
  needed: boolean;
  cancelled: boolean;
  paidAt: string | null;
  installDate: string;
  startedAt: string | null;
  doneAt: string | null;
  items: AdvProductionItem[];
}

export const advProductionKey = (requestId: string) => ["collab-contract", "mine-production", requestId] as const;

export function useAdvProduction(requestId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: advProductionKey(requestId ?? ""),
    queryFn: () =>
      api
        .get<AdvProduction>(`/partners/me/collab-requests/${encodeURIComponent(requestId!)}/production`)
        .then((r) => r.data),
    enabled: Boolean(requestId) && enabled,
  });
}

/** 항목 상태 — 서버 시작 · 완료 그대로(진행 확정 카드 · 단계 이름과 같은 기준). 시작 전에 올린 시안도 사진은 보인다. */
function stateOf(x: AdvProductionItem): { label: string; tone: Tone; when?: string } {
  if (x.doneAt)
    return {
      label: "완료",
      tone: "green",
      when: x.startedAt ? `${kstStamp(x.startedAt)} ~ ${kstStamp(x.doneAt)}` : `${kstStamp(x.doneAt)} 완료`,
    };
  if (x.startedAt) return { label: "제작 중", tone: "amber", when: `${kstStamp(x.startedAt)} 시작` };
  return { label: "시작 전", tone: "gray" };
}

/** 단계 사진 — 올린 순서대로. */
const shotsOf = (x: AdvProductionItem, step: ProductionPhotoStep) =>
  x.photos.filter((p) => p.step === step).sort((a, b) => a.at.localeCompare(b.at));

/** 탭 머리 설명 — 입금 전 · 진행 · 모두 끝남. 입금 뒤 아직 아무것도 시작하지 않았으면 설명 없음. */
export function productionHint(p: AdvProduction | undefined): string | undefined {
  if (!p) return undefined;
  if (!p.paidAt) return "입금 확인 후 제작 시작";
  if (p.doneAt) return `${kstStamp(p.doneAt)} 모두 완료`;
  const done = p.items.filter((x) => x.doneAt).length;
  const making = p.items.filter((x) => x.startedAt && !x.doneAt).length;
  if (done) return `${p.items.length}개 중 ${done}개 완료`;
  if (making) return `${p.items.length}개 중 ${making}개 제작 중`;
  return undefined;
}

export function ProductionItems({ items }: { items: AdvProductionItem[] }) {
  // 크게 보기 — 항목 하나의 사진을 시안 → 과정 → 완료 순서로 넘겨 본다.
  const [zoom, setZoom] = useState<{ photos: AdvProductionPhoto[]; index: number } | null>(null);
  return (
    <>
      <ul className="flex flex-col">
        {items.map((x, i) => {
          const s = stateOf(x);
          const ordered = PRODUCTION_PHOTO_STEPS.flatMap((step) => shotsOf(x, step));
          // 단계 칸 — 시작했거나 사진이 있으면 시안 · 과정 · 완료 세 칸을 늘 그려 어디까지 왔는지 보이게.
          const showSteps = !!x.startedAt || ordered.length > 0;
          return (
            <li
              key={x.label}
              className={cn(
                "flex flex-col gap-[12px] px-[4px] py-[16px] sm:flex-row sm:items-center sm:gap-[24px]",
                i > 0 && "border-t border-gray-100",
              )}
            >
              <div className="flex min-w-0 flex-1 flex-col gap-[6px]">
                <div className="flex min-w-0 items-center gap-[8px]">
                  <StatusChip tone={s.tone}>{s.label}</StatusChip>
                  {x.kind && <span className="truncate text-[13px] text-gray-500">{x.kind}</span>}
                </div>
                <b className="text-[15px] font-semibold break-keep text-gray-900">{x.label}</b>
                {s.when && <span className="text-[13px] text-gray-500">{s.when}</span>}
              </div>
              {showSteps && (
                <div className="grid grid-cols-3 gap-[8px] sm:flex sm:shrink-0">
                  {PRODUCTION_PHOTO_STEPS.map((step) => {
                    const shots = shotsOf(x, step);
                    // 대표 사진은 그 단계 첫 장 — 누르면 첫 장부터 넘겨 본다.
                    const cover = shots[0];
                    const name = PRODUCTION_PHOTO_STEP_LABEL[step];
                    return (
                      <div key={step} className="flex min-w-0 flex-col gap-[6px] sm:w-[96px]">
                        {cover ? (
                          <Button
                            variant="ghost"
                            aria-label={`${name} 사진 ${shots.length}장 크게 보기`}
                            onPress={() => setZoom({ photos: ordered, index: ordered.indexOf(cover) })}
                            className="relative aspect-square h-auto w-full transform-none overflow-hidden rounded-[12px] bg-gray-100 px-0 leading-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-primary-500 [&_svg]:m-0"
                          >
                            <MediaImage
                              src={mediaSrc(cover.url)}
                              alt={`${x.label} ${name} 사진`}
                              width={120}
                              height={120}
                              // 맨 위 항목 사진은 첫 화면 가장 큰 그림(LCP)이 되기 쉬워 바로 불러온다.
                              loading={i === 0 ? "eager" : undefined}
                              className="size-full object-cover"
                            />
                            {shots.length > 1 && (
                              <span className="absolute right-[6px] bottom-[6px] flex items-center gap-[3px] rounded-[8px] bg-[rgba(20,22,28,0.66)] px-[6px] py-[2px] text-[12px] font-semibold text-white">
                                <Images className="size-[12px]" aria-hidden />
                                {shots.length}장
                              </span>
                            )}
                          </Button>
                        ) : (
                          <span className="flex aspect-square w-full items-center justify-center rounded-[12px] border border-dashed border-gray-200 text-[12px] text-gray-400">
                            {x.doneAt ? "없음" : "아직 없음"}
                          </span>
                        )}
                        <b className={cn("px-[2px] text-[12px] font-semibold", cover ? "text-gray-700" : "text-gray-400")}>
                          {name}
                        </b>
                      </div>
                    );
                  })}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {zoom && (
        <ImageLightbox
          images={zoom.photos.map((p) => p.url)}
          initialIndex={zoom.index}
          captions={zoom.photos.map((p) => (
            <div key={p.id} className="flex items-start gap-[8px]">
              <span className="shrink-0 rounded-[7px] bg-white/15 px-[8px] text-[13px] leading-[24px] font-semibold text-white">
                {PRODUCTION_PHOTO_STEP_LABEL[p.step]}
              </span>
              <span className="text-[14px] leading-[24px] font-medium text-white/90">{kstStamp(p.at)}</span>
            </div>
          ))}
          onClose={() => setZoom(null)}
        />
      )}
    </>
  );
}
