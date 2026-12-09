// ADM-13 감사 로그(R-18·T-14): admin_audit_logs 조회 전용(최근순).
import { ADM } from "../../../../copy/admin";
import { adminGet } from "../../../../server/admin-page";
import { AdminTable, type Row } from "../../_ui/table";

export const dynamic = "force-dynamic";

export default async function Page() {
  const r = await adminGet<{ items: Row[] }>("/api/admin/audit-logs?limit=200");
  return (
    <>
      <h1 className="svc-display">{ADM["auditLogs.title"]}</h1>
      <AdminTable rows={r.items} />
    </>
  );
}
