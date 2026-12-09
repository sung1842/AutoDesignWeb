// /admin/* 콘솔(00장 10.1·06장 6.5.4·6.11.2): 비관리자 404(존재 은닉), 후보의 aal1 세션은 /admin/mfa로.
// 이 레이아웃이 판정을 먼저 하므로 404 본문에는 콘솔 문구가 섞이지 않는다(notFound는 상위 경계에서 그려진다).
import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { ADM } from "../../../copy/admin";
import { adminSession } from "../../../server/admin-page";
import { ADMIN_NAV } from "../_ui/nav";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default async function ConsoleLayout({ children }: { children: ReactNode }) {
  const u = await adminSession();
  if (!u) notFound();
  if (u.aal !== "aal2") redirect("/admin/mfa");
  return (
    <div className="adm-wrap">
      <nav className="adm-nav" aria-label={ADM["home.title"]}>
        <ul>
          {ADMIN_NAV.map((n) => (
            <li key={n.href}>
              <a href={n.href}>{ADM[n.key]}</a>
            </li>
          ))}
        </ul>
      </nav>
      <main className="adm-main">{children}</main>
    </div>
  );
}
