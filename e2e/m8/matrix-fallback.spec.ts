// M8 E2E-06(07장 7.1): 생성 장애(timeout이 모든 후보에 적용) → 폴백. matrix.spec과 같은 매트릭스로 돈다(ASM-207).
// 웹 헤더 주입(x-mock-scenario)은 production 빌드에서 막혀 있어 timeout 시나리오 잡을 큐에 직접 넣고 serve 워커가 처리한다.
import { expect, test } from "@playwright/test";
import { createDbPort, q } from "../../packages/db/src/index.js";
import { configSnapshot } from "../../apps/web/src/server/generations.js";
import { api, BRAND, DB, loginAndConsent, surveyViaApi, waitDone } from "../m5/helpers.js";

test("E2E-06 생성 장애(timeout이 모든 후보에 적용) → 폴백: 시안 ≥ 1개 '기본 시안' 표시, 잡 fallback, 무한 로딩 0", async ({
  page,
}) => {
  test.setTimeout(400_000);
  await page.goto("/");
  const resultId = await surveyViaApi(page);
  const db = createDbPort(DB);
  try {
    const sql = async (text: string, p: unknown[]): Promise<Record<string, unknown>[]> =>
      (await db.withService((tx) => q(tx, text, p))).rows;
    const email = await loginAndConsent(page, db);
    const uid = String(
      (await sql("select id from auth.users where email = $1", [email]))[0]?.id ?? "",
    );
    const p = await api(page, "POST", "/api/projects", {
      resultId,
      purpose: "local_business",
      brand: BRAND,
      useSampleContent: false,
    });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    const job = await sql(
      `insert into generation_jobs (project_id, owner_id, kind, job_seed, status, phase, idempotency_key, request_id, config_snapshot)
       values ($1, $2, 'initial', 0, 'queued', 'queued', $3, $4, $5) returning id`,
      [
        p.body.projectId,
        uid,
        `e2e6_${Date.now()}`,
        `e2e-06-${Date.now()}`,
        JSON.stringify(configSnapshot("timeout")),
      ],
    );
    const jobId = String(job[0]?.id ?? "");
    const done = await waitDone(page, jobId, 240);
    expect(done.body.status).toBe("fallback");
    await page.goto(`/g/${jobId}`);
    await expect(page.getByText("기본 시안").first()).toBeVisible();
  } finally {
    await db.close();
  }
});
