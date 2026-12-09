// ADM-02 비용·킬 스위치(6.10.4·6.12.3 v_spend): 오늘/이번 달 원가·상한 대비 %·계정별 상위 20, feature_flags 편집(PATCH, 감사 1행).
import { ADM } from "../../../../copy/admin";
import { adminGet } from "../../../../server/admin-page";
import { AdminAction } from "../../_ui/action";
import { AdminTable, type Row } from "../../_ui/table";

export const dynamic = "force-dynamic";

interface Flags {
  items: { key: string; value: unknown; updated_at: string }[];
  known: string[];
}
interface Spend {
  todayUsd: number;
  monthUsd: number;
  topAccounts: Row[];
}

const BOOL_FLAGS = new Set(["GEN_ENABLED", "SHARE_ENABLED", "SIGNUP_ENABLED", "BETA_INVITE_ONLY"]);

const pct = (v: number, cap: unknown): string | null =>
  typeof cap === "number" && cap > 0 ? `${Math.round((v / cap) * 1000) / 10}%` : null;

export default async function Page() {
  const f = await adminGet<Flags>("/api/admin/flags");
  const now = new Date();
  const m = await adminGet<{ spend: Spend }>(
    `/api/admin/metrics?from=${new Date(now.getTime() - 86_400_000).toISOString()}&to=${now.toISOString()}`,
  );
  const val = (k: string): unknown => f.items.find((i) => i.key === k)?.value;
  const s = m.spend;
  return (
    <>
      <h1 className="svc-display">{ADM["flags.title"]}</h1>
      <p>{ADM["flags.lead"]}</p>
      <h2>{ADM["flags.spend"]}</h2>
      <AdminTable
        rows={[
          {
            [ADM["home.today"]]: s.todayUsd,
            GEN_DAILY_BUDGET_USD: val("GEN_DAILY_BUDGET_USD") ?? null,
            "%(day)": pct(s.todayUsd, val("GEN_DAILY_BUDGET_USD")),
            [ADM["home.month"]]: s.monthUsd,
            GEN_MONTHLY_BUDGET_USD: val("GEN_MONTHLY_BUDGET_USD") ?? null,
            "%(month)": pct(s.monthUsd, val("GEN_MONTHLY_BUDGET_USD")),
          },
        ]}
      />
      <AdminTable rows={s.topAccounts} caption="top 20" />
      <h2>feature_flags</h2>
      <AdminTable
        rows={f.known.map((k) => ({ key: k, value: val(k) ?? null }))}
        actions={(r) => {
          const k = String(r.key);
          const cur = val(k);
          return (
            <AdminAction
              method="PATCH"
              path="/api/admin/flags"
              fields={[
                { name: "key", kind: "const", value: k },
                BOOL_FLAGS.has(k)
                  ? { name: "value", label: k, kind: "bool", value: cur === true }
                  : {
                      name: "value",
                      label: k,
                      kind: "number",
                      required: true,
                      value: typeof cur === "number" ? String(cur) : "",
                    },
              ]}
            />
          );
        }}
      />
    </>
  );
}
