import { Button } from "@heroui/react";

import { ChevronDownIcon } from "@/components/icons";
import { cn } from "@/lib/utils";

const SIZE = {
  sm: {
    text: "text-sm leading-[20px]",
    gap: "gap-[2px]",
    icon: "size-[18px]",
  },
  lg: {
    text: "text-[18px] leading-[28px] tracking-[-0.04px]",
    gap: "gap-[4px]",
    icon: "size-[20px]",
  },
} as const;

export function DescriptionToggle({
  expanded,
  onToggle,
  size = "sm",
  label = "매체 설명",
}: {
  expanded: boolean;
  onToggle: () => void;
  size?: "sm" | "lg";
  label?: string;
}) {
  const s = SIZE[size];
  return (
    // 양옆 선이 남는 폭을 채우게 w-auto(HeroUI 기본 w-fit 이면 선이 사라진다).
    <Button
      variant="ghost"
      onPress={onToggle}
      className="flex h-auto w-auto items-center justify-center gap-[8px] bg-transparent px-0 [font:inherit] transform-none [&_svg]:m-0"
    >
      <span className="h-px flex-1 bg-gray-50" />
      <span
        className={cn(
          "flex shrink-0 items-center justify-center rounded-full bg-gray-50 px-[16px] py-[6px] whitespace-nowrap text-black",
          s.text,
          s.gap,
        )}
      >
        {label} {expanded ? "접기" : "더보기"}
        <ChevronDownIcon
          className={cn(
            "transition-transform",
            s.icon,
            expanded && "rotate-180",
          )}
        />
      </span>
      <span className="h-px flex-1 bg-gray-50" />
    </Button>
  );
}
