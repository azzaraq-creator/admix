"use client";

import { Button, Link as HeroLink, Spinner } from "@heroui/react";
import { ImagePlus } from "lucide-react";
import Image from "next/image";
import { useRef, useState, type ReactNode } from "react";

import { MaskIcon } from "@/components/common/MaskIcon";
import { useAdminConfirm } from "@/hooks/useAdminConfirm";
import { useSonner } from "@/hooks/useSonner";
import { extractApiError } from "@/lib/apiError";
import { isOptimizable, mediaSrc } from "@/lib/media";
import { shrinkImage } from "@/lib/shrinkImage";
import { cn } from "@/lib/utils";

export interface GridPhoto {
  id: string;
  url: string;
  /** 사진 아래 작은 글자. */
  caption: string;
  /** 마우스를 올리면 보이는 긴 글. */
  title?: string;
  /** 사진 왼쪽 위에 얹는 표시(예: 검토 대기). */
  badge?: ReactNode;
  /** 글자 아래 작은 버튼(예: 광고주에게 올리기). */
  action?: ReactNode;
}

/**
 * 사진 칸 묶음 — 작은 정사각형 사진들, 마지막 칸이 "올리기"(여러 장을 한 번에 골라 차례로 올린다).
 * 사진을 누르면 새 탭에서 크게. 참여 매장 설치 · 점검 사진과 admix 제작 사진이 같이 쓴다.
 */
export function PhotoGrid({
  label,
  photos,
  max,
  onUpload,
  onDelete,
  deleting = false,
  readOnly = false,
  canDelete = !readOnly,
  onWhite = true,
  eager = false,
  className = "grid-cols-3 sm:grid-cols-5",
}: {
  /** 단계 이름 — 버튼 · 알림 글에 쓴다(예: 설치, 시안). */
  label: string;
  photos: GridPhoto[];
  max: number;
  onUpload: (file: File) => Promise<unknown>;
  onDelete: (id: string) => Promise<unknown>;
  deleting?: boolean;
  /** 올리기 칸을 숨긴다. */
  readOnly?: boolean;
  canDelete?: boolean;
  /** 흰 판 위면 칸 바탕이 회색, 회색 판 위면 흰색. */
  onWhite?: boolean;
  /** 첫 화면에 보이는 묶음 — 첫 줄 사진을 늦추지 않고 바로 불러온다(LCP). */
  eager?: boolean;
  /** 칸 수 — grid-cols-*. */
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { error } = useSonner();
  const { confirm, confirmDialog } = useAdminConfirm();
  const [busy, setBusy] = useState(0);
  const room = max - photos.length;
  const tile = onWhite ? "bg-gray-50" : "bg-white";

  const onFiles = async (files: File[]) => {
    if (!files.length) return;
    const picked = files.slice(0, Math.max(room, 0));
    if (picked.length < files.length)
      error(
        `한 단계에 사진 최대 ${max}장`,
        picked.length ? `앞의 ${picked.length}장만 올림` : undefined,
      );
    for (const [i, file] of picked.entries()) {
      setBusy(picked.length - i);
      try {
        await onUpload(await shrinkImage(file, { maxSide: 1600 }));
      } catch (err) {
        error("사진 올리기 실패", extractApiError(err));
        break;
      }
    }
    setBusy(0);
  };

  const remove = async (id: string) => {
    const ok = await confirm({
      title: "사진을 지우시겠습니까?",
      description: `${label} 사진 1장 — 지우면 되돌릴 수 없습니다.`,
      confirmText: "지우기",
    });
    if (!ok) return;
    await onDelete(id).catch((err) => error("삭제 실패", extractApiError(err)));
  };

  const showAdd = !readOnly && (room > 0 || busy > 0);
  if (!photos.length && !showAdd) return null;

  return (
    <>
      <ul className={cn("grid gap-[8px]", className)}>
        {photos.map((ph, i) => {
          const src = mediaSrc(ph.url);
          return (
            <li key={ph.id} className="flex min-w-0 flex-col gap-[4px]">
              <div className={cn("relative aspect-square overflow-hidden rounded-[12px]", tile)}>
                <HeroLink
                  href={src}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`${label} 사진 크게 보기`}
                  // HeroUI .link 는 w-fit · h-fit 이라 size-full 이 없으면 fill 사진이 0×0 이 된다.
                  className="absolute inset-0 block size-full"
                >
                  <Image
                    src={src}
                    alt=""
                    fill
                    sizes="120px"
                    loading={eager && i < 3 ? "eager" : undefined}
                    unoptimized={!isOptimizable(src)}
                    className="object-cover"
                  />
                </HeroLink>
                {ph.badge && (
                  <span className="pointer-events-none absolute top-[4px] left-[4px]">{ph.badge}</span>
                )}
                {canDelete && (
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    aria-label="사진 지우기"
                    isDisabled={deleting}
                    onPress={() => void remove(ph.id)}
                    // 사진 위라 반투명 흰 바탕 — 사진이 비쳐 보이게.
                    className="absolute top-[6px] right-[6px] size-[28px] min-w-0 rounded-[11px] bg-white/70 text-red-600 backdrop-blur-sm data-[hovered=true]:bg-white/90"
                  >
                    <MaskIcon src="/icons/trash.svg" className="size-[16px]" />
                  </Button>
                )}
              </div>
              <span
                className="truncate text-[11px] text-disabled"
                title={ph.title ?? ph.caption}
              >
                {ph.caption}
              </span>
              {ph.action}
            </li>
          );
        })}
        {showAdd && (
          <li className="flex min-w-0 flex-col">
            <Button
              variant="ghost"
              aria-label={`${label} 사진 올리기`}
              isDisabled={busy > 0}
              onPress={() => inputRef.current?.click()}
              className={cn(
                "aspect-square h-auto w-full flex-col gap-[4px] rounded-[12px] text-xs font-medium text-tone-4a5565 data-[hovered=true]:text-primary-800",
                tile,
              )}
            >
              {busy > 0 ? (
                <>
                  <Spinner size="sm" />
                  {busy}장 남음
                </>
              ) : (
                <>
                  <ImagePlus className="size-[20px]" />
                  올리기
                </>
              )}
            </Button>
          </li>
        )}
      </ul>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          void onFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      {confirmDialog}
    </>
  );
}
