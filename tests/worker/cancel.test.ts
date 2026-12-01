// 6.2.3 취소 신호(T-20): 실행 중 잡을 취소하면 워커가 ≤ 1s 안에 감지해 진행 중 호출을 aborted로 끊고, 시안을 만들지 않는다(ASM-126).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { BRAND, openPipe, type Pipe } from "../acceptance/_support/pipe.js";
import { openPipelineHarness, runGenerationJob } from "../../apps/worker/src/jobs/generation.js";

let p: Pipe;
let harness: Awaited<ReturnType<typeof openPipelineHarness>>;
beforeAll(async () => {
  p = await openPipe("tastefit_wcancel");
  harness = await openPipelineHarness();
}, 120_000);
afterAll(async () => {
  await harness?.close();
  await p?.close();
});

describe("worker 취소 신호", () => {
  it("slow 잡을 2s 뒤 취소 → canceled 반환(≤ 6s), aborted 호출 ≥ 1, mockups 0, phase done 유지", async () => {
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
      { "idempotency-key": `k_${randomUUID()}`, "x-mock-scenario": "slow" },
    );
    expect(g.status).toBe(202);
    const jobId = String(g.body.jobId);
    const t0 = Date.now();
    const run = runGenerationJob({ db: p.db, harness }, jobId);
    await new Promise((ok) => setTimeout(ok, 2000));
    const c = await p.call(u.jar, "POST", `/api/generations/${jobId}/cancel`, {});
    expect(c.status).toBe(202);
    const r = await run;
    expect(r.status).toBe("canceled");
    expect(Date.now() - t0).toBeLessThan(6000);
    const calls = await p.calls(jobId);
    expect(calls.some((x) => x.status === "aborted")).toBe(true);
    expect(await p.mockups(jobId)).toEqual([]);
    const row = (
      await p.rows("select status, phase from generation_jobs where id = $1", [jobId])
    )[0];
    expect(row).toEqual({ status: "canceled", phase: "done" });
  });
});
