// M8 E2E 브라우저 매트릭스·미지원 배너(07장 7.6.3, 01장 1.3 R-33, AC-07-11). 계약: ASSUMPTIONS ASM-207.
import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const KO = readFileSync("apps/web/src/copy/ko.ts", "utf8");
const BANNER = /"landing\.unsupported":\s*"([^"]+)"/.exec(KO)?.[1] ?? "";

test("AC-07-11 E2E_MATRIX=1이면 Playwright 프로젝트 9개 = {chromium, webkit, firefox} × {desktop, pixel7, iphone14}", () => {
  const out = execFileSync("npx", ["playwright", "test", "--list", "e2e/m8/matrix.spec.ts"], {
    env: { ...process.env, E2E_MATRIX: "1" },
    encoding: "utf8",
  });
  const names = new Set([...out.matchAll(/^\s*\[([a-z0-9-]+)\]/gm)].map((m) => m[1]));
  expect([...names].sort()).toEqual(
    ["chromium", "webkit", "firefox"]
      .flatMap((e) => ["desktop", "pixel7", "iphone14"].map((f) => `${e}-${f}`))
      .sort(),
  );
});

test("AC-07-11 야간 CI가 9조합으로 E2E-01~04·06(matrix.spec)을 실행한다", () => {
  const ci = readFileSync(".github/workflows/ci.yml", "utf8");
  const nightly = ci.slice(ci.indexOf("\n  nightly:"));
  expect(nightly).toMatch(/E2E_MATRIX: "1"|E2E_MATRIX=1/);
  expect(nightly).toMatch(/playwright test e2e\/m8\/matrix\.spec\.ts/);
  expect(nightly).toMatch(/matrix-fallback\.spec\.ts/);
  const spec = ["e2e/m8/matrix.spec.ts", "e2e/m8/matrix-fallback.spec.ts"]
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");
  for (const id of ["E2E-01", "E2E-02", "E2E-03", "E2E-04", "E2E-06"])
    expect(spec).toContain(`test("${id} `);
});

test("AC-07-11 미지원 브라우저(Chrome 100·Safari 15)는 S01 상단 배너, 지원 브라우저는 배너 없음(차단 없음)", async ({
  browser,
}) => {
  const OLD = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.4896.60 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Safari/605.1.15",
  ];
  for (const ua of OLD) {
    const ctx = await browser.newContext({ userAgent: ua });
    const p = await ctx.newPage();
    await p.goto("/");
    await expect(p.getByTestId("unsupported-browser")).toHaveText(BANNER);
    await expect(p.getByRole("button", { name: "진단 시작" })).toBeVisible();
    await ctx.close();
  }
  const ctx = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  });
  const p = await ctx.newPage();
  await p.goto("/");
  await expect(p.getByTestId("unsupported-browser")).toHaveCount(0);
  await ctx.close();
});
