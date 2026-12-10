import { NextResponse, type NextRequest } from "next/server";

const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8001"
).trim();

/**
 * 메일 앱 "구독 취소"(광고 메일 머리의 List-Unsubscribe 한 번 누르기) — 메일 앱이 이 주소로 바로 POST 한다.
 * 메일에 API 서버 주소 대신 www 주소를 쓰려고 여기서 받아 API로 넘긴다.
 */
export async function POST(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("t") ?? "";
  const res = await fetch(
    `${API_BASE_URL}/marketing/unsubscribe?t=${encodeURIComponent(token)}`,
    { method: "POST", cache: "no-store" },
  );
  return new NextResponse(null, { status: res.ok ? 200 : res.status });
}
