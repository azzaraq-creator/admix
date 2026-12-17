"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

// 1920px 기준으로 디자인된 고정 크기 슬라이드를 컨테이너 너비에 맞춰 transform scale 한다.
export function SlideScaler({
  baseWidth = 1920,
  className,
  contentClassName,
  style,
  children,
}: {
  baseWidth?: number;
  className?: string;
  contentClassName?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setWidth(element.getBoundingClientRect().width);
    measure(); // 마운트 직후 동기 측정 — ResizeObserver 콜백 지연/누락 시 빈 슬라이드 방지
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const scale = width / baseWidth;

  return (
    // 슬라이드는 인쇄물이라 다크 모드에서도 라이트 색으로 그린다(.light).
    // 새 UI의 공통 모양도 안쪽엔 걸지 않는다(data-ui-ignore, app/ui-next.css).
    <div
      ref={ref}
      data-ui-ignore
      style={style}
      className={cn("light overflow-hidden", className)}
    >
      <div
        style={{ transform: `scale(${scale})`, transformOrigin: "top left" }}
        className={cn("absolute left-0 top-0", contentClassName)}
      >
        {children}
      </div>
    </div>
  );
}
