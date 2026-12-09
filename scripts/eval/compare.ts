// pnpm eval:compare --baseline <파일|reportId> --candidate <파일|reportId> [--finalize --eval-set <id>]
// 06장 6.15 4·5단계(ASM-177 ①): 07장 7.2.8 자동 판정(thresholds·regression·schema_error_rate·cost_ratio·p95_ratio)과
// 0단계 compliance(MODELS_CONFIG_PATH 공급자 ∈ processors.yaml), --finalize면 eval_judgments(candidate/baseline)로 blind_wilson_lb.
// 출력 = 6.15 JSON(stdout 마지막 블록). REJECT면 종료 1. finalize 전 자동 판정만 통과면 verdict "PENDING_BLIND"(ASM-192).
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { thresholdNumber } from "../../packages/config/src/index.js";
import { createDbPort, q } from "../../packages/db/src/index.js";
import { loadModels, loadProcessors } from "../../packages/llm/src/index.js";
import { tally, wilson } from "./stats.js";

const ROOT = resolve(import.meta.dirname, "../..");
type Obj = Record<string, unknown>;
interface Check {
  id: string;
  pass: boolean;
  value?: number;
  limit?: number;
  n?: number;
  ties_excluded?: number;
}

function arg(a: string[], k: string): string | undefined {
  const i = a.indexOf(k);
  return i >= 0 ? a[i + 1] : undefined;
}
function loadReport(ref: string): Obj {
  const p = existsSync(ref) ? ref : join(ROOT, "eval/reports", `${ref}.json`);
  return JSON.parse(readFileSync(p, "utf8")) as Obj;
}
const metric = (r: Obj, k: string, f: string): number =>
  Number(((r.metrics as Record<string, Obj> | undefined)?.[k] ?? {})[f] ?? NaN);
const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;

/** 0단계: 후보 설정(models.yaml)의 공급자가 processors.yaml에 있는가. */
function compliance(): Check {
  try {
    const m = loadModels(
      process.env.MODELS_CONFIG_PATH ? resolve(process.env.MODELS_CONFIG_PATH) : undefined,
    );
    let procs = loadProcessors(m);
    if (procs.size === 0)
      procs = new Map(
        (
          (parseYaml(readFileSync(join(ROOT, "legal/processors.yaml"), "utf8")) as
            { id: string }[] | null) ?? []
        ).map((x) => [x.id, x]),
      );
    const ok = Object.values(m.roles).every((r) =>
      [r.primary, ...r.fallbacks].every((e) => procs.has(e.processor_id)),
    );
    return { id: "compliance", pass: ok };
  } catch {
    return { id: "compliance", pass: false };
  }
}

async function blind(setId: string): Promise<Check> {
  const url = process.env.DATABASE_URL_DIRECT;
  if (!url) return { id: "blind_wilson_lb", pass: false };
  const db = createDbPort(url);
  try {
    const rows = (
      await db.withService((tx) =>
        q(tx, "select left_ref, right_ref, chosen from eval_judgments where eval_set_id = $1", [
          setId,
        ]),
      )
    ).rows as { left_ref: string; right_ref: string; chosen: string | null }[];
    const t = tally(rows, (ref) => ref === "candidate");
    const lb = wilson(t.wins, t.n).low;
    const limit = thresholdNumber("release.promotion.wilsonLbMin");
    return {
      id: "blind_wilson_lb",
      value: r4(lb),
      limit,
      n: t.n,
      ties_excluded: t.ties,
      pass: lb >= limit,
    };
  } finally {
    await db.close();
  }
}

async function main(): Promise<number> {
  const a = process.argv.slice(2);
  const b = arg(a, "--baseline");
  const c = arg(a, "--candidate");
  if (!b || !c) {
    process.stderr.write(
      "eval:compare --baseline <파일|reportId> --candidate <파일|reportId> [--finalize --eval-set <id>]\n",
    );
    return 2;
  }
  const base = loadReport(b);
  const cand = loadReport(c);
  const P = (k: string): number => thresholdNumber(`release.promotion.${k}`);
  const verdict = (cand.verdict ?? {}) as Obj;
  const schemaErr = 1 - metric(cand, "M3", "rate");
  const costRatio = metric(cand, "M14", "mean") / metric(base, "M14", "mean");
  const p95Ratio = metric(cand, "M15", "p95") / metric(base, "M15", "p95");
  const checks: Check[] = [
    compliance(),
    {
      id: "thresholds",
      pass: verdict.thresholds === "PASS" && cand.runsCompleted === cand.runsPlanned,
    },
    { id: "regression", pass: verdict.regression !== "FAIL" },
    {
      id: "schema_error_rate",
      value: r4(schemaErr),
      limit: P("schemaErrorMax"),
      pass: schemaErr <= P("schemaErrorMax"),
    },
    {
      id: "cost_ratio",
      value: r4(costRatio),
      limit: P("costRatioMax"),
      pass: costRatio <= P("costRatioMax"),
    },
    {
      id: "p95_ratio",
      value: r4(p95Ratio),
      limit: P("p95RatioMax"),
      pass: p95Ratio <= P("p95RatioMax"),
    },
  ];
  const reasons: string[] = checks.filter((x) => !x.pass).map((x) => x.id);
  const finalize = a.includes("--finalize");
  if (finalize) {
    const set = arg(a, "--eval-set");
    const bl = set ? await blind(set) : { id: "blind_wilson_lb", pass: false };
    checks.push(bl);
    if (!bl.pass) reasons.push("blind_wilson_lb");
    if ((bl.n ?? 0) < P("blindPairs")) reasons.push("blind_pairs");
  }
  const roles = (cand.roles ?? {}) as Record<string, Obj>;
  const changed = Object.keys(roles).find(
    (r) =>
      JSON.stringify(roles[r]) !== JSON.stringify(((base.roles ?? {}) as Record<string, Obj>)[r]),
  );
  const out = {
    verdict: reasons.length ? "REJECT" : finalize ? "PROMOTE" : "PENDING_BLIND",
    role: changed ?? null,
    baseline: { modelsRevision: base.modelsRevision ?? null, reportId: base.reportId ?? null },
    candidate: { modelsRevision: cand.modelsRevision ?? null, reportId: cand.reportId ?? null },
    checks,
    reasons: [...new Set(reasons)],
  };
  if (!compliance().pass) process.stdout.write("REJECT(compliance)\n");
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
  return out.verdict === "REJECT" ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    process.stderr.write(`eval:compare 실패: ${String(e)}\n`);
    process.exit(2);
  },
);
