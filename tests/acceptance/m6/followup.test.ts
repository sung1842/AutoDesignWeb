// M6 채택 후속·재진단 안내 수용 테스트(06장 6.4.3 MeView retest·adoptionFollowup, POST adoption-followup, T-22).
// AC-06-65 ①~⑤. 채택 시각·결과 완료 시각은 service 연결로 픽스처를 만든다(시계 이동 대신 행 시각을 옮김).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openPipe, VARIANTS, type Jar, type Pipe } from "../_support/pipe.js";

let P: Pipe;
let jar: Jar;
let ownerId = "";
const ids: Record<string, string> = {};

const me = async () => {
  const r = await P.call(jar, "GET", "/api/me");
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
};
const follow = (j: Jar, mockupId: string, answer: string) =>
  P.call(j, "POST", `/api/mockups/${mockupId}/adoption-followup`, { answer });
const answerEvents = () =>
  P.rows(
    "select props from events where name = 'adoption_followup_answer' and user_id = $1 order by ts",
    [ownerId],
  );

beforeAll(async () => {
  P = await openPipe("tastefit_m6follow");
  const j = await P.job("ok");
  jar = j.jar;
  ownerId = String(j.row.owner_id);
  let ms = await P.rows("select id, variant from mockups where job_id = $1", [j.jobId]);
  if (ms.length === 0) {
    for (const [i, v] of VARIANTS.entries()) {
      const c = await P.rows(
        "select id from candidates where job_id = $1 and slot = $2 and origin = 'llm' and schema_valid order by created_at limit 1",
        [j.jobId, i * 2],
      );
      await P.rows(
        `insert into mockups (job_id, project_id, owner_id, candidate_id, variant, is_fallback)
         values ($1, $2, $3, $4, $5, false)`,
        [j.jobId, j.projectId, ownerId, c[0]?.id, v],
      );
    }
    ms = await P.rows("select id, variant from mockups where job_id = $1", [j.jobId]);
  }
  // A = 9일 전(가장 오래됨), B = 8일 전, C = 3일 전 채택
  const [a, b, c] = ms.map((m) => String(m.id));
  ids.A = a ?? "";
  ids.B = b ?? "";
  ids.C = c ?? "";
  for (const [id, days] of [
    [ids.A, 9],
    [ids.B, 8],
    [ids.C, 3],
  ] as const)
    await P.rows(
      "update mockups set adopted_at = now() - make_interval(days => $2::int), adopted_via = 'export' where id = $1",
      [id, days],
    );
}, 600_000);
afterAll(async () => {
  await P?.close();
});

describe("AC-06-65 채택 후속(T-22)", () => {
  it("AC-06-65 ① 7일 지난 미응답 채택 시안 중 가장 오래된 것 = A", async () => {
    const v = await me();
    expect(v.adoptionFollowup).toMatchObject({ mockupId: ids.A });
    const f = v.adoptionFollowup as { projectId?: string; adoptedAt?: string; variant?: string };
    expect(typeof f.projectId).toBe("string");
    expect(Number.isNaN(Date.parse(String(f.adoptedAt)))).toBe(false);
    expect(VARIANTS as readonly string[]).toContain(f.variant);
  });

  it("AC-06-65 ② A에 deployed → 204·이벤트 1행, 같은 요청 → 409 FOLLOWUP_ALREADY_ANSWERED", async () => {
    const r = await follow(jar, ids.A ?? "", "deployed");
    expect(r.status, JSON.stringify(r.body)).toBe(204);
    const ev = await answerEvents();
    expect(ev).toHaveLength(1);
    expect(ev[0]?.props).toEqual({ mockup_id: ids.A, answer: "deployed" });
    const again = await follow(jar, ids.A ?? "", "deployed");
    expect(again.status).toBe(409);
    expect((again.body.error as { code?: string }).code).toBe("FOLLOWUP_ALREADY_ANSWERED");
  });

  it("AC-06-65 ③ 다음은 B, B dismissed → 204·이벤트 추가 0, 이후 null(3일 시안 C는 대상 아님)", async () => {
    expect((await me()).adoptionFollowup).toMatchObject({ mockupId: ids.B });
    expect((await follow(jar, ids.B ?? "", "dismissed")).status).toBe(204);
    expect(await answerEvents()).toHaveLength(1);
    const m = await P.rows(
      "select followup_dismissed_at, followup_answered_at from mockups where id = $1",
      [ids.B],
    );
    expect(m[0]?.followup_dismissed_at).not.toBeNull();
    expect(m[0]?.followup_answered_at).toBeNull();
    expect((await me()).adoptionFollowup).toBeNull();
  });

  it("AC-06-65 ④ 남의 시안·미채택 시안 → 404, 허용 밖 answer → 400", async () => {
    const other = await P.user();
    expect((await follow(other.jar, ids.C ?? "", "deployed")).status).toBe(404);
    await P.rows("update mockups set adopted_at = null, adopted_via = null where id = $1", [ids.C]);
    expect((await follow(jar, ids.C ?? "", "deployed")).status).toBe(404);
    expect((await follow(jar, ids.C ?? "", "maybe")).status).toBe(400);
  });
});

describe("AC-06-65 ⑤ retest.eligible(T-22 ②)", () => {
  const setCompleted = async (days: number) => {
    await P.rows(
      `update diagnosis_sessions s set completed_at = now() - make_interval(days => $2::int)
         from diagnosis_results r where r.session_id = s.id and s.user_id = $1`,
      [ownerId, days],
    );
  };
  it("AC-06-65 ⑤ 최신 결과 completedAt = now−6d·now−14d → true, now−5d·now−15d → false", async () => {
    for (const [days, want] of [
      [6, true],
      [14, true],
      [5, false],
      [15, false],
    ] as const) {
      await setCompleted(days);
      const r = (await me()).retest as {
        resultId?: string;
        completedAt?: string;
        eligible?: boolean;
      } | null;
      expect(r, `days=${days}`).not.toBeNull();
      expect(r?.eligible, `days=${days}`).toBe(want);
      expect(typeof r?.resultId).toBe("string");
    }
  });
  it("AC-06-65 ⑤ 그 뒤 결과가 있으면 false(최신 결과 기준)", async () => {
    await setCompleted(10);
    expect(((await me()).retest as { eligible: boolean }).eligible).toBe(true);
    const s = await P.rows(
      `insert into diagnosis_sessions (anon_id, user_id, taxonomy_version, seed, purpose_hint, status, entry, versions, state, started_at, last_active_at, completed_at)
       select anon_id, user_id, taxonomy_version, seed, purpose_hint, status, 'retest', versions, state, now(), now(), now() - interval '1 day'
         from diagnosis_sessions where user_id = $1 order by completed_at desc limit 1 returning id`,
      [ownerId],
    );
    await P.rows(
      `insert into diagnosis_results (session_id, taxonomy_version, type_id, type_id_second, is_boundary, profile, similar_site_ids)
       select $2, r.taxonomy_version, r.type_id, r.type_id_second, r.is_boundary, r.profile, r.similar_site_ids
         from diagnosis_results r join diagnosis_sessions s on s.id = r.session_id
        where s.user_id = $1 and s.id <> $2 limit 1`,
      [ownerId, s[0]?.id],
    );
    const r = (await me()).retest as { resultId: string; eligible: boolean };
    expect(r.eligible).toBe(false);
    const latest = await P.rows("select id from diagnosis_results where session_id = $1", [
      s[0]?.id,
    ]);
    expect(r.resultId).toBe(latest[0]?.id);
  });
});
