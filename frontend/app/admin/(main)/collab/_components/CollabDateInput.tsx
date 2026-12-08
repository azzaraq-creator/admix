"use client";

import { Calendar, DateField, DatePicker, I18nProvider, TimeField } from "@heroui/react";
import { parseDate, parseTime, type CalendarDate, type Time } from "@internationalized/date";

import { cn } from "@/lib/utils";

/** 칸 생김새 — 창 안(회색 칸)은 secondary, 흰 판 위 폼은 다른 Input 과 같은 primary. */
type FieldLook = { variant?: "primary" | "secondary"; groupClassName?: string };

/** "YYYY-MM-DD" → HeroUI 날짜 값. 읽을 수 없으면 비운다. */
function parse(v: string | undefined): CalendarDate | null {
  if (!v) return null;
  try {
    return parseDate(v.slice(0, 10));
  } catch {
    return null;
  }
}

/**
 * 어드민 콜라보 날짜 칸 — HeroUI DatePicker(칸에 바로 입력 + 달력 버튼).
 * 값은 "YYYY-MM-DD" 글자로 주고받는다. 비우면 "". 시각은 CollabTimeInput 으로 따로.
 */
export function CollabDateInput({
  label,
  value,
  onChange,
  min,
  max,
  className,
  isDisabled,
  variant = "secondary",
  groupClassName,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
  className?: string;
  isDisabled?: boolean;
} & FieldLook) {
  const minValue = parse(min) ?? undefined;
  const maxValue = parse(max) ?? undefined;
  return (
    <I18nProvider locale="ko-KR">
      <DatePicker
        aria-label={label}
        value={parse(value)}
        onChange={(d) => onChange(d ? d.toString() : "")}
        minValue={minValue}
        maxValue={maxValue}
        isDisabled={isDisabled}
        className={className}
      >
        <DateField.Group fullWidth variant={variant} className={cn(groupClassName)}>
          <DateField.Input className="min-w-0 flex-1">
            {(segment) => <DateField.Segment segment={segment} />}
          </DateField.Input>
          <DateField.Suffix>
            <DatePicker.Trigger aria-label={`${label} 달력 열기`}>
              <DatePicker.TriggerIndicator />
            </DatePicker.Trigger>
          </DateField.Suffix>
        </DateField.Group>
        <DatePicker.Popover>
          {/* DatePicker 의 min · max 가 안쪽 달력까지 내려가지 않아 달력에도 넣는다(SummaryTemplate 와 같은 이유). */}
          <Calendar aria-label={label} minValue={minValue} maxValue={maxValue}>
            <Calendar.Header>
              <Calendar.Heading />
              <Calendar.NavButton slot="previous" />
              <Calendar.NavButton slot="next" />
            </Calendar.Header>
            <Calendar.Grid>
              <Calendar.GridHeader>
                {(day) => <Calendar.HeaderCell>{day}</Calendar.HeaderCell>}
              </Calendar.GridHeader>
              <Calendar.GridBody>
                {(date) => <Calendar.Cell date={date} />}
              </Calendar.GridBody>
            </Calendar.Grid>
          </Calendar>
        </DatePicker.Popover>
      </DatePicker>
    </I18nProvider>
  );
}

/** 어드민 콜라보 시각 칸 — HeroUI TimeField, 화면은 오전 · 오후(12시간), 값은 "HH:mm"(24시간)으로 주고받는다. 비우면 "". */
export function CollabTimeInput({
  label,
  value,
  onChange,
  className,
  isDisabled,
  variant = "secondary",
  groupClassName,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  className?: string;
  isDisabled?: boolean;
} & FieldLook) {
  let time: Time | null = null;
  try {
    time = value ? parseTime(value.slice(0, 5)) : null;
  } catch {
    time = null;
  }
  return (
    <I18nProvider locale="ko-KR">
      <TimeField
        aria-label={label}
        value={time}
        onChange={(t) => onChange(t ? t.toString().slice(0, 5) : "")}
        hourCycle={12}
        isDisabled={isDisabled}
        className={className}
      >
        <TimeField.Group fullWidth variant={variant} className={cn(groupClassName)}>
          <TimeField.Input className="min-w-0 flex-1">
            {(segment) => <TimeField.Segment segment={segment} />}
          </TimeField.Input>
        </TimeField.Group>
      </TimeField>
    </I18nProvider>
  );
}
