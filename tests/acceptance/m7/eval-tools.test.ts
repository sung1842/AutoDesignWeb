// M7 수용 테스트: 평가 도구(06장 6.15 AC-06-35·36, 07장 AC-07-03·09·15·26).
// 외부 네트워크·실제 키 없이: 리포트는 합성 JSON, 판정 원천은 eval_judgments 픽스처, 베이스라인은 Mock 공급자.
// 계약: ASSUMPTIONS ASM-177(eval:compare 인자·출력, eval:blind:score 출력 키, eval:baseline Mock 픽스처·리포트, smoke 출력).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createDbPort, q, type DbPort } from "../../../packages/db/src/index.js";
import { ROOT, run } from "../_support/sh.js";

const DB_URL = "postgres://tastefit_app:tastefit_app@127.0.0.1:54322/tastefit_m7evaltools";
const ENV = {
  DATABASE_URL_DIRECT: DB_URL,
  DATABASE_URL_POOLED: DB_URL,
  STACK_PROFILE: "native",
  APP_ENV: "local",
  LLM_MODE: "mock",
  MOCK_LLM_LATENCY_MS: "0",
};
let db: DbPort;
const tmp = () => mkdtempSync(join(tmpdir(), "tf-m7eval-"));
const rows = async (sql: string, p: unknown[] = []) =>
  (await db.withService((tx) => q(tx, sql, p))).rows;
const lastJson = (out: string): Record<string, unknown> => {
  const i = out.lastIndexOf("\n{");
  return JSON.parse(out.slice(i >= 0 ? i + 1 : out.indexOf("{"))) as Record<string, unknown>;
};

/** 7.2.7 최소 리포트(합격선 통과 수준). costMean·p95로 비교 지표를 조절한다. */
function report(id: string, rev: number, costMean: number, p95 = 70): Record<string, unknown> {
  return {
    reportId: id,
    commit: "abcdef1",
    thresholdsSha256: "0".repeat(64),
    modelsRevision: rev,
    runsPlanned: 96,
    runsCompleted: 96,
    abortReason: null,
    evalSpendUsd: costMean * 96,
    roles: {
      gen_layout: { model: "m", promptVersion: "gen_layout@v1" },
      gen_copy: { model: "m", promptVersion: "gen_copy@v1" },
    },
    metrics: {
      M2: { rate: 0.97 },
      M3: { rate: 1 },
      M4: { rate: 1 },
      M5: { rate: 0.97 },
      M6: { rate: 1 },
      M6b: { rate: 0.05 },
      M7: { mean: 88, min: 82 },
      M8: { tmMean: 85, tmMin: 78, tmGe80: 0.95, sFreeMin: 70, sFreeNullCount: 0 },
      M11: { R: 2.4 },
      M12: { l2Violations: 0, renderDRate: 0.97 },
      M14: { mean: costMean, max: Math.min(0.3, costMean * 1.1) },
      M15: { firstP50: 30, p50: 45, p95 },
      G: 88,
    },
    cases: [],
    verdict: { thresholds: "PASS", regression: "NO_BASELINE", failures: [] },
  };
}

beforeAll(async () => {
  const up = await run("pnpm", ["-s", "db:native", "up"], ROOT);
  expect(up.code, up.out).toBe(0);
  const r = await run("pnpm", ["-s", "db:reset"], ROOT, ENV);
  expect(r.code, r.out).toBe(0);
  const s = await run("pnpm", ["-s", "db:seed"], ROOT, ENV);
  expect(s.code, s.out).toBe(0);
  db = createDbPort(DB_URL);
}, 180_000);
afterAll(async () => {
  await db?.close();
});

describe("eval:compare(6.15 4단계·5단계)", () => {
  it("AC-06-35 기준 리포트 + 비용 1.5배 후보 → REJECT, cost_ratio 사유", async () => {
    const d = tmp();
    const baseCost = 0.16;
    const candCost = baseCost * 1.5;
    writeFileSync(join(d, "base.json"), JSON.stringify(report("base", 7, baseCost)));
    writeFileSync(join(d, "cand.json"), JSON.stringify(report("cand", 8, candCost)));
    const r = await run(
      "pnpm",
      [
        "-s",
        "eval:compare",
        "--baseline",
        join(d, "base.json"),
        "--candidate",
        join(d, "cand.json"),
      ],
      ROOT,
      ENV,
    );
    const o = lastJson(r.out);
    expect(o.verdict).toBe("REJECT");
    const checks = o.checks as { id: string; pass: boolean; value?: number }[];
    const cost = checks.find((c) => c.id === "cost_ratio");
    expect(cost?.pass).toBe(false);
    expect(cost?.value).toBeCloseTo(candCost / baseCost, 2);
    expect(JSON.stringify(o.reasons)).toContain("cost_ratio");
    // 비용이 같으면 cost_ratio는 통과
    writeFileSync(join(d, "cand2.json"), JSON.stringify(report("cand2", 8, 0.16)));
    const r2 = await run(
      "pnpm",
      [
        "-s",
        "eval:compare",
        "--baseline",
        join(d, "base.json"),
        "--candidate",
        join(d, "cand2.json"),
      ],
      ROOT,
      ENV,
    );
    expect(
      (lastJson(r2.out).checks as { id: string; pass: boolean }[]).find(
        (c) => c.id === "cost_ratio",
      )?.pass,
    ).toBe(true);
  });

  it("AC-06-36 processors.yaml에 없는 공급자를 쓰는 후보 models.yaml → 0단계 REJECT(compliance), 골든 실행 시작 안 함", async () => {
    const models = readFileSync(join(ROOT, "packages/llm/models.yaml"), "utf8");
    const d = tmp();
    const bad = join(d, "models.yaml");
    writeFileSync(bad, models.replace(/(processor(?:_id)?:\s*)\S+/, "$1unknown-vendor"));
    const before = Number((await rows("select count(*)::int n from llm_calls"))[0]?.n ?? 0);
    const out = tmp();
    const r = await run(
      "pnpm",
      ["-s", "eval:golden", "--mode", "mock", "--smoke", "--out", out],
      ROOT,
      { ...ENV, MODELS_CONFIG_PATH: bad },
    );
    expect(r.code).toBe(1);
    expect(r.out).toContain("REJECT(compliance)");
    expect(readdirSync(out)).toEqual([]);
    expect(Number((await rows("select count(*)::int n from llm_calls"))[0]?.n ?? 0)).toBe(before);
  });

  it("AC-07-15 eval:compare --finalize: 블라인드 쌍 < 40이면 REJECT(blind_pairs), 40쌍 중 20승이면 Wilson 하한 0.352로 blind_wilson_lb 통과", async () => {
    const d = tmp();
    writeFileSync(join(d, "base.json"), JSON.stringify(report("base", 7, 0.16)));
    writeFileSync(join(d, "cand.json"), JSON.stringify(report("cand", 8, 0.16)));
    const mkSet = async (pairs: number, wins: number) => {
      const id = randomUUID();
      await rows(
        "insert into eval_sets (id, protocol, description, config) values ($1, 'P-3', 'test', $2)",
        [id, JSON.stringify({ candidate: "cand", baseline: "base" })],
      );
      for (let i = 0; i < pairs; i++)
        await rows(
          "insert into eval_judgments (eval_set_id, item_id, judge_id, left_ref, right_ref, layout_seed, chosen) values ($1, $2, 'j1', 'candidate', 'baseline', 0, $3)",
          [id, `pair-${i}`, i < wins ? "left" : "right"],
        );
      return id;
    };
    const fin = (set: string) =>
      run(
        "pnpm",
        [
          "-s",
          "eval:compare",
          "--baseline",
          join(d, "base.json"),
          "--candidate",
          join(d, "cand.json"),
          "--finalize",
          "--eval-set",
          set,
        ],
        ROOT,
        ENV,
      );
    const few = lastJson((await fin(await mkSet(39, 30))).out);
    expect(few.verdict).toBe("REJECT");
    expect(JSON.stringify(few.reasons)).toContain("blind_pairs");
    const ok = lastJson((await fin(await mkSet(40, 20))).out);
    const lb = (ok.checks as { id: string; value?: number; pass: boolean; n?: number }[]).find(
      (c) => c.id === "blind_wilson_lb",
    );
    expect(lb?.n).toBe(40);
    expect(lb?.value).toBeCloseTo(0.352, 3);
    expect(lb?.pass).toBe(true);
  });
});

describe("블라인드 채점·베이스라인·골든 smoke(07장)", () => {
  it("AC-07-09 eval:blind:score <evalSetId> → 비율·Wilson 95% 구간·tie 수·이항 검정 p값·합격 판정(P-1~P-4 세트)", async () => {
    for (const protocol of ["P-1", "P-2", "P-3", "P-4"]) {
      const id = randomUUID();
      await rows(
        "insert into eval_sets (id, protocol, description, config) values ($1, $2, 'score test', '{}')",
        [id, protocol],
      );
      for (let i = 0; i < 20; i++)
        await rows(
          "insert into eval_judgments (eval_set_id, item_id, judge_id, left_ref, right_ref, layout_seed, chosen, ai_like_left, ai_like_right) values ($1, $2, 'j1', 'system', 'baseline', $3, $4, false, true)",
          [id, `it-${i}`, i % 2, i < 14 ? "left" : i < 18 ? "right" : "tie"],
        );
      const r = await run("pnpm", ["-s", "eval:blind:score", id], ROOT, ENV);
      expect(r.code, `${protocol} ${r.out.slice(-800)}`).toBe(0);
      const o = lastJson(r.out);
      for (const k of [
        "protocol",
        "n",
        "ties",
        "ratio",
        "wilsonLow",
        "wilsonHigh",
        "pValue",
        "pass",
      ])
        expect(o, `${protocol} ${k}`).toHaveProperty(k);
      expect(o.protocol).toBe(protocol);
      expect(o.ties).toBe(2);
      expect(o.n).toBe(18);
      expect(Number(o.wilsonLow)).toBeLessThan(Number(o.ratio));
      expect(Number(o.wilsonHigh)).toBeGreaterThan(Number(o.ratio));
    }
  });

  it("AC-07-26 eval:baseline Mock: ① 외부 호스트 요청 0 ② 같은 입력 2회 정리 HTML 바이트 동일 ③ 이미지 0장 픽스처는 재요청 2회 후 제외(리포트 제외 수 1) ④ 프롬프트에 appendix 포함·잠금 해시 등록", async () => {
    const out1 = tmp();
    const out2 = tmp();
    const args = [
      "-s",
      "eval:baseline",
      "--mode",
      "mock",
      "--cases",
      "GS-01,GS-02",
      "--fixture",
      "baseline-external",
    ];
    const a = await run("pnpm", [...args, "--out", out1], ROOT, ENV);
    const b = await run("pnpm", [...args, "--out", out2], ROOT, ENV);
    expect(a.code, a.out.slice(-1000)).toBe(0);
    expect(b.code).toBe(0);
    const repA = JSON.parse(readFileSync(join(out1, "report.json"), "utf8")) as {
      externalRequests: number;
      excluded: number;
      prompts: string[];
    };
    expect(repA.externalRequests).toBe(0);
    for (const f of readdirSync(out1).filter((x) => x.endsWith(".html")))
      expect(readFileSync(join(out1, f)).equals(readFileSync(join(out2, f))), f).toBe(true);
    const c = await run(
      "pnpm",
      [
        "-s",
        "eval:baseline",
        "--mode",
        "mock",
        "--cases",
        "GS-03",
        "--fixture",
        "baseline-no-images",
        "--out",
        tmp(),
      ],
      ROOT,
      ENV,
    );
    expect(c.out).toMatch(/excluded[":\s]+1/);
    const appendix = readFileSync(join(ROOT, "eval/blind/baseline_assets_appendix.md"), "utf8");
    expect(repA.prompts.every((p) => p.includes(appendix.trim().slice(0, 200)))).toBe(true);
    const locked = readFileSync(join(ROOT, "config/lock/locked-hashes.json"), "utf8");
    expect(locked).toContain("eval/blind/baseline_assets_appendix.md");
  });

  it("AC-07-03 eval:golden --smoke는 8케이스 × 1회(GS-01·05·09·13·17·21·25·29), 7.2.7 리포트 저장, 합격선·회귀 판정과 실패 지표 목록 출력", async () => {
    const out = tmp();
    const r = await run(
      "pnpm",
      ["-s", "eval:golden", "--mode", "mock", "--smoke", "--out", out],
      ROOT,
      ENV,
    );
    expect([0, 1]).toContain(r.code);
    const f = readdirSync(out).filter((x) => x.endsWith(".json"));
    expect(f.length).toBe(1);
    const rep = JSON.parse(readFileSync(join(out, f[0] ?? ""), "utf8")) as {
      runsPlanned: number;
      cases: { id: string; runs: unknown[] }[];
      verdict: { thresholds: string; regression: string; failures: unknown[] };
    };
    expect(rep.runsPlanned).toBe(8);
    expect(rep.cases.map((c) => c.id)).toEqual([
      "GS-01",
      "GS-05",
      "GS-09",
      "GS-13",
      "GS-17",
      "GS-21",
      "GS-25",
      "GS-29",
    ]);
    for (const c of rep.cases) expect(c.runs.length).toBe(1);
    expect(r.out).toMatch(/thresholds: (PASS|FAIL)/);
    expect(r.out).toMatch(/regression: (PASS|FAIL|NO_BASELINE)/);
    expect(r.out).toMatch(/failures: \d+/);
  });
});
