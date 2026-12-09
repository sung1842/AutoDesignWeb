// S12 내 기록(01장 1.11): 진행 중 작업·프로젝트(시안 → /edit)·재검사 배너·한도·계정 + 채택 후속 시트.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { KO, t } from "../../copy/ko";
import { ApiError, makeCtx } from "../../server/http";
import { mePage } from "../../server/me-page";
import { appDeps } from "../../server/next";
import { FollowupSheet } from "../_components/followup-sheet";
import { AccountActions, ProjectMenu } from "./me-actions";
import { RetestBanner } from "./retest-banner";
import { forcedState } from "../../lib/dev-state";

export const dynamic = "force-dynamic";

type MeView = Awaited<ReturnType<typeof mePage>>;
const S12_STATES = [
  "loading",
  "empty_projects",
  "empty_results",
  "load_failed",
  "project_limit",
  "retest_banner",
  "adoption_sheet",
  "share_under_review",
] as const;
type S12State = (typeof S12_STATES)[number];

/** 01장 1.12.1 S12 상태 트리거 화면의 고정 픽스처(ASM-208). */
function fixtureView(state: S12State): MeView {
  const project = {
    projectId: "00000000-0000-4000-8000-000000000001",
    title: "한결 베이커리",
    purpose: "local_business",
    updatedAt: "2026-12-01T09:00:00.000Z",
    activeJobId: null,
    mockups: [
      {
        mockupId: "00000000-0000-4000-8000-000000000011",
        jobId: "00000000-0000-4000-8000-000000000021",
        variant: "v_true",
        selected: true,
        adopted: false,
      },
    ],
  };
  const result = {
    resultId: "00000000-0000-4000-8000-000000000031",
    completedAt: "2026-11-30T09:00:00.000Z",
    shareId: "AAAAAAAAAAAAAAAAAAAAAA",
    typeName: "한결",
    taxonomyVersion: "2026-S0",
    shareStatus: state === "share_under_review" ? "under_review" : "public",
  };
  return {
    me: {
      email: "owner@example.com",
      quota: { dayLimit: 3, dayUsed: 1, monthLimit: 20, monthUsed: 4 },
      retest: state === "retest_banner" ? { resultId: result.resultId, eligible: true } : null,
    },
    projects: state === "empty_projects" ? [] : [project],
    results: state === "empty_results" ? [] : [result],
  } as unknown as MeView;
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const state = forcedState(await searchParams, S12_STATES);
  if (state === "loading" || state === "load_failed")
    return (
      <main className="svc-wrap" data-screen="S12" data-state={state}>
        <h1 className="svc-display">{KO["me.title"]}</h1>
        {state === "loading" ? (
          <div
            role="status"
            aria-label={KO["me.loading"]}
            className="svc-skeleton"
            style={{ height: 240 }}
          />
        ) : (
          <p role="alert">
            {KO["me.loadFailed"]} <a href="/me">{KO["s15.retry"]}</a>
          </p>
        )}
      </main>
    );
  let v: MeView;
  if (state) v = fixtureView(state);
  else {
    const jar = await cookies();
    const c = makeCtx(new Request("http://local/me", { headers: { cookie: jar.toString() } }));
    try {
      v = await mePage(c, appDeps());
    } catch (e) {
      if (e instanceof ApiError && e.code === "UNAUTHORIZED") redirect("/login?next=%2Fme");
      throw e;
    }
  }
  const me = v.me as {
    email: string;
    quota: { dayLimit: number; dayUsed: number; monthLimit: number; monthUsed: number };
    retest: { resultId: string; eligible: boolean } | null;
  };
  const active = v.projects.filter((p) => p.activeJobId);
  return (
    <main className="svc-wrap" data-screen="S12" data-state={state ?? "default"}>
      <h1 className="svc-display">{KO["me.title"]}</h1>
      {state === "project_limit" ? (
        <p role="status" className="svc-banner">
          {KO["error.PROJECT_LIMIT"]}
        </p>
      ) : null}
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
                <ProjectMenu projectId={p.projectId} title={p.title} />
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
      <section aria-labelledby="me-results">
        <h2 id="me-results">{KO["me.results"]}</h2>
        {v.results.length === 0 ? (
          <p>
            {KO["me.results.empty"]} <a href="/">{KO["me.results.start"]}</a>
          </p>
        ) : (
          <ul data-testid="me-results">
            {v.results.map((r) => (
              <li key={r.resultId}>
                {r.completedAt ? `${r.completedAt.slice(0, 10)} · ` : ""}
                {r.shareId ? <a href={`/r/${r.shareId}`}>{r.typeName}</a> : r.typeName}
                <span className="svc-muted"> · {r.taxonomyVersion}</span>
                {r.shareStatus === "under_review" ? (
                  <span className="svc-badge" data-testid="share-under-review">
                    {KO["me.share.underReview"]}
                  </span>
                ) : r.shareStatus ? (
                  <span className="svc-badge">{KO[`me.share.${r.shareStatus}`]}</span>
                ) : null}{" "}
                <a href={`/brief?result=${encodeURIComponent(r.resultId)}`}>
                  {KO["me.results.toBrief"]}
                </a>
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
      <section aria-labelledby="me-account">
        <h2 id="me-account">{KO["me.account"]}</h2>
        <p className="svc-muted">{me.email}</p>
        <AccountActions />
      </section>
      <FollowupSheet
        {...(state === "adoption_sheet"
          ? {
              fixture: { mockupId: "00000000-0000-4000-8000-000000000011", brand: "한결 베이커리" },
            }
          : {})}
      />
    </main>
  );
}
