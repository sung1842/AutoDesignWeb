// 07장 7.2.4 지표 M1~M15·G, 7.2.5 합격선 판정, 7.2.6 회귀(기준선 eval/golden/baseline.json, 없으면 NO_BASELINE).
// 입력 = 실행기(golden.ts)가 모은 잡별 원자료(generation_jobs·mockups·candidates.quality_report·llm_calls). 상수는 thresholds.json만(S-05).
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { thresholdNumber } from "../../packages/config/src/index.js";
import { diffCount, l2DiffVector } from "../../packages/design-spec/src/index.js";
import { copyOfTree, matchCliche } from "../../packages/linter/src/index.js";
import { replayGolden, type GoldenCase as DxCase } from "../../packages/diagnosis/src/index.js";

const ROOT = resolve(import.meta.dirname, "../..");
type Obj = Record<string, unknown>;
const AXES = ["expression", "temperature", "shape", "density", "depth"] as const;

export interface Exposed {
  variant: string;
  tm: number | null;
  sFree: number | null;
  harmony: number | null;
  lint: { error: number; warn: number };
  gates: string;
  fallback: boolean;
  v: Record<string, number>;
}
export interface CaseRuns {
  case: {
    id: string;
    kind?: string;
    purpose: string;
    brand: Obj;
    expected: Obj & { typeId: string };
    answers?: unknown;
  };
  runs: {
    seed: number;
    jobId: string;
    status: string;
    exposed: Obj[];
    costUsd: number;
    firstExposeS: number | null;
    allExposeS: number | null;
    raw: Obj;
  }[];
}

const T = (k: string): number => thresholdNumber(k);
const mean = (a: number[]): number | null =>
  a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
const min = (a: number[]): number | null => (a.length ? Math.min(...a) : null);
const max = (a: number[]): number | null => (a.length ? Math.max(...a) : null);
const rate = (n: number, d: number): number | null => (d ? n / d : null);
const r4 = (v: number | null): number | null => (v === null ? null : Math.round(v * 1e4) / 1e4);
function pct(a: number[], p: number): number | null {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const i = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return s[i] ?? null;
}
function stdev(a: number[]): number | null {
  const m = mean(a);
  if (m === null || a.length < 2) return null;
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
}
const D = (x: Record<string, number>, y: Record<string, number>): number =>
  AXES.reduce((s, k) => s + Math.abs((x[k] ?? 0) - (y[k] ?? 0)), 0);
const exposedOf = (r: CaseRuns["runs"][number]): Exposed[] => r.exposed as unknown as Exposed[];

/** M1a·M1b: 응답 로그 재생(02장 2.15). 답안이 없는 케이스는 측정 불가(BLK-022). */
function m1(cases: CaseRuns[]): Obj {
  const core = cases.filter((c) => c.case.kind !== "edge");
  const withAnswers = core.filter((c) => Array.isArray(c.case.answers));
  if (withAnswers.length < core.length)
    return {
      available: false,
      reason: "answers_missing",
      casesWithAnswers: withAnswers.length,
      typeOk: null,
      muOk: null,
    };
  let typeOk = 0;
  let muOk = 0;
  for (const c of core) {
    const r = replayGolden(c.case as unknown as DxCase);
    if (r.typeId === c.case.expected.typeId) typeOk++;
    const ref = (c.case.expected.muRef ?? null) as Record<string, number> | null;
    AXES.forEach((k, i) => {
      if (ref && Math.abs((r.mu[i] ?? NaN) - (ref[k] ?? NaN)) <= T("release.golden.m1.muRefAbsMax"))
        muOk++;
    });
  }
  return { available: true, typeOk, typeTotal: core.length, muOk, muTotal: core.length * 5 };
}

/** M10: 노출 시안 카피의 금지 사전 매치·G-10·입력에 없는 숫자+단위/후기(08장 AC-08-28 규칙과 같다). */
function m10(cases: CaseRuns[]): Obj {
  const EXAMPLE = /^\s*\[예시\]/;
  const CLAIM = /\d[\d,.]*\s*(?:명|%|퍼센트|건|년\s*연속|위)/g;
  const flat = (x: unknown): string =>
    typeof x === "string"
      ? x
      : Array.isArray(x)
        ? x.map(flat).join(" ")
        : x && typeof x === "object"
          ? Object.values(x).map(flat).join(" ")
          : "";
  const squash = (s: string): string => s.normalize("NFC").replace(/\s/g, "");
  let banned = 0;
  let g10 = 0;
  let n = 0;
  let unsupported = 0;
  for (const c of cases) {
    const known = squash(flat(c.case.brand));
    for (const r of c.runs) {
      const ms = (r.raw.mockups ?? []) as Obj[];
      for (const m of ms) {
        n++;
        const hard = ((m.quality_report as Obj | null)?.hard ?? []) as {
          id: string;
          status: string;
        }[];
        if (hard.some((h) => h.id === "G-10" && h.status === "pass")) g10++;
        for (const item of copyOfTree(m.layout_tree)) {
          if (EXAMPLE.test(item.text)) continue;
          banned += matchCliche(item.text, { slot: "llm" }).filter(
            (h) => h.severity === "error",
          ).length;
          for (const x of item.text.normalize("NFC").matchAll(CLAIM))
            if (!known.includes(squash(x[0]))) unsupported++;
          if (
            /^proof\./.test(item.role) &&
            /\.item$/.test(item.role) &&
            !known.includes(squash(item.text))
          )
            unsupported++;
        }
      }
    }
  }
  return { bannedHits: banned, g10Rate: r4(rate(g10, n)), unsupportedFacts: unsupported };
}

/** M12: 노출 쌍별 L2 7키 차이(<l2DiffMin 위반 수)·렌더 D(taste.v) ≥ renderDistMin 충족률. */
function m12(cases: CaseRuns[]): Obj {
  let viol = 0;
  let ok = 0;
  let pairs = 0;
  for (const c of cases)
    for (const r of c.runs) {
      const specs = ((r.raw.job as Obj | undefined)?.design_spec ?? {}) as Record<string, Obj>;
      const ex = exposedOf(r).filter((e) => !e.fallback);
      for (let i = 0; i < ex.length; i++)
        for (let j = i + 1; j < ex.length; j++) {
          const a = ex[i] as Exposed;
          const b = ex[j] as Exposed;
          pairs++;
          if (D(a.v, b.v) >= T("generation.variant.renderDistMin")) ok++;
          const vec = (s: Obj | undefined): string[] =>
            l2DiffVector((s?.l2 ?? {}) as never, [
              (((s?.layout_constraints as Obj | undefined)?.hero_variants ?? []) as string[]).join(
                ",",
              ),
              String((s?.signature as Obj | undefined)?.id ?? ""),
            ]);
          if (
            diffCount(vec(specs[a.variant]), vec(specs[b.variant])) <
            T("generation.variant.l2DiffMin")
          )
            viol++;
        }
    }
  return { l2DiffViolations: viol, renderDRate: r4(rate(ok, pairs)), pairs };
}

/** M11 개인화 분리도 R(7.2.4 수식). */
function m11(cases: CaseRuns[]): Obj {
  const vt = (c: CaseRuns, seed: number): Record<string, number> | null =>
    exposedOf(c.runs.find((r) => r.seed === seed) ?? ({ exposed: [] } as never)).find(
      (e) => e.variant === "v_true",
    )?.v ?? null;
  const core = cases.filter((c) => c.case.kind !== "edge");
  const between: number[] = [];
  for (const p of [...new Set(core.map((c) => c.case.purpose))]) {
    const xs = core.filter((c) => c.case.purpose === p).map((c) => vt(c, 0));
    for (let i = 0; i < xs.length; i++)
      for (let j = 0; j < xs.length; j++)
        if (i !== j && xs[i] && xs[j]) between.push(D(xs[i] as never, xs[j] as never));
  }
  const within: number[] = [];
  for (const c of core) {
    const seeds = c.runs.map((r) => r.seed);
    for (let s = 0; s < seeds.length; s++)
      for (let t = s + 1; t < seeds.length; t++) {
        const a = vt(c, seeds[s] as number);
        const b = vt(c, seeds[t] as number);
        if (a && b) within.push(D(a, b));
      }
  }
  const B = mean(between);
  const W = mean(within);
  return {
    between: r4(B),
    within: r4(W),
    R: B === null ? null : r4(B / Math.max(W ?? 0, 0.05)),
  };
}

export function computeMetrics(cases: CaseRuns[]): Record<string, unknown> {
  const runs = cases.flatMap((c) => c.runs);
  const jobs = runs.filter((r) => !r.status.startsWith("rejected:"));
  const ex = runs.flatMap(exposedOf);
  const real = ex.filter((e) => !e.fallback);
  const calls = jobs.flatMap((r) => (r.raw.calls ?? []) as Obj[]);
  const initial = calls.filter(
    (k) => (k.role === "gen_layout" || k.role === "gen_copy") && k.call_kind === "initial",
  );
  // 예산으로 호출 자체가 건너뛰어진 후보(budget_skipped만 있고 모델 출력 없음)는 스키마 판정 대상이 아니다(ASM-223)
  const byCand = new Map<string, string[]>();
  for (const k of calls)
    if (typeof k.candidate_id === "string")
      byCand.set(k.candidate_id, [...(byCand.get(k.candidate_id) ?? []), String(k.status)]);
  const noOutput = (id: unknown): boolean => {
    const st = byCand.get(String(id));
    return !!st && st.length > 0 && st.every((x) => x === "budget_skipped");
  };
  const cands = jobs
    .flatMap((r) => (r.raw.cands ?? []) as Obj[])
    .filter((k) => k.origin !== "fallback" && !noOutput(k.id));
  const vTrue = real
    .filter((e) => e.variant === "v_true" && e.tm !== null)
    .map((e) => e.tm as number);
  const sFree = real.filter((e) => e.sFree !== null).map((e) => e.sFree as number);
  const harmony = real.filter((e) => e.harmony !== null).map((e) => e.harmony as number);
  const warns = ex.map((e) => e.lint.warn);
  // M13: 케이스별 v_true TM 표준편차
  const sd = cases.map((c) => ({
    id: c.case.id,
    sd: stdev(
      c.runs
        .map((r) => exposedOf(r).find((e) => e.variant === "v_true" && !e.fallback)?.tm ?? null)
        .filter((x): x is number => x !== null),
    ),
  }));
  const costs = jobs.map((r) => r.costUsd);
  const first = jobs.map((r) => r.firstExposeS).filter((x): x is number => x !== null);
  const all = jobs.map((r) => r.allExposeS).filter((x): x is number => x !== null);
  const M5 = rate(runs.filter((r) => r.status === "succeeded").length, runs.length);
  const M3 = rate(cands.filter((k) => k.schema_valid === true).length, cands.length);
  const M7 = { mean: r4(mean(harmony)), min: min(harmony) };
  const M8 = {
    tmMean: r4(mean(vTrue)),
    tmMin: min(vTrue),
    tmGe80Rate: r4(rate(vTrue.filter((x) => x >= 80).length, vTrue.length)),
    sFreeMin: min(sFree),
    sFreeNullCount: real.filter((e) => e.sFree === null).length,
  };
  const M12 = m12(cases);
  const renderRate = (M12.renderDRate as number | null) ?? 0;
  const G =
    0.35 * (M8.tmMean ?? 0) +
    0.25 * (M7.mean ?? 0) +
    0.15 * 100 * (M5 ?? 0) +
    0.15 * 100 * renderRate +
    0.1 * 100 * (M3 ?? 0);
  return {
    M1: m1(cases),
    M2: { rate: r4(rate(initial.filter((k) => k.status === "ok").length, initial.length)) },
    M3: { rate: r4(M3) },
    M4: { rate: r4(rate(ex.filter((e) => e.gates === "PASS").length, ex.length)) },
    M5: { rate: r4(M5) },
    M6: {
      rate: r4(
        rate(
          runs.filter((r) => ["succeeded", "partial", "fallback"].includes(r.status)).length,
          runs.length,
        ),
      ),
    },
    M6b: { rate: r4(rate(ex.filter((e) => e.fallback).length, ex.length)) },
    M7,
    M8,
    M9: {
      errors: ex.reduce((s, e) => s + e.lint.error, 0),
      warnMax: max(warns),
      warnMean: r4(mean(warns)),
    },
    M10: m10(cases),
    M11: m11(cases),
    M12,
    M13: {
      perCase: sd,
      violations: sd.filter((x) => x.sd !== null && x.sd > T("release.golden.runStdevMax")).length,
    },
    M14: {
      mean: r4(mean(costs) === null ? null : Math.round((mean(costs) ?? 0) * 1e6) / 1e6),
      max: max(costs),
    },
    M15: { firstP50: pct(first, 50), p50: pct(all, 50), p95: pct(all, 95) },
    G: Math.round(G * 10) / 10,
    edge: edgeChecks(cases),
  };
}

/** 엣지 기대(7.2.3) 중 시안 측 측정 가능 항목: brandNameIn(G-10), mustNotLint error:*, fallbackAllowed=false. 유형·flags는 M1(답안). */
function edgeChecks(cases: CaseRuns[]): { failures: string[] } {
  const failures: string[] = [];
  for (const c of cases.filter((x) => x.case.kind === "edge"))
    for (const r of c.runs) {
      const tag = `${c.case.id}/${r.seed}`;
      if (r.status.startsWith("rejected:")) {
        failures.push(`${tag} ${r.status}`);
        continue;
      }
      for (const m of (r.raw.mockups ?? []) as Obj[]) {
        const q = (m.quality_report ?? {}) as Obj;
        const hard = (q.hard ?? []) as { id: string; status: string }[];
        if (
          (c.case.expected.brandNameIn as unknown[] | undefined)?.length &&
          !hard.some((h) => h.id === "G-10" && h.status === "pass")
        )
          failures.push(`${tag} ${String(m.variant)} brandNameIn`);
        if (((q.lint as Obj | undefined)?.error as unknown[] | undefined)?.length)
          failures.push(`${tag} ${String(m.variant)} lint error`);
        if (c.case.expected.fallbackAllowed === false && m.is_fallback === true)
          failures.push(`${tag} ${String(m.variant)} fallback`);
      }
    }
  return { failures };
}

type Failure = { metric: string; value: unknown; limit: unknown };

/** 7.2.5 합격선 + 7.2.6 회귀. aborted(runsCompleted < runsPlanned)면 thresholds FAIL. */
export function verdictOf(
  m: Record<string, unknown>,
  _cases: CaseRuns[],
  aborted: boolean,
): { thresholds: string; regression: string; failures: Failure[] } {
  const f: Failure[] = [];
  const g = (k: string): Obj => (m[k] ?? {}) as Obj;
  const need = (metric: string, value: unknown, ok: boolean, limit: unknown): void => {
    if (!ok) f.push({ metric, value, limit });
  };
  const n = (v: unknown): number => (typeof v === "number" ? v : NaN);
  if (aborted) f.push({ metric: "runsCompleted", value: "aborted", limit: "runsPlanned" });
  const M1 = g("M1");
  if (M1.available !== true)
    f.push({ metric: "M1a", value: M1.reason ?? "unavailable", limit: "answers" });
  else {
    need(
      "M1a.typeId",
      M1.typeOk,
      M1.typeOk === T("release.golden.m1.typeIdCases"),
      T("release.golden.m1.typeIdCases"),
    );
    need(
      "M1a.muRef",
      M1.muOk,
      M1.muOk === T("release.golden.m1.muRefAxes"),
      T("release.golden.m1.muRefAxes"),
    );
  }
  need(
    "M2",
    g("M2").rate,
    n(g("M2").rate) >= T("release.golden.schemaValidFirstMin"),
    T("release.golden.schemaValidFirstMin"),
  );
  need(
    "M3",
    g("M3").rate,
    n(g("M3").rate) >= T("release.golden.schemaValidRepairedMin"),
    T("release.golden.schemaValidRepairedMin"),
  );
  need(
    "M4",
    g("M4").rate,
    n(g("M4").rate) >= T("release.golden.exposedHardPass"),
    T("release.golden.exposedHardPass"),
  );
  need(
    "M5",
    g("M5").rate,
    n(g("M5").rate) >= T("release.golden.fullSuccessMin"),
    T("release.golden.fullSuccessMin"),
  );
  need(
    "M6",
    g("M6").rate,
    n(g("M6").rate) >= T("release.golden.minGuarantee"),
    T("release.golden.minGuarantee"),
  );
  need(
    "M6b",
    g("M6b").rate,
    n(g("M6b").rate) <= T("release.golden.fallbackRatioMax"),
    T("release.golden.fallbackRatioMax"),
  );
  need(
    "M7.mean",
    g("M7").mean,
    n(g("M7").mean) >= T("release.golden.harmonyMeanMin"),
    T("release.golden.harmonyMeanMin"),
  );
  need(
    "M7.min",
    g("M7").min,
    n(g("M7").min) >= T("generation.harmonyFloor"),
    T("generation.harmonyFloor"),
  );
  const M8 = g("M8");
  need(
    "M8.tmMean",
    M8.tmMean,
    n(M8.tmMean) >= T("release.golden.tasteTrueMeanMin"),
    T("release.golden.tasteTrueMeanMin"),
  );
  need("M8.tmMin", M8.tmMin, n(M8.tmMin) >= T("generation.tasteFloor"), T("generation.tasteFloor"));
  need(
    "M8.tmGe80Rate",
    M8.tmGe80Rate,
    n(M8.tmGe80Rate) >= T("release.golden.tasteTrueGe80RatioMin"),
    T("release.golden.tasteTrueGe80RatioMin"),
  );
  if (M8.sFreeMin !== null)
    need(
      "M8.sFreeMin",
      M8.sFreeMin,
      n(M8.sFreeMin) >= T("generation.sFreeFloor"),
      T("generation.sFreeFloor"),
    );
  const M9 = g("M9");
  need(
    "M9.errors",
    M9.errors,
    n(M9.errors) <= T("generation.lint.errorMax"),
    T("generation.lint.errorMax"),
  );
  need(
    "M9.warnMax",
    M9.warnMax,
    M9.warnMax === null || n(M9.warnMax) <= T("generation.lint.warnPerMockupMax"),
    T("generation.lint.warnPerMockupMax"),
  );
  need(
    "M9.warnMean",
    M9.warnMean,
    M9.warnMean === null || n(M9.warnMean) <= T("release.golden.lintWarnMeanMax"),
    T("release.golden.lintWarnMeanMax"),
  );
  const M10 = g("M10");
  need("M10.bannedHits", M10.bannedHits, M10.bannedHits === 0, 0);
  need("M10.g10Rate", M10.g10Rate, M10.g10Rate === 1, 1);
  need("M10.unsupportedFacts", M10.unsupportedFacts, M10.unsupportedFacts === 0, 0);
  need(
    "M11.R",
    g("M11").R,
    n(g("M11").R) >= T("release.golden.personalizationRatioMin"),
    T("release.golden.personalizationRatioMin"),
  );
  const M12 = g("M12");
  need(
    "M12.l2DiffViolations",
    M12.l2DiffViolations,
    n(M12.l2DiffViolations) <= T("release.golden.variantL2DiffViolationsMax"),
    T("release.golden.variantL2DiffViolationsMax"),
  );
  need(
    "M12.renderDRate",
    M12.renderDRate,
    n(M12.renderDRate) >= T("release.golden.variantRenderDRatioMin"),
    T("release.golden.variantRenderDRatioMin"),
  );
  need(
    "M13.violations",
    g("M13").violations,
    n(g("M13").violations) <= T("release.golden.runStdevViolationCasesMax"),
    T("release.golden.runStdevViolationCasesMax"),
  );
  const M14 = g("M14");
  need(
    "M14.max",
    M14.max,
    n(M14.max) <= T("generation.costGuard.capUsd") + 1e-9,
    T("generation.costGuard.capUsd"),
  );
  need(
    "M14.mean",
    M14.mean,
    n(M14.mean) <= T("release.golden.costMeanMaxUsd") + 1e-9,
    T("release.golden.costMeanMaxUsd"),
  );
  const M15 = g("M15");
  need(
    "M15.firstP50",
    M15.firstP50,
    n(M15.firstP50) <= T("perf.firstExposeP50Sec"),
    T("perf.firstExposeP50Sec"),
  );
  need("M15.p50", M15.p50, n(M15.p50) <= T("perf.latencyP50Sec"), T("perf.latencyP50Sec"));
  need("M15.p95", M15.p95, n(M15.p95) <= T("perf.latencyP95Sec"), T("perf.latencyP95Sec"));
  const edge = (m.edge ?? { failures: [] }) as { failures: string[] };
  if (edge.failures.length)
    f.push({ metric: "edge", value: edge.failures.slice(0, 20), limit: [] });
  return { thresholds: f.length ? "FAIL" : "PASS", regression: regressionOf(m), failures: f };
}

/** 7.2.6: eval/golden/baseline.json의 reportId 리포트와 비교. 기준선이 없으면 NO_BASELINE. */
function regressionOf(m: Record<string, unknown>): string {
  const bp = join(ROOT, "eval/golden/baseline.json");
  if (!existsSync(bp)) return "NO_BASELINE";
  const id = (JSON.parse(readFileSync(bp, "utf8")) as { reportId?: string }).reportId;
  const rp = id ? join(ROOT, "eval/reports", `${id}.json`) : "";
  if (!rp || !existsSync(rp)) return "NO_BASELINE";
  const b = (JSON.parse(readFileSync(rp, "utf8")) as { metrics: Record<string, Obj> }).metrics;
  const c = m as Record<string, Obj>;
  const v = (x: Record<string, Obj>, k: string, f: string): number => Number(x[k]?.[f] ?? NaN);
  const drops = [
    v(b, "M2", "rate") - v(c, "M2", "rate") > 0.02,
    v(b, "M3", "rate") - v(c, "M3", "rate") > 0.02,
    v(b, "M5", "rate") - v(c, "M5", "rate") > 0.02,
    v(b, "M8", "tmGe80Rate") - v(c, "M8", "tmGe80Rate") > 0.02,
    v(b, "M12", "renderDRate") - v(c, "M12", "renderDRate") > 0.02,
    v(b, "M7", "mean") - v(c, "M7", "mean") > 2,
    v(b, "M8", "tmMean") - v(c, "M8", "tmMean") > 2,
    Number(b.G) - Number(c.G) > 1,
    v(b, "M11", "R") - v(c, "M11", "R") > 0.3,
    v(c, "M6b", "rate") - v(b, "M6b", "rate") > 0.05,
    v(c, "M14", "mean") > v(b, "M14", "mean") * 1.3,
    v(c, "M15", "p95") > v(b, "M15", "p95") * 1.2,
    v(c, "M4", "rate") < 1 ||
      v(c, "M6", "rate") < 1 ||
      v(c, "M9", "errors") > 0 ||
      v(c, "M10", "bannedHits") > 0,
  ];
  return drops.some(Boolean) ? "FAIL" : "PASS";
}
