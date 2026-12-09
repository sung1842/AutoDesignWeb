// M8 E2E: 사용자 화면 route = S01~S15(01장 1.3 표, AC-01-03). 정적 대조 + Playwright 순회(200·정의된 리다이렉트·오류 상태).
// S15는 404 공통 화면(1.12.2 NOT_FOUND 문구·[처음으로], 영문 기본 문구 0). 계약: ASSUMPTIONS ASM-202.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createDbPort, q } from "../../packages/db/src/index.js";
import { api, DB, editableMockup } from "../m6/helpers.js";

const ROOT = join(import.meta.dirname, "../..");
const APP = join(ROOT, "apps/web/src/app");
const KO_SRC = readFileSync(join(ROOT, "apps/web/src/copy/ko.ts"), "utf8");
const NOT_FOUND = /"error\.NOT_FOUND":\s*"([^"]+)"/.exec(KO_SRC)?.[1] ?? "";

/** 01장 1.3 화면 표의 route 칸에서 경로 패턴(`/x/[id]`)을 모은다. 모달(?modal=)·S15(상태 공통)는 제외. */
function specRoutes(): Set<string> {
  const md = readFileSync(join(ROOT, "docs/spec/v2/01_ux_screens.md"), "utf8");
  const out = new Set<string>();
  for (const l of md.split("\n")) {
    const m = /^\| (S\d{2}) \| [^|]+ \| ([^|]+) \|/.exec(l);
    if (!m || m[1] === "S15") continue;
    for (const r of (m[2] ?? "").matchAll(/`(\/[^`?\s]*)/g))
      out.add((r[1] ?? "").replace(/\[[^\]]+\]/g, "[]"));
  }
  return out;
}
/** 앱의 사용자 화면 route(page.tsx·HTML route.ts). /admin(06장 관리자 콘솔)·/api·/auth·정적 자원 라우트는 사용자 화면이 아니다. */
function appRoutes(): Set<string> {
  const out = new Set<string>();
  const walk = (d: string, rel: string): void => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) {
        if (/^(api|admin|auth|assets|fonts|render|_)/.test(n) && rel === "") continue;
        walk(p, n.startsWith("(") ? rel : `${rel}/${n}`);
      } else if (n === "page.tsx" || (n === "route.ts" && /^\/p\//.test(rel)))
        out.add((rel || "/").replace(/\[[^\]]+\]/g, "[]"));
    }
  };
  walk(APP, "");
  return out;
}

let ctx: BrowserContext;
let page: Page;
const ids = { session: "", result: "", rShare: "", jobId: "", mockupId: "", pShare: "" };
test.describe.configure({ mode: "serial" });
test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext();
  page = await ctx.newPage();
});
test.afterAll(async () => {
  await ctx?.close();
});

test("AC-01-03 앱 사용자 화면 route 목록 = S01~S14 표의 route(S15는 상태 공통 화면)", () => {
  const spec = specRoutes();
  const app = appRoutes();
  expect([...app].filter((r) => !spec.has(r)).sort()).toEqual([]);
  expect([...spec].filter((r) => !app.has(r)).sort()).toEqual([]);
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
  const versionId = String((m.body.currentVersion as { id?: string } | undefined)?.id ?? "");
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
    (p) => ["S14", () => p] as [string, () => string],
  ),
];
for (const [screen, path] of ROUTES)
  test(`AC-01-03 ${screen} 순회: 200(정의된 리다이렉트 포함), 오류 화면·영문 기본 문구 없음`, async () => {
    const res = await page.goto(path());
    expect(res?.status(), path()).toBe(200);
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
