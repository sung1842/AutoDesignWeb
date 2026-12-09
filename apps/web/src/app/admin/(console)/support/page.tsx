// ADM-05 문의 큐(00장 §10.2): 목록·상태 변경(답장은 외부 메일, answered 전환 시 첫 응답 시각 기록)·첫 응답 경과 시간.
import { ADM } from "../../../../copy/admin";
import { adminGet } from "../../../../server/admin-page";
import { AdminAction } from "../../_ui/action";
import { AdminTable, type Row } from "../../_ui/table";

export const dynamic = "force-dynamic";

/** 첫 응답 경과 시간(시간). 아직 응답 전이면 지금까지. */
function elapsedH(row: Row, now: number): number | null {
  const a = Date.parse(String(row.created_at ?? ""));
  if (Number.isNaN(a)) return null;
  const b = row.first_response_at ? Date.parse(String(row.first_response_at)) : now;
  return Math.round(((b - a) / 3_600_000) * 10) / 10;
}

export default async function Page() {
  const r = await adminGet<{ items: Row[] }>("/api/admin/support");
  const now = Date.now();
  return (
    <>
      <h1 className="svc-display">{ADM["support.title"]}</h1>
      <p>{ADM["support.lead"]}</p>
      <AdminTable
        rows={r.items.map((x) => ({ ...x, [ADM["support.elapsedH"]]: elapsedH(x, now) }))}
        actions={(row) => (
          <AdminAction
            method="PATCH"
            path={`/api/admin/support/${String(row.id)}`}
            fields={[
              {
                name: "status",
                label: ADM["support.status"],
                kind: "select",
                options: ["open", "answered", "closed"],
                value: String(row.status ?? "open"),
              },
            ]}
          />
        )}
      />
    </>
  );
}
