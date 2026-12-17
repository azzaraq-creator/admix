import type { Metadata } from "next";
import { cookies } from "next/headers";

import { USER_TOKEN_COOKIE } from "@/lib/userToken";

import { ContactView } from "./_components/ContactView";

// 검색 결과에 보이는 제목 · 설명 — 페이지마다 달라야 검색에서 구분된다.
export const metadata: Metadata = {
  title: "문의하기 – 애드믹스(ADMIX)",
  description: "옥외광고가 궁금하다면 애드믹스에 편하게 문의하세요.",
  alternates: { canonical: "https://www.admix.co.kr/contact" },
};

export default async function ContactPage() {
  const token = (await cookies()).get(USER_TOKEN_COOKIE)?.value;
  return (
    <main className="flex-1 overflow-y-auto [scrollbar-gutter:stable]">
      <ContactView member={!!token} />
    </main>
  );
}
