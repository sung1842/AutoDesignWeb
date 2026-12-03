// M6 E2E S11·S13(01장 1.10): AC-01-43 공유 토글 → 공개 /p 200(고정 배너·다른 도메인 sandbox="" iframe·noindex),
// 끄면 404(60초 안), 신고 자동 비공개(hidden_at)는 410 + S15 문구.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createDbPort, q } from "../../packages/db/src/index.js";
import { DB, editableMockup } from "./helpers.js";

const BASE = "http://localhost:3100";
let ctx: BrowserContext;
let page: Page;
let mockupId = "";
let shareUrl = "";
test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ baseURL: BASE });
  page = await ctx.newPage();
});
test.afterAll(async () => {
  await ctx?.close();
});

test("준비: 편집 가능한 시안", async () => {
  test.setTimeout(300_000);
  ({ mockupId } = await editableMockup(page, "v_bal"));
});

test('S11 토글 켜기 → 링크 표시, S13 공개 보기: 배너·sandbox="" 다른 도메인 iframe·noindex·CTA', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  await page.goto(`/edit/${mockupId}`);
  await page.getByTestId("share").click();
  const modal = page.getByTestId("share-modal");
  await modal.getByRole("switch").click();
  await expect(modal.getByTestId("share-url").or(modal.getByTestId("share-msg"))).toBeVisible({
    timeout: 60_000,
  });
  await expect(modal.getByTestId("share-msg")).toHaveCount(0);
  await expect(modal.getByTestId("share-url")).toBeVisible();
  shareUrl = await modal.getByTestId("share-url").inputValue();
  expect(shareUrl).toMatch(/\/p\/[A-Za-z0-9_-]{22}$/);
  const anon = await browser.newContext();
  try {
    const p = await anon.newPage();
    const res = await p.goto(shareUrl);
    expect(res?.status()).toBe(200);
    await expect(p).toHaveTitle("취향핏으로 만든 시안");
    await expect(p.getByTestId("share-banner")).toContainText(
      "취향핏에서 AI로 만든 시안 미리보기입니다. 실제 서비스가 아닙니다.",
    );
    expect(await p.locator('meta[name="robots"]').getAttribute("content")).toBe("noindex,nofollow");
    const f = p.locator("iframe");
    expect(await f.getAttribute("sandbox")).toBe("");
    const src = (await f.getAttribute("src")) ?? "";
    expect(new URL(src).host).not.toBe(new URL(BASE).host);
    await expect(p.getByRole("link", { name: "나도 내 취향으로 만들기" })).toHaveAttribute(
      "href",
      "/?ref=p",
    );
  } finally {
    await anon.close();
  }
});

test("AC-01-43 토글 끄면 60초 안에 404, 신고 자동 비공개 링크는 410 + S15 문구", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const modal = page.getByTestId("share-modal");
  await modal.getByRole("switch").click();
  await expect(modal.getByTestId("share-url")).toHaveCount(0);
  const anon = await browser.newContext();
  try {
    const p = await anon.newPage();
    await expect
      .poll(async () => (await p.goto(shareUrl))?.status(), { timeout: 60_000 })
      .toBe(404);
    // 다시 켠 뒤 신고 자동 비공개(hidden_at) 흉내
    await modal.getByRole("switch").click();
    await expect(modal.getByTestId("share-url")).toBeVisible();
    const id = shareUrl.split("/p/")[1] ?? "";
    const db = createDbPort(DB);
    try {
      await db.withService((tx) =>
        q(tx, "update share_links set hidden_at = now() where id = $1", [id]),
      );
    } finally {
      await db.close();
    }
    const res = await p.goto(shareUrl);
    expect(res?.status()).toBe(410);
    await expect(p.getByTestId("share-hidden")).toHaveText("신고로 검토 중인 페이지입니다");
  } finally {
    await anon.close();
  }
});
