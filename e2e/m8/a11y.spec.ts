// M8 E2E 접근성(01장 AC-01-48, 09장 9.4.10 ②): axe serious/critical 0(S01~S14 기본 상태), 키보드만으로
// 진단 → 결과 → 브리프 → 생성 → 시안 선택 → 편집 → 내보내기 완주, 자극물 카드 접근 가능한 이름. 계약: ASSUMPTIONS ASM-204.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { createDbPort } from "../../packages/db/src/index.js";
import { latestMagicLink } from "../../packages/db/src/testing/fixtures.js";
import { DB, ensureMockups } from "../m6/helpers.js";
import { waitDone } from "../m5/helpers.js";
import { prepareScreens, screenRoutes, type ScreenIds } from "./helpers.js";

const BASE = "http://localhost:3100";
let ctx: BrowserContext;
let page: Page;
const ids: ScreenIds = { session: "", result: "", rShare: "", jobId: "", mockupId: "", pShare: "" };
test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 800 } });
  page = await ctx.newPage();
});
test.afterAll(async () => {
  await ctx?.close();
});

/** Tab만으로 이름이 맞는 요소에 초점을 옮긴다(최대 80회). 키보드 사용자의 순서 그대로. */
async function tabTo(p: Page, name: RegExp): Promise<void> {
  for (let i = 0; i < 80; i++) {
    await p.keyboard.press("Tab");
    const n = await p.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return "";
      const lb = el.getAttribute("aria-label");
      const byId = el.id ? document.querySelector(`label[for="${el.id}"]`)?.textContent : null;
      const wrap = el.closest("label")?.textContent;
      return (lb ?? byId ?? wrap ?? el.textContent ?? "").replace(/\s+/g, " ").trim();
    });
    if (name.test(n)) return;
  }
  throw new Error(`Tab으로 ${String(name)}에 닿지 못함`);
}

test("AC-01-48 키보드만: S01 → S02 진단(숫자키·A/B·Enter) → S03 결과, 모든 자극물 카드에 접근 가능한 이름", async () => {
  test.setTimeout(300_000);
  await page.goto("/");
  await tabTo(page, /^진단 시작$/);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("question")).toBeVisible();
  for (let n = 0; n < 60 && !page.url().includes("/result"); n++) {
    const q = page.getByTestId("question");
    if (!(await q.isVisible().catch(() => false))) {
      const cont = page.getByRole("button", { name: "계속하기" });
      if (await cont.isVisible().catch(() => false)) {
        await tabTo(page, /^계속하기$/);
        await page.keyboard.press("Enter");
      }
      await page.waitForTimeout(200);
      continue;
    }
    // 자극물 카드(버튼) 이름이 비어 있지 않다
    for (const b of await q.getByRole("button").all()) {
      const name = (await b.getAttribute("aria-label")) ?? (await b.innerText());
      expect(name.trim().length).toBeGreaterThan(0);
    }
    const seq = await q.getAttribute("data-seq");
    const kind = await q.getAttribute("data-kind");
    const key = kind === "ab" ? "a" : "1";
    await page.keyboard.press(key);
    await expect(async () => {
      // 자극물 디코드 전(ready 아님) 누른 키는 무시되므로 같은 문항이면 다시 누른다
      if (
        (await page
          .getByTestId("question")
          .getAttribute("data-seq", { timeout: 500 })
          .catch(() => null)) === seq
      )
        await page.keyboard.press(key);
      const cont = page.getByRole("button", { name: "계속하기" });
      if (await cont.isVisible().catch(() => false)) {
        await cont.focus();
        await page.keyboard.press("Enter");
      }
      const now = await page
        .getByTestId("question")
        .getAttribute("data-seq", { timeout: 500 })
        .catch(() => null);
      expect(page.url().includes("/result") || now !== seq).toBe(true);
    }).toPass();
  }
  await expect(page).toHaveURL(/\/result$/);
});

test("AC-01-48 키보드만: S06 브리프 입력·제출 → S04 로그인·S05 동의 → S07 생성 대기", async () => {
  test.setTimeout(300_000);
  await tabTo(page, /이 취향으로 내 사이트 시안 만들기/);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/brief/);
  await tabTo(page, /카페·식당·공방/);
  await page.keyboard.press("Enter");
  await tabTo(page, /브랜드 이름/);
  await page.keyboard.type("한결 베이커리");
  await tabTo(page, /한 줄 소개/);
  await page.keyboard.type("동네에서 매일 아침 굽는 빵집");
  await tabTo(page, /예약하기/);
  await page.keyboard.press("Space");
  await tabTo(page, /^시안 만들기$/);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/login/);
  const email = `kb-${Date.now()}@example.com`;
  await tabTo(page, /이메일/);
  await page.keyboard.type(email);
  await tabTo(page, /로그인 링크 받기/);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("sent")).toContainText(email);
  const db = createDbPort(DB);
  try {
    await page.goto(await latestMagicLink(db, email));
  } finally {
    await db.close();
  }
  await expect(page).toHaveURL(/\/onboarding\/consent/);
  await tabTo(page, /만 14세 이상/);
  await page.keyboard.press("Space");
  await tabTo(page, /이용약관.*동의/);
  await page.keyboard.press("Space");
  await tabTo(page, /^시작하기$/);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/g\/[0-9a-f-]{36}/, { timeout: 60_000 });
  ids.jobId = /\/g\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
});

test("AC-01-48 키보드만: S08 시안 선택 → S09 편집 → S10 내보내기 모달(Esc로 닫으면 초점이 트리거로)", async () => {
  test.setTimeout(300_000);
  await waitDone(page, ids.jobId, 180);
  await ensureMockups(ids.jobId);
  await page.goto(`/g/${ids.jobId}`);
  await tabTo(page, /^이 시안 다듬기$/);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/edit\//, { timeout: 60_000 });
  await tabTo(page, /^내보내기$/);
  await page.keyboard.press("Enter");
  const modal = page.getByTestId("export-modal");
  await expect(modal).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();
  await expect(page.getByTestId("export")).toBeFocused();
});

test("AC-01-48 axe serious/critical 0: S01~S14 기본 상태(axe-core)", async () => {
  test.setTimeout(600_000);
  // axe-core는 의존성 허용 목록 밖(BLK-008). 설치되면 그대로 실행된다
  const req = createRequire(import.meta.url);
  const axePath = req.resolve("axe-core/axe.min.js");
  const source = readFileSync(axePath, "utf8");
  Object.assign(ids, await prepareScreens(page));
  for (const [screen, path] of screenRoutes(ids)) {
    await page.goto(path());
    await page.waitForLoadState("networkidle");
    await page.addScriptTag({ content: source });
    const bad = await page.evaluate(async () => {
      const axe = (
        window as unknown as {
          axe: { run: () => Promise<{ violations: { id: string; impact: string }[] }> };
        }
      ).axe;
      const r = await axe.run();
      return r.violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .map((v) => v.id);
    });
    expect.soft(bad, screen).toEqual([]);
  }
});
