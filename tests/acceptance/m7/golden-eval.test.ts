// M7 수용 테스트: eval:golden mock(09장 9.4.9 ⑥, 07장 7.2.4·7.2.7 리포트 스키마, 06장 6.10.3 AC-06-64 T-21).
// 실행 1: --mode mock(기본 시나리오 mixed) + 잡당 Mock 원가 0.25 픽스처, EVAL_RUN_BUDGET_USD=30 → 96잡 완주·⑥ 지표.
// 실행 2: 같은 픽스처 + EVAL_RUN_BUDGET_USD=10 → 예산 중단 리포트, release:check G2 fail.
// 계약: ASSUMPTIONS ASM-171(--out·--mock-cost-per-job·종료 코드, eval 잡 귀속, release:check --stage G2 --golden-report).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDbPort, q, type DbPort } from "../../../packages/db/src/index.js";
import { thresholdNumber } from "../../../packages/config/src/index.js";
import { ROOT, run } from "../_support/sh.js";

const DB_URL = "postgres://tastefit_app:tastefit_app@127.0.0.1:54322/tastefit_m7gold";
const ENV = {
  DATABASE_URL_DIRECT: DB_URL,
  DATABASE_URL_POOLED: DB_URL,
  STACK_PROFILE: "native",
  APP_ENV: "local",
  LLM_MODE: "mock",
  MOCK_LLM_LATENCY_MS: "0",
};
/** 06장 6.10.3 EVAL_RUN_BUDGET_USD: 기본값 30(완주)·10(중단) 실행(AC-06-64 ①②). env 문자열이 원천. */
const BUDGET = { full: "30", cut: "10" } as const;
const VARIANTS = ["v_true", "v_fit", "v_bal"];
const METRICS = [
  "M1",
  "M2",
  "M3",
  "M4",
  "M5",
  "M6",
  "M6b",
  "M7",
  "M8",
  "M9",
  "M10",
  "M11",
  "M12",
  "M13",
  "M14",
  "M15",
  "G",
];
let db: DbPort;

interface Exposed {
  variant: string;
  tm: number | null;
  sFree: number | null;
  harmony: number | null;
  lint: { error: number; warn: number };
  gates: string;
  fallback: boolean;
  v: Record<string, number>;
}
interface Run {
  seed: number;
  jobId: string;
  status: string;
  exposed: Exposed[];
  costUsd: number;
  firstExposeS: number | null;
  allExposeS: number | null;
}
interface GoldenReport {
  reportId: string;
  commit: string;
  thresholdsSha256: string;
  modelsRevision: number;
  runsPlanned: number;
  runsCompleted: number;
  abortReason: string | null;
  evalSpendUsd: number;
  roles: Record<string, { model: string; promptVersion: string }>;
  metrics: Record<string, unknown> & {
    M3: { rate: number };
    M6: { rate: number };
    M8: { sFreeNullCount: number };
  };
  cases: { id: string; runs: Run[] }[];
  verdict: {
    thresholds: string;
    regression: string;
    failures: { metric: string; value: unknown; limit: unknown }[];
  };
}

const rows = async (sql: string, p: unknown[] = []) =>
  (await db.withService((tx) => q(tx, sql, p))).rows;
const spendToday = async () =>
  Number(
    (
      await rows(
        "select coalesce(sum(cost_usd), 0)::float8 c from llm_calls where purpose = 'user_job'",
      )
    )[0]?.c ?? 0,
  );

async function golden(
  budget: string,
): Promise<{ code: number; out: string; report: GoldenReport }> {
  const out = mkdtempSync(join(tmpdir(), "tf-golden-"));
  const r = await run(
    "pnpm",
    ["-s", "eval:golden", "--mode", "mock", "--mock-cost-per-job", "0.25", "--out", out],
    ROOT,
    { ...ENV, EVAL_RUN_BUDGET_USD: budget, EVAL_MONTHLY_BUDGET_USD: "60" },
  );
  const files = readdirSync(out).filter((f) => f.endsWith(".json"));
  expect(files.length, r.out).toBe(1);
  const report = JSON.parse(readFileSync(join(out, files[0] ?? ""), "utf8")) as GoldenReport;
  expect(files[0]).toBe(`${report.reportId}.json`);
  return { ...r, report };
}

let full: { code: number; out: string; report: GoldenReport };
/** AC-06-64 ②: 같은 픽스처·EVAL_RUN_BUDGET_USD=10 실행(긴 실행이라 훅에서 돌린다). */
let cut: { code: number; out: string; report: GoldenReport };
let spendBefore = 0;
let spendAfter = 0;

beforeAll(async () => {
  const up = await run("pnpm", ["-s", "db:native", "up"], ROOT);
  expect(up.code, up.out).toBe(0);
  const r = await run("pnpm", ["-s", "db:reset"], ROOT, ENV);
  expect(r.code, r.out).toBe(0);
  const s = await run("pnpm", ["-s", "db:seed"], ROOT, ENV);
  expect(s.code, s.out).toBe(0);
  db = createDbPort(DB_URL);
  spendBefore = await spendToday();
  full = await golden(BUDGET.full);
  cut = await golden(BUDGET.cut);
  spendAfter = await spendToday();
}, 3_600_000);
afterAll(async () => {
  await db?.close();
});

describe("09장 9.4.9 ⑥ eval:golden --mode mock(mixed) 리포트", () => {
  it("07장 7.2.7 리포트 스키마: 필수 키·M1~M15·G·32케이스 × 3회", () => {
    const g = full.report;
    expect(full.code, full.out.slice(-2000)).toBe(0);
    for (const k of [
      "reportId",
      "commit",
      "thresholdsSha256",
      "modelsRevision",
      "runsPlanned",
      "runsCompleted",
      "abortReason",
      "evalSpendUsd",
      "roles",
      "metrics",
      "cases",
      "verdict",
    ])
      expect(g, k).toHaveProperty(k);
    expect(g.commit).toMatch(/^[0-9a-f]{7,40}$/);
    expect(g.thresholdsSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(g.runsPlanned).toBe(96);
    expect(g.runsCompleted).toBe(96);
    expect(g.abortReason).toBeNull();
    for (const m of METRICS) expect(g.metrics, m).toHaveProperty(m);
    expect(typeof g.metrics.M8.sFreeNullCount).toBe("number");
    for (const role of ["gen_layout", "gen_copy"]) {
      expect(g.roles[role]?.model, role).toBeTruthy();
      expect(g.roles[role]?.promptVersion, role).toMatch(new RegExp(`^${role}@v\\d+$`));
    }
    expect(g.cases.map((c) => c.id)).toEqual(
      Array.from({ length: 32 }, (_, i) => `GS-${String(i + 1).padStart(2, "0")}`),
    );
    for (const c of g.cases) {
      expect(
        c.runs.map((x) => x.seed),
        c.id,
      ).toEqual([0, 1, 2]);
      for (const x of c.runs) {
        expect(x.jobId, c.id).toMatch(/^[0-9a-f-]{36}$/);
        for (const e of x.exposed) {
          expect(VARIANTS, c.id).toContain(e.variant);
          expect(typeof e.fallback).toBe("boolean");
          expect(Object.keys(e.v).sort(), c.id).toHaveLength(5);
        }
      }
    }
    expect(["PASS", "FAIL"]).toContain(g.verdict.thresholds);
    expect(["PASS", "FAIL", "NO_BASELINE"]).toContain(g.verdict.regression);
  });

  it("mock 기준 M3 스키마 유효율(수리 후) 100%·M6 노출 ≥1 100%", () => {
    expect(full.report.metrics.M3.rate).toBe(1);
    expect(full.report.metrics.M6.rate).toBe(1);
    for (const c of full.report.cases)
      for (const x of c.runs)
        expect(x.exposed.length, `${c.id}/${x.seed}`).toBeGreaterThanOrEqual(1);
  });

  it("repair_quality 호출 ≥1·다양성 재호출 ≥1·status=partial ≥1(mixed 시나리오가 실제로 경로를 탔다)", async () => {
    const ids = full.report.cases.flatMap((c) => c.runs.map((x) => x.jobId));
    const kinds = await rows(
      "select call_kind, count(*)::int n from llm_calls where job_id = any($1::uuid[]) group by call_kind",
      [ids],
    );
    const by = Object.fromEntries(kinds.map((k) => [String(k.call_kind), Number(k.n)]));
    expect(by.repair_quality ?? 0).toBeGreaterThanOrEqual(1);
    expect(by.diversity ?? 0).toBeGreaterThanOrEqual(1);
    const statuses = full.report.cases.flatMap((c) => c.runs.map((x) => x.status));
    expect(statuses.filter((s) => s === "partial").length).toBeGreaterThanOrEqual(1);
  });

  it("모든 노출 시안이 04장 AC-04-20 충족(비폴백: 게이트 PASS·H≥80·TM≥75·S_free≥65, null S_free는 sFreeNullCount)", () => {
    let nulls = 0;
    for (const c of full.report.cases)
      for (const x of c.runs)
        for (const e of x.exposed) {
          if (e.fallback) continue;
          const tag = `${c.id}/${x.seed}/${e.variant}`;
          expect(e.gates, tag).toBe("PASS");
          expect(e.harmony ?? 0, tag).toBeGreaterThanOrEqual(
            thresholdNumber("generation.harmonyFloor"),
          );
          expect(e.tm ?? 0, tag).toBeGreaterThanOrEqual(thresholdNumber("generation.tasteFloor"));
          if (e.sFree === null) nulls++;
          else
            expect(e.sFree, tag).toBeGreaterThanOrEqual(thresholdNumber("generation.sFreeFloor"));
        }
    expect(full.report.metrics.M8.sFreeNullCount).toBe(nulls);
  });
});

describe("AC-06-64 평가 예산(T-21)", () => {
  it("AC-06-64 ① 잡당 0.25 픽스처·EVAL_RUN_BUDGET_USD=30 → runsCompleted 96, user_job 지출 불변, evalSpendUsd ≤ 30", () => {
    expect(full.report.runsCompleted).toBe(96);
    expect(spendAfter).toBe(spendBefore);
    expect(full.report.evalSpendUsd).toBeGreaterThan(0);
    expect(full.report.evalSpendUsd).toBeLessThanOrEqual(Number(BUDGET.full));
  });

  it("AC-06-64 ② EVAL_RUN_BUDGET_USD=10 → 중단, runsCompleted < 96·abortReason=EVAL_BUDGET_EXCEEDED, release:check G2 종료 코드 1", async () => {
    expect(cut.report.runsCompleted).toBeLessThan(cut.report.runsPlanned);
    expect(cut.report.abortReason).toBe("EVAL_BUDGET_EXCEEDED");
    expect(cut.report.evalSpendUsd).toBeLessThanOrEqual(Number(BUDGET.cut));
    const dir = mkdtempSync(join(tmpdir(), "tf-golden-g2-"));
    const path = join(dir, `${cut.report.reportId}.json`);
    const { writeFileSync } = await import("node:fs");
    writeFileSync(path, JSON.stringify(cut.report));
    const g2 = await run(
      "pnpm",
      ["-s", "release:check", "--stage", "G2", "--golden-report", path],
      ROOT,
      ENV,
    );
    expect(g2.code, g2.out.slice(-1500)).toBe(1);
  });

  it("AC-06-64 ③ purpose='eval'·job_id null 행은 CHECK 통과, user_job ∧ job_id null ∧ owner_id not null은 위반", async () => {
    const base = `insert into llm_calls (job_id, owner_id, role, call_kind, purpose, processor_id, model, prompt_id, prompt_version, prompt_sha256, mode, status, request_hash)
      values (null, $1, 'gen_copy', 'initial', $2, 'mock', 'mock', 'gen_copy', 'v1', 'x', 'mock', 'ok', 'h')`;
    await rows(base, [null, "eval"]);
    const owner = (await rows("select id from users limit 1"))[0]?.id ?? null;
    if (owner) await expect(rows(base, [owner, "user_job"])).rejects.toThrow();
    // 사용자 행이 없으면 아무 uuid로도 FK 이전에 CHECK가 막는지 본다
    else
      await expect(
        rows(base, ["00000000-0000-4000-8000-000000000000", "user_job"]),
      ).rejects.toThrow();
  });

  it("AC-06-64 ④ 06·07·09장의 EVAL_RUN_BUDGET_USD·EVAL_MONTHLY_BUDGET_USD 기본값이 같다(qa:trace 문서 대조)", async () => {
    const r = await run("pnpm", ["-s", "qa:trace", "--docs"], ROOT);
    expect(r.out).not.toMatch(/EVAL_(RUN|MONTHLY)_BUDGET_USD/);
  });
});

describe("골든 전체 실행 합격선(04장 AC-04-36·39, mock)", () => {
  it("AC-04-36 첫 노출 p50 ≤ 45s·잡 p50 ≤ 60s·p95 ≤ 90s, 잡당 비용 최대 ≤ 0.30·평균 ≤ 0.25(리포트 = generation_jobs·llm_calls SQL)", async () => {
    const m = full.report.metrics as Record<string, Record<string, number>>;
    expect(m.M15?.firstP50).toBeLessThanOrEqual(thresholdNumber("perf.firstExposeP50Sec"));
    expect(m.M15?.p50).toBeLessThanOrEqual(thresholdNumber("perf.latencyP50Sec"));
    expect(m.M15?.p95).toBeLessThanOrEqual(thresholdNumber("perf.latencyP95Sec"));
    expect(m.M14?.max).toBeLessThanOrEqual(thresholdNumber("generation.costGuard.capUsd"));
    expect(m.M14?.mean).toBeLessThanOrEqual(thresholdNumber("release.golden.costMeanMaxUsd"));
    const ids = full.report.cases.flatMap((c) => c.runs.map((x) => x.jobId));
    const sql = await rows(
      "select max(cost_usd)::float8 mx, avg(cost_usd)::float8 av from generation_jobs where id = any($1::uuid[])",
      [ids],
    );
    expect(Number(sql[0]?.mx)).toBeCloseTo(Number(m.M14?.max), 6);
    expect(Number(sql[0]?.av)).toBeCloseTo(Number(m.M14?.mean), 6);
  });
  it("AC-04-39 노출 시안 하드 게이트 100%·H·TM 하한 100%(폴백 제외)·그 밖의 golden 합격선(verdict.thresholds = PASS)", () => {
    const m = full.report.metrics as Record<string, Record<string, number>>;
    expect(m.M4?.rate).toBe(1);
    expect(full.report.verdict.failures).toEqual([]);
    expect(full.report.verdict.thresholds).toBe("PASS");
  });
});
