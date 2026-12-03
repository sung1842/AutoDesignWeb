// e2e/m6 공용: 로그인·동의 사용자 + ok 잡 → 시안 행 확보 → select(v1) → 편집 화면 mockupId.
// 노출 시안이 0개면(G-08 axe 미실행, BLK-008) 후보에서 시안 행을 만든다(versions.test와 같은 방식, ASM-150).
import { expect, type Page } from "@playwright/test";
import { createDbPort, q } from "../../packages/db/src/index.js";
import { api, DB, userWithJob, waitDone } from "../m5/helpers.js";

export { api, DB };
const VARIANTS = ["v_true", "v_fit", "v_bal"] as const;

export async function editableMockup(
  page: Page,
  variant: (typeof VARIANTS)[number] = "v_true",
): Promise<{ mockupId: string; jobId: string }> {
  const db = createDbPort(DB);
  try {
    const { jobId, projectId } = await userWithJob(page, db);
    await waitDone(page, jobId, 180);
    const ids = await db.withService(async (tx) => {
      let ms = (await q(tx, "select id, variant from mockups where job_id = $1", [jobId])).rows;
      if (ms.length === 0) {
        const owner = (await q(tx, "select owner_id from generation_jobs where id = $1", [jobId]))
          .rows[0]?.owner_id;
        for (const [i, v] of VARIANTS.entries()) {
          const c = await q(
            tx,
            "select id from candidates where job_id = $1 and slot = $2 and origin = 'llm' and schema_valid order by created_at limit 1",
            [jobId, i * 2],
          );
          // 노출 시안을 흉내 낸다: 생성 게이트 통과 기록(eligible) → select v1 = passed(BLK-008 해소 전 임시, ASM-150)
          await q(tx, "update candidates set eligible = true where id = $1", [c.rows[0]?.id]);
          await q(
            tx,
            `insert into mockups (job_id, project_id, owner_id, candidate_id, variant, is_fallback)
             values ($1, $2, $3, $4, $5, false)`,
            [jobId, projectId, owner, c.rows[0]?.id, v],
          );
        }
        ms = (await q(tx, "select id, variant from mockups where job_id = $1", [jobId])).rows;
      }
      return Object.fromEntries(ms.map((m) => [String(m.variant), String(m.id)]));
    });
    const mockupId = String(ids[variant]);
    const s = await api(page, "POST", `/api/mockups/${mockupId}/select`);
    expect([200, 201], JSON.stringify(s.body)).toContain(s.status);
    return { mockupId, jobId };
  } finally {
    await db.close();
  }
}
