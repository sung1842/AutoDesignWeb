// pnpm release:check — 07장 출시 게이트. M8 전체 구현 전에는 `--stage G2 --golden-report <file>`만 둔다(ASM-171 ④).
// G2(골든): runsCompleted < runsPlanned(예산 중단 등) 또는 verdict.thresholds = FAIL이면 종료 코드 1.
// 다른 단계·인자 없음 = 종료 코드 1(M8 산출물, 09장 9.4.10).
import { existsSync, readFileSync } from "node:fs";

interface Report {
  reportId?: string;
  runsPlanned?: number;
  runsCompleted?: number;
  abortReason?: string | null;
  verdict?: { thresholds?: string; regression?: string; failures?: unknown[] };
}

function arg(a: string[], k: string): string | undefined {
  const i = a.indexOf(k);
  return i >= 0 ? a[i + 1] : undefined;
}

function g2(path: string): number {
  if (!existsSync(path)) {
    process.stderr.write(`release:check G2: 리포트 없음 ${path}\n`);
    return 1;
  }
  const r = JSON.parse(readFileSync(path, "utf8")) as Report;
  const problems: string[] = [];
  if (typeof r.runsPlanned !== "number" || typeof r.runsCompleted !== "number")
    problems.push("runsPlanned·runsCompleted 없음");
  else if (r.runsCompleted < r.runsPlanned)
    problems.push(
      `runsCompleted ${r.runsCompleted} < runsPlanned ${r.runsPlanned}(${r.abortReason ?? "-"})`,
    );
  if (r.verdict?.thresholds !== "PASS")
    problems.push(`verdict.thresholds ${r.verdict?.thresholds ?? "-"}`);
  if (r.verdict?.regression === "FAIL") problems.push("verdict.regression FAIL");
  for (const p of problems) process.stdout.write(`G2 FAIL: ${p}\n`);
  process.stdout.write(
    `release:check G2 ${r.reportId ?? "?"}: ${problems.length ? "FAIL" : "PASS"}\n`,
  );
  return problems.length ? 1 : 0;
}

function main(): number {
  const a = process.argv.slice(2);
  const stage = arg(a, "--stage");
  if (stage === "G2") {
    const p = arg(a, "--golden-report");
    if (!p) {
      process.stderr.write("release:check G2: --golden-report <file> 필요\n");
      return 1;
    }
    return g2(p);
  }
  process.stderr.write("release:check: --stage G2만 구현됨(나머지는 M8 산출물, 09장 9.4.10)\n");
  return 1;
}

process.exitCode = main();
