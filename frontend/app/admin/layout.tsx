import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "admix 어드민",
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  // data-admin-root — 사용자 화면 입력칸 모양(globals.css)이 어드민엔 걸리지 않게 하는 표시. 상자는 만들지 않는다(contents).
  return (
    <div data-admin-root className="contents">
      {children}
    </div>
  );
}
