// 6.2.5 전역 실효 상한 min(GEN_MAX_CONCURRENT_JOBS, 살아 있는 워커 × WORKER_GEN_CONCURRENCY)·하트비트(ASM-127).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { BRAND, openPipe, type Pipe } from "../acceptance/_support/pipe.js";
import { beat, claimNext, workerConcurrency } from "../../apps/worker/src/jobs/queue.js";

let p: Pipe;
beforeAll(async () => {
  p = await openPipe("tastefit_wqueue");
}, 120_000);
afterAll(async () => {
  await p?.close();
});

describe("claimNext 전역 슬롯", () => {
  it("워커 1대 × 2 → 2건, 살아 있는 워커 추가 시 늘고, 60s 지난 하트비트는 세지 않으며, 플래그 상한 5", async () => {
    expect(workerConcurrency(undefined)).toBe(2);
    expect(workerConcurrency("3")).toBe(3);
    expect(workerConcurrency("0")).toBe(2);
    // 사용자당 진행 잡 1개(gen_one_active_per_user) → 잡마다 다른 사용자
    for (let i = 0; i < 8; i++) {
      const u = await p.user();
      const pr = await p.call(u.jar, "POST", "/api/projects", {
        resultId: u.resultId,
        purpose: "local_business",
        brand: BRAND,
        useSampleContent: false,
      });
      const pid = String(pr.body.projectId);
      const owner = (await p.rows("select owner_id from projects where id = $1", [pid]))[0]
        ?.owner_id;
      await p.rows(
        `insert into generation_jobs (project_id, owner_id, kind, job_seed, status, phase, idempotency_key, request_id, config_snapshot, queued_at)
         values ($1, $2, 'initial', $3, 'queued', 'queued', $4, 'req', '{}', now() - make_interval(secs => $5))`,
        [pid, owner, i, `k_${randomUUID()}`, 100 - i],
      );
    }
    const now = new Date();
    const claim = () => claimNext(p.db, "w1", { now, perWorker: 2 });
    expect(await claim()).not.toBeNull();
    expect(await claim()).not.toBeNull();
    expect(await claim()).toBeNull();
    // 오래된 하트비트(90s 전)는 살아 있는 워커가 아니다
    await beat(p.db, "w-old", {
      version: "t",
      runningJobs: 0,
      now: new Date(now.getTime() - 90_000),
    });
    expect(await claim()).toBeNull();
    await beat(p.db, "w2", { version: "t", runningJobs: 0, now });
    expect(await claim()).not.toBeNull();
    expect(await claim()).not.toBeNull();
    expect(await claim()).toBeNull();
    await beat(p.db, "w3", { version: "t", runningJobs: 0, now });
    expect(await claim()).not.toBeNull(); // 5 = GEN_MAX_CONCURRENT_JOBS 기본
    expect(await claim()).toBeNull();
    const run = await p.rows(
      "select count(*)::int as n from generation_jobs where status = 'running'",
      [],
    );
    expect(run[0]?.n).toBe(5);
    const hb = await p.rows(
      "select worker_id, running_jobs from worker_heartbeats order by worker_id",
      [],
    );
    expect(hb.map((r) => r.worker_id)).toEqual(["w-old", "w2", "w3"]);
  });
});
