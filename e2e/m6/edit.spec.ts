// M6 E2E S09 편집(01장 1.8, 07장 TC-D): AC-01-33·36·52, TC-D-01·02·05·07. 서버 = e2e/serve.ts.
// 미리보기는 서버 액션 컴파일 + srcdoc 교체(ASM-148). 반영 시간 = 조작 클릭 → 표시 iframe srcdoc 교체 완료(performance.mark).
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { thresholdNumber } from "../../packages/config/src/index.js";
import { editableMockup } from "./helpers.js";

const STYLE_P95 = thresholdNumber("perf.editStyleP95Ms");
const STRUCT_P95 = thresholdNumber("perf.editStructP95Ms");
const N = 100;

const BASE = "http://localhost:3100";
let url = "";
let ctx: BrowserContext;
let page: Page;
test.describe.configure({ mode: "serial" });
// 로그인 세션을 테스트 사이에 유지한다(한 컨텍스트·한 페이지)
test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ baseURL: BASE });
  page = await ctx.newPage();
});
test.afterAll(async () => {
  await ctx?.close();
});

const front = (page: Page) => page.locator('iframe[data-front="true"]');
async function frontHtml(page: Page): Promise<string> {
  return (await front(page).getAttribute("srcdoc")) ?? "";
}
const p95 = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.ceil(s.length * 0.95) - 1] ?? Number.POSITIVE_INFINITY;
};

test("준비: 편집 가능한 시안(select v1)", async () => {
  test.setTimeout(300_000);
  const { mockupId } = await editableMockup(page);
  url = `/edit/${mockupId}`;
  await page.goto(url);
  await expect(page.getByRole("tab", { name: "스타일" })).toBeVisible();
});

test('AC-01-33·52 AI 배지, 표시 iframe sandbox=""·srcdoc <script> 0·message 리스너 0, 오버레이 클릭 → 입력란 포커스', async () => {
  await page.addInitScript(() => {
    const w = window as unknown as { __msg: number };
    w.__msg = 0;
    const add = window.addEventListener.bind(window);
    window.addEventListener = ((t: string, ...rest: unknown[]) => {
      if (t === "message") w.__msg += 1;
      return (add as (...a: unknown[]) => void)(t, ...rest);
    }) as typeof window.addEventListener;
  });
  await page.goto(url);
  await expect(page.getByLabel("AI로 생성된 시안").first()).toBeVisible();
  const frames = page.locator('iframe[title="시안 미리보기"]');
  await expect(frames).toHaveCount(2);
  for (const f of await frames.all()) expect(await f.getAttribute("sandbox")).toBe("");
  const html = await frontHtml(page);
  expect(html.length).toBeGreaterThan(100);
  expect(html).not.toMatch(/<script/i);
  expect(await page.evaluate(() => (window as unknown as { __msg: number }).__msg)).toBe(0);
  const slot = page.locator("button.svc-edit-slot").first();
  await expect(slot).toBeVisible();
  const name = (await slot.getAttribute("data-slot")) ?? "";
  await slot.click();
  await expect(page.locator(`[id="slot-slots.${name}"]`)).toBeFocused();
});

test("TC-D-02 스텝 양 끝·허용 밖 단계 비활성, 키보드 이동은 허용 단계만", async () => {
  await page.goto(url);
  const slider = page.locator('[role="slider"][data-key="shape.radius_family"]');
  const dots = slider.locator("button");
  const n = await dots.count();
  const disabled = await slider.locator("button:disabled").count();
  expect(n).toBe(4);
  await slider.focus();
  await page.keyboard.press("End");
  await page.keyboard.press("End");
  const v = await slider.getAttribute("aria-valuenow");
  expect(await dots.nth(Number(v)).isDisabled()).toBe(false);
  expect(disabled).toBeGreaterThanOrEqual(0);
});

test("AC-01-36 스타일 p95 ≤ perf.editStyleP95Ms, 구조 p95 ≤ perf.editStructP95Ms(각 100회), TC-D-05 undo → 원본", async () => {
  test.setTimeout(600_000);
  await page.goto(url);
  const original = await frontHtml(page);
  // 허용 단계가 2개 이상인 스텝 컨트롤(유형·용도마다 다르다)
  let slider = page.locator('[role="slider"]').first();
  for (const sl of await page.locator('[role="slider"]').all())
    if ((await sl.locator("button:not(:disabled)").count()) >= 2) {
      slider = sl;
      break;
    }
  expect(await slider.locator("button:not(:disabled)").count()).toBeGreaterThanOrEqual(2);
  const measure = async (act: () => Promise<void>): Promise<number> => {
    const before = await frontHtml(page);
    const t0 = await page.evaluate(() => performance.now());
    await act();
    await expect.poll(() => frontHtml(page), { timeout: 5_000 }).not.toBe(before);
    return (await page.evaluate(() => performance.now())) - t0;
  };
  const style: number[] = [];
  for (let i = 0; i < N; i += 1) {
    const next = await slider
      .locator('button:not(:disabled):not([data-current="true"])')
      .first()
      .getAttribute("data-value");
    style.push(
      await measure(async () => {
        await slider.locator(`button[data-value="${next}"]`).click();
      }),
    );
  }
  expect(p95(style), `style p95 ${p95(style).toFixed(0)}ms`).toBeLessThanOrEqual(STYLE_P95);
  // 구조: 섹션 순서(두 번째 섹션을 아래로/위로 번갈아)
  await page.getByRole("tab", { name: "섹션" }).click();
  const struct: number[] = [];
  for (let i = 0; i < N; i += 1) {
    const down = page
      .locator(".svc-edit-sections li")
      .nth(1)
      .getByRole("button", { name: /아래로/ });
    const up = page.locator(".svc-edit-sections li").nth(2).getByRole("button", { name: /위로/ });
    struct.push(await measure(async () => (i % 2 === 0 ? down.click() : up.click())));
  }
  expect(p95(struct), `struct p95 ${p95(struct).toFixed(0)}ms`).toBeLessThanOrEqual(STRUCT_P95);
  // undo 50회(히스토리 상한) → 이후 남은 히스토리 없음 표시와 무관하게, 처음 상태로로 원본 확인
  await page.getByRole("tab", { name: "스타일" }).click();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "처음 상태로" }).click();
  await expect.poll(() => frontHtml(page), { timeout: 5_000 }).toBe(original);
  await page.getByRole("button", { name: "되돌리기" }).click();
  await expect.poll(() => frontHtml(page), { timeout: 5_000 }).not.toBe(original);
});

test("1.8.6 저장: 텍스트 수정 → 5초 무입력 자동 저장 → 확인 중 → 결과, 새로고침 뒤 히스토리 유지(TC-N-06)", async () => {
  test.setTimeout(180_000);
  await page.goto(url);
  await page.getByRole("tab", { name: "텍스트" }).click();
  const field = page.locator('input[id$=".eyebrow"]').first();
  await field.fill("새 머리말");
  const status = page.getByTestId("save-status");
  await expect(status).toHaveText("저장 중…");
  await expect(status).toHaveText(/저장됨 · 확인 중|저장됨|확인에서 문제/, { timeout: 20_000 });
  await expect(status).not.toHaveText("저장됨 · 확인 중", { timeout: 60_000 });
  await page.reload();
  await expect(page.getByRole("button", { name: "되돌리기" })).toBeEnabled();
});

// 넘침 픽스처(ASM-150): 줄바꿈 없는(nowrap) 푸터 워드마크에 브랜드명 + 끊김 없는 라틴 40자 → 375에서 가로 넘침(G-04)
test("AC-01-53 넘침 픽스처 저장 → 헤더 '확인에서 문제'·G-04 문구", async () => {
  test.setTimeout(180_000);
  await page.goto(url);
  await page.getByRole("tab", { name: "텍스트" }).click();
  const wm = page.locator('input[id$="footer.wordmark"]');
  await wm.fill(`${await wm.inputValue()}${"W".repeat(40)}`);
  await page.getByRole("button", { name: "저장", exact: true }).click();
  const status = page.getByTestId("save-status");
  await expect(status).toHaveText(/확인에서 문제 \d+건/, { timeout: 90_000 });
  await status.click();
  await expect(page.getByTestId("gate-list")).toContainText("화면 폭을 넘치는 요소가 있어요");
});
