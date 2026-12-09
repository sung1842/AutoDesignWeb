// ADM-01 KPI 대시보드(00장 §6·8.5, 6.12.3): 기간 선택 → 일/주 표·합계, CSV 내려받기(브라우저에서 생성).
import { ADM } from "../../../../copy/admin";
import { adminGet } from "../../../../server/admin-page";
import { AdminTable, type Row } from "../../_ui/table";
import { CsvButton } from "./csv-button";

export const dynamic = "force-dynamic";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = (d: Date): string => d.toISOString().slice(0, 10);

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const sp = await searchParams;
  const to = sp.to && DAY.test(sp.to) ? sp.to : day(new Date(Date.now() + 86_400_000));
  const from =
    sp.from && DAY.test(sp.from) && sp.from < to
      ? sp.from
      : day(new Date(Date.parse(to) - 14 * 86_400_000));
  const m = await adminGet<{ daily: Row[]; weekly: Row[]; totals: Row }>(
    `/api/admin/metrics?from=${from}T00:00:00Z&to=${to}T00:00:00Z`,
  );
  return (
    <>
      <h1 className="svc-display">{ADM["metrics.title"]}</h1>
      <form className="adm-form" method="get">
        <label>
          {ADM["metrics.from"]}
          <input className="svc-input" type="date" name="from" defaultValue={from} />
        </label>
        <label>
          {ADM["metrics.to"]}
          <input className="svc-input" type="date" name="to" defaultValue={to} />
        </label>
        <button type="submit" className="svc-btn">
          {ADM["metrics.apply"]}
        </button>
        <CsvButton rows={m.daily} name={`kpi-daily-${from}-${to}.csv`} />
      </form>
      <h2>{ADM["metrics.totals"]}</h2>
      <AdminTable rows={[m.totals]} />
      <h2>{ADM["metrics.weekly"]}</h2>
      <AdminTable rows={m.weekly} />
      <h2>{ADM["metrics.daily"]}</h2>
      <AdminTable rows={m.daily} />
    </>
  );
}
