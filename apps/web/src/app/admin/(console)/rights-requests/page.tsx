// ADM-11 권리자·삭제 요청(00장 §10.4, 06장 6.4.3 U-07·T-16): 목록(기본은 본인 확인 대기 숨김)·due_at·기한 초과·상태 처리.
import { ADM } from "../../../../copy/admin";
import { adminGet } from "../../../../server/admin-page";
import { AdminAction } from "../../_ui/action";
import { AdminTable, type Row } from "../../_ui/table";

export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ includeUnverified?: string }>;
}) {
  const sp = await searchParams;
  const all = sp.includeUnverified === "1";
  const r = await adminGet<{ items: Row[] }>(
    `/api/admin/rights-requests${all ? "?includeUnverified=1" : ""}`,
  );
  return (
    <>
      <h1 className="svc-display">{ADM["rights.title"]}</h1>
      <p>
        <a href={all ? "/admin/rights-requests" : "/admin/rights-requests?includeUnverified=1"}>
          {all ? ADM["rights.hideUnverified"] : ADM["rights.showUnverified"]}
        </a>
      </p>
      <AdminTable
        rows={r.items}
        actions={(row) => (
          <AdminAction
            method="PATCH"
            path={`/api/admin/rights-requests/${String(row.id)}`}
            fields={[
              {
                name: "status",
                label: ADM["support.status"],
                kind: "select",
                options: ["received", "in_progress", "done", "rejected"],
                value: String(row.status ?? "received"),
              },
            ]}
          />
        )}
      />
    </>
  );
}
