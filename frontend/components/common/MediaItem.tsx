import { Button } from "@heroui/react";

import { MediaThumbnail } from "@/components/common/MediaThumbnail";
import { FolderPlusIcon, Logo } from "@/components/icons";
import { cn } from "@/lib/utils";
import { MediaBadgeChip } from "@/components/common/MediaBadgeChip";

/** 매체 카드에 노출하는 썸네일 슬롯 수(이미지 없으면 로고 플레이스홀더). */
const THUMBNAIL_COUNT = 3;

export type MediaItemData = {
  id: string;
  name: string;
  price: string;
  images?: string[];
  popular?: boolean;
};

type MediaItemProps = MediaItemData & {
  rank?: number;
  simple?: boolean;
  selected?: boolean;
  onClick?: () => void;
  onAddProposal?: () => void;
  className?: string;
};

export function MediaItem({
  name,
  price,
  images = [],
  popular = false,
  rank,
  simple = false,
  selected = false,
  onClick,
  onAddProposal,
  className,
}: MediaItemProps) {
  return (
    <div
      onClick={onClick}
      className={cn(
        "flex w-full items-start gap-[12px] rounded-[8px] border border-stroke px-[16px] py-[24px]",
        selected ? "bg-gray-50" : "bg-surface",
        onClick && "cursor-pointer",
        className,
      )}
    >
      {rank !== undefined && (
        <span className="inline-flex h-[24px] min-w-[24px] shrink-0 items-center justify-center rounded-full bg-primary px-[4px] text-xs font-bold leading-none text-white">
          {rank}
        </span>
      )}

      <div className="flex min-w-0 flex-1 flex-col gap-[12px]">
        {!simple && (
          <div className="relative flex w-full items-start gap-[8px]">
            {Array.from({ length: THUMBNAIL_COUNT }, (_, index) => (
              <MediaThumbnail
                key={index}
                src={images[index]}
                className="aspect-square min-w-0 flex-1 rounded-[4px]"
                fallback={
                  <Logo
                    className="size-[24px] grayscale opacity-50"
                    aria-hidden
                  />
                }
              />
            ))}
            {popular && (
              <MediaBadgeChip
                badge="popular"
                size="md"
                className="absolute left-[8px] top-[8px]"
              />
            )}
          </div>
        )}

        <div className="flex items-start justify-between gap-[24px]">
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-[4px]">
            {simple && popular && (
              <MediaBadgeChip
                badge="popular"
                size="md"
                className="self-start"
              />
            )}
            <div className="flex flex-col">
              <p className="truncate text-[20px] font-bold leading-[28px] tracking-[-0.08px] text-black">
                {name}
              </p>
              <p className="truncate text-sm font-medium leading-[20px] text-gray-500">
                {price}
              </p>
            </div>
          </div>
          {/* HeroUI 버튼은 누름을 카드(onClick)로 올리지 않아 카드 선택이 같이 돌지 않는다. */}
          <Button
            isIconOnly
            variant="ghost"
            onPress={() => onAddProposal?.()}
            aria-label="기획안 담기"
            className="flex size-auto shrink-0 items-center justify-center rounded-[15px] border border-tone-d3d4d6 bg-transparent p-[8px] text-black transition-colors transform-none hover:bg-gray-100 [&_svg]:m-0"
          >
            <FolderPlusIcon className="size-[20px]" />
          </Button>
        </div>
      </div>
    </div>
  );
}
