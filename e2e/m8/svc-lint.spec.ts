// M8 E2E: 서비스 UI 린터(01장 1.13.4 SVC-L·04장 AI 티 린터, AC-01-46·AC-04-29). `pnpm lint:service-ui`가 이 파일을 실행한다.
// S01~S14 기본 상태 × 07장 시각 회귀 뷰포트 3종에서 SVC-L error 0·AI 티 린터 error 0, 빌드·소스 정적 규칙(L10·L11) 0. 계약: ASM-203.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { join } from "node:path";
import { lintAll } from "../../packages/linter/src/index.js";
import { lintSnapshotOf } from "../../apps/worker/src/render/lint-snapshot.js";
import { svcLintInPage, svcLintStatic } from "../../scripts/qa/svc-lint.js";
import { prepareScreens, screenRoutes, type ScreenIds } from "./helpers.js";

const ROOT = join(import.meta.dirname, "../..");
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

test("AC-01-46 SVC-L10·L11 정적: Phosphor 밖 아이콘 import 0, 빌드 CSS shadcn 기본 HSL 0", () => {
  expect(svcLintStatic(ROOT).filter((f) => f.severity === "error")).toEqual([]);
});

test("AC-01-46 준비: 화면 순회용 사용자·시안·공유", async () => {
  test.setTimeout(300_000);
  Object.assign(ids, await prepareScreens(page));
});

test("AC-01-46 S01~S14 기본 상태 × 뷰포트 3: SVC-L error 0, AI 티 린터 error 0", async () => {
  test.setTimeout(600_000);
  // 화면마다 결과를 모두 모은 뒤 판정한다(첫 위반에서 멈추지 않게 soft)
  for (const [screen, path] of screenRoutes(ids))
    for (const vp of VIEWPORTS) {
      const at = `${screen} ${vp.width}×${vp.height}`;
      await page.setViewportSize(vp);
      await page.goto(path());
      await page.waitForLoadState("networkidle");
      const svc = (await page.evaluate(svcLintInPage)).filter((f) => f.severity === "error");
      expect
        .soft(
          svc.map((f) => `${f.id} ${f.where} ${f.detail}`),
          at,
        )
        .toEqual([]);
      const snap = await lintSnapshotOf(
        page as unknown as Parameters<typeof lintSnapshotOf>[0],
        vp.width,
      );
      const ai = lintAll({ snapshot: snap }, { stages: ["D", "P"] }).filter(
        (f) => f.severity === "error",
      );
      expect
        .soft(
          ai.map((f) => `${f.rule}: ${f.message}`),
          at,
        )
        .toEqual([]);
    }
});
