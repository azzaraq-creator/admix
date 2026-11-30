import { AdminCard } from "@/components/admin/AdminCard";

import { CollabRequestCreateView } from "../_components/CollabRequestCreateView";

/** 의뢰서 작성(103) — admix가 광고주 대신 써서 올린다. */
export default function AdminCollabRequestNewPage() {
  return (
    <AdminCard>
      <CollabRequestCreateView />
    </AdminCard>
  );
}
