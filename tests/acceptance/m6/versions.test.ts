// M6 편집·버전 수용 테스트(9.4.8 ②, 04장 4.15.2·4.15.3, 06장 6.4.3 버전 라우트·D-0623).
// AC-04-31 · AC-04-32(API 우회 422) · AC-04-33 · AC-04-35 · AC-06-41. EditState 모양은 ASM-138.
// 시안 준비: ok 잡의 노출 시안을 쓰고, 노출이 0이면(BLK-008 G-08 axe 미실행) 그 잡의 후보로 mockups 행을 픽스처로 만든다.
// 픽스처는 편집·버전 API 검사용 시작점이며 생성 게이트 판정을 바꾸지 않는다(생성 게이트는 m5 수용 테스트 소관).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { EditStateSchema } from "../../../packages/api-contract/src/index.js";
import { PHISHING_TERMS } from "../../../packages/compliance/src/index.js";
import { thresholdNumber } from "../../../packages/config/src/index.js";
import { openPipe, VARIANTS, type Jar, type Pipe, type Row } from "../_support/pipe.js";

let P: Pipe;
let jar: Jar;
let ownerId = "";
const mockupIds: Record<string, string> = {};

const key = () => `k_${randomUUID().replace(/-/g, "")}`;
const save = (mockupId: string, body: Record<string, unknown>, k = key()) =>
  P.call(jar, "POST", `/api/mockups/${mockupId}/versions`, body, { "idempotency-key": k });
const versions = (mockupId: string) =>
  P.rows(
    "select id, version_no, change_source, parent_version_id, tokens, layout_tree, edit_state, gate_status, render_hash from mockup_versions where mockup_id = $1 order by version_no",
    [mockupId],
  );
const op = (path: string, before: string | number, after: string | number) => ({
  opId: randomUUID(),
  kind: "step" as const,
  path,
  before,
  after,
  ts: new Date().toISOString(),
});

beforeAll(async () => {
  P = await openPipe("tastefit_m6ver");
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
  for (const m of ms) mockupIds[String(m.variant)] = String(m.id);
  expect(Object.keys(mockupIds).sort()).toEqual([...VARIANTS].sort());
}, 600_000);
afterAll(async () => {
  await P?.close();
});

describe("선택 → v1(06장 6.4.3)", () => {
  it("POST select: 최초 201 {versionNo:1}, 재호출 200 + 같은 v1, change_source=select", async () => {
    const id = mockupIds.v_true as string;
    const a = await P.call(jar, "POST", `/api/mockups/${id}/select`);
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    expect(a.body.versionNo).toBe(1);
    const b = await P.call(jar, "POST", `/api/mockups/${id}/select`);
    expect(b.status).toBe(200);
    expect(b.body.versionId).toBe(a.body.versionId);
    const vs = await versions(id);
    expect(vs.map((v) => [v.version_no, v.change_source])).toEqual([[1, "select"]]);
  });
  it("GET /api/mockups/:id: currentVersion(tokens·layoutTree·editState·gateStatus)·versions", async () => {
    const id = mockupIds.v_true as string;
    const r = await P.call(jar, "GET", `/api/mockups/${id}`);
    expect(r.status).toBe(200);
    const cur = r.body.currentVersion as Row;
    expect(Object.keys(cur)).toEqual(
      expect.arrayContaining(["tokens", "layoutTree", "editState", "gateStatus", "gateReport"]),
    );
    expect((r.body.versions as Row[]).length).toBe(1);
  });
  it("남의 시안 select·GET·versions → 404", async () => {
    const other = await P.user();
    const id = mockupIds.v_fit as string;
    expect((await P.call(other.jar, "POST", `/api/mockups/${id}/select`)).status).toBe(404);
    expect((await P.call(other.jar, "GET", `/api/mockups/${id}`)).status).toBe(404);
  });
});

describe("버전 저장(4.15.2 저장 게이트, D-0623)", () => {
  let v1: Row;
  beforeAll(async () => {
    const id = mockupIds.v_true as string;
    v1 = (await versions(id))[0] ?? {};
  });

  it("허용 단계 변경 저장 → 201 {versionNo:2, gateStatus:'pending'}, 전체 tokens·layout_tree 스냅샷, change_source=edit_manual", async () => {
    const id = mockupIds.v_true as string;
    // 여백 스텝(4.15.1): 현재와 다른 단계 중 허용되는 첫 값. 허용 밖이면 422이므로 201이 나올 때까지 시도
    const spec = await P.rows(
      "select g.design_spec->m.variant->'l2'->>'space.density' as d from mockups m join generation_jobs g on g.id = m.job_id where m.id = $1",
      [id],
    );
    const cur = String(spec[0]?.d ?? "");
    expect(cur).not.toBe("");
    let r = { status: 0, body: {} as Row };
    for (const next of ["airy", "regular", "compact"].filter((x) => x !== cur)) {
      r = await save(id, {
        baseVersionId: v1.id,
        trigger: "manual",
        editState: { l2: { "space.density": next }, ops: [op("space.density", cur, next)] },
      });
      if (r.status === 201) break;
    }
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect([r.body.versionNo, r.body.gateStatus]).toEqual([2, "pending"]);
    const vs = await versions(id);
    const v2 = vs[1] ?? {};
    expect(v2.change_source).toBe("edit_manual");
    expect(v2.parent_version_id).toBe(v1.id);
    expect(v2.tokens).toBeTruthy();
    expect(v2.layout_tree).toBeTruthy();
    expect(JSON.stringify(v2.tokens)).not.toBe(JSON.stringify(v1.tokens));
    // 스타일 조작은 레이아웃 트리 불변(TC-D-01)
    expect(JSON.stringify(v2.layout_tree)).toBe(JSON.stringify(v1.layout_tree));
  });

  it("같은 Idempotency-Key 재요청 → 같은 versionId, 버전 증가 0(6.4.4)", async () => {
    const id = mockupIds.v_true as string;
    const vs = await versions(id);
    const last = vs[vs.length - 1] ?? {};
    const k = key();
    const body = {
      baseVersionId: last.id,
      trigger: "autosave",
      editState: { ...(last.edit_state as object), ops: [] },
    };
    const a = await save(id, body, k);
    const b = await save(id, body, k);
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    expect(b.body.versionId).toBe(a.body.versionId);
    expect((await versions(id)).length).toBe(vs.length + 1);
  });

  it("옛 baseVersionId → 409 VERSION_CONFLICT, 버전 증가 0", async () => {
    const id = mockupIds.v_true as string;
    const n = (await versions(id)).length;
    const r = await save(id, { baseVersionId: v1.id, trigger: "manual", editState: {} });
    expect([r.status, (r.body.error as Row)?.code]).toEqual([409, "VERSION_CONFLICT"]);
    expect((await versions(id)).length).toBe(n);
  });

  it("AC-04-32 API 우회: 4.15.1 허용 밖 값(다른 유형 팔레트) → 422 EDIT_GATE_FAILED{failed:['GATE_FAILED:…']}, 버전 생성 0", async () => {
    const id = mockupIds.v_fit as string;
    await P.call(jar, "POST", `/api/mockups/${id}/select`);
    const [base] = await versions(id);
    // 시안 유형(taste_snapshot.type_id)과 다른 유형의 팔레트 = 4.15.1 색 조합 선택지 밖
    const t = await P.rows(
      "select p.taste_snapshot->>'type_id' as type_id from mockups m join projects p on p.id = m.project_id where m.id = $1",
      [id],
    );
    const own = String(t[0]?.type_id ?? "");
    const foreign = ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8"]
      .filter((x) => x !== own)
      .map((x) => `PAL-${x}-0`)[0];
    expect(foreign).toBeTruthy();
    const r = await save(id, {
      baseVersionId: base?.id,
      trigger: "manual",
      editState: { l2: { "color.palette_id": foreign } },
    });
    expect([r.status, (r.body.error as Row)?.code]).toEqual([422, "EDIT_GATE_FAILED"]);
    const failed = ((r.body.error as Row)?.details as Row)?.failed as string[];
    expect(failed.length).toBeGreaterThan(0);
    for (const f of failed) expect(f).toMatch(/^GATE_FAILED:G-\d{2}$/);
    expect((await versions(id)).length).toBe(1);
  });

  it("TC-D-06 편집 텍스트 슬롯 남용 판정 → 422 GATE_FAILED:G-13, 버전 생성 0", async () => {
    const id = mockupIds.v_fit as string;
    const [base] = await versions(id);
    const tree = base?.layout_tree as { sections: { id: string; block: string }[] };
    const hero = tree.sections.find((s) => s.block === "hero") ?? tree.sections[0];
    const r = await save(id, {
      baseVersionId: base?.id,
      trigger: "manual",
      editState: {
        texts: { [`slots.${hero?.id}.headline`]: String(PHISHING_TERMS[0]).slice(0, 24) },
      },
    });
    expect([r.status, (r.body.error as Row)?.code]).toEqual([422, "EDIT_GATE_FAILED"]);
    expect(((r.body.error as Row)?.details as Row)?.failed).toContain("GATE_FAILED:G-13");
    expect((await versions(id)).length).toBe(1);
  });

  it("AC-04-31 저장된 edit_state가 EditState 스키마(enum·ID·정수만) 통과", async () => {
    for (const v of await versions(mockupIds.v_true as string)) {
      const r = EditStateSchema.safeParse(v.edit_state);
      expect(r.success, JSON.stringify(v.edit_state)).toBe(true);
      const nums = JSON.stringify((r.data?.l2 ?? {}) as object).match(/\d+\.\d+(?!")/g) ?? [];
      expect(nums).toEqual([]);
    }
  });
});

describe("복원·append-only(AC-04-33)", () => {
  it("AC-04-33 v1 복원 → 201 새 버전(change_source=restore), tokens·layout_tree = v1, 기존 행 불변", async () => {
    const id = mockupIds.v_true as string;
    const before = await versions(id);
    const v1 = before[0] ?? {};
    const r = await P.call(jar, "POST", `/api/mockups/${id}/restore`, { versionId: v1.id });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.versionNo).toBe(before.length + 1);
    const after = await versions(id);
    const nv = after[after.length - 1] ?? {};
    expect(nv.change_source).toBe("restore");
    expect(JSON.stringify(nv.tokens)).toBe(JSON.stringify(v1.tokens));
    expect(JSON.stringify(nv.layout_tree)).toBe(JSON.stringify(v1.layout_tree));
    expect(JSON.stringify(after.slice(0, before.length))).toBe(JSON.stringify(before));
  });
  it("AC-04-33 DB 권한: 사용자 역할로 mockup_versions UPDATE 불가", async () => {
    const id = mockupIds.v_true as string;
    let blocked = false;
    try {
      const n = await P.db.withUser(ownerId, "aal1", async (tx) => {
        const { q } = await import("../../../packages/db/src/index.js");
        return (
          await q(tx, "update mockup_versions set gate_status = 'passed' where mockup_id = $1", [
            id,
          ])
        ).rowCount;
      });
      blocked = n === 0;
    } catch {
      blocked = true;
    }
    expect(blocked).toBe(true);
  });
});

describe("버전 게이트와 내보내기(AC-04-35·AC-06-41)", () => {
  it("AC-04-35 gate_status=pending 버전 내보내기 → 409 VERSION_GATE_NOT_PASSED{gateStatus:'pending'}", async () => {
    const vs = await versions(mockupIds.v_true as string);
    const pending = vs.find((v) => v.gate_status === "pending");
    expect(pending).toBeTruthy();
    const r = await P.call(
      jar,
      "POST",
      `/api/mockup-versions/${pending?.id}/exports`,
      { format: "html_zip" },
      { "idempotency-key": key() },
    );
    expect([r.status, (r.body.error as Row)?.code]).toEqual([409, "VERSION_GATE_NOT_PASSED"]);
    expect(((r.body.error as Row)?.details as Row)?.gateStatus).toBe("pending");
  });

  it("AC-06-41 버전 저장 → render 잡 → gate_status='passed'까지 p95 ≤ perf.versionGateP95Sec(10회), 넘침 픽스처는 failed → 내보내기 409", async () => {
    const worker = (await import("../../../apps/worker/src/jobs/version-gate.js")) as {
      runVersionGateJob: (d: { db: unknown }, versionId: string) => Promise<unknown>;
    };
    const id = mockupIds.v_bal as string;
    await P.call(jar, "POST", `/api/mockups/${id}/select`);
    const lat: number[] = [];
    for (let i = 0; i < 10; i++) {
      const vs = await versions(id);
      const last = vs[vs.length - 1] ?? {};
      const t0 = Date.now();
      const r = await save(id, {
        baseVersionId: last.id,
        trigger: "manual",
        // 프리셋 허용 값만 순환(PS-T4 = 1·2, 0은 G-12 edit_out_of_range. BLK-043 소유자 승인 수정, 2026-12-15)
        editState: { l2: { "depth.shadow_level": [1, 2][i % 2] } },
      });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      await worker.runVersionGateJob({ db: P.db }, String(r.body.versionId));
      lat.push((Date.now() - t0) / 1000);
      const g = await P.rows("select gate_status, gate_report from mockup_versions where id = $1", [
        r.body.versionId,
      ]);
      expect(g[0]?.gate_status, JSON.stringify(g[0]?.gate_report)).toBe("passed");
    }
    lat.sort((a, b) => a - b);
    expect(lat[Math.ceil(lat.length * 0.95) - 1]).toBeLessThanOrEqual(
      thresholdNumber("perf.versionGateP95Sec"),
    );
    // 넘침 픽스처(ASM-150): 줄바꿈 없는 푸터 워드마크 = 브랜드명 + 끊김 없는 라틴 40자 → 375 가로 넘침(G-04)
    const vs = await versions(id);
    const last = vs[vs.length - 1] ?? {};
    const tree = last.layout_tree as {
      footer: { slots: { wordmark: { copy: { text: string } } } };
    };
    const r = await save(id, {
      baseVersionId: last.id,
      trigger: "manual",
      editState: {
        texts: {
          "slots.footer.wordmark": `${tree.footer.slots.wordmark.copy.text}${"W".repeat(40)}`,
        },
      },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    await worker.runVersionGateJob({ db: P.db }, String(r.body.versionId));
    const g = await P.rows("select gate_status from mockup_versions where id = $1", [
      r.body.versionId,
    ]);
    expect(g[0]?.gate_status).toBe("failed");
    const rep = await P.rows("select gate_report from mockup_versions where id = $1", [
      r.body.versionId,
    ]);
    expect((rep[0]?.gate_report as { failed: string[] }).failed).toContain("GATE_FAILED:G-04");
    const e = await P.call(
      jar,
      "POST",
      `/api/mockup-versions/${r.body.versionId}/exports`,
      { format: "html_zip" },
      { "idempotency-key": key() },
    );
    expect([e.status, (e.body.error as Row)?.code]).toEqual([409, "VERSION_GATE_NOT_PASSED"]);
  });
});
