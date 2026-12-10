// release:check 단계 실행기(07장 7.11.2 카탈로그 "실행" 열)와 보류 조건(temp·manual·needs_live·needs_ci).
// 실행 명령이 아직 없는 단계는 fail(근거 = 없는 명령)로 보고한다 — 보류로 숨기지 않는다.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { BUNDLES } from "../../packages/data-contracts/src/registry.js";
import { getThresholds } from "../../packages/config/src/index.js";
import { withDotenv } from "../../packages/config/src/dotenv.js";
import { bundleFiles, itemsOf, loadFile } from "../data/load.js";
import { BLOCKABLE_KIND, type Blk, type Status } from "./judge.js";

export const ROOT = join(import.meta.dirname, "../..");

/** 묶음 provenance가 temp인지(봉투·항목 provenance, 텍스트 머리말, tmp_ id). 빈 optional 묶음은 temp로 본다(B19). */
export function bundleIsTemp(id: string): boolean {
  const def = BUNDLES.find((b) => b.id === id);
  if (!def) return false;
  const files = bundleFiles(ROOT, def);
  if (files.length === 0) return !!def.optional;
  for (const f of files) {
    const lf = loadFile(ROOT, f);
    if (lf.json !== undefined) {
      const j = lf.json as { provenance?: unknown } | null;
      if (j && typeof j === "object" && !Array.isArray(j) && j.provenance === "temp") return true;
      for (const it of itemsOf(lf.json)) {
        if (it.provenance === "temp") return true;
        if (typeof it.id === "string" && it.id.startsWith("tmp_")) return true;
      }
    } else if (/^provenance:\s*["']?temp\b/m.test(lf.text ?? "")) return true;
  }
  return false;
}
export function tempBundles(): string[] {
  return BUNDLES.filter((b) => /^B\d+$/.test(b.id) && bundleIsTemp(b.id)).map((b) => b.id);
}
/** temp 보류 단계 → 데이터 묶음(카탈로그 "허용 보류" 열). data-provenance는 전체. */
const TEMP_BUNDLES: Record<string, string[]> = {
  "extractor-roundtrip": ["B18"],
  "font-budget": ["B6"],
  "asset-license-verify": ["B6", "B7"],
  "normalizer-human": ["B18"],
  "extractor-human-label": ["B13"],
  "fewshot-count": ["B19"],
  "high-risk-domains": ["B21"],
  "legal-text": ["B17"],
};
function assetRegistryTemp(): boolean {
  const p = join(ROOT, "data/assets/registry.json");
  if (!existsSync(p)) return false;
  return /"provenance"\s*:\s*"temp"/.test(readFileSync(p, "utf8"));
}

// ---- 사람 입력(manual) ----
const MANUAL_PATH = join(ROOT, "release/manual-checklist.md");
/** manual-checklist.md에서 단계 열이 이 단계인 행의 상태 열. */
function checklistStates(step: string): string[] {
  if (!existsSync(MANUAL_PATH)) return [];
  const out: string[] = [];
  for (const l of readFileSync(MANUAL_PATH, "utf8").split("\n")) {
    const c = l.split("|").map((x) => x.trim());
    // | ID | 확인 방법 | 단계 | 상태 |
    if (c.length >= 6 && c[3] === step) out.push(c[4] ?? "");
  }
  return out;
}
function nonEmptyFiles(dir: string, re: RegExp): string[] {
  const d = join(ROOT, dir);
  if (!existsSync(d)) return [];
  return readdirSync(d).filter(
    (f) => re.test(f) && statSync(join(d, f)).isFile() && statSync(join(d, f)).size > 0,
  );
}
/** 사람 입력 파일이 비어 있는지(manual 보류 조건). */
export function humanInputEmpty(step: string): boolean {
  if (step.startsWith("blind-"))
    return nonEmptyFiles("eval/blind/reports", new RegExp(step.slice(6), "i")).length === 0;
  if (step.startsWith("usability-"))
    return (
      nonEmptyFiles("release/usability", new RegExp(`^${step.slice(10)}\\.md$`, "i")).length === 0
    );
  return checklistStates(step).every((s) => s === "");
}

/** 보류 조건(07장 7.11.2 허용표 "조건" 열). */
export function deferCondition(status: Status, id: string): boolean {
  switch (status) {
    case "temp":
      if (id === "data-provenance") return tempBundles().length > 0;
      if (id === "asset-license-verify")
        return (TEMP_BUNDLES[id] ?? []).some(bundleIsTemp) || assetRegistryTemp();
      return (TEMP_BUNDLES[id] ?? []).some(bundleIsTemp);
    case "needs_live":
      return process.env.LLM_MODE !== "live";
    case "manual":
      return humanInputEmpty(id);
    case "needs_ci":
      return process.env.STACK_PROFILE === "native" || !process.env.CI;
    default:
      return true;
  }
}

// ---- 실행 ----
export interface Outcome {
  status: Status;
  evidence: string;
  blockedBy?: string | null;
}
const tail = (s: string, n = 15): string => s.trim().split("\n").slice(-n).join("\n");
function sh(
  cmd: string,
  args: string[],
  env: Record<string, string> = {},
): { code: number; out: string } {
  const r = spawnSync(cmd, args, {
    cwd: ROOT,
    // 로컬 실행은 .env·.env.local을 읽는다(프로세스 env가 우선, CI는 env만). 단계 명령마다 dotenv를 따로 읽지 않게
    env: { ...withDotenv(ROOT), FORCE_COLOR: "0", ...env },
    encoding: "utf8",
    maxBuffer: 256 << 20,
  });
  return { code: r.status ?? -1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}
const scripts = (): Record<string, string> =>
  (
    JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    }
  ).scripts;
/** pnpm 스크립트 실행: 0 pass, 그 밖 fail. 스크립트가 없으면 fail(없는 명령). */
function pnpm(script: string, args: string[] = []): Outcome {
  if (!scripts()[script]) return { status: "fail", evidence: `명령 없음: pnpm ${script}` };
  const r = sh("pnpm", ["-s", script, ...args]);
  return {
    status: r.code === 0 ? "pass" : "fail",
    evidence: `pnpm ${[script, ...args].join(" ")} → ${r.code}\n${tail(r.out)}`,
  };
}

/** golden 리포트 판정(G2, ASM-171 ④): runsCompleted < runsPlanned 또는 thresholds ≠ PASS 또는 회귀 FAIL → fail. */
export function judgeGoldenReport(path: string): Outcome {
  if (!existsSync(path)) return { status: "fail", evidence: `리포트 없음 ${path}` };
  const r = JSON.parse(readFileSync(path, "utf8")) as {
    reportId?: string;
    runsPlanned?: number;
    runsCompleted?: number;
    abortReason?: string | null;
    verdict?: { thresholds?: string; regression?: string };
  };
  const p: string[] = [];
  if (typeof r.runsPlanned !== "number" || typeof r.runsCompleted !== "number")
    p.push("runsPlanned·runsCompleted 없음");
  else if (r.runsCompleted < r.runsPlanned)
    p.push(
      `runsCompleted ${r.runsCompleted} < runsPlanned ${r.runsPlanned}(${r.abortReason ?? "-"})`,
    );
  if (r.verdict?.thresholds !== "PASS")
    p.push(`verdict.thresholds ${r.verdict?.thresholds ?? "-"}`);
  if (r.verdict?.regression === "FAIL") p.push("verdict.regression FAIL");
  return {
    status: p.length ? "fail" : "pass",
    evidence: `${r.reportId ?? path}: ${p.length ? p.join("; ") : "PASS"}`,
  };
}

/** 최신 정규화기(data/normalizers)의 reliable 축 수. */
function reliableAxes(): number {
  const dir = join(ROOT, "data/normalizers");
  if (!existsSync(dir)) return 0;
  const f = readdirSync(dir)
    .filter((x) => x.endsWith(".json"))
    .sort()
    .pop();
  if (!f) return 0;
  const n = JSON.parse(readFileSync(join(dir, f), "utf8")) as {
    reliable?: Record<string, boolean>;
  };
  return Object.values(n.reliable ?? {}).filter(Boolean).length;
}

/** guard·qa:trace 종료 코드 3(open BLK만) → fail + 첫 BLK. */
function guardStep(script = "guard", args: string[] = []): Outcome {
  const r = sh("pnpm", ["-s", script, ...args]);
  const cmd = `pnpm ${[script, ...args].join(" ")}`;
  if (r.code === 0) return { status: "pass", evidence: `${cmd} → 0` };
  const ids = [...new Set([...r.out.matchAll(/BLOCKED (BLK-\d+)/g)].map((m) => m[1] ?? ""))];
  return {
    status: "fail",
    evidence: `${cmd} → ${r.code}${ids.length ? ` (${ids.join(",")})` : ""}\n${tail(r.out)}`,
    blockedBy: r.code === 3 ? (ids[0] ?? null) : null,
  };
}

export interface RunOpts {
  goldenLiveReport?: string;
  blks: Blk[];
}
/** 단계 1개 실행. 보류 조건이 맞으면 실행 없이 보류를 돌려준다(needs_ci·needs_live·manual·temp). */
export function runStep(id: string, o: RunOpts): Outcome {
  const live = process.env.LLM_MODE === "live";
  // 보류 가능 단계: 조건이 맞으면 보류
  if (CI_STEPS.has(id) && deferCondition("needs_ci", id))
    return { status: "needs_ci", evidence: "로컬 실행(STACK_PROFILE=native 또는 CI 아님, S-01)" };
  if (LIVE_STEPS.has(id) && !live) return { status: "needs_live", evidence: "LLM_MODE≠live" };
  if (MANUAL_STEPS(id)) {
    if (humanInputEmpty(id)) return { status: "manual", evidence: "사람 입력 파일 비어 있음" };
    const st = checklistStates(id);
    const pass = st.length > 0 && st.every((s) => /^(통과|pass)$/i.test(s));
    return {
      status: pass ? "pass" : "fail",
      evidence: `체크리스트 상태: ${st.join(", ") || "보고서"}`,
    };
  }
  switch (id) {
    case "data-provenance": {
      const t = tempBundles();
      return t.length
        ? { status: "temp", evidence: `temp 묶음: ${t.join(", ")}` }
        : { status: "pass", evidence: "temp 묶음 0" };
    }
    case "guard":
      return guardStep();
    case "qa-trace":
      return guardStep("qa:trace", ["--audit"]);
    case "data-validate":
      return pnpm("data:validate");
    case "survey-items-count":
      return pnpm("survey:build", ["--check"]);
    case "golden-live":
      return o.goldenLiveReport
        ? judgeGoldenReport(o.goldenLiveReport)
        : { status: "fail", evidence: "golden-live 리포트 없음(--golden-live-report)" };
    case "golden-mock":
      return pnpm("eval:golden", ["--mode", "mock"]);
    case "deps-audit": {
      const r = sh("pnpm", ["audit", "--prod", "--audit-level", "high"]);
      return {
        status: r.code === 0 ? "pass" : "fail",
        evidence: `pnpm audit --prod → ${r.code}\n${tail(r.out)}`,
      };
    }
    case "extractor-roundtrip": {
      // 7.11.2(T-06): B18 temp면 실패 축만 temp, 단 reliable 축 < release.extractor.reliableAxesMin이면 fail
      const r = pnpm("eval:extractor:selfcheck");
      if (r.status === "pass" || !bundleIsTemp("B18")) return r;
      const reliable = reliableAxes();
      const min = Number(
        (getThresholds() as { release?: { extractor?: { reliableAxesMin?: number } } }).release
          ?.extractor?.reliableAxesMin ?? NaN,
      );
      return reliable >= min
        ? { status: "temp", evidence: `B18 temp, reliable 축 ${reliable} ≥ ${min}\n${r.evidence}` }
        : { status: "fail", evidence: `reliable 축 ${reliable} < ${min}(B18 temp)\n${r.evidence}` };
    }
    case "browser-chromium":
      return browserChromium();
    case "cost-guards": {
      // `-t cost`가 m1/db.test의 AC-06-07(cost_usd)만 고르면 그 파일 전용 DB를 만드는 마이그레이션 테스트가 빠져
      // "tastefit_m1acc 없음"으로 실패한다 → 그 테스트와 같은 db:reset을 먼저 돌려 전제만 맞춘다(ASM-219)
      const m1acc = "postgres://tastefit_app:tastefit_app@127.0.0.1:54322/tastefit_m1acc";
      const prep = sh("pnpm", ["-s", "db:reset"], {
        DATABASE_URL_DIRECT: m1acc,
        DATABASE_URL_POOLED: m1acc,
        STACK_PROFILE: "native",
      });
      if (prep.code !== 0)
        return { status: "fail", evidence: `cost-guards 준비 db:reset(m1acc) → ${prep.code}\n${tail(prep.out)}` };
      const cmd = COMMANDS[id];
      return cmd ? pnpm(cmd[0], cmd.slice(1)) : { status: "fail", evidence: `실행기 없음(${id})` };
    }
    case "asset-license-verify": {
      const r = pnpm("assets:verify");
      if (r.status !== "pass" && deferCondition("temp", id))
        return { status: "temp", evidence: r.evidence };
      return r;
    }
    default: {
      const temp = TEMP_BUNDLES[id];
      if (temp && deferCondition("temp", id))
        return { status: "temp", evidence: `${temp.join("·")} temp` };
      const cmd = COMMANDS[id];
      return cmd ? pnpm(cmd[0], cmd.slice(1)) : { status: "fail", evidence: `실행기 없음(${id})` };
    }
  }
}

/** 브리지 전용 E2E(needScenario ≠ ok) 스펙 → 시나리오 → 테스트 제목(ASM-216). */
const BRIDGE_SPECS = ["e2e/m5/screens.spec.ts"];
export function bridgeScenarios(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const parts = text.split(/^test\(/m).slice(1);
  for (const p of parts) {
    const t = /^\s*(["'`])(.*?)\1/.exec(p);
    const sc = /needScenario\(\s*["']([^"']+)["']/.exec(p)?.[1];
    if (!t || !sc || sc === "ok") continue;
    const title = (t[2] ?? "").replace(/\\(["'`])/g, "$1");
    out.set(sc, [...(out.get(sc) ?? []), title]);
  }
  return out;
}
const reEsc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * browser-chromium(ASM-216): 기본(ok) 시나리오로 전체 chromium E2E를 돌리되, 서버 시나리오가 다른
 * 브리지 전용 테스트는 빼고, 그 테스트만 시나리오별로 MOCK_LLM_SCENARIO를 바꿔 따로 돌린다(ASM-115 ②, ui.test 브리지와 같은 방식).
 * 모든 실행이 종료 0이어야 pass.
 */
function browserChromium(): Outcome {
  const runs: { label: string; args: string[]; env: Record<string, string> }[] = [];
  const excluded: string[] = [];
  for (const spec of BRIDGE_SPECS) {
    const map = bridgeScenarios(readFileSync(join(ROOT, spec), "utf8"));
    for (const [sc, titles] of map) {
      const re = titles.map(reEsc).join("|");
      excluded.push(...titles);
      runs.push({
        label: `${spec} @${sc}`,
        args: [spec, "--project=chromium*", "-g", re],
        env: { MOCK_LLM_SCENARIO: sc },
      });
    }
  }
  runs.unshift({
    label: "전체(ok)",
    args: [
      "--project=chromium*",
      ...(excluded.length ? ["--grep-invert", excluded.map(reEsc).join("|")] : []),
    ],
    env: { MOCK_LLM_SCENARIO: "ok" },
  });
  const ev: string[] = [];
  let ok = true;
  for (const r of runs) {
    // test:e2e(= playwright test)를 pnpm run으로 부르면 인자가 셸 문자열로 다시 따옴표 처리돼 정규식 역슬래시가 깨진다 → exec로 직접
    const x = sh("pnpm", ["-s", "exec", "playwright", "test", ...r.args], r.env);
    if (x.code !== 0) ok = false;
    // 웹 서버 로그([WebServer])를 빼야 끝의 실패 목록이 근거에 남는다
    const own = x.out
      .split("\n")
      .filter((l) => !l.startsWith("[WebServer]"))
      .join("\n");
    ev.push(`[${r.label}] → ${x.code}\n${tail(own, 40)}`);
  }
  return { status: ok ? "pass" : "fail", evidence: ev.join("\n") };
}

const CI_STEPS = new Set([
  "ci-green-3x",
  "lock-digest",
  "supabase-db-lint",
  "supabase-storage-policy",
  "supabase-rest-rls",
  "gotrue-magiclink-e2e",
  "gotrue-mfa",
  "gotrue-google-metadata",
  "gotrue-auth-tables",
  "worker-image-build",
  "visual-docker-baseline",
  "browser-webkit",
  "browser-firefox",
  "net-isolation-docker",
]);
const LIVE_STEPS = new Set(["golden-live", "judge-vision-live", "model-promotion"]);
const MANUAL_STEPS = (id: string): boolean =>
  id.startsWith("blind-") ||
  id.startsWith("usability-") ||
  [
    "k6-staging",
    "processor-approval",
    "a11y-screenreader",
    "device-smoke",
    "legal-checklist",
    "console-mfa",
    "golden-muref-approval",
  ].includes(id);
/** 카탈로그 "실행" 열의 pnpm 명령(아직 없는 명령은 실행 시 fail로 드러난다). */
const COMMANDS: Record<string, string[]> = {
  coverage: ["test", "--coverage"],
  "extractor-roundtrip": ["eval:extractor:selfcheck"],
  "font-render": ["test:e2e", "-g", "TC-F-01"],
  "sim-diagnosis-gate": ["sim:diagnosis"],
  "extractor-human-label": ["eval:extractor"],
  "normalizer-human": ["eval:normalizer"],
  "fewshot-count": ["data:validate", "--fewshot"],
  "perf-lighthouse": ["perf:lighthouse"],
  "perf-server": ["test:perf"],
  // 카탈로그 "-g cost"(Playwright 표기)를 vitest 이름 필터 -t로 읽는다(test:int = vitest, ASM-215)
  "cost-guards": ["test:int", "-t", "cost"],
  "font-budget": ["fonts:budget"],
  "a11y-auto": ["test:a11y"],
  "a11y-golden": ["eval:golden", "--mode", "mock", "--a11y"],
  "security-tests": ["test:security"],
  "compliance-check": ["compliance:check"],
  "legal-text": ["legal:check"],
  "high-risk-domains": ["data:validate", "--b21"],
};
export { BLOCKABLE_KIND };
