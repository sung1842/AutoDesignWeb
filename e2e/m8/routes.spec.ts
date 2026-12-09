// M8 E2E: 사용자 화면 route 순회(01장 1.3 표, AC-01-03): 200·정의된 리다이렉트·오류 상태. 정적 대조는 routes-static.spec.ts.
// S15는 404 공통 화면(1.12.2 NOT_FOUND 문구·[처음으로], 영문 기본 문구 0). 계약: ASSUMPTIONS ASM-202.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createDbPort, q } from "../../packages/db/src/index.js";
import { api, DB, editableMockup } from "../m6/helpers.js";

const ROOT = join(import.meta.dirname, "../..");
const KO_SRC = readFileSync(join(ROOT, "apps/web/src/copy/ko.ts"), "utf8");
const NOT_FOUND = /"error\.NOT_FOUND":\s*"([^"]+)"/.exec(KO_SRC)?.[1] ?? "";

let ctx: BrowserContext;
let page: Page;
const ids = { session: "", result: "", rShare: "", jobId: "", mockupId: "", pShare: "" };
test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ baseURL: "http://localhost:3100" });
  page = await ctx.newPage();
});
test.afterAll(async () => {
  await ctx?.close();
});

test("AC-01-03 준비: 진단 결과·결과 공유·생성 잡·시안·시안 공유·진행 중 진단 세션", async () => {
  test.setTimeout(300_000);
  ({ mockupId: ids.mockupId, jobId: ids.jobId } = await editableMockup(page, "v_true"));
  const db = createDbPort(DB);
  try {
    const r = await db.withService((tx) =>
      q(
        tx,
        "select result_id from projects where id = (select project_id from generation_jobs where id = $1)",
        [ids.jobId],
      ),
    );
    ids.result = String(r.rows[0]?.result_id ?? "");
  } finally {
    await db.close();
  }
  const rs = await api(page, "POST", "/api/share", { targetType: "result", targetId: ids.result });
  expect([200, 201], JSON.stringify(rs.body)).toContain(rs.status);
  ids.rShare = String(rs.body.shareId);
  const m = await api(page, "GET", `/api/mockups/${ids.mockupId}`);
  const versionId = String((m.body.currentVersion as { versionId?: string } | undefined)?.versionId ?? "");
  const ps = await api(page, "POST", "/api/share", {
    targetType: "mockup",
    targetId: ids.mockupId,
    versionId,
  });
  expect(ps.status, JSON.stringify(ps.body)).toBe(201);
  ids.pShare = String(ps.body.shareId);
  expect((await api(page, "PATCH", `/api/share/${ids.pShare}`, { isPublic: true })).status).toBe(
    200,
  );
  const s = await api(page, "POST", "/api/surveys", { entry: "landing", restart: true });
  expect([200, 201]).toContain(s.status);
  ids.session = String(s.body.id);
});

const ROUTES: [string, () => string][] = [
  ["S01", () => "/"],
  ["S02", () => `/d/${ids.session}`],
  ["S03", () => `/r/${ids.rShare}`],
  ["S04", () => "/login?next=%2Fme"],
  ["S05", () => "/onboarding/consent?next=%2Fme"],
  ["S06", () => `/brief?result=${ids.result}`],
  ["S07·S08", () => `/g/${ids.jobId}`],
  ["S09", () => `/edit/${ids.mockupId}`],
  ["S10", () => `/edit/${ids.mockupId}?modal=export`],
  ["S11", () => `/edit/${ids.mockupId}?modal=share`],
  ["S12", () => "/me"],
  ["S13", () => `/p/${ids.pShare}`],
  ...["/terms", "/privacy", "/sources", "/licenses", "/pricing", "/support"].map(
    (p) => [`S14 ${p}`, () => p] as [string, () => string],
  ),
];
for (const [screen, path] of ROUTES)
  test(`AC-01-03 ${screen} 순회: 200(정의된 리다이렉트 포함), 오류 화면·영문 기본 문구 없음`, async () => {
    const res = await page.goto(path());
    expect(res?.status(), path()).toBe(200);
    // 클라이언트 렌더 화면(S02 등)은 첫 데이터 요청이 끝난 뒤 본문을 본다
    await page.waitForLoadState("networkidle");
    const text = await page.locator("body").innerText();
    expect(text).not.toMatch(
      /Application error|could not be found|Internal Server Error|Unhandled Runtime Error/i,
    );
    expect(text.trim().length).toBeGreaterThan(0);
  });

test("AC-01-03 S15 없는 경로 → 404, NOT_FOUND 문구·[처음으로], 영문 기본 문구 없음", async () => {
  const res = await page.goto(`/no-such-page-${Date.now()}`);
  expect(res?.status()).toBe(404);
  await expect(page.getByText(NOT_FOUND)).toBeVisible();
  await expect(page.getByRole("link", { name: "처음으로" })).toHaveAttribute("href", "/");
  expect(await page.locator("body").innerText()).not.toMatch(/could not be found|404:/i);
});
