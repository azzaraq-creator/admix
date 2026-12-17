import type { Metadata } from "next";
import { cookies } from "next/headers";

import { USER_TOKEN_COOKIE } from "@/lib/userToken";

import { PartnersHome } from "./_components/PartnersHome";

const PAGE_URL = "https://www.admix.co.kr/partners";
const TITLE = "애드믹스 콜라보(admix Collaboration) – 브랜드 · 매장 협업";
const DESCRIPTION = "브랜드와 매장을 잇는 애드믹스 콜라보. 매장 공간에서 브랜드를 함께 알립니다.";

// 사람들이 콜라보를 찾을 때 쓸 만한 이름들. 화면 글에 늘어놓으면 검색엔진이 키워드 남용으로 보므로
// 이런 이름을 적는 자리(keywords · 구조화 데이터 alternateName)에만 둔다.
const OTHER_NAMES = [
  "admix 콜라보",
  "admix collaboration",
  "admix collabo",
  "admix collab",
  "애드믹스 collaboration",
  "애드믹스 collabo",
  "애드믹스 collab",
];

// 소개 첫 화면만의 검색 제목 · 설명. 하위 화면은 layout 값을 그대로 쓴다.
// openGraph 는 layout 값을 통째로 덮으므로 링크 미리보기 사진도 여기서 다시 적는다.
export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: ["애드믹스 콜라보", ...OTHER_NAMES, "브랜드 콜라보", "매장 콜라보"],
  alternates: { canonical: PAGE_URL },
  openGraph: {
    type: "website",
    url: PAGE_URL,
    siteName: "애드믹스",
    locale: "ko_KR",
    title: TITLE,
    description: DESCRIPTION,
    images: [
      {
        url: "https://www.admix.co.kr/images/partners-landing/og-partners.png",
        width: 1200,
        height: 630,
        alt: "애드믹스",
      },
    ],
  },
};

const service = {
  "@context": "https://schema.org",
  "@type": "Service",
  name: "애드믹스 콜라보",
  alternateName: OTHER_NAMES,
  description: DESCRIPTION,
  url: PAGE_URL,
  provider: {
    "@type": "Organization",
    "@id": "https://www.admix.co.kr/#organization",
    name: "애드믹스",
    url: "https://www.admix.co.kr/",
  },
};

export default async function PartnersPage({
  searchParams,
}: {
  searchParams: Promise<{ intro?: string }>;
}) {
  // 로그인 쿠키가 있으면 회원 정보를 받는 동안 가입 유도 화면 대신 불러오는 중으로 둔다.
  const member = !!(await cookies()).get(USER_TOKEN_COOKIE)?.value;
  // ?intro=1 — 콜라보 안내 창의 "대시보드 보기". 회원 유형과 상관없이 소개 화면을 보여 준다.
  const intro = (await searchParams).intro === "1";
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(service).replace(/</g, "\\u003c") }}
      />
      <PartnersHome member={member} intro={intro} />
    </>
  );
}
