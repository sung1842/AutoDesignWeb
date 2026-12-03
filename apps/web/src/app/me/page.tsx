// S12 내 기록(01장 1.11): 진행 중 작업·프로젝트(시안 → /edit)·재검사 배너·한도·계정 + 채택 후속 시트.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { KO, t } from "../../copy/ko";
import { ApiError, makeCtx } from "../../server/http";
import { mePage } from "../../server/me-page";
import { appDeps } from "../../server/next";
import { FollowupSheet } from "../_components/followup-sheet";
import { RetestBanner } from "./retest-banner";

export const dynamic = "force-dynamic";

export default async function Page() {
  const jar = await cookies();
  const c = makeCtx(new Request("http://local/me", { headers: { cookie: jar.toString() } }));
  let v: Awaited<ReturnType<typeof mePage>>;
  try {
    v = await mePage(c, appDeps());
  } catch (e) {
    if (e instanceof ApiError && e.code === "UNAUTHORIZED") redirect("/login?next=%2Fme");
    throw e;
  }
  const me = v.me as {
    email: string;
    quota: { dayLimit: number; dayUsed: number; monthLimit: number; monthUsed: number };
    retest: { resultId: string; eligible: boolean } | null;
  };
  const active = v.projects.filter((p) => p.activeJobId);
  return (
    <main className="svc-wrap">
      <h1 className="svc-display">{KO["me.title"]}</h1>
      {me.retest?.eligible ? <RetestBanner resultId={me.retest.resultId} /> : null}
      {active.length ? (
        <section aria-labelledby="me-active">
          <h2 id="me-active">{KO["me.active"]}</h2>
          <ul>
            {active.map((p) => (
              <li key={p.projectId}>
                <a href={`/g/${p.activeJobId}`}>{p.title}</a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section aria-labelledby="me-projects">
        <h2 id="me-projects">{KO["me.projects"]}</h2>
        {v.projects.length === 0 ? (
          <p>
            {KO["me.empty"]} <a href="/">{KO["me.newSurvey"]}</a>
          </p>
        ) : (
          <ul className="svc-grid" data-testid="me-projects">
            {v.projects.map((p) => (
              <li key={p.projectId} className="svc-card">
                <h3>{p.title}</h3>
                <p className="svc-muted">
                  {
                    KO[
                      `landing.purpose.${p.purpose === "local_business" ? "local" : p.purpose}` as "landing.purpose.saas"
                    ]
                  }{" "}
                  · {p.updatedAt.slice(0, 10)}
                </p>
                <ul>
                  {p.mockups.map((m) => (
                    <li key={m.mockupId}>
                      <a href={m.selected ? `/edit/${m.mockupId}` : `/g/${m.jobId}`}>
                        {KO[`variant.${m.variant}.label` as "variant.v_true.label"]}
                      </a>{" "}
                      {m.selected ? (
                        <span className="svc-badge">
                          {m.adopted ? KO["me.adopted"] : KO["me.editing"]}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p data-testid="me-quota">
        {t("me.quota", {
          d: me.quota.dayLimit - me.quota.dayUsed,
          dl: me.quota.dayLimit,
          m: me.quota.monthLimit - me.quota.monthUsed,
          ml: me.quota.monthLimit,
        })}
      </p>
      <p className="svc-muted">{me.email}</p>
      <FollowupSheet />
    </main>
  );
}
