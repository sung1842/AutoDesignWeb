// M6 공유 링크·채택 수용 테스트(9.4.8 공유 링크·채택 이벤트, 06장 6.4.3 공유 라우트, 00장 8.3 채택).
// AC-00-10(내보내기 2회 + 공유 공개 → mockup_adopted 1건) · AC-06-27(없는 공유 ID 404, IP당 한도 초과 429)
// · 공유 공개 전환 → mark_adopted(…,'share')·share_link_enable/disable · 비공개·삭제·숨김 조회.
// 버전 게이트는 versions.test 소관(G-08 BLK-008)이라 v1을 service 연결로 passed로 둔 픽스처를 쓴다(ASM-143).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFsStorage, type StoragePort } from "../../../packages/storage/src/index.js";
import { QUOTA_DEFAULTS } from "../../../apps/web/src/server/quota.js";
import { Jar, openPipe, VARIANTS, type Pipe } from "../_support/pipe.js";

interface ExportMod {
  runExportJob: (d: { db: unknown; storage: StoragePort }, exportId: string) => Promise<string>;
}

let P: Pipe;
let jar: Jar;
let storage: StoragePort;
let W: ExportMod;
const mockup: Record<string, { id: string; versionId: string }> = {};
let shareA = "";
let projectId = "";

const adopted = (mockupId: string) =>
  P.rows("select props from events where name = 'mockup_adopted' and props->>'mockup_id' = $1", [
    mockupId,
  ]);
const eventsOf = (name: string, shareId: string) =>
  P.rows("select props from events where name = $1 and props->>'share_id' = $2", [name, shareId]);

beforeAll(async () => {
  P = await openPipe("tastefit_m6share");
  storage = createFsStorage({
    root: mkdtempSync(join(tmpdir(), "tf-m6share-")),
    webOrigin: "http://localhost:3000",
    secret: "m6-share-test-secret-0000000000000",
  });
  P.deps.storage = storage;
  W = (await import("../../../apps/worker/src/jobs/export.js")) as unknown as ExportMod;
  const j = await P.job("ok");
  jar = j.jar;
  projectId = String(j.projectId);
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
        [j.jobId, j.projectId, j.row.owner_id, c[0]?.id, v],
      );
    }
    ms = await P.rows("select id, variant from mockups where job_id = $1", [j.jobId]);
  }
  for (const m of ms) {
    const id = String(m.id);
    const s = await P.call(jar, "POST", `/api/mockups/${id}/select`);
    expect([200, 201], JSON.stringify(s.body)).toContain(s.status);
    const v = await P.rows(
      "select id from mockup_versions where mockup_id = $1 and version_no = 1",
      [id],
    );
    await P.rows("update mockup_versions set gate_status = 'passed' where id = $1", [v[0]?.id]);
    mockup[String(m.variant)] = { id, versionId: String(v[0]?.id) };
  }
}, 600_000);
afterAll(async () => {
  await P?.close();
});

describe("M6 공유 링크·채택(6.4.3, 00장 8.3)", () => {
  it("시안 공유 생성: 201 비공개, 비소유자 조회 404, 소유자 조회 200 {targetType:'mockup', isOwner:true}", async () => {
    const a = mockup.v_true ?? { id: "", versionId: "" };
    const r = await P.call(jar, "POST", "/api/share", {
      targetType: "mockup",
      targetId: a.id,
      versionId: a.versionId,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({ isPublic: false });
    shareA = String(r.body.shareId);
    expect((await P.call(new Jar(), "GET", `/api/share/${shareA}`)).status).toBe(404);
    const own = await P.call(jar, "GET", `/api/share/${shareA}`);
    expect(own.status, JSON.stringify(own.body)).toBe(200);
    expect(own.body).toMatchObject({ targetType: "mockup", isOwner: true });
    expect((own.body.mockup as { variant?: string } | undefined)?.variant).toBe("v_true");
    expect(await adopted(a.id)).toHaveLength(0);
  });

  it("공개 전환 → 200, share_link_enable 1행, mark_adopted(share) → mockup_adopted{via:'share'} 1행, 비소유자 조회 200 isOwner=false", async () => {
    const a = mockup.v_true ?? { id: "", versionId: "" };
    const r = await P.call(jar, "PATCH", `/api/share/${shareA}`, { isPublic: true });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toEqual({ shareId: shareA, isPublic: true });
    expect(await eventsOf("share_link_enable", shareA)).toHaveLength(1);
    const ev = await adopted(a.id);
    expect(ev).toHaveLength(1);
    expect(ev[0]?.props).toMatchObject({ mockup_id: a.id, via: "share", variant: "v_true" });
    const m = await P.rows("select adopted_via from mockups where id = $1", [a.id]);
    expect(m[0]?.adopted_via).toBe("share");
    const anon = await P.call(new Jar(), "GET", `/api/share/${shareA}`);
    expect(anon.status).toBe(200);
    expect(anon.body).toMatchObject({ targetType: "mockup", isOwner: false });
    expect(anon.body.surveyId).toBeUndefined();
  });

  it("비공개 → 공개 다시 전환해도 mockup_adopted 1건(AC-00-10), share_link_disable 기록", async () => {
    const a = mockup.v_true ?? { id: "", versionId: "" };
    expect((await P.call(jar, "PATCH", `/api/share/${shareA}`, { isPublic: false })).status).toBe(
      200,
    );
    expect(await eventsOf("share_link_disable", shareA)).toHaveLength(1);
    expect((await P.call(new Jar(), "GET", `/api/share/${shareA}`)).status).toBe(404);
    expect((await P.call(jar, "PATCH", `/api/share/${shareA}`, { isPublic: true })).status).toBe(
      200,
    );
    expect(await eventsOf("share_link_enable", shareA)).toHaveLength(2);
    expect(await adopted(a.id)).toHaveLength(1);
  });

  it("AC-00-10 같은 시안 두 번 내보내고 공유 공개해도 mockup_adopted 1건(via export)", async () => {
    const b = mockup.v_bal ?? { id: "", versionId: "" };
    for (const format of ["html_zip", "dtcg_json"]) {
      const r = await P.call(
        jar,
        "POST",
        `/api/mockup-versions/${b.versionId}/exports`,
        { format },
        { "idempotency-key": `k_${randomUUID().replace(/-/g, "")}` },
      );
      expect(r.status, JSON.stringify(r.body)).toBe(202);
      expect(await W.runExportJob({ db: P.db, storage }, String(r.body.exportId))).toBe(
        "succeeded",
      );
    }
    const s = await P.call(jar, "POST", "/api/share", {
      targetType: "mockup",
      targetId: b.id,
      versionId: b.versionId,
    });
    expect(s.status).toBe(201);
    expect(
      (await P.call(jar, "PATCH", `/api/share/${String(s.body.shareId)}`, { isPublic: true }))
        .status,
    ).toBe(200);
    const ev = await adopted(b.id);
    expect(ev).toHaveLength(1);
    expect(ev[0]?.props).toMatchObject({ via: "export" });
    const m = await P.rows("select adopted_via from mockups where id = $1", [b.id]);
    expect(m[0]?.adopted_via).toBe("export");
  });

  it("남의 공유 PATCH·DELETE → 404", async () => {
    const other = await P.user();
    expect(
      (await P.call(other.jar, "PATCH", `/api/share/${shareA}`, { isPublic: false })).status,
    ).toBe(404);
    expect((await P.call(other.jar, "DELETE", `/api/share/${shareA}`)).status).toBe(404);
  });

  it("숨김 공유 조회 → 410 SHARE_HIDDEN, 삭제 → 204 이후 404", async () => {
    await P.rows(
      "update share_links set hidden_at = now(), hidden_reason = 'admin' where id = $1",
      [shareA],
    );
    const h = await P.call(new Jar(), "GET", `/api/share/${shareA}`);
    expect(h.status).toBe(410);
    expect((h.body.error as { code?: string } | undefined)?.code ?? h.body.code).toBe(
      "SHARE_HIDDEN",
    );
    await P.rows("update share_links set hidden_at = null, hidden_reason = null where id = $1", [
      shareA,
    ]);
    expect((await P.call(jar, "DELETE", `/api/share/${shareA}`)).status).toBe(204);
    expect((await P.call(jar, "GET", `/api/share/${shareA}`)).status).toBe(404);
    expect((await P.call(jar, "PATCH", `/api/share/${shareA}`, { isPublic: true })).status).toBe(
      404,
    );
  });

  it("AC-06-27 없는 공유 ID 10,000개 → 전부 404(IP 분산), 한 IP가 분당 한도 초과 → 429", async () => {
    const fixed = new Date("2026-12-04T03:00:10.000Z");
    const prev = P.deps.now;
    P.deps.now = () => fixed;
    try {
      const statuses = new Map<number, number>();
      const per = QUOTA_DEFAULTS.shareViewPerMinIp;
      for (let b = 0; b < 10_000 / 50; b++) {
        const ip = `10.${(b >> 8) & 255}.${b & 255}.7`;
        const rs = await Promise.all(
          Array.from({ length: 50 }, () =>
            P.call(
              new Jar(),
              "GET",
              `/api/share/${randomBytes(16).toString("base64url")}`,
              undefined,
              {
                "x-forwarded-for": ip,
              },
            ),
          ),
        );
        for (const r of rs) statuses.set(r.status, (statuses.get(r.status) ?? 0) + 1);
      }
      expect(Object.fromEntries(statuses)).toEqual({ 404: 10_000 });
      const ip = "192.0.2.77";
      const seq: number[] = [];
      for (let i = 0; i <= per; i++)
        seq.push(
          (
            await P.call(
              new Jar(),
              "GET",
              `/api/share/${randomBytes(16).toString("base64url")}`,
              undefined,
              {
                "x-forwarded-for": ip,
              },
            )
          ).status,
        );
      expect(seq.slice(0, per).every((s) => s === 404)).toBe(true);
      expect(seq[per]).toBe(429);
    } finally {
      P.deps.now = prev;
    }
  });
});

describe("결과 공유 ShareView(01장 1.5.2 보기 모드·06장 ShareView.result, ASM-165)", () => {
  it("소유자 GET → isOwner·surveyId·result, 비소유자 GET → isOwner=false·surveyId 없음·공개 부분집합(유형·축·가이드·닮은 사이트)만", async () => {
    const pr = await P.rows("select result_id from projects where id = $1", [projectId]);
    const resultId = String(pr[0]?.result_id ?? "");
    expect(resultId).toMatch(/^[0-9a-f-]{36}$/);
    const c = await P.call(jar, "POST", "/api/share", { targetType: "result", targetId: resultId });
    expect([200, 201], JSON.stringify(c.body)).toContain(c.status);
    const id = String(c.body.shareId);
    expect(c.body.url).toMatch(new RegExp(`/r/${id}$`));
    const own = await P.call(jar, "GET", `/api/share/${id}`);
    expect(own.status, JSON.stringify(own.body)).toBe(200);
    expect(own.body).toMatchObject({ targetType: "result", isOwner: true });
    expect(own.body.surveyId).toMatch(/^[0-9a-f-]{36}$/);
    const pub = await P.call(new Jar(), "GET", `/api/share/${id}`);
    expect(pub.status).toBe(200);
    expect(pub.body).toMatchObject({ targetType: "result", isOwner: false });
    expect(pub.body.surveyId).toBeUndefined();
    const r = pub.body.result as Record<string, unknown>;
    expect(Object.keys(r).sort()).toEqual(
      ["anchorOverrideTypeId", "axes", "guide", "similarSites", "taxonomyVersion", "type"].sort(),
    );
    expect((r.axes as unknown[]).length).toBe(5);
  });
});
