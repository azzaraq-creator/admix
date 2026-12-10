import { NextResponse, type NextRequest } from "next/server";

import { ADMIN_TOKEN_COOKIE } from "@/lib/adminToken";
import { USER_TOKEN_COOKIE } from "@/lib/userToken";

const AUTH_ROUTES = ["/login", "/signup", "/find-account"];
// 콜라보 내 정보(/partners/profile)는 화면 가드(SignedInOnly)가 맡는다 — 로그인 창을 띄우고 로그인하면 그 주소(#칸)로 돌아오게.
const PROTECTED_ROUTES = ["/profile"];
// SNS 로그인 직후 거치는 이메일 인증/가입 완료 단계 — 이미 토큰이 발급된
// 상태로 진입하므로 AUTH_ROUTES 리다이렉트에서 제외한다.
const AUTH_ROUTE_EXCEPTIONS = ["/signup/sns", "/signup/complete"];

export default function proxy(request: NextRequest) {
  const token = request.cookies.get(USER_TOKEN_COOKIE)?.value;
  const { pathname } = request.nextUrl;

  // 로그인 안 한 채 연 어드민 화면 — 로그인 뒤 그 화면으로 돌아오게 주소(?next=)를 붙여 보낸다(슬랙 알림 바로가기 등).
  // 로그인 화면과 public/admin 파일(확장자 있는 주소)은 그대로.
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    const open =
      pathname.startsWith("/admin/login") ||
      /\.[^/]+$/.test(pathname) ||
      !!request.cookies.get(ADMIN_TOKEN_COOKIE)?.value;
    if (open) return NextResponse.next();
    const login = new URL("/admin/login", request.url);
    login.searchParams.set("next", pathname + request.nextUrl.search);
    return NextResponse.redirect(login);
  }

  const matches = (routes: string[]) =>
    routes.some(
      (route) => pathname === route || pathname.startsWith(`${route}/`),
    );

  if (
    token &&
    matches(AUTH_ROUTES) &&
    !AUTH_ROUTE_EXCEPTIONS.includes(pathname)
  ) {
    return NextResponse.redirect(new URL("/", request.url));
  }
  if (!token && matches(PROTECTED_ROUTES)) {
    return NextResponse.redirect(new URL("/", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/login",
    "/signup",
    "/signup/:path*",
    "/find-account",
    "/profile",
    "/profile/:path*",
    "/admin",
    "/admin/:path*",
  ],
};
