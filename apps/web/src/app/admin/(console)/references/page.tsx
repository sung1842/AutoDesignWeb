// ADM-07 레퍼런스(00장 10.1, 05장 5.13.3): 시드 목록·상태 필터·승인/제외·opt-out(비활성 + 파생값 삭제, admin.ts runOptout).
import { ADM } from "../../../../copy/admin";
import { adminGet } from "../../../../server/admin-page";
import { AdminAction } from "../../_ui/action";
import { qs } from "../../_ui/qs";
import { AdminTable, type Row } from "../../_ui/table";

export const dynamic = "force-dynamic";

const STATUSES = [
  "",
  "candidate",
  "screened",
  "captured",
  "labeled",
  "active",
  "observation",
  "retired",
  "excluded",
];

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const sp = await searchParams;
  const status = STATUSES.includes(sp.status ?? "") ? sp.status : "";
  const r = await adminGet<{ items: Row[] }>(`/api/admin/references${qs({ status })}`);
  return (
    <>
      <h1 className="svc-display">{ADM["references.title"]}</h1>
      <p>{ADM["references.lead"]}</p>
      <form className="adm-form" method="get">
        <label>
          {ADM["jobs.status"]}
          <select className="svc-input" name="status" defaultValue={status}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s || ADM["filter.all"]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="svc-btn">
          {ADM["metrics.apply"]}
        </button>
      </form>
      <AdminTable
        rows={r.items}
        actions={(row) => (
          <AdminAction
            method="PATCH"
            path={`/api/admin/references/${String(row.id)}`}
            fields={[
              {
                name: "status",
                label: ADM["references.action"],
                kind: "select",
                options: ["approved", "rejected", "opted_out"],
              },
              { name: "rightsRequestId", label: ADM["references.rightsId"], kind: "text" },
            ]}
          />
        )}
      />
    </>
  );
}
