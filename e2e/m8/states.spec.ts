// M8 E2E 화면 × 상태(01장 1.12.1, AC-01-44): 표의 모든 (화면, 상태)가 ?__state=<state>로 렌더되고(화면 뿌리에 data-state),
// 빈 화면·영문 message·스택 트레이스가 없다. 같은 순회로 07장 시각 회귀 스냅샷(AC-07-12, 3뷰포트)을 남긴다. 계약: ASM-208.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { prepareScreens, type ScreenIds } from "./helpers.js";

/** 1.12.1 표 → [화면, 상태] 목록(백틱 안의 상태 이름, 괄호 설명 제외). */
function matrix(): [string, string][] {
  const md = readFileSync("docs/spec/v2/01_ux_screens.md", "utf8");
  const a = md.indexOf("### 1.12.1");
  const b = md.indexOf("### 1.12.2", a);
  const out: [string, string][] = [];
  for (const l of md.slice(a, b).split("\n")) {
    const m = /^\| (S\d{2}) \|(.*)$/.exec(l);
    if (!m) continue;
    for (const s of (m[2] ?? "").matchAll(/`([a-z0-9_]+)`/g)) {
      const st = s[1] ?? "";
      if (!out.some(([x, y]) => x === m[1] && y === st)) out.push([m[1] ?? "", st]);
    }
  }
  return out;
}
const PAIRS = matrix();
/** 화면별 기본 경로(준비한 ids 사용). S10·S11은 S09 모달. */
const ROUTE: Record<string, (i: ScreenIds) => string> = {
  S01: () => "/",
  S02: (i) => `/d/${i.session}`,
  S03: (i) => `/r/${i.rShare}`,
  S04: () => "/login?next=%2Fme",
  S05: () => "/onboarding/consent?next=%2Fme",
  S06: (i) => `/brief?result=${i.result}`,
  S07: (i) => `/g/${i.jobId}`,
  S08: (i) => `/g/${i.jobId}`,
  S09: (i) => `/edit/${i.mockupId}`,
  S10: (i) => `/edit/${i.mockupId}?modal=export`,
  S11: (i) => `/edit/${i.mockupId}?modal=share`,
  S12: () => "/me",
  S13: (i) => `/p/${i.pShare}`,
};
const ENGLISH_ERR =
  /Application error|could not be found|Internal Server Error|Unhandled Runtime Error|TypeError|ReferenceError|\bat [\w.$]+ \(/;
const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];

let ctx: BrowserContext;
let page: Page;
const ids: ScreenIds = { session: "", result: "", rShare: "", jobId: "", mockupId: "", pShare: "" };
test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ baseURL: "http://localhost:3100" });
  page = await ctx.newPage();
});
test.afterAll(async () => {
  await ctx?.close();
});

test("AC-01-44 1.12.1 표에서 S01~S13 상태를 읽는다(화면마다 1개 이상)", () => {
  for (const s of Object.keys(ROUTE))
    expect(
      PAIRS.some(([x]) => x === s),
      s,
    ).toBe(true);
  expect(PAIRS.length).toBeGreaterThan(Object.keys(ROUTE).length);
});

test("AC-01-44 준비: 화면 순회용 사용자·시안·공유", async () => {
  test.setTimeout(300_000);
  Object.assign(ids, await prepareScreens(page));
});

test("AC-01-44 모든 (화면, 상태)가 ?__state=로 렌더(data-state), 빈 화면·영문 message·스택 0 / AC-07-12 3뷰포트 스냅샷", async () => {
  test.setTimeout(1_200_000);
  for (const [screen, state] of PAIRS) {
    const base = ROUTE[screen]?.(ids) ?? "/";
    const url = `${base}${base.includes("?") ? "&" : "?"}__state=${state}`;
    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      await page.goto(url);
      await page.waitForLoadState("networkidle");
      const at = `${screen} ${state} ${vp.width}`;
      await expect.soft(page.locator(`[data-state="${state}"]`).first(), at).toBeAttached();
      const text = (await page.locator("body").innerText()).trim();
      expect.soft(text.length, at).toBeGreaterThan(0);
      expect.soft(text, at).not.toMatch(ENGLISH_ERR);
      await expect
        .soft(page, at)
        .toHaveScreenshot(`${screen}-${state}-${vp.width}.png`, { fullPage: true });
    }
  }
});
