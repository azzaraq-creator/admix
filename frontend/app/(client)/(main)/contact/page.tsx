import type { Metadata } from "next";
import { cookies } from "next/headers";

import { USER_TOKEN_COOKIE } from "@/lib/userToken";

import { ContactView } from "./_components/ContactView";

// 검색 결과에 보이는 제목 · 설명 — 페이지마다 달라야 검색에서 구분된다.
export const metadata: Metadata = {
  title: "문의하기 | admix",
  description: "admix에 궁금한 점을 가장 편한 방법으로 문의해 주세요.",
};

export default async function ContactPage() {
  const token = (await cookies()).get(USER_TOKEN_COOKIE)?.value;
  return (
    <main className="flex-1 overflow-y-auto [scrollbar-gutter:stable]">
      <ContactView member={!!token} />
    </main>
  );
}
