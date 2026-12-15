// M8 E2E 오류 목 주입(01장 1.12 표, AC-01-45) S09·S10·S11 구간: 실제 편집 가능한 시안(e2e/m6 helpers)에서
// 저장·내보내기·공유 요청만 목 응답으로 바꿔 정의된 문구·행동이 보이고 원문 코드·영문 message는 보이지 않는지 본다. ASM-211.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { KO, t } from "../../apps/web/src/copy/ko.js";
import { editableMockup } from "../m6/helpers.js";

let ctx: BrowserContext;
let page: Page;
let url = "";
let jobId = "";
test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ baseURL: "http://localhost:3100" });
  page = await ctx.newPage();
});
test.afterAll(async () => {
  await ctx?.close();
});
const errBody = (code: string, extra: Record<string, unknown> = {}) => ({
  error: { code, message: `english ${code} message`, requestId: "req_test", ...extra },
});
async function noRawCode(): Promise<void> {
  const body = await page.locator("body").innerText();
  expect(body).not.toContain("english ");
  expect(body).not.toMatch(/\b[A-Z]{3,}_[A-Z_]+\b/);
}
/** 로컬 백업(1.8.6 ①) 없이 연다: 앞 테스트의 미저장 편집이 복원되지 않게. */
async function fresh(path: string): Promise<void> {
  // 편집 화면 밖(약관)에서 지운다: 편집 화면에서 지우면 복원 직후 백업이 다시 쓰인다
  await page.goto("/terms");
  await page.evaluate(() => window.localStorage.clear());
  await page.goto(path);
}
/** 텍스트 탭 첫 머리말을 고치고 [저장]. */
async function editAndSave(text: string): Promise<void> {
  await page.getByRole("tab", { name: KO["edit.tab.text"] }).click();
  const field = page.locator('input[id$=".eyebrow"]').first();
  await field.fill(text);
  await page.getByRole("button", { name: KO["edit.save"], exact: true }).click();
}

test("준비: 편집 가능한 시안(select v1)", async () => {
  test.setTimeout(300_000);
  const m = await editableMockup(page);
  url = `/edit/${m.mockupId}`;
  jobId = m.jobId;
});

test("AC-01-45 S09 VERSION_CONFLICT 409: 배너 + [최신 내용 불러오기]", async () => {
  await page.route("**/api/mockups/*/versions", (r) =>
    r.fulfill({ status: 409, json: errBody("VERSION_CONFLICT") }),
  );
  await fresh(url);
  await editAndSave("충돌 테스트");
  const b = page.getByTestId("save-conflict");
  await expect(b).toContainText(KO["edit.conflict"]);
  await expect(b.getByRole("button", { name: KO["edit.conflict.reload"] })).toBeVisible();
  await noRawCode();
  await page.unroute("**/api/mockups/*/versions");
});

test("AC-01-45 S09 EDIT_GATE_FAILED 422: 배너 + 마지막 op 되돌림(G-13은 표현 문구)", async () => {
  for (const [failed, key] of [
    [["G-02"], "error.EDIT_GATE_FAILED"],
    [["GATE_FAILED:G-13"], "edit.g13Reverted"],
  ] as const) {
    await page.route("**/api/mockups/*/versions", (r) =>
      r.fulfill({ status: 422, json: errBody("EDIT_GATE_FAILED", { details: { failed } }) }),
    );
    await fresh(url);
    const field = page.locator('input[id$=".eyebrow"]').first();
    await page.getByRole("tab", { name: KO["edit.tab.text"] }).click();
    const before = await field.inputValue();
    await editAndSave(`되돌림 테스트 ${key}`);
    await expect(page.getByText(KO[key])).toBeVisible();
    await expect(field).toHaveValue(before);
    await noRawCode();
    await page.unroute("**/api/mockups/*/versions");
  }
});

test("AC-01-45 S09 서버 오류 5xx: 2·4·8초 재시도 후 저장 실패 배너 + [다시 시도]", async () => {
  test.setTimeout(60_000);
  let n = 0;
  await page.route("**/api/mockups/*/versions", (r) => {
    n += 1;
    return r.fulfill({ status: 500, json: errBody("INTERNAL") });
  });
  await fresh(url);
  await editAndSave("서버 오류 테스트");
  const b = page.getByTestId("save-error");
  await expect(b).toBeVisible({ timeout: 25_000 });
  await expect(b).toContainText(KO["edit.saveFailed"]);
  await expect(b.getByRole("button", { name: KO["edit.retry"] })).toBeVisible();
  expect(n).toBe(4);
  await noRawCode();
  await page.unroute("**/api/mockups/*/versions");
});

for (const [name, status, body, text] of [
  [
    "VERSION_GATE_NOT_PASSED",
    409,
    errBody("VERSION_GATE_NOT_PASSED"),
    KO["error.VERSION_GATE_NOT_PASSED"],
  ],
  [
    "RATE_LIMITED",
    429,
    errBody("RATE_LIMITED", { retryAfterS: 42 }),
    t("error.RATE_LIMITED", { retryAfterS: 42 }),
  ],
  ["INTERNAL", 500, errBody("INTERNAL"), KO["error.INTERNAL"]],
] as const)
  test(`AC-01-45 S10 내보내기 요청 ${name}: 1.12 문구, 원문 코드 0`, async () => {
    test.setTimeout(120_000);
    await page.route("**/api/mockup-versions/*/exports", (r) => r.fulfill({ status, json: body }));
    await fresh(`${url}?modal=export`);
    const modal = page.getByTestId("export-modal");
    await expect(modal).toBeVisible();
    const proceed = modal.getByRole("button", { name: KO["export.proceed"] });
    if (await proceed.isVisible()) await proceed.click();
    const dl = modal.getByTestId("export-download");
    await expect(dl).toBeEnabled({ timeout: 90_000 });
    await dl.click();
    await expect(modal.getByTestId("export-error")).toContainText(text);
    await noRawCode();
    await page.unroute("**/api/mockup-versions/*/exports");
  });

test("AC-01-45 S10 내보내기 잡 failed(EXPORT_ERROR): 문구 + [문의하기]", async () => {
  test.setTimeout(120_000);
  await page.route("**/api/mockup-versions/*/exports", (r) =>
    r.fulfill({ status: 202, json: { exportId: "00000000-0000-4000-8000-0000000000e9" } }),
  );
  await page.route("**/api/exports/*", (r) =>
    r.fulfill({ json: { status: "failed", errorCode: "EXPORT_ERROR" } }),
  );
  await fresh(`${url}?modal=export`);
  const modal = page.getByTestId("export-modal");
  await expect(modal).toBeVisible();
  const proceed = modal.getByRole("button", { name: KO["export.proceed"] });
  if (await proceed.isVisible()) await proceed.click();
  await expect(modal.getByTestId("export-download")).toBeEnabled({ timeout: 90_000 });
  await modal.getByTestId("export-download").click();
  const e = modal.getByTestId("export-error");
  await expect(e).toContainText(KO["export.error"], { timeout: 10_000 });
  await expect(e.getByRole("link", { name: KO["brief.support"] })).toHaveAttribute(
    "href",
    "/support",
  );
  await noRawCode();
  await page.unroute("**/api/mockup-versions/*/exports");
  await page.unroute("**/api/exports/*");
});

for (const [name, status, code, key] of [
  ["VERSION_GATE_NOT_PASSED", 409, "VERSION_GATE_NOT_PASSED", "share.gateNotPassed"],
  ["SHARE_DISABLED", 503, "SHARE_DISABLED", "share.disabled"],
] as const)
  test(`AC-01-45 S11 공유 링크 만들기 ${name}: 1.12 문구, 원문 코드 0`, async () => {
    test.setTimeout(120_000);
    await page.route("**/api/share", (r) =>
      r.request().method() === "POST" ? r.fulfill({ status, json: errBody(code) }) : r.continue(),
    );
    await fresh(`${url}?modal=share`);
    const modal = page.getByTestId("share-modal");
    await modal.getByRole("switch").click();
    const msg = modal.getByTestId("share-msg");
    await expect(msg).toHaveText(KO[key], { timeout: 90_000 });
    if (code === "SHARE_DISABLED") await expect(modal.getByRole("switch")).toBeDisabled();
    await noRawCode();
    await page.unroute("**/api/share");
  });

// S07·S08(1.12 잡 오류 표, 1.7.1 기타): 폴링 응답을 failed로 바꾸면 코드별 문구 + [다시 만들기], 다시 만들기 거부는 S06과 같은 문구·행동
for (const [code, key] of [
  ["GEN_TIMEOUT", "error.GEN_TIMEOUT"],
  ["NO_ELIGIBLE", "error.NO_ELIGIBLE"],
  ["WORKER_LOST", "error.WORKER_LOST"],
  ["BLOCKED_BRAND", "error.BLOCKED_BRAND"],
] as const)
  test(`AC-01-45 S07 잡 failed(${code}): 1.12 문구 + [다시 만들기], 원문 코드 0`, async () => {
    await page.route(`**/api/generations/${jobId}`, async (r) => {
      const res = await r.fetch();
      const v = (await res.json()) as Record<string, unknown>;
      await r.fulfill({
        json: {
          ...v,
          status: "failed",
          phase: "done",
          errorCode: code,
          mockups: [],
          pollAfterMs: null,
        },
      });
    });
    await page.goto(`/g/${jobId}`);
    const f = page.getByTestId("failed");
    await expect(f).toContainText(KO[key]);
    await expect(f.getByTestId("regen")).toHaveText(KO["gen.retry"]);
    await noRawCode();
    await page.unroute(`**/api/generations/${jobId}`);
  });

for (const [name, status, body, text, link] of [
  [
    "QUOTA_DAY",
    429,
    errBody("QUOTA_DAY"),
    KO["error.QUOTA_DAY"],
    { name: KO["brief.toMe"], href: "/me" },
  ],
  [
    "JOB_IN_PROGRESS",
    409,
    errBody("JOB_IN_PROGRESS", { details: { jobId: "00000000-0000-4000-8000-0000000000a0" } }),
    KO["error.JOB_IN_PROGRESS"],
    { name: KO["brief.jobProgress"], href: "/g/00000000-0000-4000-8000-0000000000a0" },
  ],
  ["GEN_DISABLED", 503, errBody("GEN_DISABLED"), KO["error.GEN_DISABLED"], null],
] as const)
  test(`AC-01-45 S08 같은 정보로 다시 만들기 → ${name}: 확인 시트 후 1.12 문구·행동`, async () => {
    let posted = 0;
    await page.route("**/api/projects/*/generations", (r) => {
      posted += 1;
      return r.fulfill({ status, json: body });
    });
    // 완료(succeeded) 화면으로 고정(이 환경의 잡은 BLK-008로 failed일 수 있다)
    await page.route(`**/api/generations/${jobId}`, async (r) => {
      const res = await r.fetch();
      const v = (await res.json()) as Record<string, unknown>;
      await r.fulfill({
        json: { ...v, status: "succeeded", phase: "done", errorCode: null, pollAfterMs: null },
      });
    });
    await page.goto(`/g/${jobId}`);
    await page.getByTestId("regen").click();
    const sheet = page.getByTestId("regen-sheet");
    await expect(sheet).toContainText(/생성 횟수 1회가 사용돼요\(오늘 남은 \d+회\)/);
    expect(posted).toBe(0);
    await sheet.getByRole("button", { name: KO["gen.regenGo"] }).click();
    const e = page.getByTestId("regen-error");
    await expect(e).toContainText(text);
    if (link)
      await expect(e.getByRole("link", { name: link.name })).toHaveAttribute("href", link.href);
    expect(posted).toBe(1);
    await noRawCode();
    await page.unroute("**/api/projects/*/generations");
    await page.unroute(`**/api/generations/${jobId}`);
  });
