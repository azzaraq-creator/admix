import type { Metadata } from "next";

import { FixedMediaView } from "./_components/FixedMediaView";

// 검색 결과에 보이는 제목 · 설명 — 페이지마다 달라야 검색에서 구분된다.
export const metadata: Metadata = {
  title: "옥외광고 매체 찾기 – 애드믹스(ADMIX)",
  description: "지도에서 옥외광고 매체를 찾고, 유동인구와 교통 데이터로 비교해 보세요.",
  // 지도 위치 · 매체 같은 주소 뒤 조건이 붙어도 검색엔진엔 한 페이지로 알린다.
  alternates: { canonical: "https://www.admix.co.kr/fixed" },
};

export default function FixedMediaPage() {
  return <FixedMediaView />;
}
