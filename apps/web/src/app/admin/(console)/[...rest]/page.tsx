// /admin 아래 없는 경로: 레이아웃이 권한(404·/admin/mfa)을 먼저 판정하고, 관리자에게도 없는 화면은 404.
import { notFound } from "next/navigation";

export default function Page(): never {
  notFound();
}
