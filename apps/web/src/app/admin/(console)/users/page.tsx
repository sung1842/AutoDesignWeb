// ADM-06 사용자(00장 10.1, 06장 6.4.3): 이메일 검색, 한도 상향(일·월, 사유 필수)·정지/해제(PATCH, 감사 1행).
// 관리자 승격·강등 화면 없음(T-12, ADMIN_EMAILS만). 데이터 삭제 실행은 ASM-182.
import { ADM } from "../../../../copy/admin";
import { adminGet } from "../../../../server/admin-page";
import { AdminAction } from "../../_ui/action";
import { qs } from "../../_ui/qs";
import { AdminTable, type Row } from "../../_ui/table";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const sp = await searchParams;
  const term = (sp.q ?? "").slice(0, 200);
  const r = await adminGet<{ items: Row[] }>(`/api/admin/users${qs({ q: term })}`);
  return (
    <>
      <h1 className="svc-display">{ADM["users.title"]}</h1>
      <form className="adm-form" method="get" role="search">
        <label>
          {ADM["users.search"]}
          <input className="svc-input" type="search" name="q" defaultValue={term} />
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
            path={`/api/admin/users/${String(row.id)}`}
            fields={[
              {
                name: "quotaDayOverride",
                label: ADM["users.quotaDay"],
                kind: "number",
                value:
                  typeof row.quota_day_override === "number" ? String(row.quota_day_override) : "",
              },
              {
                name: "quotaMonthOverride",
                label: ADM["users.quotaMonth"],
                kind: "number",
                value:
                  typeof row.quota_month_override === "number"
                    ? String(row.quota_month_override)
                    : "",
              },
              {
                name: "status",
                label: ADM["users.status"],
                kind: "select",
                options: ["active", "gen_suspended", "suspended"],
                value: String(row.status ?? "active"),
              },
              { name: "reason", label: ADM["users.reason"], kind: "text", required: true },
            ]}
          />
        )}
      />
    </>
  );
}
