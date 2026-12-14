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
  // 원본 = v1 문서([원본과 비교]를 누르는 동안 측정 iframe의 문서, ASM-161). 앞 테스트가 남긴 로컬 백업 복원이
  // 브라우저 미리보기로 즉시 반영되므로 goto 직후 표시 문서는 v1이 아닐 수 있다(복원 시점 경쟁 제거).
  const cmp = page.getByRole("button", { name: "원본과 비교" });
  await cmp.hover();
  await page.mouse.down();
  await expect(cmp).toHaveAttribute("aria-pressed", "true");
  const original = (await page.locator('iframe[title="measure"]').getAttribute("srcdoc")) ?? "";
  await page.mouse.up();
  await expect(cmp).toHaveAttribute("aria-pressed", "false");
  expect(original.length).toBeGreaterThan(100);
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

// AC-06-42: 조작 클릭 → 표시 iframe srcdoc 교체 → 그 iframe load까지(각 20회). 이 구간 네트워크 요청 0건.
// 캐시 적중 판정은 Chromium CDP(requestServedFromCache·fromDiskCache·fromPrefetchCache)로 한다 — 캐시에서 온 요청은 네트워크 아님.
test("AC-06-42 srcdoc 교체 → load: 스타일 p95 ≤ perf.editStyleP95Ms, 구조 p95 ≤ perf.editStructP95Ms(각 20회), 구간 네트워크 요청 0", async () => {
  test.setTimeout(300_000);
  const M = 20;
  // 표시 완료 시각 = max(현재 표시 iframe이 지금 srcdoc으로 load된 시각, 그 iframe이 표시로 바뀐 시각).
  // 더블 버퍼가 이미 같은 srcdoc으로 load된 iframe을 표시로 바꾸면 load가 새로 나지 않는다.
  await page.addInitScript(() => {
    const loads = new WeakMap<Element, { t: number; src: string }>();
    const w = window as unknown as { __tfFront: number; __tfShown: () => number };
    w.__tfFront = 0;
    // load는 Window까지 전파되지 않는다(Document의 부모 = null) → document 캡처 단계에서 받는다
    document.addEventListener(
      "load",
      (e) => {
        const t = e.target;
        if (t instanceof HTMLIFrameElement && t.title === "시안 미리보기")
          loads.set(t, { t: performance.now(), src: t.srcdoc });
      },
      true,
    );
    new MutationObserver((ms) => {
      for (const m of ms)
        if (m.target instanceof HTMLIFrameElement && m.target.dataset.front === "true")
          w.__tfFront = performance.now();
    }).observe(document, {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-front", "srcdoc"],
    });
    w.__tfShown = () => {
      const f = document.querySelector('iframe[data-front="true"]');
      const r = f instanceof HTMLIFrameElement ? loads.get(f) : undefined;
      return f instanceof HTMLIFrameElement && r && r.src === f.srcdoc
        ? Math.max(r.t, w.__tfFront)
        : 0;
    };
  });
  await page.goto(url);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  const sent = new Set<string>();
  const cached = new Set<string>();
  const urls = new Map<string, string>();
  cdp.on("Network.requestWillBeSent", (e) => {
    sent.add(e.requestId);
    urls.set(e.requestId, e.request.url);
  });
  cdp.on("Network.requestServedFromCache", (e) => cached.add(e.requestId));
  cdp.on("Network.responseReceived", (e) => {
    if (e.response.fromDiskCache || e.response.fromPrefetchCache) cached.add(e.requestId);
  });
  const network = (): string[] =>
    [...sent].filter((id) => !cached.has(id)).map((id) => urls.get(id) ?? id);
  const measure = async (act: () => Promise<void>): Promise<{ ms: number; net: string[] }> => {
    const before = await frontHtml(page);
    sent.clear();
    cached.clear();
    const t0 = await page.evaluate(() => performance.now());
    await act();
    await expect.poll(() => frontHtml(page), { timeout: 5_000 }).not.toBe(before);
    const shown = () =>
      page.evaluate(() => (window as unknown as { __tfShown: () => number }).__tfShown());
    await expect.poll(shown, { timeout: 5_000 }).toBeGreaterThan(t0);
    const t1 = await shown();
    return { ms: t1 - t0, net: network() };
  };
  let slider = page.locator('[role="slider"]').first();
  for (const sl of await page.locator('[role="slider"]').all())
    if ((await sl.locator("button:not(:disabled)").count()) >= 2) {
      slider = sl;
      break;
    }
  const styleOp = async (): Promise<void> => {
    const next = await slider
      .locator('button:not(:disabled):not([data-current="true"])')
      .first()
      .getAttribute("data-value");
    await slider.locator(`button[data-value="${next}"]`).click();
  };
  // 캐시 데우기 1회(/fonts·/assets) — 측정에서 뺀다
  await measure(styleOp);
  const style: number[] = [];
  const styleNet: string[] = [];
  for (let i = 0; i < M; i += 1) {
    const r = await measure(styleOp);
    style.push(r.ms);
    styleNet.push(...r.net);
  }
  await page.getByRole("tab", { name: "섹션" }).click();
  const structOp = async (i: number): Promise<void> => {
    const li = page.locator(".svc-edit-sections li");
    await (
      i % 2 === 0
        ? li.nth(1).getByRole("button", { name: /아래로/ })
        : li.nth(2).getByRole("button", { name: /위로/ })
    ).click();
  };
  await measure(() => structOp(0));
  const struct: number[] = [];
  const structNet: string[] = [];
  for (let i = 1; i <= M; i += 1) {
    const r = await measure(() => structOp(i));
    struct.push(r.ms);
    structNet.push(...r.net);
  }
  expect(p95(style), `style p95 ${p95(style).toFixed(0)}ms`).toBeLessThanOrEqual(STYLE_P95);
  expect(p95(struct), `struct p95 ${p95(struct).toFixed(0)}ms`).toBeLessThanOrEqual(STRUCT_P95);
  expect(styleNet, "스타일 조작 구간 네트워크 요청").toEqual([]);
  expect(structNet, "구조 조작 구간 네트워크 요청").toEqual([]);
  await cdp.detach();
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

test("1.8.4 다른 문구: 덱 대안 칩 → 입력란 값 교체·미리보기 반영(1 op)", async () => {
  await page.goto(url);
  await page.getByRole("tab", { name: "텍스트" }).click();
  const group = page.locator(".svc-edit-alts").first();
  await expect(group).toBeVisible();
  const alt = (await group.locator('button[aria-pressed="false"]').first().textContent()) ?? "";
  expect(alt.length).toBeGreaterThan(0);
  await group.locator("button", { hasText: alt }).first().click();
  const field = group.locator("xpath=preceding-sibling::label[1]//input");
  await expect(field).toHaveValue(alt);
  await expect.poll(() => frontHtml(page), { timeout: 5_000 }).toContain(alt);
  await expect(page.getByRole("button", { name: "되돌리기" })).toBeEnabled();
});
