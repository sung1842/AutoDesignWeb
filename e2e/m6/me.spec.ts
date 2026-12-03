// M6 E2E S12 /me(01장 1.11, AC-01-59 ②③④): 재검사 배너(7일 표시·닫기 유지·15일 없음),
// 채택 후속 시트(8일 경과 1회·응답 후 0회·이벤트 1건, 같은 방문 S12 → S09 재표시 0).
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createDbPort, q } from "../../packages/db/src/index.js";
import { DB, editableMockup } from "./helpers.js";

const BASE = "http://localhost:3100";
let ctx: BrowserContext;
let page: Page;
let jobId = "";
let mockupId = "";
test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ baseURL: BASE });
  page = await ctx.newPage();
});
test.afterAll(async () => {
  await ctx?.close();
});

async function sql(text: string, params: unknown[]): Promise<Record<string, unknown>[]> {
  const db = createDbPort(DB);
  try {
    return (await db.withService((tx) => q(tx, text, params))).rows;
  } finally {
    await db.close();
  }
}
const ownerOfJob = `(select owner_id from generation_jobs where id = $1)`;
async function setResultAge(days: number): Promise<void> {
  await sql(
    `update diagnosis_sessions set completed_at = now() - make_interval(days => $2)
      where user_id = ${ownerOfJob} and completed_at is not null`,
    [jobId, days],
  );
}

test("준비: 진단 결과·시안 3개가 있는 사용자", async () => {
  test.setTimeout(300_000);
  ({ mockupId, jobId } = await editableMockup(page, "v_true"));
});

test("AC-01-59 ② 최신 결과 7일 경과: 배너 표시 → [닫기] 후 새로고침해도 없음, 15일 경과는 처음부터 없음", async () => {
  await setResultAge(7);
  await page.goto("/me");
  const b = page.getByTestId("retest-banner");
  await expect(b).toContainText("다시 진단해 보면 결과가 얼마나 일관된지 볼 수 있어요");
  await b.getByRole("button", { name: "닫기" }).click();
  await page.reload();
  await expect(page.getByTestId("me-quota")).toBeVisible();
  await expect(page.getByTestId("retest-banner")).toHaveCount(0);
  await page.evaluate(() => window.localStorage.clear());
  await setResultAge(15);
  await page.reload();
  await expect(page.getByTestId("me-quota")).toBeVisible();
  await expect(page.getByTestId("retest-banner")).toHaveCount(0);
});

test("AC-01-59 ④·③ 채택 8일 경과: S12 시트 1회, 같은 방문 S09에서 재표시 0, [배포했어요] 뒤 재진입 0회·이벤트 1건", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  await sql(
    `update mockups set adopted_at = now() - make_interval(days => 8), adopted_via = 'export' where job_id = $1`,
    [jobId],
  );
  await page.goto("/me");
  const sheet = page.getByTestId("followup-sheet");
  await expect(sheet).toContainText("온결 베이커리 시안, 실제로 사용했나요?");
  // ④ 같은 방문(sessionStorage)에서 S09로 가도 다시 뜨지 않는다
  await page.goto(`/edit/${mockupId}`);
  await expect(page.getByRole("tab", { name: "스타일" })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("followup-sheet")).toHaveCount(0);
  // ③ 새 방문(새 탭 = 새 sessionStorage)에서 답하기
  const p2 = await ctx.newPage();
  await p2.goto("/me");
  const target = (
    await sql(
      `select id from mockups where job_id = $1 and followup_answered_at is null and followup_dismissed_at is null
      order by adopted_at, id limit 1`,
      [jobId],
    )
  )[0]?.id;
  await p2.getByTestId("followup-sheet").getByRole("button", { name: "배포했어요" }).click();
  await expect(p2.getByTestId("followup-thanks")).toHaveText("알려 주셔서 고마워요");
  const ev = await sql(
    `select props from events where name = 'adoption_followup_answer' and props->>'mockup_id' = $1`,
    [String(target)],
  );
  expect(ev).toHaveLength(1);
  expect(ev[0]?.props).toMatchObject({ answer: "deployed" });
  // 남은 두 시안을 닫기로 처리한 뒤 재진입하면 시트 0회
  for (let i = 0; i < 2; i += 1) {
    const p = await ctx.newPage();
    await p.goto("/me");
    await p.getByTestId("followup-sheet").getByRole("button", { name: "닫기" }).click();
    await p.close();
  }
  const p3 = await ctx.newPage();
  await p3.goto("/me");
  await expect(p3.getByTestId("me-quota")).toBeVisible();
  await p3.waitForTimeout(1500);
  await expect(p3.getByTestId("followup-sheet")).toHaveCount(0);
  void browser;
});
