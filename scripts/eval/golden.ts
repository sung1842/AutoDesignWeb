// pnpm eval:golden --mode mock|live [--smoke] [--scenario mixed] [--out <dir>] [--mock-cost-per-job <usd>]
// 07장 7.2.1 골든 실행기: 32케이스 × job_seed 0,1,2(스모크 8 × 1) 순차 실행 → eval/reports/<reportId>.json(7.2.7).
// eval 잡 = 시스템 eval 사용자(is_internal)의 프로젝트, config_snapshot.purpose='eval' → llm_calls.purpose='eval'(T-21, ASM-171 ②).
// 예산(06장 6.10.3): 잡 시작 전 spend_eval_run()+잡 추정 > EVAL_RUN_BUDGET_USD(또는 월 > EVAL_MONTHLY_BUDGET_USD)면 중단(ASM-186).
// 종료 코드: 완주 0(합격 판정은 release:check G2), 예산 중단 1, 실행 불가 2.
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createDbPort, q, type DbPort } from "../../packages/db/src/index.js";
import { assertLiveReady, loadModels, loadProcessors } from "../../packages/llm/src/index.js";
import { parse as parseYaml } from "yaml";
import { thresholdNumber } from "../../packages/config/src/index.js";
import { computeMetrics, verdictOf, type CaseRuns } from "./golden-metrics.js";

const ROOT = resolve(import.meta.dirname, "../..");
const AXES = ["expression", "temperature", "shape", "density", "depth"] as const;
const SMOKE = ["GS-01", "GS-05", "GS-09", "GS-13", "GS-17", "GS-21", "GS-25", "GS-29"];
/** 06장 6.10.3 기본값(T-21). */
const EVAL_DEFAULTS = { run: 30, month: 60 } as const;
const EVAL_EMAIL = "eval-golden@tastefit.invalid";

type Obj = Record<string, unknown>;
export interface GoldenCase {
  id: string;
  kind?: string;
  purpose: string;
  persona: { thetaStar: Record<string, number> };
  brand: Obj & { name: string };
  expected: Obj & { typeId: string; muRef?: Record<string, number> | null };
  answers?: unknown;
}

function arg(a: string[], k: string): string | undefined {
  const i = a.indexOf(k);
  return i >= 0 ? a[i + 1] : undefined;
}
const num = (v: string | undefined, d: number): number => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) ? n : d;
};

function loadCases(): GoldenCase[] {
  const dir = join(ROOT, "data/golden");
  return readdirSync(dir)
    .filter((f) => /^GS-\d\d\.json$/.test(f))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as GoldenCase);
}

const rows = async (db: DbPort, sql: string, p: unknown[] = []): Promise<Obj[]> =>
  (await db.withService((tx) => q(tx, sql, p))).rows as Obj[];

/** 시스템 eval 사용자(auth shim + users, is_internal=true). 있으면 재사용. */
async function evalUser(db: DbPort): Promise<string> {
  const ex = await rows(db, "select id from auth.users where email = $1", [EVAL_EMAIL]);
  const id = ex[0]?.id ? String(ex[0].id) : randomUUID();
  if (!ex[0])
    await rows(db, "insert into auth.users (id, email) values ($1, $2)", [id, EVAL_EMAIL]);
  await rows(
    db,
    `insert into users (id, is_internal) values ($1, true)
     on conflict (id) do update set is_internal = true, status = 'active'`,
    [id],
  );
  return id;
}

async function spendEval(db: DbPort, sinceIso: string | null): Promise<number> {
  const r = await rows(
    db,
    sinceIso
      ? "select coalesce(sum(cost_usd), 0)::float8 c from llm_calls where purpose = 'eval' and started_at >= $1"
      : "select coalesce(sum(cost_usd), 0)::float8 c from llm_calls where purpose = 'eval' and date_trunc('month', kst_day(started_at)) = date_trunc('month', kst_day(now()))",
    sinceIso ? [sinceIso] : [],
  );
  return Number(r[0]?.c ?? 0);
}

/**
 * --mock-cost-per-job(mock 전용, ASM-171 ①): 잡이 끝난 뒤 그 잡의 정상 호출(status=ok)에 원가를 균등 배분해
 * 합이 정확히 c가 되게 한다(나머지는 마지막 호출). 예산 예약·cap 판정은 실행 중 실제 Mock 원가로 이미 끝났다.
 */
async function applyMockCost(db: DbPort, jobId: string, c: number): Promise<void> {
  const calls = await rows(
    db,
    "select id from llm_calls where job_id = $1 and status = 'ok' order by started_at, created_at",
    [jobId],
  );
  await rows(db, "update llm_calls set cost_usd = 0 where job_id = $1", [jobId]);
  if (calls.length) {
    const unit = Math.floor((c / calls.length) * 1e5) / 1e5;
    const last = Math.round((c - unit * (calls.length - 1)) * 1e5) / 1e5;
    await rows(db, "update llm_calls set cost_usd = $2 where id = any($1::uuid[])", [
      calls.slice(0, -1).map((x) => x.id),
      unit,
    ]);
    await rows(db, "update llm_calls set cost_usd = $2 where id = $1", [
      calls[calls.length - 1]?.id,
      last,
    ]);
  }
  await rows(
    db,
    "update generation_jobs set cost_usd = (select coalesce(sum(cost_usd), 0) from llm_calls where job_id = $1) where id = $1",
    [jobId],
  );
}

interface RunOut {
  seed: number;
  jobId: string;
  status: string;
  exposed: Obj[];
  costUsd: number;
  firstExposeS: number | null;
  allExposeS: number | null;
}

/** 잡 1개의 리포트 행(7.2.7 cases.runs) + 지표 계산용 원자료. */
async function collect(db: DbPort, jobId: string, seed: number): Promise<RunOut & { raw: Obj }> {
  const job = (await rows(db, "select * from generation_jobs where id = $1", [jobId]))[0] ?? {};
  const ms = await rows(
    db,
    `select m.variant, m.is_fallback, m.created_at, c.quality_report, c.layout_tree, c.render_hash
       from mockups m join candidates c on c.id = m.candidate_id where m.job_id = $1 order by m.created_at, m.variant`,
    [jobId],
  );
  const cands = await rows(
    db,
    "select id, variant, slot, origin, round, schema_valid, quality_report from candidates where job_id = $1 order by slot, created_at",
    [jobId],
  );
  const calls = await rows(
    db,
    "select role, call_kind, status, candidate_id from llm_calls where job_id = $1 order by started_at, created_at",
    [jobId],
  );
  const q0 = Date.parse(String(job.queued_at ?? ""));
  const ts = ms.map((m) => Date.parse(String(m.created_at))).sort((a, b) => a - b);
  const sec = (t: number | undefined): number | null =>
    t === undefined || Number.isNaN(q0) ? null : Math.round(((t - q0) / 1000) * 10) / 10;
  const exposed = ms.map((m) => {
    const r = (m.quality_report ?? {}) as Obj;
    const hard = Array.isArray(r.hard) ? (r.hard as { status?: string }[]) : [];
    const lint = (r.lint ?? {}) as { error?: unknown[]; warn?: unknown[] };
    const v = ((r.taste as { v?: number[] } | undefined)?.v ?? []) as number[];
    return {
      variant: String(m.variant),
      tm: typeof r.tasteMatch === "number" ? r.tasteMatch : null,
      sFree: typeof r.sFree === "number" ? r.sFree : null,
      harmony: typeof r.harmony === "number" ? r.harmony : null,
      lint: { error: lint.error?.length ?? 0, warn: lint.warn?.length ?? 0 },
      gates: hard.length && hard.every((h) => h.status === "pass") ? "PASS" : "FAIL",
      fallback: m.is_fallback === true,
      v: Object.fromEntries(AXES.map((k, i) => [k, Number(v[i] ?? 0)])),
    };
  });
  return {
    seed,
    jobId,
    status: String(job.status ?? "failed"),
    exposed,
    costUsd: Number(job.cost_usd ?? 0),
    firstExposeS: sec(ts[0]),
    allExposeS: ts.length >= 3 ? sec(ts[2]) : null,
    raw: { job, mockups: ms, cands, calls },
  };
}

function gitCommit(): string {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return "0000000";
  }
}
const sha256File = (p: string): string =>
  createHash("sha256")
    .update(readFileSync(join(ROOT, p)))
    .digest("hex");

async function main(): Promise<number> {
  const a = process.argv.slice(2);
  const mode = arg(a, "--mode") ?? "mock";
  if (mode !== "mock" && mode !== "live") {
    process.stderr.write("eval:golden: --mode mock|live\n");
    return 2;
  }
  const scenario = arg(a, "--scenario") ?? "mixed";
  const outDir = resolve(arg(a, "--out") ?? join(ROOT, "eval/reports"));
  const mockCost = arg(a, "--mock-cost-per-job");
  const costPerJob = mockCost !== undefined ? Number(mockCost) : null;
  if (costPerJob !== null && (mode !== "mock" || !(costPerJob >= 0))) {
    process.stderr.write("eval:golden: --mock-cost-per-job는 mock 전용, 0 이상\n");
    return 2;
  }
  const runBudget = num(process.env.EVAL_RUN_BUDGET_USD, EVAL_DEFAULTS.run);
  const monthBudget = num(process.env.EVAL_MONTHLY_BUDGET_USD, EVAL_DEFAULTS.month);
  const models = loadModels(
    process.env.MODELS_CONFIG_PATH ? resolve(process.env.MODELS_CONFIG_PATH) : undefined,
  );
  // 0단계 컴플라이언스(06장 6.15, ASM-177 ②): 모든 역할의 processor_id(1차·폴백)가 processors.yaml에 있어야 한다.
  // 실패면 리포트·LLM 호출 없이 종료 1. live는 아래에서 승인 검사(assertLiveReady)까지 본다
  let procs = loadProcessors(models);
  if (procs.size === 0)
    procs = new Map(
      (
        (parseYaml(readFileSync(join(ROOT, "legal/processors.yaml"), "utf8")) as
          { id: string }[] | null) ?? []
      ).map((x) => [x.id, x]),
    );
  const unknownProc = Object.entries(models.roles).flatMap(([role, r]) =>
    [r.primary, ...r.fallbacks]
      .filter((e) => !procs.has(e.processor_id))
      .map((e) => `${role}:${e.processor_id}`),
  );
  if (unknownProc.length) {
    process.stdout.write(
      `REJECT(compliance): processors.yaml에 없는 공급자 ${unknownProc.join(", ")}\n`,
    );
    return 1;
  }
  if (mode === "live") {
    // live 공급자 어댑터는 승인 공급자 확정 뒤(BLK-027). 승인 검사부터 실패하면 여기서 끝난다
    try {
      assertLiveReady(models);
    } catch (e) {
      process.stderr.write(`eval:golden live 불가: ${(e as Error).message}\n`);
      return 2;
    }
    process.stderr.write("eval:golden live: 공급자 어댑터 미구현(BLK-027)\n");
    return 2;
  }
  const url = process.env.DATABASE_URL_DIRECT;
  if (!url) {
    process.stderr.write("eval:golden: DATABASE_URL_DIRECT 필요\n");
    return 2;
  }
  process.env.LLM_MODE = "mock";
  process.env.JUDGE_VISION_MODE ??= "log";
  const all = loadCases();
  const cases = a.includes("--smoke") ? all.filter((c) => SMOKE.includes(c.id)) : all;
  const seeds = a.includes("--smoke") ? [0] : [0, 1, 2];
  const runsPlanned = cases.length * seeds.length;
  // 잡 하나의 추정 원가: mock 픽스처면 그 값, 아니면 잡 상한(generation.costGuard.capUsd)
  const estJob = costPerJob ?? thresholdNumber("generation.costGuard.capUsd");

  const db = createDbPort(url);
  const { configSnapshot } = await import("../../apps/web/src/server/generations.js");
  const { processBrand } = await import("../../apps/web/src/server/brief.js");
  const { brandHash } = await import("../../apps/web/src/server/projects.js");
  const worker = await import("../../apps/worker/src/jobs/generation.js");
  const harness = await worker.openPipelineHarness();
  const t0 = new Date().toISOString();
  const out: CaseRuns[] = [];
  let runsCompleted = 0;
  let abortReason: string | null = null;
  try {
    const uid = await evalUser(db);
    // 이전 실행이 중간에 끊겨 남은 eval 잡(queued·running)은 취소로 닫는다(사용자당 진행 잡 1개 제약)
    await rows(
      db,
      "update generation_jobs set status = 'canceled', finished_at = now() where owner_id = $1 and status in ('queued','running')",
      [uid],
    );
    outer: for (const c of cases) {
      const runs: CaseRuns["runs"] = [];
      out.push({ case: c, runs });
      for (const seed of seeds) {
        const spentRun = await spendEval(db, t0);
        const spentMonth = await spendEval(db, null);
        if (spentRun + estJob > runBudget + 1e-9 || spentMonth + estJob > monthBudget + 1e-9) {
          abortReason = "EVAL_BUDGET_EXCEEDED";
          break outer;
        }
        // 운영 경로와 같은 브랜드 처리(정규화·PII·남용 판정). 거부되면 잡 없이 실패 실행으로 기록
        const made = await db.withService(async (tx) => {
          let brand: Obj;
          try {
            brand = (await processBrand(tx, c.purpose as never, c.brand as never)).brand as Obj;
          } catch (e) {
            return { error: (e as { code?: string }).code ?? "VALIDATION_FAILED" };
          }
          const name = String(brand.name);
          const p = await q(
            tx,
            `insert into projects (owner_id, result_id, taste_snapshot, purpose, brand, brand_hash, title)
             values ($1, null, $2, $3, $4, $5, $6) returning id`,
            [
              uid,
              JSON.stringify({
                taxonomy_version: "golden",
                mu: Object.fromEntries(AXES.map((k) => [k, c.persona.thetaStar[k] ?? 0.5])),
                sigma: Object.fromEntries(AXES.map((k) => [k, 0.1])),
                kappa: 0,
                insensitive_axes: [],
                type_id: c.expected.typeId,
                anchor_override_type_id: null,
              }),
              c.purpose,
              JSON.stringify(brand),
              brandHash(name),
              Array.from(name).slice(0, 60).join(""),
            ],
          );
          const j = await q(
            tx,
            `insert into generation_jobs (project_id, owner_id, kind, job_seed, status, phase, idempotency_key, request_id, config_snapshot)
             values ($1, $2, 'initial', $3, 'queued', 'queued', $4, $5, $6) returning id`,
            [
              p.rows[0]?.id,
              uid,
              seed,
              `eval_${randomUUID()}`,
              `eval-${c.id}-${seed}`,
              JSON.stringify({ ...configSnapshot(scenario), purpose: "eval", evalCaseId: c.id }),
            ],
          );
          return { jobId: String(j.rows[0]?.id) };
        });
        if ("error" in made) {
          runs.push({
            seed,
            jobId: "00000000-0000-0000-0000-000000000000",
            status: `rejected:${made.error}`,
            exposed: [],
            costUsd: 0,
            firstExposeS: null,
            allExposeS: null,
            raw: {},
          });
          runsCompleted++;
          continue;
        }
        await worker.runGenerationJob({ db, harness }, made.jobId);
        if (costPerJob !== null) await applyMockCost(db, made.jobId, costPerJob);
        runs.push(await collect(db, made.jobId, seed));
        runsCompleted++;
        process.stdout.write(`eval:golden ${c.id}/${seed} ${runs[runs.length - 1]?.status}\n`);
      }
    }
    const evalSpendUsd = Math.round((await spendEval(db, t0)) * 1e5) / 1e5;
    const metrics = computeMetrics(out);
    const verdict = verdictOf(metrics, out, runsCompleted < runsPlanned);
    const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const roles = Object.fromEntries(
      (["gen_layout", "gen_copy", "judge_vision"] as const).map((r) => [
        r,
        {
          model: "mock-" + (r === "judge_vision" ? "vision" : "page"),
          promptVersion: `${models.roles[r].prompt.id}@v${models.roles[r].prompt.version}`,
        },
      ]),
    );
    const reportId = `${day}-${roles.gen_layout?.promptVersion}-rev${models.revision}-${randomUUID().slice(0, 8)}`;
    const report = {
      reportId,
      commit: gitCommit(),
      thresholdsSha256: sha256File("config/thresholds.json"),
      modelsRevision: models.revision,
      mode,
      scenario,
      runsPlanned,
      runsCompleted,
      abortReason,
      evalSpendUsd,
      roles,
      metrics,
      cases: out.map((x) => ({
        id: x.case.id,
        runs: x.runs.map((r) => ({
          seed: r.seed,
          jobId: r.jobId,
          status: r.status,
          exposed: r.exposed,
          costUsd: r.costUsd,
          firstExposeS: r.firstExposeS,
          allExposeS: r.allExposeS,
        })),
      })),
      verdict,
    };
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, `${reportId}.json`), `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(
      `eval:golden: ${join(outDir, `${reportId}.json`)} runs ${runsCompleted}/${runsPlanned} spend ${evalSpendUsd}\n` +
        `thresholds: ${verdict.thresholds}\nregression: ${verdict.regression}\nfailures: ${verdict.failures.length}\n` +
        verdict.failures
          .map(
            (f) =>
              `  - ${f.metric}: ${JSON.stringify(f.value)} (limit ${JSON.stringify(f.limit)})\n`,
          )
          .join(""),
    );
    return abortReason ? 1 : 0;
  } finally {
    await harness.close();
    await db.close();
  }
}

main().then(
  (c) => process.exit(c),
  (e: unknown) => {
    process.stderr.write(`eval:golden 실패: ${(e as Error).stack ?? String(e)}\n`);
    process.exit(2);
  },
);
