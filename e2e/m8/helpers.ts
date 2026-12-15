// e2e/m8 공용: 화면 순회용 준비(진단 결과·결과 공유·생성 잡·시안·시안 공유·진행 중 진단 세션)와 S01~S14 기본 상태 경로(ASM-202).
import { expect, type Page } from "@playwright/test";
import { createDbPort, q } from "../../packages/db/src/index.js";
import { api, DB, editableMockup } from "../m6/helpers.js";

export interface ScreenIds {
  session: string;
  result: string;
  rShare: string;
  jobId: string;
  mockupId: string;
  pShare: string;
}

export async function prepareScreens(page: Page): Promise<ScreenIds> {
  const ids: ScreenIds = {
    session: "",
    result: "",
    rShare: "",
    jobId: "",
    mockupId: "",
    pShare: "",
  };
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
  const versionId = String(
    (m.body.currentVersion as { versionId?: string } | undefined)?.versionId ?? "",
  );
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
  return ids;
}

/** S01~S14 기본 상태 경로(ids는 준비 뒤에 채워지므로 지연 평가). */
export function screenRoutes(ids: ScreenIds): [string, () => string][] {
  return [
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
}
