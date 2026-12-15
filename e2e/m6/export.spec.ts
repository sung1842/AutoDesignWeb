// M6 E2E S10 내보내기(01장 1.9): AC-01-41(게이트 미통과 버전 다운로드 비활성)·AC-01-42(첫 성공 채택 1회)·AC-01-56 ①(200% 확대 1열 편집에서 HTML 내보내기).
// v1(선택 스냅샷)은 생성 게이트를 통과한 버전이라 passed. 편집 저장본은 넘침 픽스처(푸터 워드마크 + 라틴 40자)로 G-04 failed.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createDbPort, q } from "../../packages/db/src/index.js";
import { DB, editableMockup } from "./helpers.js";

const BASE = "http://localhost:3100";
let ctx: BrowserContext;
let page: Page;
let mockupId = "";
test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  // AC-01-56 ①: 1280×800 데스크톱(pointer: fine)에서 200% 확대 = CSS 폭 640
  ctx = await browser.newContext({
    baseURL: BASE,
    viewport: { width: 640, height: 400 },
    deviceScaleFactor: 2,
  });
  page = await ctx.newPage();
});
test.afterAll(async () => {
  await ctx?.close();
});

async function adoption(): Promise<{ adopted: boolean; events: number }> {
  const db = createDbPort(DB);
  try {
    return await db.withService(async (tx) => {
      const m = await q(tx, "select adopted_at from mockups where id = $1", [mockupId]);
      const e = await q(
        tx,
        "select count(*)::int as n from events where name = 'mockup_adopted' and props->>'mockup_id' = $1",
        [mockupId],
      );
      return { adopted: m.rows[0]?.adopted_at !== null, events: Number(e.rows[0]?.n ?? 0) };
    });
  } finally {
    await db.close();
  }
}

test("준비: 편집 가능한 시안", async () => {
  test.setTimeout(300_000);
  ({ mockupId } = await editableMockup(page, "v_fit"));
});

test("AC-01-56 ① 200% 확대(폭 640): 1열 탭 편집 + [내보내기] → HTML 내려받기 완료, AC-01-42 채택 1회", async () => {
  test.setTimeout(180_000);
  await page.goto(`/edit/${mockupId}`);
  await expect(page.getByRole("tab", { name: "미리보기" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "편집" })).toBeVisible();
  await page.getByTestId("export").click();
  const modal = page.getByTestId("export-modal");
  await expect(modal).toBeVisible();
  await expect(modal.getByTestId("export-notice")).toContainText("생성형 AI로 만든 결과물이에요");
  const examples = modal.getByTestId("export-examples");
  if (await examples.isVisible())
    await examples.getByRole("button", { name: "그대로 진행" }).click();
  const dl = modal.getByTestId("export-download");
  await expect(dl).toBeEnabled();
  const wait = page.waitForEvent("download", { timeout: 120_000 });
  await dl.click();
  const file = await wait;
  expect(await file.failure()).toBeNull();
  await expect(modal.getByTestId("export-toast")).toHaveText("내려받았어요");
  await expect.poll(adoption, { timeout: 10_000 }).toEqual({ adopted: true, events: 1 });
  // 두 번째 내보내기(토큰)도 채택 이벤트는 그대로 1
  await modal.getByLabel(/색·서체·간격 값 파일/).check(); // MC-8: 화면에 "토큰" 노출 금지(ASM-191)
  await modal.getByLabel(/HTML\+CSS/).uncheck();
  const wait2 = page.waitForEvent("download", { timeout: 120_000 });
  await dl.click();
  await wait2;
  expect(await adoption()).toEqual({ adopted: true, events: 1 });
});

test("AC-01-41 게이트 미통과(편집 저장본 failed) 버전에서 [내려받기] 비활성", async () => {
  test.setTimeout(180_000);
  await page.goto(`/edit/${mockupId}`);
  await page.getByRole("tab", { name: "편집" }).click();
  await page.getByRole("tab", { name: "텍스트" }).click();
  // 넘침 픽스처(ASM-150, versions.test AC-06-41과 같음): 줄바꿈 없는 푸터 워드마크 + 끊김 없는 라틴 40자 → 375 넘침(G-04)로
  // 게이트가 결정적으로 failed(BLK-043 소유자 승인 수정, 2026-12-15. G-08 실가동 뒤 머리말 수정본은 passed)
  const wordmark = page.locator('[id="slot-slots.footer.wordmark"]');
  await wordmark.fill(`${await wordmark.inputValue()}${"W".repeat(40)}`);
  await page.getByTestId("export").click();
  const modal = page.getByTestId("export-modal");
  await expect(modal.getByTestId("export-gate")).toBeVisible();
  await expect(modal.getByTestId("export-download")).toBeDisabled();
  await expect(modal.getByTestId("export-gate")).toContainText("확인에서 문제가 있어", {
    timeout: 90_000,
  });
  await expect(modal.getByTestId("export-download")).toBeDisabled();
});
