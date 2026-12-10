import type { Metadata } from "next";
import { Suspense } from "react";

import { UnsubscribeView } from "./_components/UnsubscribeView";

export const metadata: Metadata = {
  title: "광고 메일 수신거부 | admix",
  robots: { index: false },
};

export default function UnsubscribePage() {
  return (
    <Suspense fallback={null}>
      <UnsubscribeView />
    </Suspense>
  );
}
