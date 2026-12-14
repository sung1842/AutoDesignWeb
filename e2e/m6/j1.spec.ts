// M6 E2E J1(01장 1.1·1.16, AC-01-50 · 00장 AC-00-09 핵심 12개 이벤트 ⊂ J1): S01 → S02 → S03 → S06 → S04·S05 → S07·S08 → S09 → S10 한 번 실행에서
// J1 경로 이벤트가 표 순서대로 1회 이상 기록되고 /api/events 거부(zod 실패) 0건.
import { expect, test } from "@playwright/test";
import { createDbPort, q } from "../../packages/db/src/index.js";
import { latestMagicLink } from "../../packages/db/src/testing/fixtures.js";
import { answerOne } from "../m4/helpers.js";
import { waitDone } from "../m5/helpers.js";
import { api, DB, ensureMockups } from "./helpers.js";

const J1 = [
  "landing_view",
  "survey_start",
  "survey_answer",
  "survey_complete",
  "result_view",
  "login_prompt_view",
  "login_success",
  "generate_request",
  "generate_complete",
  "mockup_view",
  "mockup_select",
  "mockup_edit",
  "export_complete",
  "mockup_adopted",
];

test("AC-01-50 · AC-00-09 J1 경로 이벤트 순서(00장 핵심 12개 포함)·zod 실패 0", async ({
  page,
}) => {
  test.setTimeout(600_000);
  const rejected: number[] = [];
  page.on("response", (r) => {
    if (r.url().endsWith("/api/events") && r.request().method() === "POST" && r.status() >= 400)
      rejected.push(r.status());
  });
  const db = createDbPort(DB);
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "진단 시작" }).click();
    let n = 0;
    while ((await answerOne(page, n)) === "next") n++;
    await page.getByRole("button", { name: "이 취향으로 내 사이트 시안 만들기" }).click();
    await expect(page).toHaveURL(/\/brief\?result=/);
    await page.getByRole("button", { name: "카페·식당·공방" }).click();
    await page.getByLabel("브랜드 이름").fill("온결 베이커리");
    await page.getByLabel("한 줄 소개").fill("망원동에서 매일 아침 굽는 사워도우 빵집");
    await page.getByLabel("예약하기").check();
    await page.getByRole("button", { name: "시안 만들기" }).click();
    await expect(page).toHaveURL(/\/login\?next=/);
    const email = `j1-${Date.now()}@example.com`;
    await page.getByLabel("이메일").fill(email);
    await page.getByRole("button", { name: "로그인 링크 받기" }).click();
    await expect(page.getByTestId("sent")).toContainText(email);
    await page.goto(await latestMagicLink(db, email));
    await page.getByLabel("만 14세 이상입니다.").check();
    await page.getByLabel(/이용약관/).check();
    await page.getByRole("button", { name: "시작하기" }).click();
    await expect(page).toHaveURL(/\/g\/[0-9a-f-]{36}$/);
    const jobId = page.url().split("/g/")[1] ?? "";
    await waitDone(page, jobId, 180);
    const ids = await ensureMockups(jobId);
    await page.reload();
    await expect(page.locator('article[data-variant="v_true"]')).toHaveAttribute(
      "data-ready",
      "true",
    );
    await page.getByTestId("edit-v_true").click();
    await expect(page).toHaveURL(/\/edit\//);
    const mockupId = String(ids.v_true);
    // S09 편집 → 저장(mockup_edit)
    await page.getByRole("tab", { name: "텍스트" }).click();
    await page.locator('input[id$=".eyebrow"]').first().fill("갓 구운 빵");
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await expect(page.getByTestId("save-status")).not.toHaveText("저장 중…", { timeout: 30_000 });
    // 편집 저장본은 이 환경에서 G-08로 failed → 확인을 통과한 v1을 복원한 새 버전으로 내보낸다(ASM-150)
    const vs = await api(page, "GET", `/api/mockups/${mockupId}`);
    const v1 = (vs.body.versions as { versionId: string; versionNo: number }[]).find(
      (v) => v.versionNo === 1,
    );
    expect(
      (await api(page, "POST", `/api/mockups/${mockupId}/restore`, { versionId: v1?.versionId }))
        .status,
    ).toBe(201);
    await page.reload();
    await page.getByTestId("export").click();
    const modal = page.getByTestId("export-modal");
    const ex = modal.getByTestId("export-examples");
    if (await ex.isVisible()) await ex.getByRole("button", { name: "그대로 진행" }).click();
    const wait = page.waitForEvent("download", { timeout: 120_000 });
    await modal.getByTestId("export-download").click();
    await wait;
    await expect(modal.getByTestId("export-toast")).toBeVisible();
    // 이벤트: 이 브라우저 anon_id 또는 이 사용자
    const rows = await db.withService(async (tx) => {
      const u = (await q(tx, "select owner_id from generation_jobs where id = $1", [jobId])).rows[0]
        ?.owner_id;
      const anons = (
        await q(tx, "select anon_id from identity_links where user_id = $1", [u])
      ).rows.map((r) => String(r.anon_id));
      return (
        await q(
          tx,
          `select name, min(ts) as first from events where user_id = $1 or anon_id = any($2::text[]) group by name`,
          [u, anons],
        )
      ).rows;
    });
    const first = new Map(rows.map((r) => [String(r.name), new Date(String(r.first)).getTime()]));
    const missing = J1.filter((e) => !first.has(e));
    expect(missing).toEqual([]);
    const ts = J1.map((e) => first.get(e) ?? 0);
    for (let i = 1; i < ts.length; i += 1)
      expect(ts[i], `${J1[i - 1]} → ${J1[i]}`).toBeGreaterThanOrEqual(ts[i - 1] ?? 0);
    expect(rejected).toEqual([]);
  } finally {
    await db.close();
  }
});
