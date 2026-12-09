// e2e(07장 7.1 L2 시각 회귀). 기준 이미지는 렌더 환경 지문별 폴더(09장 9.4.1 S-02, D-0910).
// maxDiffPixelRatio는 config/test-policy.json에서만 읽는다(테스트 파일 재지정 금지, 07장 7.3).
import { readFileSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import { renderEnvId } from "./e2e/render-env.js";

const policy = JSON.parse(readFileSync("config/test-policy.json", "utf8")) as {
  visual: { maxDiffPixelRatio: number };
};
export const RENDER_ENV_ID = process.env.RENDER_ENV_ID ?? renderEnvId();
/** M4 이후 E2E는 웹 서버가 필요하다(e2e/serve.ts, ASM-100). e2e/m0~m3만 고른 실행에서는 띄우지 않는다. */
const dirs = process.argv.filter((a) => a.startsWith("e2e/"));
const needWeb = dirs.length === 0 || dirs.some((d) => !/^e2e\/m[0-3](\/|$)/.test(d));
const E2E_PORT = 3100;
/**
 * 07장 7.6.3 브라우저 매트릭스: {chromium, webkit, firefox} × {Desktop 1280×800, Pixel 7, iPhone 14} = 9 프로젝트(E2E_MATRIX=1).
 * 기본(PR·M0~M7, D-0911)은 chromium Desktop 1개. 로컬에 없는 엔진은 needs_ci(browser-webkit·browser-firefox).
 * Firefox는 모바일 에뮬레이션(isMobile)을 지원하지 않아 화면 크기·UA·터치만 맞춘다.
 */
const ENGINES = ["chromium", "webkit", "firefox"] as const;
const FORMS = {
  desktop: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
  pixel7: devices["Pixel 7"],
  iphone14: devices["iPhone 14"],
} as const;
export const MATRIX = ENGINES.flatMap((engine) =>
  Object.entries(FORMS).map(([form, d]) => {
    const { defaultBrowserType: _drop, ...use } = d as typeof d & { defaultBrowserType?: string };
    void _drop;
    const fx = engine === "firefox" ? { isMobile: undefined, hasTouch: undefined } : {};
    return { name: `${engine}-${form}`, use: { ...use, ...fx, browserName: engine } };
  }),
);

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  snapshotPathTemplate: `e2e/__screenshots__/${RENDER_ENV_ID}/{testFileName}/{arg}{ext}`,
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: policy.visual.maxDiffPixelRatio,
      animations: "disabled",
    },
  },
  projects: process.env.E2E_MATRIX === "1" ? MATRIX : [{ name: "chromium" }],
  use: { baseURL: `http://localhost:${E2E_PORT}` },
  ...(needWeb
    ? {
        webServer: {
          command: "pnpm exec tsx e2e/serve.ts",
          url: `http://localhost:${E2E_PORT}/`,
          reuseExistingServer: false,
          // 서버 준비(DB 초기화·next build) 대기 상한. 테스트 타임아웃이 아니다
          timeout: 600_000,
          stdout: "pipe",
        },
      }
    : {}),
});
