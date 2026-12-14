// M6 E2E S12 /me·S03 /r(01장 1.11·1.5.2, AC-01-59 ①~⑤): 재검사 배너(7일 표시·닫기 유지·15일 없음),
// 채택 후속 시트(8일 경과 1회·응답 후 0회·이벤트 1건, 같은 방문 S12 → S09 재표시 0).
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createDbPort, q } from "../../packages/db/src/index.js";
import { api, DB, editableMockup } from "./helpers.js";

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
  await setResultAge(5);
  await page.reload();
  await expect(page.getByTestId("me-quota")).toBeVisible();
  await expect(page.getByTestId("retest-banner")).toHaveCount(0);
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
  // ⑤ 남은 두 시안을 닫기로 처리한 뒤 재진입하면 시트 0회, 닫은 시안의 응답 이벤트 0건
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
  const dismissed = await sql(
    `select id from mockups where job_id = $1 and followup_dismissed_at is not null`,
    [jobId],
  );
  expect(dismissed).toHaveLength(2);
  for (const m of dismissed)
    expect(
      await sql(
        `select 1 from events where name = 'adoption_followup_answer' and props->>'mockup_id' = $1`,
        [String(m.id)],
      ),
    ).toHaveLength(0);
  void browser;
});

test("AC-01-59 ① 결과 공유 /r: 소유자에게 result.retestHint가 보이고 공개 보기(다른 브라우저)에는 없다, noindex", async ({
  browser,
}) => {
  const rid = (
    await sql(
      `select result_id from projects where id = (select project_id from generation_jobs where id = $1)`,
      [jobId],
    )
  )[0]?.result_id;
  const res = await api(page, "POST", "/api/share", {
    targetType: "result",
    targetId: String(rid),
  });
  expect([200, 201], JSON.stringify(res.body)).toContain(res.status);
  const shareId = String(res.body.shareId);
  await page.goto(`/r/${shareId}`);
  await expect(
    page.getByText("1주 뒤 다시 해 보면 결과가 얼마나 일관된지 알려드려요"),
  ).toBeVisible();
  const other = await browser.newContext({ baseURL: BASE });
  const p = await other.newPage();
  const resp = await p.goto(`/r/${shareId}`);
  expect(resp?.headers()["x-robots-tag"]).toContain("noindex");
  await expect(p.getByTestId("result-public")).toBeVisible();
  await expect(p.getByText("1주 뒤 다시 해 보면 결과가 얼마나 일관된지 알려드려요")).toHaveCount(0);
  await expect(p.getByRole("link", { name: "나도 진단하기" })).toBeVisible();
  await other.close();
});
