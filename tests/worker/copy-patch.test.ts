// 4.11.2 카피 패치(ASM-131): 카피 원인 위반이 있으면 gen_copy repair_quality 1회로 위반 덱 키만 바꾸고 재검사한다.
// lint_error: hero.sub 금지어(AIL-13)는 패치로 사라지고, eyebrow "✨ New"(AIL-10, 카피 패치 대상 아님)는 남아 폴백(07 TC-R-06).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { BRAND, openPipe, type Pipe } from "../acceptance/_support/pipe.js";
import { openPipelineHarness, runGenerationJob } from "../../apps/worker/src/jobs/generation.js";

let p: Pipe;
let harness: Awaited<ReturnType<typeof openPipelineHarness>>;
beforeAll(async () => {
  p = await openPipe("tastefit_wcopy");
  harness = await openPipelineHarness();
});
afterAll(async () => {
  await harness?.close();
  await p?.close();
});

async function run(scenario: string): Promise<{ jobId: string; status: string }> {
  const u = await p.user();
  const pr = await p.call(u.jar, "POST", "/api/projects", {
    resultId: u.resultId,
    purpose: "local_business",
    brand: BRAND,
    useSampleContent: false,
  });
  const g = await p.call(
    u.jar,
    "POST",
    `/api/projects/${String(pr.body.projectId)}/generations`,
    { kind: "initial" },
    { "idempotency-key": `k_${randomUUID()}`, "x-mock-scenario": scenario },
  );
  const jobId = String(g.body.jobId);
  const r = await runGenerationJob({ db: p.db, harness, axe: () => Promise.resolve([]) }, jobId);
  return { jobId, status: r.status };
}

describe("카피 패치", () => {
  it("lint_error: gen_copy repair_quality 정확히 1, 패치 뒤 AIL-13 0, AIL-10 남아 status=fallback", async () => {
    const { jobId, status } = await run("lint_error");
    expect(status).toBe("fallback");
    const calls = await p.calls(jobId);
    expect(
      calls.filter((c) => c.role === "gen_copy" && c.call_kind === "repair_quality"),
    ).toHaveLength(1);
    const qr = await p.rows(
      "select quality_report from candidates where job_id = $1 and origin = 'llm' and quality_report is not null",
      [jobId],
    );
    expect(qr.length).toBeGreaterThan(0);
    for (const r of qr) {
      const lint = (r.quality_report as { lint: { error: string[] } }).lint;
      expect(lint.error).not.toContain("AIL-13");
    }
  });
  it("ok: 카피 패치 호출 0", async () => {
    const { jobId, status } = await run("ok");
    expect(status).toBe("succeeded");
    const calls = await p.calls(jobId);
    expect(
      calls.filter((c) => c.role === "gen_copy" && c.call_kind === "repair_quality"),
    ).toHaveLength(0);
  });
});
