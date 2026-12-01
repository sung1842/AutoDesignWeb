// 9.6.2 low_score 트리 검사(ASM-130): 72개 명세 조합(유형 8 × 용도 3 × 변형 3) 모두 low_score 변형(hero.centered + eyebrow 신규 표기)에서 H < 80.
// + 워커 1건: low_score@* → 재호출 뒤에도 미달 → 폴백만 노출, status=fallback(07 TC-R-14).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { buildFallback, loadDesignData } from "../../packages/design-spec/src/index.js";
import { harmonyScore } from "../../packages/scoring/src/index.js";
import { LOW_SCORE_EYEBROW } from "../../packages/llm/src/mock.js";
import { thresholdNumber } from "../../packages/config/src/index.js";
import { BRAND, openPipe, type Pipe } from "../acceptance/_support/pipe.js";
import { openPipelineHarness, runGenerationJob } from "../../apps/worker/src/jobs/generation.js";
import { ROOT } from "../acceptance/_support/sh.js";

type Obj = Record<string, unknown>;
const data = loadDesignData(ROOT);
const H_FLOOR = thresholdNumber("generation.harmonyFloor");

describe("low_score 72조합", () => {
  it("모든 유형·용도·변형에서 H < harmonyFloor(CF-12 상충 상한)", () => {
    let n = 0;
    for (const typeId of ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8"])
      for (const purpose of ["saas", "local_business", "portfolio"])
        for (const variant of ["v_true", "v_fit", "v_bal"] as const) {
          const { spec, tree } = buildFallback({ typeId, purpose, variant }, data);
          const t = JSON.parse(JSON.stringify(tree)) as { sections: Obj[] };
          const hero = t.sections.find((s) => s.block === "hero");
          expect(hero, `${typeId}/${purpose}/${variant}`).toBeDefined();
          if (!hero) continue;
          hero.variant = "hero.centered";
          hero.slots = { ...(hero.slots as Obj), eyebrow: { copy: { text: LOW_SCORE_EYEBROW } } };
          const h = harmonyScore(spec, t);
          expect(h.total, `${typeId}/${purpose}/${variant}`).toBeLessThan(H_FLOOR);
          expect(h.conflicts).toContain("CF-12");
          n++;
        }
    expect(n).toBe(72);
  });
});

let p: Pipe;
let harness: Awaited<ReturnType<typeof openPipelineHarness>>;
describe("low_score@* 워커", () => {
  beforeAll(async () => {
    p = await openPipe("tastefit_wlow");
    harness = await openPipelineHarness();
  }, 120_000);
  afterAll(async () => {
    await harness?.close();
    await p?.close();
  });
  it("재호출 뒤에도 미달 → 폴백만, status=fallback, repair_rounds ≤ 1(axe 스텁)", async () => {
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
      { "idempotency-key": `k_${randomUUID()}`, "x-mock-scenario": "low_score@*" },
    );
    const jobId = String(g.body.jobId);
    const r = await runGenerationJob({ db: p.db, harness, axe: () => Promise.resolve([]) }, jobId);
    expect(r.status).toBe("fallback");
    const m = await p.mockups(jobId);
    expect(m.length).toBe(3);
    expect(m.every((x) => x.is_fallback === true)).toBe(true);
    const row = (
      await p.rows("select repair_rounds from generation_jobs where id = $1", [jobId])
    )[0];
    expect(Number(row?.repair_rounds ?? 0)).toBeLessThanOrEqual(1);
    const hs = await p.rows(
      "select harmony_score from candidates where job_id = $1 and origin <> 'fallback'",
      [jobId],
    );
    expect(hs.length).toBeGreaterThan(0);
    for (const x of hs) expect(Number(x.harmony_score ?? 0)).toBeLessThan(H_FLOOR);
  });
});
