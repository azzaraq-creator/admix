import { Suspense } from "react";

import { AdminCard } from "@/components/admin/AdminCard";

import { MessagesView } from "./_components/MessagesView";

export default function AdminCollabMessagesPage() {
  return (
    <AdminCard>
      <Suspense>
        <MessagesView />
      </Suspense>
    </AdminCard>
  );
}
