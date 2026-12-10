import type { Metadata } from "next";

import { ProfileView } from "@/app/(client)/(mypage)/profile/_components/ProfileView";
import { SignedInOnly } from "@/app/(client)/partners/_components/workspace/workspaceUi";

export const metadata: Metadata = {
  title: "내 정보 | admix 콜라보",
};

/**
 * 콜라보 화면의 내 정보 — admix 내 정보(/profile)와 같은 화면(ProfileView)을 콜라보 사이드바 안에서 보여 준다.
 * 콜라보 사이드바 프로필 메뉴의 "내 정보"가 여기로 온다(admix 화면으로 넘어가지 않게).
 * 로그아웃 상태로 오면(카카오톡 · 메일 바로가기) 로그인 창을 띄우고, 로그인하면 같은 주소(#biz-license 등)로 돌아온다.
 */
export default function PartnersProfilePage() {
  return (
    <SignedInOnly>
      <ProfileView />
    </SignedInOnly>
  );
}
