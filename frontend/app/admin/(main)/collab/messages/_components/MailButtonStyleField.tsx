"use client";

import {
  Button,
  ColorArea,
  ColorField,
  ColorPicker,
  ColorSlider,
  ColorSwatch,
  ColorSwatchPicker,
  Input,
  ToggleButton,
  ToggleButtonGroup,
} from "@heroui/react";

import type { MailButtonStyle } from "@/hooks/adminMail";

/** 자주 쓰는 색 — admix 로고 색(파랑 · 보라 · 분홍) · 메일 보라 · 검정 등. */
const PRESETS = [
  "#6D8BFF",
  "#B95BEC",
  "#FF5FA2",
  "#7A3FE0",
  "#111111",
  "#2563EB",
  "#16A34A",
  "#F97316",
];

/** 한 번에 바꾸는 묶음 — 고른 뒤 색 칸에서 하나씩 더 고칠 수 있다. */
const LOOKS: { id: string; label: string; style: Partial<MailButtonStyle> }[] = [
  { id: "logo", label: "로고 색", style: { style: "gradient", from: "#6D8BFF", via: "#B95BEC", to: "#FF5FA2" } },
  { id: "purple", label: "보라", style: { style: "solid", color: "#7A3FE0" } },
  { id: "black", label: "검정", style: { style: "solid", color: "#111111" } },
];

function ColorPick({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}) {
  return (
    <ColorPicker
      value={value}
      onChange={(c) => onChange(c.toString("hex").toUpperCase())}
    >
      <ColorPicker.Trigger
        aria-label={`${label} 색 고르기`}
        className="flex items-center gap-[8px] rounded-[14px] bg-gray-50 py-[6px] pl-[6px] pr-[12px] outline-none data-[hovered=true]:bg-gray-100"
      >
        <ColorSwatch size="md" shape="circle" />
        <span className="flex flex-col items-start leading-[16px]">
          <span className="text-[11px] text-disabled">{label}</span>
          <span className="text-[13px] font-medium text-gray-900">{value}</span>
        </span>
      </ColorPicker.Trigger>
      <ColorPicker.Popover className="flex w-[248px] flex-col gap-[12px] p-[12px]">
        <ColorSwatchPicker size="xs" className="justify-between">
          {PRESETS.map((c) => (
            <ColorSwatchPicker.Item key={c} color={c}>
              <ColorSwatchPicker.Swatch />
            </ColorSwatchPicker.Item>
          ))}
        </ColorSwatchPicker>
        <ColorArea
          aria-label={`${label} 색`}
          colorSpace="hsb"
          xChannel="saturation"
          yChannel="brightness"
          className="max-w-full"
        >
          <ColorArea.Thumb />
        </ColorArea>
        <ColorSlider aria-label={`${label} 색상`} channel="hue" colorSpace="hsb">
          <ColorSlider.Track>
            <ColorSlider.Thumb />
          </ColorSlider.Track>
        </ColorSlider>
        <ColorField aria-label={`${label} 색 코드`} fullWidth>
          <ColorField.Group>
            <ColorField.Prefix>
              <ColorSwatch size="xs" />
            </ColorField.Prefix>
            <ColorField.Input />
          </ColorField.Group>
        </ColorField>
      </ColorPicker.Popover>
    </ColorPicker>
  );
}

/** 버튼 칸 — 이름 · 바탕(그라데이션 | 단색) · 색 · 모서리. */
export function MailButtonStyleField({
  label,
  style,
  maxLength,
  onLabel,
  onLabelFocus,
  labelRef,
  onStyle,
}: {
  label: string;
  style: MailButtonStyle;
  maxLength: number;
  onLabel: (value: string) => void;
  onLabelFocus: () => void;
  labelRef: React.Ref<HTMLInputElement>;
  onStyle: (patch: Partial<MailButtonStyle>) => void;
}) {
  return (
    <div className="flex flex-col gap-[14px]">
      <Input
        variant="secondary"
        aria-label="버튼 이름"
        placeholder="버튼 이름"
        className="w-full max-w-[320px]"
        maxLength={maxLength}
        ref={labelRef}
        value={label}
        onFocus={onLabelFocus}
        onChange={(e) => onLabel(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-[8px]">
        <ToggleButtonGroup
          aria-label="버튼 바탕"
          selectionMode="single"
          disallowEmptySelection
          size="sm"
          selectedKeys={[style.style]}
          onSelectionChange={(keys) => {
            const [v] = [...keys];
            if (v) onStyle({ style: v as MailButtonStyle["style"] });
          }}
        >
          <ToggleButton id="gradient">그라데이션</ToggleButton>
          <ToggleButton id="solid">단색</ToggleButton>
        </ToggleButtonGroup>
        <ToggleButtonGroup
          aria-label="버튼 모서리"
          selectionMode="single"
          disallowEmptySelection
          size="sm"
          selectedKeys={[style.shape]}
          onSelectionChange={(keys) => {
            const [v] = [...keys];
            if (v) onStyle({ shape: v as MailButtonStyle["shape"] });
          }}
        >
          <ToggleButton id="pill">알약</ToggleButton>
          <ToggleButton id="rounded">둥근 네모</ToggleButton>
        </ToggleButtonGroup>
      </div>
      <div className="flex flex-wrap items-center gap-[8px]">
        {style.style === "gradient" ? (
          <>
            <ColorPick label="왼쪽" value={style.from} onChange={(from) => onStyle({ from })} />
            <ColorPick label="가운데" value={style.via} onChange={(via) => onStyle({ via })} />
            <ColorPick label="오른쪽" value={style.to} onChange={(to) => onStyle({ to })} />
          </>
        ) : (
          <ColorPick label="바탕" value={style.color} onChange={(color) => onStyle({ color })} />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-[6px]">
        {LOOKS.map((l) => (
          <Button
            key={l.id}
            size="sm"
            variant="tertiary"
            onPress={() => onStyle(l.style)}
            className="gap-[6px] text-[13px]"
          >
            <span
              aria-hidden
              className="size-[12px] rounded-full"
              style={{
                background:
                  l.style.style === "gradient"
                    ? `linear-gradient(90deg, ${l.style.from}, ${l.style.via}, ${l.style.to})`
                    : l.style.color,
              }}
            />
            {l.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
