// M8 E2E 닮은 사이트 표기(08장 8.10.2·AC-08-45): 결과 화면 닮은 사이트 영역 로고 요소(img·배경 이미지·svg) 0, 고지 문구,
// 외부 링크 nofollow·noopener, 공유 카드(결과 이미지 저장 캔버스)·OG 이미지 텍스트에 레퍼런스 사이트명 0. 계약: ASM-205.
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createDbPort, q } from "../../packages/db/src/index.js";
import { html as ogHtml, type TypeText } from "../../scripts/og/build.js";
import { DB } from "../m5/helpers.js";

interface Fx {
  anonId: string;
  sessionId: string;
}
const FX = (): Record<string, Fx> =>
  JSON.parse(readFileSync("e2e/.results.json", "utf8")) as Record<string, Fx>;
const KO = readFileSync("apps/web/src/copy/ko.ts", "utf8");
const copyOf = (key: string): string =>
  new RegExp(`"${key.replace(/\./g, "\\.")}":\\s*"([^"]+)"`).exec(KO)?.[1] ?? "";

/** 레퍼런스 사이트 표시 이름 전체(DB). */
async function siteNames(): Promise<string[]> {
  const db = createDbPort(DB);
  try {
    const r = await db.withService((tx) => q(tx, "select title_ko from reference_sites", []));
    return r.rows.map((x) => String(x.title_ko ?? "")).filter((t) => t.length >= 2);
  } finally {
    await db.close();
  }
}

test("AC-08-45 결과 화면 닮은 사이트: img·배경 이미지·svg 0, 고지 문구, 모든 외부 링크 nofollow·noopener", async ({
  browser,
  baseURL,
}) => {
  const fx = FX()["type-T3"] ?? Object.values(FX())[0];
  expect(fx).toBeTruthy();
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: "anon_id", value: fx?.anonId ?? "", url: baseURL! }]);
  const page = await ctx.newPage();
  await page.goto(`/d/${fx?.sessionId}/result`);
  const area = page.getByTestId("similar-sites");
  await expect(area).toBeVisible();
  expect(await area.locator("a").count()).toBeGreaterThan(0);
  await expect(area.locator("img, svg, picture, object, embed")).toHaveCount(0);
  const bg = await area.evaluate(
    (e) =>
      [e, ...e.querySelectorAll("*")].filter((x) => getComputedStyle(x).backgroundImage !== "none")
        .length,
  );
  expect(bg).toBe(0);
  for (const a of await area.locator("a").all()) {
    const rel = (await a.getAttribute("rel")) ?? "";
    expect(rel).toContain("nofollow");
    expect(rel).toContain("noopener");
  }
  await expect(page.getByText(copyOf("result.sites.notice"))).toBeVisible();
  await ctx.close();
});

test("AC-08-45 공유 카드(결과 이미지 저장) 캔버스에 그린 글자에 레퍼런스 사이트명 0", async ({
  browser,
  baseURL,
}) => {
  const names = await siteNames();
  expect(names.length).toBeGreaterThan(0);
  const fx = FX()["type-T3"] ?? Object.values(FX())[0];
  const ctx = await browser.newContext({ acceptDownloads: true });
  await ctx.addCookies([{ name: "anon_id", value: fx?.anonId ?? "", url: baseURL! }]);
  // 캔버스 fillText·strokeText 호출을 기록한다
  await ctx.addInitScript(() => {
    const w = window as unknown as { __canvasText: string[] };
    w.__canvasText = [];
    const p = CanvasRenderingContext2D.prototype;
    for (const k of ["fillText", "strokeText"] as const) {
      const orig = p[k];
      p[k] = function (
        this: CanvasRenderingContext2D,
        text: string,
        ...rest: [number, number, number?]
      ) {
        w.__canvasText.push(String(text));
        return orig.call(this, text, ...rest);
      };
    }
  });
  const page = await ctx.newPage();
  await page.goto(`/d/${fx?.sessionId}/result`);
  const shown = (await page.getByTestId("similar-sites").locator("a").allInnerTexts()).join("\n");
  await page.getByRole("button", { name: copyOf("result.share") }).click();
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: copyOf("result.share.image") }).click();
  await dl;
  const drawn = await page.evaluate(
    () => (window as unknown as { __canvasText: string[] }).__canvasText,
  );
  expect(drawn.length).toBeGreaterThan(0);
  const text = drawn.join("\n");
  for (const n of names) expect(text, n).not.toContain(n);
  // 화면에 보인 닮은 사이트 이름도 카드에 없다
  for (const n of shown
    .split("\n")
    .map((x) => x.trim())
    .filter((x) => x.length >= 2))
    expect(text).not.toContain(n);
  await ctx.close();
});

test("AC-08-45 OG 이미지 템플릿(유형별 8장) 텍스트에 레퍼런스 사이트명 0", async ({ page }) => {
  const names = await siteNames();
  const types = (
    JSON.parse(readFileSync("data/taxonomy/types.json", "utf8")) as { items: TypeText[] }
  ).items;
  expect(types.length).toBeGreaterThan(0);
  for (const t of types) {
    await page.setContent(ogHtml(t));
    const text = await page.locator("body").innerText();
    for (const n of names) expect(text, `${t.id}: ${n}`).not.toContain(n);
  }
});
