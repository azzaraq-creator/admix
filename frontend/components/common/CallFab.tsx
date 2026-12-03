"use client";

import { AlertDialog, Button } from "@heroui/react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

import { HoursChip, PHONE } from "@/app/(client)/(main)/contact/_components/ContactChannels";
import { MaskIcon } from "@/components/common/MaskIcon";
import { cn } from "@/lib/utils";

/** 아래 고정 줄에 붙이는 표시 — 전화 문의 버튼이 그 줄 위로 비켜 선다. */
export const CALL_FAB_AVOID = { "data-call-fab-avoid": "" } as const;

/** 화면 아래쪽에 붙은 고정 줄(CALL_FAB_AVOID) 중 버튼과 가로로 겹치는 줄의 윗변에서 화면 바닥까지 높이 — 없으면 0. */
function useAvoidHeight(fabRef: RefObject<HTMLElement | null>) {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const vh = window.innerHeight;
      const fab = fabRef.current?.getBoundingClientRect();
      let top = vh;
      document.querySelectorAll<HTMLElement>("[data-call-fab-avoid]").forEach((el) => {
        const r = el.getBoundingClientRect();
        // 바닥 근처에 있는 줄만 — 스크롤해서 위로 올라간 줄은 버튼과 겹치지 않는다.
        // 넓은 화면에서 줄이 버튼 옆에서 끝나면(가로로 안 겹침) 비키지 않고 제자리에 둔다.
        const beside = fab && (r.right <= fab.left || r.left >= fab.right);
        if (r.height > 0 && r.bottom > vh - 160 && r.top < vh && !beside) top = Math.min(top, r.top);
      });
      setHeight(Math.max(0, Math.round(vh - top)));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    schedule();
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    return () => {
      mo.disconnect();
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [fabRef]);
  return height;
}

/**
 * 오른쪽 아래 전화 문의 버튼(흰 반투명 유리 · 보라 아이콘) — 누르면 "전화를 걸까요?" 확인 창, "전화 걸기"로 바로 건다.
 * 번호 · 운영시간은 문의 페이지와 같은 값.
 * className 은 자리(right · bottom) — bottom 은 max(기본 자리, calc(var(--call-fab-above) + 12px)) 로 써서
 * 아래 고정 줄이 있으면 그 위로 올라간다.
 */
export function CallFab({ className, hideOn = [] }: { className: string; hideOn?: string[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const fabRef = useRef<HTMLDivElement>(null);
  const above = useAvoidHeight(fabRef);
  if (hideOn.some((p) => pathname.startsWith(p))) return null;

  const call = () => {
    setOpen(false);
    window.location.href = `tel:${PHONE}`;
  };

  return (
    <div
      ref={fabRef}
      style={{ "--call-fab-above": `${above}px` } as CSSProperties}
      className={cn("z-30 transition-[bottom] duration-200 motion-reduce:transition-none", className)}
    >
      <Button
        isIconOnly
        aria-label="전화 문의"
        onPress={() => setOpen(true)}
        // 유리 — 뒤 화면이 비치는 흰 바탕(65%) + 흐림 · 채도, 옅은 테두리 · 윗변 빛, 아이콘만 보라. 다크 모드는 surface 가 뒤집힌다.
        className="size-[48px] min-w-0 rounded-full bg-surface/65 text-primary-500 shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_8px_24px_-8px_rgba(22,19,31,0.28)] ring-1 ring-gray-900/10 backdrop-blur-[12px] backdrop-saturate-[1.6] ring-inset data-[hovered=true]:bg-surface/85 data-[pressed=true]:bg-surface/95 sm:size-[52px]"
      >
        <MaskIcon src="/icons/call.svg" className="size-[20px] sm:size-[22px]" />
      </Button>

      <AlertDialog.Backdrop isOpen={open} onOpenChange={setOpen} isDismissable isKeyboardDismissDisabled={false}>
        <AlertDialog.Container placement="center" size="sm">
          <AlertDialog.Dialog className="rounded-[24px]">
            <AlertDialog.Header>
              <AlertDialog.Icon status="accent">
                <MaskIcon src="/icons/call.svg" className="size-[18px]" />
              </AlertDialog.Icon>
              <AlertDialog.Heading>전화를 걸까요?</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <HoursChip />
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button slot="close" variant="tertiary" className="rounded-[15px] font-semibold">
                취소
              </Button>
              <Button onPress={call} className="rounded-[15px] font-semibold">
                <MaskIcon src="/icons/call.svg" className="size-[15px]" />
                전화 걸기
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </div>
  );
}
