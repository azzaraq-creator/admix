import type { Metadata } from "next";

import { FixedMediaView } from "./_components/FixedMediaView";

// 검색 결과에 보이는 제목 · 설명 — 페이지마다 달라야 검색에서 구분된다.
export const metadata: Metadata = {
  title: "매체 찾기 | admix",
  description:
    "지도에서 옥외광고 매체를 찾고, 주변 인구와 교통 정보를 함께 볼 수 있어요.",
};

export default function FixedMediaPage() {
  return <FixedMediaView />;
}
