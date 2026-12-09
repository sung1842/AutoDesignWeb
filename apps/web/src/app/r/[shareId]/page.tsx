// S03 결과 공유 보기 /r/[shareId](01장 1.5.2 보기 모드, ASM-165): 소유자면 전체 구성(소유자 보기 컴포넌트 재사용),
// 아니면 공개 보기 = ShareView.result(유형·축·가이드·닮은 사이트)만. 공감 평가·지난 결과·삭제·시안 만들기·재검사 안내 숨김.
// noindex(08장 8.9.4): metadata robots + next.config x-robots-tag.
import { ReportDialog } from "../../_components/report-dialog";
import { SiteFooter } from "../../_components/site-footer";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { AXIS_POLES, KO } from "../../../copy/ko";
import { ApiError, makeCtx } from "../../../server/http";
import { appDeps } from "../../../server/next";
import { getShare, shareOgType } from "../../../server/share";
import type { PublicResultView } from "../../../server/survey";
import { Result, type ResultView } from "../../d/[id]/result/result";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findRepoRoot } from "@tastefit/config";
import { forcedState } from "../../../lib/dev-state";

export const dynamic = "force-dynamic";
/** noindex + 01장 1.5.2.3 OG(유형별 사전 생성 이미지, 개인 축 값 없음, ASM-188). */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ shareId: string }>;
}): Promise<Metadata> {
  const { shareId } = await params;
  const t = await shareOgType(appDeps(), shareId).catch(() => null);
  return {
    robots: { index: false, follow: false },
    ...(t
      ? {
          openGraph: {
            title: KO["result.label"],
            images: [{ url: `/og/${t}.png`, width: 1200, height: 630 }],
          },
        }
      : {}),
  };
}

const pct = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 100);

const S03_STATES = [
  "loading",
  "no_similar_sites",
  "not_found",
  "share_hidden",
  "share_disabled",
  "owner",
  "public",
  "notice_low_signal",
  "notice_conflict",
  "notice_low_consistency",
  "notice_boundary",
  "confidence_low",
  "override",
  "compare_prev",
  "season_adjusted",
  "retest_hint",
] as const;
type S03State = (typeof S03_STATES)[number];

/** 01장 1.12.1 S03 상태 화면 고정 결과(02장 유형 텍스트 원천 data/taxonomy/types.json, ASM-208). */
function fixtureResult(state: S03State): ResultView {
  const types = (
    JSON.parse(readFileSync(join(findRepoRoot(), "data/taxonomy/types.json"), "utf8")) as {
      items: { id: string; nameKo: string; descriptionKo: string; keywordsKo: string[] }[];
    }
  ).items;
  const [a, b, c] = [types[0], types[1], types[2]].map((x) => ({
    id: x?.id ?? "T1",
    nameKo: x?.nameKo ?? "",
    descriptionKo: x?.descriptionKo ?? "",
    keywordsKo: x?.keywordsKo ?? [],
  })) as [ResultView["type"], ResultView["type"], ResultView["type"]];
  const notice = state.startsWith("notice_")
    ? (state.slice(7) as NonNullable<ResultView["notice"]>)
    : null;
  return {
    resultId: "00000000-0000-4000-8000-000000000031",
    type: a,
    typeSecond: { id: b.id, nameKo: b.nameKo },
    adjacentTypes: [b, c],
    confidence: state === "confidence_low" ? "low" : "high",
    axes: [
      { key: "expression", mu: 0.32, sigmaDisplay: 0.06, state: "confirmed" },
      { key: "temperature", mu: 0.64, sigmaDisplay: 0.08, state: "confirmed" },
      { key: "shape", mu: 0.48, sigmaDisplay: 0.15, state: "open" },
      { key: "density", mu: 0.28, sigmaDisplay: 0.05, state: "confirmed" },
      { key: "depth", mu: 0.5, sigmaDisplay: 0.2, state: "insensitive" },
    ],
    notice,
    anchorOverrideTypeId: state === "override" ? b.id : null,
    rating: null,
    guide: {
      pairingName: "Pretendard · Hahmlet",
      paletteHex: ["#F7F6F3", "#1A1A18", "#B83A16", "#5E5C57"],
      radiusFamily: "soft",
    },
    similarSites:
      state === "no_similar_sites"
        ? []
        : [1, 2, 3].map((n) => ({
            title: `예시 사이트 ${n}`,
            blurb: "",
            url: `https://example.com/${n}`,
            domain: `example${n}.com`,
            matchAxes: ["density"],
          })),
  };
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ shareId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { shareId } = await params;
  const state = forcedState(await searchParams, S03_STATES);
  if (state === "loading")
    return (
      <main className="svc-wrap" data-screen="S03" data-state={state} aria-busy="true">
        <p role="status">{KO["result.loading"]}</p>
        <div className="svc-skeleton" style={{ height: 56, maxWidth: 360 }} />
        <div className="svc-skeleton" style={{ height: 200, marginTop: 24 }} />
      </main>
    );
  if (state === "not_found" || state === "share_hidden" || state === "share_disabled")
    return (
      <main className="svc-wrap" data-screen="S03" data-state={state}>
        <h1>
          {state === "share_hidden"
            ? KO["error.SHARE_HIDDEN"]
            : state === "share_disabled"
              ? KO["error.SHARE_DISABLED"]
              : KO["error.NOT_FOUND"]}
        </h1>
        <p>
          <a className="svc-btn svc-btn--primary" href="/">
            {KO["s15.home"]}
          </a>
        </p>
      </main>
    );
  if (state && state !== "public") {
    const prev =
      state === "compare_prev"
        ? {
            typeNameKo: fixtureResult("owner").adjacentTypes[0].nameKo,
            axes: [
              { key: "expression", mu: 0.4 },
              { key: "temperature", mu: 0.6 },
              { key: "shape", mu: 0.5 },
              { key: "density", mu: 0.35 },
              { key: "depth", mu: 0.5 },
            ],
          }
        : undefined;
    return (
      <Result
        id="00000000-0000-4000-8000-000000000031"
        fixture={{
          state,
          view: fixtureResult(state),
          ...(prev ? { prev } : {}),
          ...(state === "season_adjusted" ? { seasonAdjusted: true } : {}),
        }}
      />
    );
  }
  const jar = await cookies();
  const c = makeCtx(new Request("http://local/", { headers: { cookie: jar.toString() } }));
  let v: { targetType: string; isOwner: boolean; surveyId?: string; result?: PublicResultView };
  try {
    v =
      state === "public"
        ? {
            targetType: "result",
            isOwner: false,
            result: {
              ...fixtureResult("owner"),
              taxonomyVersion: "2026-S0",
            } as unknown as PublicResultView,
          }
        : ((await getShare(c, appDeps(), shareId)) as typeof v);
  } catch (e) {
    if (e instanceof ApiError && e.code === "SHARE_HIDDEN")
      return (
        <main className="svc-wrap">
          <h1 data-testid="share-hidden">{KO["share.p.hidden"]}</h1>
        </main>
      );
    notFound();
  }
  if (v.targetType !== "result") notFound();
  if (v.isOwner && v.surveyId) return <Result id={v.surveyId} />;
  const r = v.result;
  if (!r) notFound();
  return (
    <main
      className="svc-wrap"
      data-testid="result-public"
      data-screen="S03"
      data-state={state ?? "public"}
    >
      <p className="svc-muted">{KO["result.label"]}</p>
      <h1 data-testid="type-name">{r.type.nameKo}</h1>
      <p data-testid="type-description">{r.type.descriptionKo}</p>
      <p data-testid="type-keywords">{(r.type.keywordsKo ?? []).join(" · ")}</p>
      <p>
        <a className="svc-btn svc-btn--primary" href="/?ref=r">
          {KO["share.r.cta"]}
        </a>{" "}
        <ReportDialog shareId={shareId} />
      </p>

      <section className="svc-section" aria-labelledby="axes-h">
        <h2 id="axes-h">{KO["result.axes.title"]}</h2>
        <table data-testid="axes-table">
          <thead>
            <tr>
              <th>축</th>
              <th>왼쪽</th>
              <th>오른쪽</th>
              <th>값</th>
            </tr>
          </thead>
          <tbody>
            {r.axes.map((a) => {
              const [name, lo, hi] = AXIS_POLES[a.key] ?? ["", "", ""];
              return (
                <tr key={a.key}>
                  <td>{name}</td>
                  <td>{lo}</td>
                  <td>{hi}</td>
                  <td>{a.state === "open" ? KO["result.axis.open"] : pct(a.mu)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="svc-section">
        <h2>{KO["result.guide.title"]}</h2>
        <p>서체: {r.guide.pairingName}</p>
        <p>
          {r.guide.paletteHex.map((hx) => (
            <span className="svc-chip" key={hx}>
              <i style={{ background: hx }} aria-hidden="true" />
              {hx}
            </span>
          ))}
        </p>
        <p>모서리: {r.guide.radiusFamily}</p>
      </section>

      <section className="svc-section" data-testid="similar-sites">
        <h2>{KO["result.sites.title"]}</h2>
        {r.similarSites.length === 0 ? <p>{KO["result.sites.empty"]}</p> : null}
        <ul>
          {r.similarSites.map((s) => (
            <li key={s.domain}>
              <a href={s.url} target="_blank" rel="noopener noreferrer nofollow">
                {s.title}
              </a>{" "}
              <span className="svc-muted">· {s.domain}</span>
            </li>
          ))}
        </ul>
        <p className="svc-notice-small">{KO["result.sites.notice"]}</p>
      </section>
      <p>
        <a className="svc-muted" href={`/r/${shareId}/report`}>
          {KO["share.p.report"]}
        </a>
      </p>
      <SiteFooter />
    </main>
  );
}
