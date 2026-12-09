// M8 E2E 전 여정(00장 §7.2 RC 추가 제품 조건 ①, AC-00-08): P0 기능만 켠 빌드에서 익명 진단 → 로그인(native = dev_mail_outbox)
// → 결과 귀속 → 생성 → 선택 → 편집 → 내보내기 3종 → 공유. 노출 시안은 BLK-008 해소 전까지 후보에서 만든다(ASM-150). 계약: ASM-206.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createDbPort, q } from "../../packages/db/src/index.js";
import { latestMagicLink } from "../../packages/db/src/testing/fixtures.js";
import { answerOne } from "../m4/helpers.js";
import { DB, waitDone } from "../m5/helpers.js";
import { ensureMockups } from "../m6/helpers.js";

const BASE = "http://localhost:3100";
let ctx: BrowserContext;
let page: Page;
let jobId = "";
let surveyId = "";
test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ baseURL: BASE, acceptDownloads: true });
  page = await ctx.newPage();
});
test.afterAll(async () => {
  await ctx?.close();
});

test("AC-00-08 P0 빌드: 기능 플래그 파일의 P2 기능(레퍼런스 임베딩 등) 전부 꺼짐", () => {
  const flags = JSON.parse(readFileSync("config/feature-flags.json", "utf8")) as Record<
    string,
    unknown
  >;
  for (const [k, v] of Object.entries(flags)) if (!k.startsWith("$")) expect(v, k).toBe(false);
});

test("AC-00-08 ① 익명 진단 완주 → 결과", async () => {
  test.setTimeout(300_000);
  await page.goto("/");
  await page.getByRole("button", { name: "진단 시작" }).click();
  for (let i = 0; i < 40; i++) if ((await answerOne(page, i)) === "done") break;
  await expect(page).toHaveURL(/\/d\/[0-9a-f-]{36}\/result$/);
  surveyId = /\/d\/([0-9a-f-]{36})\/result/.exec(page.url())?.[1] ?? "";
});

test("AC-00-08 ② 결과 → 브리프 → 로그인(매직링크) → 동의 → 생성, 결과가 로그인 사용자에게 귀속", async () => {
  test.setTimeout(300_000);
  await page
    .getByRole("link", { name: "이 취향으로 내 사이트 시안 만들기" })
    .or(page.getByRole("button", { name: "이 취향으로 내 사이트 시안 만들기" }))
    .first()
    .click();
  await expect(page).toHaveURL(/\/brief/);
  await page.getByRole("button", { name: "카페·식당·공방" }).click();
  await page.getByLabel("브랜드 이름").fill("한결 베이커리");
  await page.getByLabel("한 줄 소개").fill("동네에서 매일 아침 굽는 빵집");
  await page.getByLabel("예약하기").check();
  await page.getByRole("button", { name: "시안 만들기" }).click();
  await expect(page).toHaveURL(/\/login/);
  const email = `journey-${Date.now()}@example.com`;
  await page.getByLabel("이메일").fill(email);
  await page.getByRole("button", { name: "로그인 링크 받기" }).click();
  await expect(page.getByTestId("sent")).toContainText(email);
  const db = createDbPort(DB);
  try {
    await page.goto(await latestMagicLink(db, email));
    await expect(page).toHaveURL(/\/onboarding\/consent/);
    await page.getByLabel("만 14세 이상입니다.").check();
    await page.getByLabel(/이용약관/).check();
    await page.getByRole("button", { name: "시작하기" }).click();
    await expect(page).toHaveURL(/\/g\/[0-9a-f-]{36}/, { timeout: 60_000 });
    jobId = /\/g\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
    const own = await db.withService((tx) =>
      q(
        tx,
        `select s.user_id = j.owner_id as attached from diagnosis_sessions s, generation_jobs j
          where s.id = $1 and j.id = $2`,
        [surveyId, jobId],
      ),
    );
    expect(own.rows[0]?.attached).toBe(true);
  } finally {
    await db.close();
  }
});

test("AC-00-08 ③ 생성 종료 → S08 선택 → S09 편집 → 내보내기 3종(HTML·React·DTCG) 내려받기", async () => {
  test.setTimeout(400_000);
  await waitDone(page, jobId, 180);
  await ensureMockups(jobId);
  await page.goto(`/g/${jobId}`);
  await page.getByRole("button", { name: "이 시안 다듬기" }).first().click();
  await expect(page).toHaveURL(/\/edit\//, { timeout: 60_000 });
  await page.getByTestId("export").click();
  const modal = page.getByTestId("export-modal");
  await expect(modal).toBeVisible();
  for (const box of await modal.locator('input[name="format"]').all()) await box.check();
  const examples = modal.getByTestId("export-examples");
  if (await examples.isVisible())
    await examples.getByRole("button", { name: "그대로 진행" }).click();
  const got: string[] = [];
  page.on("download", (d) => got.push(d.suggestedFilename()));
  await expect(modal.getByTestId("export-download")).toBeEnabled({ timeout: 120_000 });
  await modal.getByTestId("export-download").click();
  for (const f of ["html_zip", "react_zip", "dtcg_json"])
    await expect(modal.getByTestId(`export-row-${f}`)).toHaveAttribute("data-state", "done", {
      timeout: 180_000,
    });
  await expect.poll(() => got.length, { timeout: 30_000 }).toBe(3);
  await modal.getByRole("button", { name: "닫기" }).click();
});

test("AC-00-08 ④ 공유: 공개 전환 → 공유 링크 /p/<id> 200(로그인 없는 다른 브라우저)", async ({
  browser,
}) => {
  await page.getByTestId("share").click();
  const modal = page.getByTestId("share-modal");
  await expect(modal).toBeVisible();
  // 공개 전환은 API 응답 뒤에 체크 상태가 바뀐다(제어 컴포넌트)
  await modal.getByRole("switch").click();
  await expect(modal.getByRole("switch")).toBeChecked();
  const url = await modal.getByTestId("share-url").inputValue();
  expect(url).toMatch(/\/p\/[A-Za-z0-9_-]{22}$/);
  const other = await browser.newContext();
  const p2 = await other.newPage();
  const res = await p2.goto(new URL(new URL(url).pathname, BASE).href);
  expect(res?.status()).toBe(200);
  await other.close();
});
