// M8 수용 테스트: release:check 메타(07장 7.11.2·AC-07-10·14·19·21, 09장 9.9·AC-09-06·10·12·16·19b).
// 계약: ASSUMPTIONS ASM-197(release:check 인자 --results·--omit·--blocked·--out·--golden-live-report, 리포트 키,
//   blockable 단계 BLK 자동 연결, release:streak 명령, AC-09-10 태그·리포트 대조 해석).
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, run } from "../_support/sh.js";

interface Policy {
  steps: [string, string][];
  deferrable: Record<string, string[]>;
  blockable: string[];
  acMilestones: Record<string, string[]>;
}
const POLICY = JSON.parse(readFileSync(join(ROOT, "config/test-policy.json"), "utf8")) as Policy;
const CATALOG = POLICY.steps.map(([id]) => id);
const GATES = ["G1", "G2", "G3", "G4", "G5", "G6", "G7a", "G7b", "G7c"];

type Result = { status: string; blockedBy?: string | null; evidence?: string };
interface Report {
  gitSha: string;
  exitCode: number;
  gates: { id: string; status: string; steps: string[]; evidence: unknown }[];
  steps: {
    id: string;
    gate: string;
    status: string;
    blockedBy: string | null;
    evidence: unknown;
  }[];
  tempBundles: string[];
}

const tmp = () => mkdtempSync(join(tmpdir(), "tf-m8rel-"));
/** 보류 상태가 허용표에 등록된 단계인지(`*` 접두어 일치). */
const deferrableAs = (id: string): string | null => {
  for (const [st, ids] of Object.entries(POLICY.deferrable))
    if (ids.some((p) => (p.endsWith("*") ? id.startsWith(p.slice(0, -1)) : p === id))) return st;
  return null;
};
/** 전 단계 pass 주입본. over로 일부를 바꾸고, keepRun의 단계는 실제로 실행하게 뺀다. */
function results(
  over: Record<string, Result> = {},
  keepRun: string[] = [],
): Record<string, Result> {
  const r: Record<string, Result> = {};
  for (const id of CATALOG)
    if (!keepRun.includes(id)) r[id] = { status: "pass", evidence: "fixture" };
  return { ...r, ...over };
}
const BASE_ENV = { STACK_PROFILE: "native", LLM_MODE: "mock", APP_ENV: "local", CI: "" };

async function check(
  res: Record<string, Result>,
  opts: { env?: Record<string, string>; blocked?: string; extra?: string[] } = {},
): Promise<{ code: number; out: string; report: Report }> {
  const d = tmp();
  const rf = join(d, "results.json");
  writeFileSync(rf, JSON.stringify(res));
  const out = join(d, "release-check.json");
  const blocked = join(d, "BLOCKED.md");
  writeFileSync(blocked, opts.blocked ?? "# BLOCKED\n");
  const r = await run(
    "pnpm",
    [
      "-s",
      "release:check",
      "--results",
      rf,
      "--blocked",
      blocked,
      "--out",
      out,
      ...(opts.extra ?? []),
    ],
    ROOT,
    { ...BASE_ENV, ...(opts.env ?? {}) },
  );
  const report = JSON.parse(readFileSync(out, "utf8")) as Report;
  return { code: r.code, out: r.out, report };
}
const blk = (id: string, kind: string, open: boolean, repro: boolean): string =>
  [
    `## ${id} · M8 · ${kind} · 2026-12-09T00:00Z`,
    "- 대상: 픽스처",
    ...(repro ? ["- 재현: `pnpm sim:survey --check`"] : []),
    `- 상태: ${open ? "open" : "closed"}`,
    "",
  ].join("\n");

describe("release:check 리포트·종료 코드(07장 7.11.2, 09장 9.9.1)", () => {
  it("AC-07-10 G1~G7 각각 {id, status, steps, evidence}를 reports/release-check.json에 기록하고 전부 pass면 종료 코드 0", async () => {
    const { code, report, out } = await check(results());
    expect(code, out.slice(-1500)).toBe(0);
    expect(report.exitCode).toBe(0);
    expect(report.gates.map((g) => g.id)).toEqual(GATES);
    for (const g of report.gates) {
      expect(g.status).toBe("pass");
      expect(g.steps.length).toBeGreaterThan(0);
      expect(g).toHaveProperty("evidence");
    }
    expect(report.gitSha).toMatch(/^[0-9a-f]{7,40}$/);
    for (const s of report.steps) {
      expect(["pass", "fail", "temp", "manual", "needs_live", "needs_ci"]).toContain(s.status);
      expect(s).toHaveProperty("blockedBy");
    }
  });

  it("AC-07-19 허용표 밖 단계(coverage)가 temp → 1, LLM_MODE=live인데 golden-live needs_live → 1, 허용표 안 보류만 + fail 0 → 2, 전부 pass → 0", async () => {
    expect((await check(results({ coverage: { status: "temp" } }))).code).toBe(1);
    expect(
      (
        await check(results({ "golden-live": { status: "needs_live" } }), {
          env: { LLM_MODE: "live" },
        })
      ).code,
    ).toBe(1);
    const deferred: Record<string, Result> = {};
    for (const id of CATALOG) {
      const st = deferrableAs(id);
      if (st) deferred[id] = { status: st };
    }
    const r2 = await check(results(deferred));
    expect(r2.code, r2.out.slice(-1500)).toBe(2);
    expect((await check(results())).code).toBe(0);
  });

  it("AC-07-21 ① 자동 단계 pass + 보류 단계 실제 실행(native·mock·사람 입력 없음) → 2, 리포트 단계 ID = 카탈로그 전부이고 그것만", async () => {
    // 보류 가능 단계는 실제로 실행해 조건(native·LLM_MODE≠live·빈 사람 입력·temp 묶음)을 확인한다
    // 구조적 보류(needs_ci·needs_live·manual·temp 묶음)만 실제로 실행한다. extractor-roundtrip은 추출기 품질 판정이 섞인
    // 자동 단계라 "자동 단계 pass" 가정에 따라 허용 보류(temp)로 주입한다(T-06, ASM-197)
    const deferrable = CATALOG.filter(
      (id) => deferrableAs(id) !== null && id !== "extractor-roundtrip",
    );
    const r = await check(results({ "extractor-roundtrip": { status: "temp" } }, deferrable));
    expect(r.code, r.out.slice(-2000)).toBe(2);
    expect(r.report.steps.map((s) => s.id).sort()).toEqual([...CATALOG].sort());
    for (const s of r.report.steps)
      if (deferrable.includes(s.id)) expect(["pass", deferrableAs(s.id)]).toContain(s.status);
  });

  it("AC-07-21 ② 카탈로그 밖 단계 보고 → 1, 카탈로그 단계 1개 누락(--omit) → 1", async () => {
    expect((await check(results({ "fake-step": { status: "pass" } }))).code).toBe(1);
    expect((await check(results(), { extra: ["--omit", "coverage"] })).code).toBe(1);
  });

  it("AC-07-21 ③ sim-diagnosis-gate fail + 재현 명령 있는 open BLK → 3, blockedBy 없음·BLK closed·재현 없음 → 1", async () => {
    const fail = { "sim-diagnosis-gate": { status: "fail", blockedBy: "BLK-901" } };
    expect(
      (await check(results(fail), { blocked: blk("BLK-901", "sim-limit", true, true) })).code,
    ).toBe(3);
    expect(
      (
        await check(results({ "sim-diagnosis-gate": { status: "fail" } }), {
          blocked: "# BLOCKED\n",
        })
      ).code,
    ).toBe(1);
    expect(
      (await check(results(fail), { blocked: blk("BLK-901", "sim-limit", false, true) })).code,
    ).toBe(1);
    expect(
      (await check(results(fail), { blocked: blk("BLK-901", "sim-limit", true, false) })).code,
    ).toBe(1);
  });

  it("AC-07-21 ④ blockable 아닌 coverage fail에 env BLK 연결 → 1, open locked-conflict BLK 연결이면 3", async () => {
    const fail = { coverage: { status: "fail", blockedBy: "BLK-902" } };
    expect((await check(results(fail), { blocked: blk("BLK-902", "env", true, true) })).code).toBe(
      1,
    );
    expect(
      (await check(results(fail), { blocked: blk("BLK-902", "locked-conflict", true, true) })).code,
    ).toBe(3);
  });

  it("AC-07-21 ⑤ AC-09-06과 G1 data-provenance를 같은 temp 데이터로 실행하면 둘 다 'temp 묶음 있음 → 2'", async () => {
    const r = await check(results({}, ["data-provenance"]));
    expect(r.code, r.out.slice(-1500)).toBe(2);
    expect(r.report.steps.find((s) => s.id === "data-provenance")?.status).toBe("temp");
    expect(r.report.tempBundles.length).toBeGreaterThan(0);
  });

  it("AC-07-21 ⑥ LLM_MODE=live에서 golden-live 리포트 runsCompleted < 96(예산 중단) → golden-live fail, 종료 코드 1", async () => {
    const d = tmp();
    const rep = join(d, "golden-live.json");
    writeFileSync(
      rep,
      JSON.stringify({
        reportId: "fixture",
        runsPlanned: 96,
        runsCompleted: 50,
        abortReason: "EVAL_BUDGET_EXCEEDED",
        verdict: { thresholds: "PASS", regression: "PASS", failures: [] },
      }),
    );
    const r = await check(results({}, ["golden-live"]), {
      env: { LLM_MODE: "live" },
      extra: ["--golden-live-report", rep],
    });
    expect(r.code).toBe(1);
    expect(r.report.steps.find((s) => s.id === "golden-live")?.status).toBe("fail");
  });
});

describe("temp 묶음·survey-items 막힘(09장 9.9.1)", () => {
  it("AC-09-06 temp 묶음 ≥ 1이면 다른 자동 게이트가 전부 pass여도 종료 코드 2, 리포트에 temp 묶음 ID 나열", async () => {
    const r = await check(results({}, ["data-provenance"]));
    expect(r.code).toBe(2);
    const ids = r.report.tempBundles;
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(id).toMatch(/^B\d{1,2}$/);
  });

  it("AC-09-19b open survey-items BLK(재현 명령 있음)와 survey-items-count fail → blockedBy 자동 연결, 종료 코드 3", async () => {
    const r = await check(results({ "survey-items-count": { status: "fail" } }), {
      blocked: blk("BLK-903", "survey-items", true, true),
    });
    expect(r.code, r.out.slice(-1500)).toBe(3);
    expect(r.report.steps.find((s) => s.id === "survey-items-count")?.blockedBy).toBe("BLK-903");
  });
});

describe("완료 판정 기록(09장 9.9.2)", () => {
  it("AC-09-10 PROGRESS tags 맵의 mN-done마다 reports/verify-mN*.json 중 result pass|pass_blocked이고 gitSha가 태그 커밋(또는 조상)인 것이 있고, PROGRESS에 종료 기록이 있다", () => {
    const prog = readFileSync(join(ROOT, "PROGRESS.md"), "utf8");
    const tags = /^- tags: \{([^}]*)\}/m.exec(prog)?.[1] ?? "";
    const done = [...tags.matchAll(/(m\d)-done: ([0-9a-f]+)/g)].map((m) => [m[1], m[2]] as const);
    expect(done.length).toBeGreaterThan(0);
    const reps = readdirSync(join(ROOT, "reports")).filter((f) =>
      /^verify-m\d(-\d+)?\.json$/.test(f),
    );
    for (const [m, sha] of done) {
      const ok = reps
        .filter((f) => f.startsWith(`verify-${m}`))
        .map(
          (f) =>
            JSON.parse(readFileSync(join(ROOT, "reports", f), "utf8")) as {
              result: string;
              gitSha: string;
            },
        )
        .some((r) => {
          if (!["pass", "pass_blocked"].includes(r.result)) return false;
          try {
            execFileSync("git", ["merge-base", "--is-ancestor", r.gitSha, sha ?? ""], {
              cwd: ROOT,
            });
            return true;
          } catch {
            return false;
          }
        });
      expect(ok, `${m}-done ${sha}`).toBe(true);
      const row = new RegExp(
        `^\\| ${m.toUpperCase()} \\| done \\| [^|]+ \\| \\d{4}-\\d{2}-\\d{2}T`,
        "m",
      );
      expect(prog, m).toMatch(row);
    }
  });

  it("AC-09-12 tests/acceptance/** 테스트 이름 전부 AC-\\d{2}-\\d{2,3} 포함, 배정 AC 매핑률 ≥ 95%이고 나머지는 release/manual-checklist.md에 등재", async () => {
    // 테스트 이름 = vitest 전체 이름(describe > it)
    const l = await run("npx", ["vitest", "list", "tests/acceptance", "--json"], ROOT);
    const listed = JSON.parse(l.out.slice(l.out.indexOf("["), l.out.lastIndexOf("]") + 1)) as {
      name: string;
    }[];
    expect(listed.length).toBeGreaterThan(0);
    const bad = listed.map((x) => x.name).filter((n) => !/AC-\d{2}-\d{2,3}/.test(n));
    expect(bad).toEqual([]);
    const files: string[] = [];
    const walk = (d: string): void => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(test|spec)\.ts$/.test(n)) files.push(p);
      }
    };
    walk(join(ROOT, "tests/acceptance"));
    walk(join(ROOT, "e2e"));
    const mapped = new Set<string>();
    for (const f of files)
      for (const m of readFileSync(f, "utf8").matchAll(/AC-\d{2}-\d{2,3}[a-z]?/g)) mapped.add(m[0]);
    const expand = (x: string): string[] => {
      const m = /^AC-(\d\d)-(\d\d)([a-z]?)(?:~(\d\d))?$/.exec(x);
      if (!m) return [x];
      if (!m[4]) return [x];
      const out: string[] = [];
      for (let i = Number(m[2]); i <= Number(m[4]); i++)
        out.push(`AC-${m[1]}-${String(i).padStart(2, "0")}`);
      return out;
    };
    const assigned = Object.values(POLICY.acMilestones)
      .flat()
      .flatMap(expand)
      .filter((id) => /^AC-0[0-8]-/.test(id));
    const manual = readFileSync(join(ROOT, "release/manual-checklist.md"), "utf8");
    const unmapped = assigned.filter((id) => !mapped.has(id));
    // 매핑률 하한은 AC-09-12 원문(09장)에서 읽는다
    const spec09 = readFileSync(join(ROOT, "docs/spec/v2/09_implementation.md"), "utf8");
    const pct = Number(/AC-09-12 \|[^\n]*매핑률 ≥ (\d+)%/.exec(spec09)?.[1] ?? "100");
    expect(1 - unmapped.length / assigned.length).toBeGreaterThanOrEqual(pct / 100);
    expect(unmapped.filter((id) => !manual.includes(`| ${id} |`))).toEqual([]);
  });

  it("AC-07-14 7.4의 모든 TC([P2]·수동 제외)가 테스트 이름에 ID를 포함해 자동화되어 있다", () => {
    const spec = readFileSync(join(ROOT, "docs/spec/v2/07_quality.md"), "utf8");
    const start = spec.indexOf("\n## 7.4");
    const end = spec.indexOf("\n## 7.5", start);
    const sec = spec.slice(start, end);
    const tcs = new Set<string>();
    for (const l of sec.split("\n")) {
      const m = /^\|\s*(TC-[A-Z]+-\d{2})\s*\|/.exec(l);
      if (m?.[1] && !/\[P2\]/.test(l) && !/수동/.test(l)) tcs.add(m[1]);
    }
    expect(tcs.size).toBeGreaterThan(0);
    const names: string[] = [];
    const walk = (d: string): void => {
      for (const n of readdirSync(d)) {
        if (n === "node_modules" || n === "dist" || n === ".next") continue;
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(test|spec)\.ts$/.test(n)) names.push(readFileSync(p, "utf8"));
      }
    };
    for (const d of ["tests", "e2e"]) walk(join(ROOT, d));
    const all = names.join("\n");
    const missing = [...tcs].filter(
      (id) => !new RegExp(`\\b(it|test)\\(\\s*["'\`][^"'\`]*${id}\\b`).test(all),
    );
    expect(missing).toEqual([]);
  });

  it("AC-09-16 verify-m8-<n>.json 3개의 gitSha가 같으면(세션이 달라도) 3회 연속 충족, 다르면 불충족(release:streak)", async () => {
    const mk = (shas: string[], results: string[]): string => {
      const d = tmp();
      shas.forEach((s, i) =>
        writeFileSync(
          join(d, `verify-m8-${i + 1}.json`),
          JSON.stringify({
            milestone: "m8",
            result: results[i],
            gitSha: s,
            sessionId: ["s1", "s1", "s2"][i],
          }),
        ),
      );
      return d;
    };
    const a = "a".repeat(40);
    const b = "b".repeat(40);
    const same = await run(
      "pnpm",
      [
        "-s",
        "release:streak",
        "--milestone",
        "m8",
        "--dir",
        mk([a, a, a], ["pass", "pass_blocked", "pass"]),
      ],
      ROOT,
    );
    expect(same.code, same.out).toBe(0);
    expect(same.out).toMatch(/streak: 3/);
    const diff = await run(
      "pnpm",
      [
        "-s",
        "release:streak",
        "--milestone",
        "m8",
        "--dir",
        mk([a, a, b], ["pass", "pass", "pass"]),
      ],
      ROOT,
    );
    expect(diff.code).toBe(1);
    const red = await run(
      "pnpm",
      [
        "-s",
        "release:streak",
        "--milestone",
        "m8",
        "--dir",
        mk([a, a, a], ["pass", "fail", "pass"]),
      ],
      ROOT,
    );
    expect(red.code).toBe(1);
  });
});
