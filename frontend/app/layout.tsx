import type { Metadata, Viewport } from "next";

import { UI_MODE_BOOT_SCRIPT } from "@/lib/uiMode";

import { Providers } from "./providers";
import "react-day-picker/style.css";
import "./globals.css";
// 새 UI(<html data-ui="next">)의 공통 모양 — globals.css 뒤에 와야 같은 우선순위에서 이긴다.
import "./ui-next.css";

// 로컬 개발 서버(next dev)는 빨간 점이 붙은 파비콘을 써서 운영 탭과 구분한다.
const isDev = process.env.NODE_ENV === "development";

export const metadata: Metadata = {
  title: "admix",
  description: "옥외광고 추천서비스",
  verification: {
    other: {
      "naver-site-verification": "70ac631fc82e065a55c81abe823902b5d1ccf6d6",
    },
  },
  icons: {
    icon: isDev
      ? [{ url: "/favicon/icon-dev.svg", type: "image/svg+xml" }]
      : [
          { url: "/favicon/icon.png", sizes: "48x48", type: "image/png" },
          { url: "/favicon/icon.svg", type: "image/svg+xml" },
        ],
  },
};

// 아이폰 Safari는 글씨가 16px보다 작은 입력칸(매체 찾기 검색창 13px·로그인 14px 등)을 누르면 화면을 저절로
// 확대한다. 최대 배율을 1로 두어 막는다 — 아이폰은 이 값과 상관없이 두 손가락 확대가 그대로 된다.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // next-themes가 첫 그림 전에 <html>에 테마 클래스를 붙이므로 서버 HTML과 달라지는 경고를 끈다.
    <html lang="ko" className="h-full antialiased" suppressHydrationWarning>
      <head>
        {/* 새 UI를 골랐으면 첫 그림 전에 <html data-ui="next">를 건다 — 지금 UI 모양이 잠깐 보였다 바뀌지 않게. */}
        <script dangerouslySetInnerHTML={{ __html: UI_MODE_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
