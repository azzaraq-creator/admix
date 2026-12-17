import type { Metadata } from "next";
import { cookies } from "next/headers";
import type { ReactNode } from "react";

import { parseUiMode, UI_MODE_COOKIE } from "@/lib/uiMode";
import { USER_TOKEN_COOKIE } from "@/lib/userToken";

import { LoginModal } from "@/app/(client)/(main)/_components/LoginModal";
import { LNB_COLLAPSED_COOKIE } from "@/app/(client)/(main)/_components/lnbCookie";
import { LnbProvider } from "@/app/(client)/(main)/_components/useLnb";

import { AdvertiserOnlyNotice } from "./_components/AdvertiserOnlyNotice";
import { PartnerResumeModal } from "./_components/PartnerResumeModal";
import { PartnersSessionWatch } from "./_components/PartnersSessionWatch";
import { PartnersShell } from "./_components/PartnersShell";
import { ProvisionalGate } from "./_components/workspace/ProvisionalGate";

const PARTNERS_TITLE = "콜라보 | admix";
const PARTNERS_DESCRIPTION = "매장과 광고주를 잇는 admix 콜라보";

/**
 * 링크 미리보기(카카오톡 등 오픈그래프) — 11-24 사용자: 지정하지 않으면 페이지 첫 사진(소개 세 칸 첫 칸)이 떠서 지정.
 * 사진은 처음엔 첫 화면 영상 첫 장면(poster) → 같은 날 "흰 배경에 admix-logo.svg를 중앙에"로 바꿈.
 *   og-partners.png 1200×630 — public/service/admix-logo.svg 를 폭 480px로 가운데(가운데 정사각형으로 잘려도 로고가 남게).
 * 설명은 페이지 설명 그대로("여기를 눌러 링크를 확인하세요." 기본 문구 대신).
 * 사진 주소는 절대 주소여야 해서 운영 주소를 기준으로 둔다. 하위 페이지도 따로 정하지 않으면 이 값을 물려받는다.
 * 카카오톡은 미리보기를 한동안 기억한다 — 바꾼 뒤엔 카카오 개발자 "공유 디버거"에서 주소 캐시를 지운다.
 */
export const metadata: Metadata = {
  metadataBase: new URL("https://www.admix.co.kr"),
  title: PARTNERS_TITLE,
  description: PARTNERS_DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: "admix",
    locale: "ko_KR",
    title: PARTNERS_TITLE,
    description: PARTNERS_DESCRIPTION,
    images: [
      {
        url: "/images/partners-landing/og-partners.png",
        width: 1200,
        height: 630,
        alt: "admix",
      },
    ],
  },
};

/**
 * 콜라보 — /admin 처럼 주소로 바로 들어오는 별도 화면(새 탭으로 열리고, admix와 같은 모양의 콜라보 전용 사이드바를 쓴다).
 * 매장에 가입을 권할 때 이 주소(/partners)를 그대로 보내므로 비회원도 들어와 예시 화면을 본다.
 */
export default async function PartnersLayout({
  children,
}: {
  children: ReactNode;
}) {
  // 로그인 쿠키가 있는지 — 있으면 회원 정보를 받는 동안 "로그인/회원가입" 대신 빈칸으로 둔다(ClientShell과 같다).
  const cookieStore = await cookies();
  const member = !!cookieStore.get(USER_TOKEN_COOKIE)?.value;
  // 사이드바 접힘 — admix와 같은 쿠키를 읽어 첫 화면부터 접힌 모양으로 그린다(ClientShell과 같다).
  const lnbCollapsed = cookieStore.get(LNB_COLLAPSED_COOKIE)?.value === "true";
  // 지금 UI · 새 UI — admix와 같은 쿠키. 소개 페이지는 새 UI여도 본문만 지금 모양(PartnersShell).
  const ui = parseUiMode(cookieStore.get(UI_MODE_COOKIE)?.value);
  return (
    <LnbProvider initialCollapsed={lnbCollapsed}>
      <PartnersShell
        ui={ui}
        member={member}
        overlays={
          <>
            {/* 로그인 · 회원가입 창 — admix와 같은 창의 콜라보 모양(Collaboration 로고 · 간편 로그인 · 가입은 콜라보 회원가입 1단계 — 광고주 · 제휴사(콜라보)만).
                콜라보 가입 화면의 "로그인"은 /partners?login=1 로 이 창을 연다. */}
            <LoginModal variant="partners" />
            <PartnerResumeModal />
            {/* 임시 승인 제휴사 — 콜라보 상세 링크를 막고 "사업자등록증을 올려 주세요" 창. */}
            <ProvisionalGate />
            {/* 광고주 회원만 의뢰서 — 소개 "의뢰서 작성하기"를 다른 유형 회원이 누르거나 그 버튼으로 로그인했을 때. */}
            <AdvertiserOnlyNotice />
            {/* 다른 탭에서 로그아웃하면(로그인 쿠키가 사라지면) 비회원용 콜라보 소개로. */}
            <PartnersSessionWatch />
          </>
        }
      >
        {children}
      </PartnersShell>
    </LnbProvider>
  );
}
