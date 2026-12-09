// ADM-04 신고 큐(00장 §10.3, 06장 6.4.3 U-06): 목록·대상 링크·조치(유지=dismissed·비공개=hidden·조치=actioned → sanctions).
import { ADM } from "../../../../copy/admin";
import { adminGet } from "../../../../server/admin-page";
import { AdminAction } from "../../_ui/action";
import { AdminTable, type Row } from "../../_ui/table";

export const dynamic = "force-dynamic";

export default async function Page() {
  const r = await adminGet<{ items: Row[] }>("/api/admin/reports");
  return (
    <>
      <h1 className="svc-display">{ADM["reports.title"]}</h1>
      <p>{ADM["reports.lead"]}</p>
      <AdminTable
        rows={r.items}
        actions={(row) => (
          <>
            {row.share_id ? (
              <a href={`/p/${String(row.share_id)}`} target="_blank" rel="noreferrer">
                {ADM["reports.target"]}
              </a>
            ) : null}
            <AdminAction
              method="PATCH"
              path={`/api/admin/reports/${String(row.id)}`}
              fields={[
                {
                  name: "status",
                  label: ADM["reports.action"],
                  kind: "select",
                  options: ["dismissed", "hidden", "actioned", "open"],
                  value: String(row.status ?? "open"),
                },
              ]}
            />
          </>
        )}
      />
    </>
  );
}
