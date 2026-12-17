"use client";

import { Button, Input } from "@heroui/react";

import { SearchIcon } from "@/components/icons";
import { cn } from "@/lib/utils";

type LocationSearchInputProps = {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
};

export function LocationSearchInput({
  value,
  onChange,
  onSubmit,
  placeholder = "“강남역” 검색",
  className,
  autoFocus = false,
}: LocationSearchInputProps) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit?.();
      }}
      className={cn(
        "flex items-center justify-between gap-[12px] rounded-full border border-primary bg-surface px-[24px] py-[10px]",
        className,
      )}
    >
      {/* 테두리 · 여백 · 바탕 · 포커스 테두리는 바깥 알약(form)이 맡아, HeroUI 입력칸 기본 모양은 끈다. */}
      <Input
        type="text"
        autoFocus={autoFocus}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className=" min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 text-base font-medium text-black shadow-none ring-0 outline-none placeholder:text-gray-500"
      />
      {/* 곡률 ! — 새 UI의 .button 곡률(12px)에 덮이지 않게. */}
      <Button
        type="submit"
        isIconOnly
        aria-label="검색"
        className="flex h-auto w-auto shrink-0 transform-none items-center justify-center rounded-[14px] bg-primary p-[8px] text-white [&_svg]:m-0"
      >
        <SearchIcon className="size-[18px]" />
      </Button>
    </form>
  );
}
