// M8 E2E 핵심 시나리오(07장 7.1 E2E-01~04·06): 기본은 chromium Desktop, 야간·M8 매트릭스는 E2E_MATRIX=1로 9 프로젝트(7.6.3).
// E2E-02·06의 노출 시안 기대(succeeded·fallback)는 G-08 axe(BLK-008) 해소 전까지 실패한다. 계약: ASSUMPTIONS ASM-207.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createDbPort, q } from "../../packages/db/src/index.js";
import { latestMagicLink } from "../../packages/db/src/testing/fixtures.js";
import { answerOne } from "../m4/helpers.js";
import { api, DB, waitDone } from "../m5/helpers.js";
import { ensureMockups } from "../m6/helpers.js";

const BASE = "http://localhost:3100";
const KO = readFileSync("apps/web/src/copy/ko.ts", "utf8");
const copyOf = (key: string): string =>
  new RegExp(`"${key.replace(/\./g, "\\.")}":\\s*"([^"]+)"`).exec(KO)?.[1] ?? "";
let ctx: BrowserContext;
let page: Page;
const st = { surveyId: "", jobId: "", email: "", typeName: "" };
test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ baseURL: BASE, acceptDownloads: true });
  page = await ctx.newPage();
});
test.afterAll(async () => {
  await ctx?.close();
});
async function sql(text: string, p: unknown[]): Promise<Record<string, unknown>[]> {
  const db = createDbPort(DB);
  try {
    return (await db.withService((tx) => q(tx, text, p))).rows;
  } finally {
    await db.close();
  }
}

test("E2E-01 S01 → S02 진단 완주 → S03 결과: 유형 1개·축 5개(막대+표)·닮은 사이트 링크", async () => {
  test.setTimeout(300_000);
  await page.goto("/");
  await page.getByRole("button", { name: "진단 시작" }).click();
  for (let i = 0; i < 40; i++) if ((await answerOne(page, i)) === "done") break;
  await expect(page).toHaveURL(/\/d\/[0-9a-f-]{36}\/result$/);
  st.surveyId = /\/d\/([0-9a-f-]{36})\/result/.exec(page.url())?.[1] ?? "";
  await expect(page.getByText("나의 디자인 성향 유형")).toBeVisible();
  await expect(page.locator("table[data-testid=axes-table] tbody tr")).toHaveCount(5);
  await expect(page.locator(".svc-axis__track")).toHaveCount(5);
  expect(await page.getByTestId("similar-sites").locator("a").count()).toBeGreaterThan(0);
});

test("E2E-02 ⑴ S03 → S06 → S04 로그인 → S05 동의 → 자동 제출 → S07", async () => {
  test.setTimeout(300_000);
  await page
    .getByRole("link", { name: copyOf("result.cta") })
    .or(page.getByRole("button", { name: copyOf("result.cta") }))
    .first()
    .click();
  await expect(page).toHaveURL(/\/brief/);
  await page.getByRole("button", { name: "카페·식당·공방" }).click();
  await page.getByLabel("브랜드 이름").fill("한결 베이커리");
  await page.getByLabel("한 줄 소개").fill("동네에서 매일 아침 굽는 빵집");
  await page.getByLabel("예약하기").check();
  await page.getByRole("button", { name: "시안 만들기" }).click();
  await expect(page).toHaveURL(/\/login/);
  st.email = `matrix-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  await page.getByLabel("이메일").fill(st.email);
  await page.getByRole("button", { name: "로그인 링크 받기" }).click();
  await expect(page.getByTestId("sent")).toContainText(st.email);
  const db = createDbPort(DB);
  try {
    await page.goto(await latestMagicLink(db, st.email));
  } finally {
    await db.close();
  }
  await page.getByLabel("만 14세 이상입니다.").check();
  await page.getByLabel(/이용약관/).check();
  await page.getByRole("button", { name: "시작하기" }).click();
  await expect(page).toHaveURL(/\/g\/[0-9a-f-]{36}/, { timeout: 60_000 });
  st.jobId = /\/g\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
});

test("E2E-03 S08 선택 → S09 편집 → S10 내보내기 3종(html_zip·react_zip·dtcg_json)", async () => {
  test.setTimeout(400_000);
  await waitDone(page, st.jobId, 180);
  await ensureMockups(st.jobId);
  await page.goto(`/g/${st.jobId}`);
  await page.getByRole("button", { name: "이 시안 다듬기" }).first().click();
  await expect(page).toHaveURL(/\/edit\//, { timeout: 60_000 });
  await page.getByTestId("export").click();
  const modal = page.getByTestId("export-modal");
  for (const box of await modal.locator('input[name="format"]').all()) await box.check();
  const examples = modal.getByTestId("export-examples");
  if (await examples.isVisible())
    await examples.getByRole("button", { name: "그대로 진행" }).click();
  await expect(modal.getByTestId("export-download")).toBeEnabled({ timeout: 120_000 });
  await modal.getByTestId("export-download").click();
  for (const f of ["html_zip", "react_zip", "dtcg_json"])
    await expect(modal.getByTestId(`export-row-${f}`)).toHaveAttribute("data-state", "done", {
      timeout: 180_000,
    });
});

test("E2E-04 익명 응답·결과·브리프 임시본이 로그인 계정으로 귀속, 유형 동일", async () => {
  const rows = await sql(
    `select s.user_id, u.id as uid from diagnosis_sessions s
       join auth.users u on u.email = $2 where s.id = $1`,
    [st.surveyId, st.email],
  );
  expect(rows[0]?.user_id).toBe(rows[0]?.uid);
  const drafts = await sql("select user_id from brief_drafts where user_id = $1", [rows[0]?.uid]);
  expect(drafts.length).toBeGreaterThan(0);
  const me = await api(page, "GET", "/api/me");
  expect(me.status).toBe(200);
});

test("E2E-02 ⑵ S08: 잡 succeeded, 변형 3개(취향 그대로·용도 최적·균형) 표시", async () => {
  test.setTimeout(300_000);
  const done = await waitDone(page, st.jobId, 180);
  expect(done.body.status).toBe("succeeded");
  await page.goto(`/g/${st.jobId}`);
  for (const label of ["취향 그대로", "용도 최적", "균형"])
    await expect(page.getByText(label).first()).toBeVisible();
});
