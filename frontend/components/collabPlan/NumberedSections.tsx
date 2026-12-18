import { Chip } from "@heroui/react";
import { Fragment, type ReactNode } from "react";

/** 칸 · 단계 번호 네모 — 의뢰서 단계 · 콜라보 상세 의뢰 내용 · 기획안(새 UI)이 같이 쓴다. */
export function StepNum({ n }: { n: number }) {
  return (
    <span className="flex size-[24px] shrink-0 items-center justify-center rounded-[8px] bg-gray-900 text-[12px] font-bold text-gray-50">
      {n}
    </span>
  );
}

export interface SectionRow {
  key: string;
  label: string;
  value: ReactNode;
  /** 앞 차수에서 바뀐 줄 — 이름표를 진하게 + "수정". */
  changed?: boolean;
}

export interface NumberedSection {
  name: string;
  rows: SectionRow[];
  /** 줄 아래 덧붙임(작은 안내 글). */
  foot?: ReactNode;
}

/**
 * 의뢰서 단계 번호 · 이름 순서의 한 줄기 목록 — 넓으면 왼쪽 단계 이름 | 오른쪽 이름표 · 값, 위 굵은 선 · 단계마다 가는 선.
 * 값 글자색은 쓰는 쪽이 정한다(기본 진한 글자).
 */
export function NumberedSections({ sections }: { sections: NumberedSection[] }) {
  return (
    <ol className="flex flex-col border-t-2 border-gray-900">
      {sections.map(({ name, rows, foot }, i) => (
        <li key={name} className="grid gap-x-[24px] gap-y-[12px] border-b border-gray-200 py-[18px] lg:grid-cols-[190px_minmax(0,1fr)]">
          <h3 className="flex items-center gap-[8px] self-start text-[15px] font-bold text-gray-900">
            <StepNum n={i + 1} />
            {name}
          </h3>
          <div className="flex min-w-0 flex-col gap-[10px]">
            <dl className="grid grid-cols-[104px_minmax(0,1fr)] gap-x-[16px] gap-y-[14px] text-[15px] leading-[1.55] sm:grid-cols-[120px_minmax(0,1fr)]">
              {rows.map((r) => (
                <Fragment key={r.key}>
                  <dt
                    className={
                      r.changed
                        ? "flex flex-col items-start gap-[4px] pt-[1px] text-[14px] font-bold break-keep text-gray-900"
                        : "pt-[1px] text-[14px] font-medium break-keep text-gray-500"
                    }
                  >
                    {r.label}
                    {r.changed && (
                      <Chip size="sm" variant="soft" color="accent">
                        수정
                      </Chip>
                    )}
                  </dt>
                  <dd className="min-w-0 break-keep text-gray-900">{r.value}</dd>
                </Fragment>
              ))}
            </dl>
            {foot}
          </div>
        </li>
      ))}
    </ol>
  );
}
