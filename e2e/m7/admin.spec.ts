// M7 E2E /admin 화면 존재 은닉(09장 9.4.9 ②, 00장 AC-00-19, 06장 6.11.2·6.5.4). 계약: ASSUMPTIONS ASM-166.
// 익명·일반 계정 → /admin/* 전부 404(관리자 단서 없음). 관리자 후보(role=admin ∧ ADMIN_EMAILS)의 aal1 세션은
// /admin/mfa로 보내고(6.11.2), /admin/mfa 자체는 후보가 아니면 404. e2e 서버의 ADMIN_EMAILS = admin@example.com(e2e/serve.ts).
import { expect, test, type Page } from "@playwright/test";
import { createDbPort } from "../../packages/db/src/index.js";
import { latestMagicLink } from "../../packages/db/src/testing/fixtures.js";
import { DB, loginAndConsent } from "../m5/helpers.js";

/** 00장 10.1 ADM-01~13 화면 경로(01장·06장 6.12.3 /admin). */
const PAGES = [
  "/admin",
  "/admin/metrics",
  "/admin/flags",
  "/admin/jobs",
  "/admin/reports",
  "/admin/support",
  "/admin/users",
  "/admin/references",
  "/admin/survey-items",
  "/admin/eval-sets",
  "/admin/blocked-brands",
  "/admin/rights-requests",
  "/admin/invites",
  "/admin/audit-logs",
  "/admin/mfa",
];

async function hidden(page: Page, tag: string): Promise<void> {
  for (const p of PAGES) {
    const r = await page.goto(p);
    expect(r?.status(), `${tag} ${p}`).toBe(404);
    expect(page.url(), `${tag} ${p}`).toContain(p);
    await expect(page.locator("body"), `${tag} ${p}`).not.toContainText(/관리자|admin|MFA|OTP/i);
  }
}

test("AC-00-19 익명 → /admin/* 전부 404", async ({ page }) => {
  await hidden(page, "anon");
});

test("AC-00-19 일반 계정 → /admin/* 전부 404", async ({ page }) => {
  const db = createDbPort(DB);
  try {
    await loginAndConsent(page, db);
  } finally {
    await db.close();
  }
  await hidden(page, "user");
});

test("6.11.2 관리자 후보 aal1 → /admin은 /admin/mfa로, MFA 화면에 코드 입력란", async ({ page }) => {
  const db = createDbPort(DB);
  try {
    await page.goto("/login?next=%2Fadmin");
    await page.getByLabel("이메일").fill("admin@example.com");
    await page.getByRole("button", { name: "로그인 링크 받기" }).click();
    await expect(page.getByTestId("sent")).toContainText("admin@example.com");
    await page.goto(await latestMagicLink(db, "admin@example.com"));
  } finally {
    await db.close();
  }
  for (const p of ["/admin", "/admin/jobs", "/admin/users"]) {
    await page.goto(p);
    await expect(page, p).toHaveURL(/\/admin\/mfa(\?|$)/);
  }
  await expect(page.getByLabel("인증 코드")).toBeVisible();
  // aal1에서도 API는 404(화면만 MFA로 보낸다)
  const r = await page.request.get("/api/admin/flags");
  expect(r.status()).toBe(404);
});
