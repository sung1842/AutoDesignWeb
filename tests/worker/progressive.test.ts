// 4.12 점진 노출(R-14, ASM-128): 수정 대상이 없는 변형은 S5 직후 mockups가 생기고 n_real이 함께 오른다.
// G-08 axe는 이 환경에 없어(BLK-008) 위반 0 스텁으로 돌린다(로컬 확인용, 수용 기준 아님).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { BRAND, openPipe, type Pipe } from "../acceptance/_support/pipe.js";
import { openPipelineHarness, runGenerationJob } from "../../apps/worker/src/jobs/generation.js";
import { handle } from "../../apps/web/src/server/api.js";
import { previewHost } from "../../apps/web/src/server/preview-host.js";

const PREVIEW = "http://127.0.0.1:3001";
const SECRET = "dGVzdC1wcmV2aWV3LXNpZ25pbmctc2VjcmV0LTMyYnl0ZXM";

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

    // 6.11.4 미리보기: 폴링 뷰의 previewUrl(PREVIEW_ORIGIN 서명) → preview 호스트 200 HTML(ASM-129)
    const h = new Headers({ origin: "http://localhost:3000" });
    h.set("cookie", [...u.jar.m].map(([k, v]) => `${k}=${v}`).join("; "));
    const res = await handle(
      new Request(`http://localhost:3000/api/generations/${jobId}`, { headers: h }),
      {
        ...p.deps,
        preview: { origin: PREVIEW, secret: SECRET },
      },
    );
    const view = (await res.json()) as { mockups: { previewUrl: string }[] };
    const url = view.mockups[0]?.previewUrl ?? "";
    expect(url.startsWith(`${PREVIEW}/render/candidate/`)).toBe(true);
    const env = {
      WEB_ORIGIN: "http://localhost:3000",
      PREVIEW_ORIGIN: PREVIEW,
      PREVIEW_SIGNING_SECRET: SECRET,
      APP_ENV: "local",
    };
    const ok = await previewHost(new Request(url), { db: p.db, env });
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain("<html");
    expect(ok.headers.get("content-security-policy")).toContain(
      "frame-ancestors http://localhost:3000",
    );
    const webHost = url.replace(PREVIEW, "http://localhost:3000");
    expect((await previewHost(new Request(webHost), { db: p.db, env })).status).toBe(404);
    const bad = url.replace(/sig=[0-9a-f]{4}/, "sig=0000");
    expect((await previewHost(new Request(bad), { db: p.db, env })).status).toBe(403);
  });
});
