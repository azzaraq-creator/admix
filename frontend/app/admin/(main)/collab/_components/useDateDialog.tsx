"use client";

import { AlertDialog, Button } from "@heroui/react";
import { Pencil } from "lucide-react";
import { useCallback, useRef, useState, type ReactNode } from "react";

import { todayKst } from "@/lib/partnersPreview";
import { cn } from "@/lib/utils";

import { CollabDateInput, CollabTimeInput } from "./CollabDateInput";

/*
 * 날짜 고르는 창 — 콜라보 일정(모집 기간 · 설치일 등) 고치기와, 실제로 한 때(입금 확인 · 계약서 확인 · 제작 · 철수) 고르기에 같이 쓴다.
 * `const v = await ask({...})` 처럼 쓰고 돌려받은 `dateDialog` 를 화면에 그려 둔다. 닫으면 null.
 */

export type DateDialogField = {
  key: string;
  label: string;
  /** 처음 값 — 날짜만이면 "YYYY-MM-DD", withTime 이면 ISO 시각(비면 지금). */
  value?: string | null;
  /** 시각까지 고른다 — 돌려줄 땐 한국 시각 ISO("YYYY-MM-DDTHH:mm:00+09:00"). */
  withTime?: boolean;
  /** 앞으로의 날짜 · 시각은 고를 수 없다(실제로 한 때). */
  noFuture?: boolean;
  /** 고를 수 있는 날짜 범위 "YYYY-MM-DD". */
  min?: string;
  max?: string;
};

export type DateDialogOptions = {
  title: string;
  description?: ReactNode;
  fields: DateDialogField[];
  confirmText?: string;
  /** 칸끼리 맞는지(시작 ≤ 끝 등) — 틀리면 안내 글, 맞으면 null. */
  validate?: (v: Record<string, string>) => string | null;
};

type Draft = Record<string, { date: string; time: string }>;

/** ISO 시각(비면 지금) → 한국 시각 날짜 · 시각. */
export function kstParts(iso?: string | null) {
  const d = iso ? new Date(iso) : new Date();
  const s = new Date(d.getTime() + 9 * 3_600_000).toISOString();
  return { date: s.slice(0, 10), time: s.slice(11, 16) };
}

const toIso = (date: string, time: string) => `${date}T${time}:00+09:00`;

export function useDateDialog() {
  const [open, setOpen] = useState(false);
  const [opts, setOpts] = useState<DateDialogOptions | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  // 창을 연 때(한국 시각 "YYYY-MM-DDTHH:mm") — 앞으로의 때를 막는 기준.
  const [openedAt, setOpenedAt] = useState("");
  const resolver = useRef<((v: Record<string, string> | null) => void) | null>(null);

  const ask = useCallback(
    (o: DateDialogOptions) =>
      new Promise<Record<string, string> | null>((resolve) => {
        resolver.current = resolve;
        const now = kstParts();
        setOpenedAt(`${now.date}T${now.time}`);
        setOpts(o);
        setDraft(
          Object.fromEntries(
            o.fields.map((f) => [
              f.key,
              f.withTime ? kstParts(f.value) : { date: (f.value ?? "").slice(0, 10), time: "" },
            ]),
          ),
        );
        setOpen(true);
      }),
    [],
  );

  const settle = useCallback((v: Record<string, string> | null) => {
    resolver.current?.(v);
    resolver.current = null;
    setOpen(false);
  }, []);

  const fields = opts?.fields ?? [];
  const values = Object.fromEntries(
    fields.map((f) => {
      const d = draft[f.key] ?? { date: "", time: "" };
      return [f.key, f.withTime ? (d.date && d.time ? toIso(d.date, d.time) : "") : d.date];
    }),
  );
  const today = todayKst();
  const problem = (() => {
    for (const f of fields) {
      const v = values[f.key];
      if (!v) return `${f.label}을(를) 골라 주시기 바랍니다.`;
      const day = v.slice(0, 10);
      if (f.min && day < f.min) return `${f.label}이(가) 너무 이릅니다.`;
      if (f.max && day > f.max) return `${f.label}이(가) 너무 늦습니다.`;
      if (f.noFuture && (f.withTime ? v.slice(0, 16) > openedAt : day > today))
        return `${f.label}은(는) 지금보다 뒤일 수 없습니다.`;
    }
    return opts?.validate?.(values) ?? null;
  })();

  const dateDialog = (
    <AlertDialog.Backdrop
      isOpen={open}
      onOpenChange={(v) => {
        if (!v) settle(null);
      }}
      isDismissable
      isKeyboardDismissDisabled={false}
    >
      <AlertDialog.Container placement="center" size="sm">
        <AlertDialog.Dialog className="rounded-[20px]">
          <AlertDialog.Header>
            <AlertDialog.Heading className="text-lg leading-[28px] font-bold tracking-[-0.04px] text-black">
              {opts?.title}
            </AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body>
            <div className="flex flex-col gap-[14px]">
              {opts?.description && (
                <div className="text-sm leading-[20px] font-medium whitespace-pre-line text-disabled">
                  {opts.description}
                </div>
              )}
              {fields.map((f) => {
                const d = draft[f.key] ?? { date: "", time: "" };
                const set = (patch: Partial<{ date: string; time: string }>) =>
                  setDraft((cur) => ({ ...cur, [f.key]: { ...d, ...patch } }));
                return (
                  <div key={f.key} className="flex flex-col gap-[6px]">
                    <span className="text-[13px] font-semibold text-black">{f.label}</span>
                    <div className="flex gap-[8px]">
                      <CollabDateInput
                        label={f.label}
                        value={d.date}
                        onChange={(date) => set({ date })}
                        min={f.min}
                        max={f.max ?? (f.noFuture ? today : undefined)}
                        className="min-w-0 flex-1"
                      />
                      {f.withTime && (
                        <CollabTimeInput
                          label={`${f.label} 시각`}
                          value={d.time}
                          onChange={(time) => set({ time })}
                          className="w-[132px] shrink-0"
                        />
                      )}
                    </div>
                  </div>
                );
              })}
              {problem && <p className="text-[13px] text-error">{problem}</p>}
            </div>
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button variant="tertiary" onPress={() => settle(null)}>
              닫기
            </Button>
            <Button onPress={() => settle(values)} isDisabled={Boolean(problem)}>
              {opts?.confirmText ?? "저장"}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );

  return { ask, dateDialog };
}

/** 값 옆 작은 연필 — 누르면 날짜 고르는 창. */
export function DateEditButton({
  label,
  onPress,
  isDisabled,
  className,
}: {
  label: string;
  onPress: () => void;
  isDisabled?: boolean;
  className?: string;
}) {
  return (
    <Button
      isIconOnly
      size="sm"
      variant="ghost"
      aria-label={`${label} 고치기`}
      onPress={onPress}
      isDisabled={isDisabled}
      className={cn(
        "ml-[4px] size-[24px] min-w-0 shrink-0 rounded-[8px] align-middle text-gray-400 data-[hovered=true]:text-black print:hidden",
        className,
      )}
    >
      <Pencil className="size-[13px]" />
    </Button>
  );
}
