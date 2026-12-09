// /admin/mfa(06장 6.11.2): 관리자 후보만(아니면 404), 이미 aal2면 /admin으로.
import { notFound, redirect } from "next/navigation";
import { ADM } from "../../../copy/admin";
import { adminSession } from "../../../server/admin-page";
import { MfaForm } from "./mfa-form";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default async function Page() {
  const u = await adminSession();
  if (!u) notFound();
  if (u.aal === "aal2") redirect("/admin");
  return (
    <main className="svc-wrap adm-mfa">
      <h1 className="svc-display">{ADM["mfa.title"]}</h1>
      <p>{ADM["mfa.lead"]}</p>
      <MfaForm />
    </main>
  );
}
