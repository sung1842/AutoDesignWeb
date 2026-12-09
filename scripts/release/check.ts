// pnpm release:check — 07장 7.11.2 출시 게이트(G1~G7) 판정, 09장 9.9.1 종료 코드 0/1/2/3, reports/release-check.json.
// 인자(ASM-197): --results <json> 단계 결과 주입(주입 단계는 실행 안 함) · --omit <id> 보고 제외(메타 테스트)
//   · --blocked <BLOCKED.md> · --out <path> · --golden-live-report <path>
// 하위 호환(ASM-171 ④): --stage G2 --golden-report <file> = 골든 리포트 1개만 판정(0/1).
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  gateStatus,
  judge,
  readBlocked,
  type Policy,
  type Status,
  type StepResult,
} from "./judge.js";
import { deferCondition, judgeGoldenReport, ROOT, runStep, tempBundles } from "./steps.js";

function arg(a: string[], k: string): string | undefined {
  const i = a.indexOf(k);
  return i >= 0 ? a[i + 1] : undefined;
}
const args = (a: string[], k: string): string[] =>
  a.flatMap((x, i) => (x === k && a[i + 1] ? [a[i + 1] as string] : []));

/** 게이트 증거(07장 7.11.2 "증거" 열). */
const GATE_EVIDENCE: Record<string, string> = {
  G1: "CI 실행 ID 3개(reports/ci-runs.json)",
  G2: "eval/reports/*.json, sim/reports/*.json",
  G3: "Lighthouse CI, k6, 골든 리포트",
  G4: "axe 리포트, 수동 체크",
  G5: "Playwright 리포트, 수동 체크",
  G6: "테스트 리포트, 체크리스트",
  G7a: "eval/blind/reports/*",
  G7b: "eval/blind/reports/*",
  G7c: "release/usability/R2.md",
};

function gitSha(): string {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return "0000000";
  }
}

function main(): number {
  const a = process.argv.slice(2);
  if (arg(a, "--stage") === "G2") {
    const p = arg(a, "--golden-report");
    if (!p) {
      process.stderr.write("release:check G2: --golden-report <file> 필요\n");
      return 1;
    }
    const o = judgeGoldenReport(p);
    process.stdout.write(
      `${o.status === "pass" ? "" : `G2 FAIL: ${o.evidence}\n`}release:check G2 ${o.evidence.split(":")[0]}: ${o.status === "pass" ? "PASS" : "FAIL"}\n`,
    );
    return o.status === "pass" ? 0 : 1;
  }
  const policy = JSON.parse(readFileSync(join(ROOT, "config/test-policy.json"), "utf8")) as Policy;
  const blocked = resolve(arg(a, "--blocked") ?? join(ROOT, "BLOCKED.md"));
  const out = resolve(arg(a, "--out") ?? join(ROOT, "reports/release-check.json"));
  const resultsPath = arg(a, "--results");
  const injected = resultsPath
    ? (JSON.parse(readFileSync(resultsPath, "utf8")) as Record<
        string,
        { status: Status; blockedBy?: string | null; evidence?: string }
      >)
    : {};
  const omit = new Set(args(a, "--omit"));
  const blks = readBlocked(blocked);
  const gateOf = new Map(policy.steps.map(([id, g]) => [id, g]));
  const goldenLive = arg(a, "--golden-live-report");

  const reported: StepResult[] = [];
  for (const [id, gate] of policy.steps) {
    if (omit.has(id)) continue;
    const inj = injected[id];
    if (inj) {
      reported.push({
        id,
        gate,
        status: inj.status,
        blockedBy: inj.blockedBy ?? null,
        evidence: inj.evidence ?? "주입(--results)",
      });
      continue;
    }
    const t0 = Date.now();
    const o = runStep(id, {
      blks,
      ...(goldenLive ? { goldenLiveReport: resolve(goldenLive) } : {}),
    });
    reported.push({
      id,
      gate,
      status: o.status,
      blockedBy: o.blockedBy ?? null,
      evidence: o.evidence,
    });
    process.stdout.write(
      `${o.status.padEnd(10)} ${id} (${Math.round((Date.now() - t0) / 1000)}s)\n`,
    );
  }
  // 카탈로그 밖 주입 단계도 그대로 보고한다(판정에서 1)
  for (const [id, inj] of Object.entries(injected))
    if (!gateOf.has(id) && !omit.has(id))
      reported.push({
        id,
        gate: "?",
        status: inj.status,
        blockedBy: inj.blockedBy ?? null,
        evidence: inj.evidence ?? "주입(--results)",
      });

  const j = judge(policy, reported, blks, deferCondition);
  const gates = [...new Set(policy.steps.map(([, g]) => g))].map((g) => {
    const ss = j.steps.filter((s) => s.gate === g);
    return {
      id: g,
      status: gateStatus(ss),
      steps: ss.map((s) => s.id),
      evidence: GATE_EVIDENCE[g] ?? "",
    };
  });
  const report = {
    gitSha: gitSha(),
    generatedAt: new Date().toISOString(),
    exitCode: j.exitCode,
    llmMode: process.env.LLM_MODE ?? "mock",
    stackProfile: process.env.STACK_PROFILE ?? "",
    gates,
    steps: j.steps,
    tempBundles: tempBundles(),
    problems: j.problems,
  };
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  for (const p of j.problems) process.stdout.write(`PROBLEM ${p}\n`);
  for (const g of gates) process.stdout.write(`${g.id}: ${g.status}\n`);
  process.stdout.write(`release:check: exit ${j.exitCode} (${out})\n`);
  return j.exitCode;
}

process.exitCode = main();
