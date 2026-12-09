// M8 E2E 화면 × 상태(01장 1.12.1, AC-01-44): 표의 모든 (화면, 상태)가 ?__state=<state>로 렌더되고(화면 뿌리에 data-state),
// 빈 화면·영문 message·스택 트레이스가 없다. 같은 순회로 07장 시각 회귀 스냅샷(AC-07-12, 3뷰포트)을 남긴다. 계약: ASM-208.
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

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
/** 화면별 경로. 상태 화면은 고정 픽스처로 렌더하므로 경로의 id는 형식만 맞는 더미다(ASM-208). */
const DUMMY = "00000000-0000-4000-8000-000000000000";
const ROUTE: Record<string, string> = {
  S01: "/",
  S02: `/d/${DUMMY}`,
  S03: "/r/AAAAAAAAAAAAAAAAAAAAAA",
  S04: "/login?next=%2Fme",
  S05: "/onboarding/consent?next=%2Fme",
  S06: `/brief?result=${DUMMY}`,
  S07: `/g/${DUMMY}`,
  S08: `/g/${DUMMY}`,
  S09: `/edit/${DUMMY}`,
  S10: `/edit/${DUMMY}?modal=export`,
  S11: `/edit/${DUMMY}?modal=share`,
  S12: "/me",
  S13: "/p/AAAAAAAAAAAAAAAAAAAAAA",
};
const ENGLISH_ERR =
  /Application error|could not be found|Internal Server Error|Unhandled Runtime Error|TypeError|ReferenceError|\bat [\w.$]+ \(/;
const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];

test("AC-01-44 1.12.1 표에서 S01~S13 상태를 읽는다(화면마다 1개 이상)", () => {
  for (const sc of Object.keys(ROUTE))
    expect(
      PAIRS.some(([x]) => x === sc),
      sc,
    ).toBe(true);
  expect(PAIRS.length).toBeGreaterThan(Object.keys(ROUTE).length);
});

// 화면마다 독립 테스트(한 화면의 실패가 다른 화면 검사를 막지 않게): 상태 × 3뷰포트
for (const screen of Object.keys(ROUTE))
  test(`AC-01-44 ${screen} 모든 상태가 ?__state=로 렌더(data-state), 빈 화면·영문 message·스택 0 / AC-07-12 3뷰포트 스냅샷`, async ({
    page,
  }) => {
    test.setTimeout(600_000);
    const base = ROUTE[screen] ?? "/";
    for (const [, state] of PAIRS.filter(([x]) => x === screen)) {
      const url = `${base}${base.includes("?") ? "&" : "?"}__state=${state}`;
      for (const vp of VIEWPORTS) {
        await page.setViewportSize(vp);
        await page.goto(url);
        await page
          .locator(`[data-state="${state}"]`)
          .first()
          .waitFor({ state: "attached", timeout: 10_000 })
          .catch(() => undefined);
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
