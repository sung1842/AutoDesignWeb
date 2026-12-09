// ADM-03 생성 모니터(00장 10.1, 06장 6.4.3): 최근 잡 목록, 필터 = 상태(R-15)·오류 코드. 행 → 잡 상세.
import { ADM } from "../../../../copy/admin";
import { adminGet } from "../../../../server/admin-page";
import { qs } from "../../_ui/qs";
import { AdminTable, type Row } from "../../_ui/table";

export const dynamic = "force-dynamic";

const STATUSES = [
  "",
  "queued",
  "running",
  "succeeded",
  "partial",
  "fallback",
  "failed",
  "canceled",
];

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; errorCode?: string }>;
}) {
  const sp = await searchParams;
  const status = STATUSES.includes(sp.status ?? "") ? sp.status : "";
  const errorCode = /^[A-Z_]{0,40}$/.test(sp.errorCode ?? "") ? sp.errorCode : "";
  const r = await adminGet<{ items: Row[] }>(`/api/admin/jobs${qs({ status, errorCode })}`);
  return (
    <>
      <h1 className="svc-display">{ADM["jobs.title"]}</h1>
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
        <label>
          {ADM["jobs.errorCode"]}
          <input className="svc-input" name="errorCode" defaultValue={errorCode} />
        </label>
        <button type="submit" className="svc-btn">
          {ADM["metrics.apply"]}
        </button>
      </form>
      <AdminTable
        rows={r.items}
        actions={(row) => <a href={`/admin/jobs/${String(row.id)}`}>{ADM["jobs.detail"]}</a>}
      />
    </>
  );
}
