// M8 E2E 오류 목 주입(01장 1.12 표, AC-01-45): 서버 오류 코드별 목 응답(page.route)을 주입하면 정의된 문구와 행동 버튼이
// 표시되고 원문 코드·영문 message는 보이지 않는다. S06(브리프 제출) 구간. 계약: ASSUMPTIONS ASM-209·211.
import { expect, test, type Page } from "@playwright/test";
import { KO, t } from "../../apps/web/src/copy/ko.js";

const DUMMY = "00000000-0000-4000-8000-000000000000";
const JOB = "00000000-0000-4000-8000-0000000000a0";
type Mock = { status: number; error: Record<string, unknown> };
const err = (status: number, code: string, extra: Record<string, unknown> = {}): Mock => ({
  status,
  error: { code, message: `english ${code} message`, requestId: "req_test", ...extra },
});

/** 로그인 상태 S06: /api/me 목, 프로젝트·생성 요청을 목으로 응답, 예시로 채우고 제출. */
async function submitWith(page: Page, o: { project?: Mock; generation?: Mock }): Promise<void> {
  await page.route("**/api/me", (r) =>
    r.fulfill({
      json: { quota: { dayLimit: 3, dayUsed: 1, monthLimit: 15, monthUsed: 4 } },
    }),
  );
  await page.route("**/api/projects", (r) =>
    o.project
      ? r.fulfill({ status: o.project.status, json: { error: o.project.error } })
      : r.fulfill({ status: 201, json: { projectId: DUMMY, maskedFields: {} } }),
  );
  await page.route("**/api/projects/*/generations", (r) =>
    o.generation
      ? r.fulfill({ status: o.generation.status, json: { error: o.generation.error } })
      : r.fulfill({ status: 202, json: { jobId: JOB } }),
  );
  await page.goto(`/brief?result=${DUMMY}`);
  await page.getByTestId("brief-sample").click();
  const cta = page.getByRole("button", { name: KO["brief.cta"] });
  await expect(cta).toBeEnabled();
  await cta.click();
}

const CASES: {
  name: string;
  project?: Mock;
  generation?: Mock;
  text: string;
  action?: { name: string; href: string };
}[] = [
  {
    name: "BLOCKED_BRAND high_risk",
    project: err(422, "BLOCKED_BRAND", { details: { reason: "high_risk" } }),
    text: KO["brief.blocked"],
    action: { name: KO["brief.support"], href: "/support" },
  },
  {
    name: "BLOCKED_BRAND phishing_term",
    project: err(422, "BLOCKED_BRAND", { details: { reason: "phishing_term" } }),
    text: KO["brief.blocked.phishing_term"],
    action: { name: KO["brief.support"], href: "/support" },
  },
  {
    name: "BLOCKED_BRAND prohibited_category",
    project: err(422, "BLOCKED_BRAND", { details: { reason: "prohibited_category" } }),
    text: KO["brief.blocked.prohibited_category"],
    action: { name: KO["brief.support"], href: "/support" },
  },
  {
    name: "BRAND_ATTESTATION_REQUIRED",
    project: err(422, "BRAND_ATTESTATION_REQUIRED"),
    text: KO["error.BRAND_ATTESTATION_REQUIRED"],
  },
  {
    name: "INVITE_REQUIRED",
    project: err(403, "INVITE_REQUIRED"),
    text: KO["error.INVITE_REQUIRED"],
  },
  {
    name: "PROJECT_LIMIT",
    project: err(409, "PROJECT_LIMIT"),
    text: KO["error.PROJECT_LIMIT"],
    action: { name: KO["brief.cleanup"], href: "/me" },
  },
  {
    name: "RATE_LIMITED(프로젝트)",
    project: err(429, "RATE_LIMITED", { retryAfterS: 30 }),
    text: t("error.RATE_LIMITED", { retryAfterS: 30 }),
  },
  {
    name: "QUOTA_DAY",
    generation: err(429, "QUOTA_DAY"),
    text: KO["error.QUOTA_DAY"],
    action: { name: KO["brief.toMe"], href: "/me" },
  },
  {
    name: "QUOTA_DAY cost_cap",
    generation: err(429, "QUOTA_DAY", { details: { reason: "cost_cap" } }),
    text: KO["brief.quotaCostCap"],
    action: { name: KO["brief.myRecords"], href: "/me" },
  },
  {
    name: "QUOTA_MONTH",
    generation: err(429, "QUOTA_MONTH"),
    text: KO["error.QUOTA_MONTH"],
    action: { name: KO["brief.toMe"], href: "/me" },
  },
  {
    name: "JOB_IN_PROGRESS",
    generation: err(409, "JOB_IN_PROGRESS", { details: { jobId: JOB } }),
    text: KO["error.JOB_IN_PROGRESS"],
    action: { name: KO["brief.jobProgress"], href: `/g/${JOB}` },
  },
  {
    name: "GEN_BUDGET_EXCEEDED",
    generation: err(503, "GEN_BUDGET_EXCEEDED"),
    text: KO["error.GEN_BUDGET_EXCEEDED"],
  },
  {
    name: "GEN_DISABLED",
    generation: err(503, "GEN_DISABLED"),
    text: KO["error.GEN_DISABLED"],
  },
  {
    name: "INTERNAL(알 수 없는 코드)",
    generation: err(500, "SOMETHING_NEW"),
    text: KO["error.INTERNAL"],
  },
];

for (const c of CASES)
  test(`AC-01-45 S06 ${c.name}: 1.12 문구·행동 표시, 원문 코드·영문 message 0`, async ({
    page,
  }) => {
    await submitWith(page, c);
    const box = page.getByTestId("brief-error");
    await expect(box).toBeVisible();
    await expect(box).toContainText(c.text);
    const body = await page.locator("body").innerText();
    expect(body).not.toContain("english ");
    expect(body).not.toMatch(/\b[A-Z]{3,}_[A-Z_]+\b/);
    if (c.action) {
      const a = box.getByRole("link", { name: c.action.name });
      await expect(a).toHaveAttribute("href", c.action.href);
    }
  });

test("AC-01-45 S06 VALIDATION_FAILED: details.issues 경로의 필드 아래 1.5.5.3 문구", async ({
  page,
}) => {
  await submitWith(page, {
    project: err(400, "VALIDATION_FAILED", {
      details: { issues: [{ path: "brand.name", code: "too_long" }] },
    }),
  });
  await expect(page.locator("#f-name-err")).toHaveText(t("brief.err.long", { max: 30 }));
  await expect(
    page.getByRole("alert").filter({ hasText: t("brief.errors", { n: 1 }) }),
  ).toBeVisible();
});

test("AC-01-45 S06 RATE_LIMITED: 카운트다운 동안 제출 비활성, 끝나면 재활성", async ({ page }) => {
  await submitWith(page, { project: err(429, "RATE_LIMITED", { retryAfterS: 2 }) });
  const cta = page.getByRole("button", { name: KO["brief.cta"] });
  await expect(cta).toBeDisabled();
  await expect(cta).toBeEnabled({ timeout: 5_000 });
});

test("AC-01-45 S06 INVITE_REQUIRED: 코드 입력 → POST /api/invites/redeem → 같은 입력으로 재제출", async ({
  page,
}) => {
  let redeemed = "";
  let projects = 0;
  await page.route("**/api/invites/redeem", async (r) => {
    redeemed = String((r.request().postDataJSON() as { code?: string }).code ?? "");
    await r.fulfill({ status: 204, body: "" });
  });
  await page.route("**/api/me", (r) => r.fulfill({ json: { quota: null } }));
  await page.route("**/api/projects", (r) => {
    projects += 1;
    return projects === 1
      ? r.fulfill({ status: 403, json: { error: err(403, "INVITE_REQUIRED").error } })
      : r.fulfill({ status: 201, json: { projectId: DUMMY, maskedFields: {} } });
  });
  await page.route("**/api/projects/*/generations", (r) =>
    r.fulfill({ status: 202, json: { jobId: JOB } }),
  );
  await page.route(`**/g/${JOB}`, (r) => r.fulfill({ status: 200, body: "ok" }));
  await page.goto(`/brief?result=${DUMMY}`);
  await page.getByTestId("brief-sample").click();
  await page.getByRole("button", { name: KO["brief.cta"] }).click();
  await page.getByLabel(KO["brief.invite.label"]).fill("BETA-2026");
  await page.getByRole("button", { name: KO["brief.invite.submit"] }).click();
  await expect(page).toHaveURL(new RegExp(`/g/${JOB}$`));
  expect(redeemed).toBe("BETA-2026");
  expect(projects).toBe(2);
});

test("AC-01-45 S06 생성 거부 후 재제출은 같은 프로젝트(중복 프로젝트 0, 1.5.5.5 ④)", async ({
  page,
}) => {
  let projects = 0;
  let gens = 0;
  await page.route("**/api/me", (r) => r.fulfill({ json: { quota: null } }));
  await page.route("**/api/projects", (r) => {
    projects += 1;
    return r.fulfill({ status: 201, json: { projectId: DUMMY, maskedFields: {} } });
  });
  await page.route("**/api/projects/*/generations", (r) => {
    gens += 1;
    return gens === 1
      ? r.fulfill({ status: 503, json: { error: err(503, "GEN_DISABLED").error } })
      : r.fulfill({ status: 202, json: { jobId: JOB } });
  });
  await page.route(`**/g/${JOB}`, (r) => r.fulfill({ status: 200, body: "ok" }));
  await page.goto(`/brief?result=${DUMMY}`);
  await page.getByTestId("brief-sample").click();
  const cta = page.getByRole("button", { name: KO["brief.cta"] });
  await cta.click();
  await expect(page.getByTestId("brief-error")).toContainText(KO["error.GEN_DISABLED"]);
  await cta.click();
  await expect(page).toHaveURL(new RegExp(`/g/${JOB}$`));
  expect(projects).toBe(1);
  expect(gens).toBe(2);
});
