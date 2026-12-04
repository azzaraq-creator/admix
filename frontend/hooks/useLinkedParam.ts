"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";

/**
 * 링크로 받은 주소 값(?name=) — 처음 그릴 때 한 번 읽는다(슬랙 알림 바로가기가 창을 연 채로 들어오게).
 * clear() 는 주소에서 그 값만 뺀다 — 닫은 창이 새로고침에 다시 열리지 않게.
 */
export function useLinkedParam(name: string) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [value] = useState(() => searchParams.get(name));
  const clear = useCallback(() => {
    const sp = new URLSearchParams(window.location.search);
    if (!sp.has(name)) return;
    sp.delete(name);
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [name, pathname, router]);
  return [value, clear] as const;
}
