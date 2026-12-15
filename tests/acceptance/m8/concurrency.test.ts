// M8 수용 테스트: 동시 생성 10건(06장 AC-06-37 = 07장 TC-C-02, 같은 파일 T-08).
// 실제 워커 프로세스(apps/worker/src/main.ts, 머신 1대)를 MockProvider 고정 지연 20s로 띄우고 web API로 10건을 동시에 요청한다.
// 테스트별 타임아웃 상한(180s) 안에서 끝나도록 관찰 구간을 여러 it으로 나눈다(같은 파일 안 순차 실행, ASM-200).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getThresholds } from "../../../packages/config/src/index.js";
import { openPipe, BRAND, type Jar, type Pipe } from "../_support/pipe.js";
import { ROOT } from "../_support/sh.js";

const DB = "tastefit_m8conc";
const URL_ = `postgres://tastefit_app:tastefit_app@127.0.0.1:54322/${DB}`;
const N = 10;
/** MVP 실효 상한 = min(GEN_MAX_CONCURRENT_JOBS, 머신 수 × WORKER_GEN_CONCURRENCY), 머신 1대(06장 6.9, R-16).
 *  값은 .env.example의 WORKER_GEN_CONCURRENCY(06장 env 표 기본값)에서 읽는다. */
const EFFECTIVE = Number(
  /^WORKER_GEN_CONCURRENCY=(\d+)/m.exec(readFileSync(join(ROOT, ".env.example"), "utf8"))?.[1] ??
    "NaN",
);
const TERMINAL = ["succeeded", "partial", "fallback", "failed", "canceled"];
const WAIT_SLICE_MS = 165_000;

let P: Pipe;
let worker: ChildProcess | null = null;
const jobs: { jobId: string; jar: Jar }[] = [];
/** 1초 표본: 동시 running 수, 잡별 queuePosition. */
const samples: {
  running: number;
  pos: Record<string, number | null>;
  status: Record<string, string>;
}[] = [];
let sampler: NodeJS.Timeout | null = null;

beforeAll(async () => {
  P = await openPipe(DB);
});
afterAll(async () => {
  if (sampler) clearInterval(sampler);
  worker?.kill("SIGTERM");
  await P?.close();
});

async function sample(): Promise<void> {
  const rows = await P.rows("select id, status from generation_jobs where id = any($1::uuid[])", [
    jobs.map((j) => j.jobId),
  ]);
  const status = Object.fromEntries(rows.map((r) => [String(r.id), String(r.status)]));
  const pos: Record<string, number | null> = {};
  for (const j of jobs) {
    const v = await P.call(j.jar, "GET", `/api/generations/${j.jobId}`);
    pos[j.jobId] = (v.body.queuePosition as number | null | undefined) ?? null;
  }
  samples.push({ running: rows.filter((r) => r.status === "running").length, pos, status });
}
const allDone = (): boolean => {
  const last = samples[samples.length - 1];
  return !!last && jobs.every((j) => TERMINAL.includes(last.status[j.jobId] ?? ""));
};
async function waitSlice(): Promise<void> {
  const t0 = Date.now();
  while (!allDone() && Date.now() - t0 < WAIT_SLICE_MS)
    await new Promise((r) => setTimeout(r, 1000));
}

describe("AC-06-37 동시 생성 10건(TC-C-02)", () => {
  it("AC-06-37 ① 10명이 동시에 생성 요청 → 전원 202·대기 순번 1..10, 워커(지연 20s) 시작", async () => {
    const made = await Promise.all(
      Array.from({ length: N }, async () => {
        const u = await P.user();
        const p = await P.call(u.jar, "POST", "/api/projects", {
          resultId: u.resultId,
          purpose: "local_business",
          brand: BRAND,
          useSampleContent: false,
        });
        expect(p.status).toBe(201);
        return { jar: u.jar, projectId: String(p.body.projectId) };
      }),
    );
    const res = await Promise.all(
      made.map((m) =>
        P.call(
          m.jar,
          "POST",
          `/api/projects/${m.projectId}/generations`,
          { kind: "initial" },
          {
            "idempotency-key": `k_${randomUUID()}`,
          },
        ),
      ),
    );
    for (const [i, r] of res.entries()) {
      expect(r.status).toBe(202);
      jobs.push({ jobId: String(r.body.jobId), jar: (made[i] as { jar: Jar }).jar });
    }
    await sample();
    const first = samples[0]?.pos ?? {};
    expect(Object.values(first).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual(
      Array.from({ length: N }, (_, i) => i + 1),
    );
    worker = spawn("pnpm", ["exec", "tsx", join(ROOT, "apps/worker/src/main.ts")], {
      cwd: ROOT,
      env: {
        ...process.env,
        DATABASE_URL_DIRECT: URL_,
        DATABASE_URL_POOLED: URL_,
        STACK_PROFILE: "native",
        LLM_MODE: "mock",
        MOCK_LLM_LATENCY_MS: "20000",
        MOCK_LLM_SCENARIO: "ok",
        GEN_MAX_CONCURRENT_JOBS: String(EFFECTIVE),
        WORKER_GEN_CONCURRENCY: String(EFFECTIVE),
      },
      stdio: "ignore",
    });
    sampler = setInterval(() => void sample().catch(() => undefined), 1000);
  });

  it("AC-06-37 ② 관찰 구간 1", async () => {
    await waitSlice();
  });
  it("AC-06-37 ③ 관찰 구간 2", async () => {
    await waitSlice();
  });
  it("AC-06-37 ④ 관찰 구간 3", async () => {
    await waitSlice();
  });
  it("AC-06-37 ⑤ 관찰 구간 4", async () => {
    await waitSlice();
  });

  it("AC-06-37 ⑥ 전원 완료, 동시 running ≤ 실효 상한 2, 잡별 대기 순번 단조 감소, 최대 대기 ≤ perf.queueWaitMaxSec(2 × p95)", async () => {
    if (sampler) clearInterval(sampler);
    await sample();
    expect(allDone()).toBe(true);
    const last = samples[samples.length - 1];
    for (const j of jobs)
      expect(["succeeded", "partial", "fallback"]).toContain(last?.status[j.jobId]);
    expect(Math.max(...samples.map((s) => s.running))).toBeLessThanOrEqual(EFFECTIVE);
    for (const j of jobs) {
      const seq = samples
        .map((s) => s.pos[j.jobId])
        .filter((x): x is number => typeof x === "number");
      for (let i = 1; i < seq.length; i++) expect(seq[i]).toBeLessThanOrEqual(seq[i - 1] ?? 0);
    }
    const waits = await P.rows(
      "select extract(epoch from (started_at - queued_at))::float8 w from generation_jobs where id = any($1::uuid[])",
      [jobs.map((j) => j.jobId)],
    );
    const perf = getThresholds().perf as { queueWaitMaxSec: number; latencyP95Sec: number };
    expect(Math.max(...waits.map((r) => Number(r.w)))).toBeLessThanOrEqual(perf.queueWaitMaxSec);
  });
});
