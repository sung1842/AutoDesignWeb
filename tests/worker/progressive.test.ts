// 4.12 점진 노출(R-14, ASM-128): 수정 대상이 없는 변형은 S5 직후 mockups가 생기고 n_real이 함께 오른다.
// G-08 axe는 이 환경에 없어(BLK-008) 위반 0 스텁으로 돌린다(로컬 확인용, 수용 기준 아님).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { BRAND, openPipe, type Pipe } from "../acceptance/_support/pipe.js";
import { openPipelineHarness, runGenerationJob } from "../../apps/worker/src/jobs/generation.js";

let p: Pipe;
let harness: Awaited<ReturnType<typeof openPipelineHarness>>;
beforeAll(async () => {
  p = await openPipe("tastefit_wprog");
  harness = await openPipelineHarness();
}, 120_000);
afterAll(async () => {
  await harness?.close();
  await p?.close();
});

describe("점진 노출", () => {
  it("ok: 시안 3개가 비전 채점(S7) 전에 INSERT되고 n_real = 3", async () => {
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
      { "idempotency-key": `k_${randomUUID()}`, "x-mock-scenario": "ok" },
    );
    const jobId = String(g.body.jobId);
    const r = await runGenerationJob({ db: p.db, harness, axe: () => Promise.resolve([]) }, jobId);
    expect(r.status).toBe("succeeded");
    const m = await p.rows("select created_at from mockups where job_id = $1", [jobId]);
    expect(m.length).toBe(3);
    const judge = await p.rows(
      "select min(started_at) as t from llm_calls where job_id = $1 and role = 'judge_vision'",
      [jobId],
    );
    const t = judge[0]?.t as Date | null;
    if (t)
      for (const x of m) expect((x.created_at as Date).getTime()).toBeLessThanOrEqual(t.getTime());
    const row = (
      await p.rows("select n_real, n_fallback from generation_jobs where id = $1", [jobId])
    )[0];
    expect(row).toEqual({ n_real: 3, n_fallback: 0 });
  });
});
