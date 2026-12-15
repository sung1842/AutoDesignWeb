// M8 수용 테스트: 출시 단계 게이트 연결(00장 AC-00-05, 08장 AC-08-49). release:check 주입 계약은 ASM-197.
import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, run } from "../_support/sh.js";

const POLICY = JSON.parse(readFileSync(join(ROOT, "config/test-policy.json"), "utf8")) as {
  steps: [string, string][];
};
const ENV = { STACK_PROFILE: "native", LLM_MODE: "mock", APP_ENV: "local", CI: "" };

async function check(over: Record<string, { status: string }>): Promise<{
  code: number;
  gates: { id: string; status: string }[];
}> {
  const d = mkdtempSync(join(tmpdir(), "tf-m8gate-"));
  const res: Record<string, { status: string }> = {};
  for (const [id] of POLICY.steps) res[id] = { status: "pass" };
  Object.assign(res, over);
  writeFileSync(join(d, "r.json"), JSON.stringify(res));
  writeFileSync(join(d, "B.md"), "# BLOCKED\n");
  const out = join(d, "o.json");
  const r = await run(
    "pnpm",
    [
      "-s",
      "release:check",
      "--results",
      join(d, "r.json"),
      "--blocked",
      join(d, "B.md"),
      "--out",
      out,
    ],
    ROOT,
    ENV,
  );
  const rep = JSON.parse(readFileSync(out, "utf8")) as { gates: { id: string; status: string }[] };
  return { code: r.code, gates: rep.gates };
}

describe("출시 단계 게이트(00장 §7.2, 07장 7.11)", () => {
  it("AC-00-05 사용성 R2(usability-r2, G7c)가 통과 전이면 release:check는 0(출시 가능)을 내지 않는다", async () => {
    const pending = await check({ "usability-r2": { status: "manual" } });
    expect(pending.code).not.toBe(0);
    expect(pending.gates.find((g) => g.id === "G7c")?.status).not.toBe("pass");
    const failed = await check({ "usability-r2": { status: "fail" } });
    expect(failed.code).toBe(1);
    expect((await check({})).code).toBe(0);
  });

  it("AC-08-49 8.12 MVP 접근성 검증(주요 화면 axe·키보드·골든 시안 axe)이 G4 단계 a11y-auto·a11y-golden으로 출시 게이트에 있고, 실패하면 release:check 1", async () => {
    const g4 = POLICY.steps.filter(([, g]) => g === "G4").map(([id]) => id);
    expect(g4).toEqual(expect.arrayContaining(["a11y-auto", "a11y-golden"]));
    for (const id of ["a11y-auto", "a11y-golden"]) {
      const r = await check({ [id]: { status: "fail" } });
      expect(r.code).toBe(1);
      expect(r.gates.find((g) => g.id === "G4")?.status).toBe("fail");
    }
  });
});
