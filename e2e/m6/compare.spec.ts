// M6 E2E S08 보정 칩·차이 행(01장 1.7.1, AC-01-54, 07장 TC-D-08). 카드 데이터는 GET /api/generations/:jobId와 대조한다.
import { expect, test } from "@playwright/test";
import { api, editableMockup } from "./helpers.js";

test("AC-01-54 v_fit·v_bal 보정 칩(movedAxes ≤ 2)·차이 행(diffFromTrue 상위 2), v_true 차이 행 0, movedAxes 빈 카드 칩 0", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const { jobId } = await editableMockup(page, "v_true");
  const g = await api(page, "GET", `/api/generations/${jobId}`);
  const cards = g.body.mockups as {
    variant: string;
    movedAxes: unknown[];
    diffFromTrue: string[];
  }[];
  expect(cards.length).toBe(3);
  await page.goto(`/g/${jobId}`);
  for (const c of cards) {
    const card = page.locator(`article[data-variant="${c.variant}"]`);
    await expect(card).toHaveAttribute("data-ready", "true");
    await expect(card.getByTestId("calib-chip")).toHaveCount(Math.min(2, c.movedAxes.length));
    if (c.variant === "v_true") await expect(card.getByTestId("diff-row")).toHaveCount(0);
    else if (c.diffFromTrue.length > 0) {
      const row = card.getByTestId("diff-row");
      await expect(row).toContainText("취향 그대로와 다른 점");
      const words = ((await row.innerText()).split(":")[1] ?? "").split("·");
      expect(words.length).toBe(Math.min(2, c.diffFromTrue.length));
    }
  }
  // 칩 문구는 calib.* 템플릿 모양(…으로 조정했어요|맞췄어요|옮겼어요)
  for (const chip of await page.getByTestId("calib-chip").all())
    expect(await chip.innerText()).toMatch(/(조정했어요|맞췄어요|옮겼어요)$/);
});
