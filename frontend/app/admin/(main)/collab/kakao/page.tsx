import { redirect } from "next/navigation";

export default function AdminCollabKakaoPage() {
  redirect("/admin/collab/messages?tab=kakao");
}
