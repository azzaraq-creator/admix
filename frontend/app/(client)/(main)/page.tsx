import type { Metadata } from "next";
import { cookies } from "next/headers";

import { CHAT_ACTIVE_COOKIE } from "@/lib/session";

import { HomeContent } from "./_components/HomeContent";

const HOME_URL = "https://www.admix.co.kr/";
const SITE_NAME = "애드믹스";
const TITLE = "애드믹스(ADMIX) – AI OOH 플랫폼";
const DESCRIPTION =
  "데이터를 통해 도시를 읽고, AI로 옥외광고를 설계합니다. 브랜드에 적합한 광고 매체를 찾고 나만의 미디어 플랜을 완성하세요.";

// 콜라보에서도 쓰는 1200×630 애드믹스 로고 이미지.
const SHARE_IMAGE = new URL("/images/partners-landing/og-partners.png", HOME_URL);

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: HOME_URL },
  openGraph: {
    type: "website",
    url: HOME_URL,
    siteName: SITE_NAME,
    locale: "ko_KR",
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: SHARE_IMAGE, width: 1200, height: 630, alt: SITE_NAME }],
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: SHARE_IMAGE, alt: SITE_NAME }],
  },
};

const ORGANIZATION_ID = `${HOME_URL}#organization`;

// 검색엔진에 "이 사이트 = 주식회사 애드믹스 공식 사이트"를 알린다.
// 블로그 · 인스타그램 같은 공식 채널이 생기면 sameAs 에 주소를 더한다(네이버 서치어드바이저 "연관 채널"이 읽는다).
const organization = {
  "@type": "Organization",
  "@id": ORGANIZATION_ID,
  name: SITE_NAME,
  legalName: "주식회사 애드믹스",
  alternateName: ["ADMIX", "admix"],
  url: HOME_URL,
  logo: new URL("/favicon/icon.svg", HOME_URL).href,
};

const website = {
  "@type": "WebSite",
  name: SITE_NAME,
  alternateName: "ADMIX",
  url: HOME_URL,
  inLanguage: "ko-KR",
  publisher: { "@id": ORGANIZATION_ID },
};

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [organization, website],
};

export default async function HomePage() {
  // 믹시와 나눈 대화가 있으면 첫 화면부터 "대화를 불러오는 중"으로 그린다(검색 화면이 잠깐 보이지 않게).
  const chatActive = (await cookies()).get(CHAT_ACTIVE_COOKIE)?.value === "1";
  return (
    <main className="relative flex min-h-0 flex-1 flex-col overflow-y-auto bg-gray-50">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }}
      />
      <HomeContent chatActive={chatActive} />
    </main>
  );
}
