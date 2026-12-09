// 06장 6.4.3 시안·버전 라우트(M6): select(v1)·GET·restore. 버전 저장(재검증)은 saveVersion(같은 파일, M6-03b).
// 버전은 append-only 전체 스냅샷(D-0614): tokens·layout_tree를 통째로 복사하고 기존 행은 고치지 않는다.
import { createHash } from "node:crypto";
import {
  AdoptionFollowupReqSchema,
  CHANGE_SOURCE_OF,
  IDEMPOTENCY_KEY,
  MockupFeedbackReqSchema,
  RestoreReqSchema,
  VersionSaveReqSchema,
} from "@tastefit/api-contract";
import { q, type Row, type Tx } from "@tastefit/db";
import type { DesignSpec } from "@tastefit/design-spec";
import type { Deps } from "./api";
import { requireUser } from "./auth";
import { serverEvent } from "./events";
import { applyEdit } from "./edit";
import { ApiError, ensureAnon, parsed, readJson, type Ctx } from "./http";
import { currentSeason } from "./survey";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 소유 시안 행(잠금). 남의 것·없는 것 = 404. */
async function ownedMockup(tx: Tx, uid: string, id: string, lock = false): Promise<Row> {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "no mockup");
  const r = await q(
    tx,
    `select * from mockups where id = $1 and owner_id = $2${lock ? " for update" : ""}`,
    [id, uid],
  );
  const m = r.rows[0];
  if (!m) throw new ApiError("NOT_FOUND", "no mockup");
  return m;
}

/** 버전 INSERT(version_no = 최대 + 1) + mockups.current_version_id 갱신. */
export async function insertVersion(
  tx: Tx,
  m: Row,
  v: {
    parentId: string | null;
    source: string;
    editState: unknown;
    tokens: unknown;
    layoutTree: unknown;
    renderHash: string;
    gateStatus?: "pending" | "passed" | "failed";
    gateReport?: unknown;
  },
): Promise<{ versionId: string; versionNo: number }> {
  const n = await q(
    tx,
    "select coalesce(max(version_no), 0)::int as n from mockup_versions where mockup_id = $1",
    [m.id],
  );
  const no = Number(n.rows[0]?.n ?? 0) + 1;
  const r = await q(
    tx,
    `insert into mockup_versions (mockup_id, owner_id, version_no, parent_version_id, change_source, edit_state, tokens, layout_tree, gate_status, gate_report, render_hash)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
    [
      m.id,
      m.owner_id,
      no,
      v.parentId,
      v.source,
      JSON.stringify(v.editState ?? {}),
      JSON.stringify(v.tokens),
      JSON.stringify(v.layoutTree),
      v.gateStatus ?? "pending",
      v.gateReport === undefined ? null : JSON.stringify(v.gateReport),
      v.renderHash,
    ],
  );
  const versionId = String(r.rows[0]?.id);
  await q(tx, "update mockups set current_version_id = $2 where id = $1", [m.id, versionId]);
  return { versionId, versionNo: no };
}

/**
 * POST /api/mockups/:id/select: 최초 선택이면 v1(change_source=select, 후보 스냅샷) 생성 → 201,
 * 이미 있으면 200 + 기존 v1. v1의 게이트 상태는 생성 게이트를 통과해 노출된 후보이므로 passed(4.10, R-13).
 */
export async function selectMockup(
  c: Ctx,
  d: Deps,
  id: string,
): Promise<{ status: number; body: { versionId: string; versionNo: number } }> {
  const u = await requireUser(c, d);
  const anon = ensureAnon(c);
  return d.db.withService(async (tx) => {
    const m = await ownedMockup(tx, u.id, id, true);
    const v1 = await q(
      tx,
      "select id from mockup_versions where mockup_id = $1 and version_no = 1",
      [m.id],
    );
    if (v1.rows[0])
      return { status: 200, body: { versionId: String(v1.rows[0].id), versionNo: 1 } };
    const cand = await q(
      tx,
      "select tokens, layout_tree, render_hash, quality_report, eligible from candidates where id = $1",
      [m.candidate_id],
    );
    const cr = cand.rows[0];
    if (!cr) throw new ApiError("NOT_FOUND", "no candidate");
    const out = await insertVersion(tx, m, {
      parentId: null,
      source: "select",
      editState: {},
      tokens: cr.tokens,
      layoutTree: cr.layout_tree,
      renderHash: String(cr.render_hash ?? ""),
      // 노출 시안(생성 게이트 통과)만 passed. 폴백·픽스처처럼 게이트 통과 기록이 없으면 pending → 버전 게이트 잡이 판정
      gateStatus: cr.eligible === true || m.is_fallback === true ? "passed" : "pending",
      gateReport: cr.quality_report ?? null,
    });
    await q(tx, "update mockups set selected_at = coalesce(selected_at, now()) where id = $1", [
      m.id,
    ]);
    await serverEvent(tx, {
      name: "mockup_select",
      anonId: anon,
      userId: u.id,
      tv: await currentSeason(tx),
      props: {
        job_id: String(m.job_id),
        mockup_id: String(m.id),
        variant: String(m.variant),
        is_fallback: m.is_fallback === true,
      },
    });
    return { status: 201, body: out };
  });
}

const versionView = (v: Row): Record<string, unknown> => ({
  versionId: String(v.id),
  versionNo: Number(v.version_no),
  changeSource: String(v.change_source),
  tokens: v.tokens,
  layoutTree: v.layout_tree,
  editState: v.edit_state ?? {},
  gateStatus: String(v.gate_status),
  gateReport: v.gate_report ?? null,
  renderHash: String(v.render_hash ?? ""),
  createdAt: new Date(String(v.created_at)).toISOString(),
});

/** GET /api/mockups/:id: {mockup, currentVersion, versions, compilerVersion, assetsManifestHash}. */
export async function getMockup(c: Ctx, d: Deps, id: string): Promise<Record<string, unknown>> {
  const u = await requireUser(c, d);
  return d.db.withService(async (tx) => {
    const m = await ownedMockup(tx, u.id, id);
    const vs = await q(
      tx,
      "select * from mockup_versions where mockup_id = $1 order by version_no",
      [m.id],
    );
    const cur = vs.rows.find((v) => v.id === m.current_version_id) ?? vs.rows[vs.rows.length - 1];
    const job = await q(tx, "select config_snapshot from generation_jobs where id = $1", [
      m.job_id,
    ]);
    const snap = (job.rows[0]?.config_snapshot ?? {}) as Record<string, unknown>;
    return {
      mockup: {
        mockupId: String(m.id),
        jobId: String(m.job_id),
        projectId: String(m.project_id),
        variant: String(m.variant),
        isFallback: m.is_fallback === true,
        selectedAt: m.selected_at ? new Date(String(m.selected_at)).toISOString() : null,
        adoptedAt: m.adopted_at ? new Date(String(m.adopted_at)).toISOString() : null,
      },
      currentVersion: cur ? versionView(cur) : null,
      versions: vs.rows.map((v) => ({
        versionId: String(v.id),
        versionNo: Number(v.version_no),
        changeSource: String(v.change_source),
        gateStatus: String(v.gate_status),
        createdAt: new Date(String(v.created_at)).toISOString(),
      })),
      compilerVersion: String(snap.compilerVersion ?? "1"),
      assetsManifestHash: String(snap.assetsManifestHash ?? ""),
    };
  });
}

/** POST /api/mockups/:id/restore {versionId}: 과거 버전을 복사한 새 버전(change_source=restore) → 201. */
export async function restoreVersion(
  c: Ctx,
  d: Deps,
  id: string,
): Promise<{ versionId: string; versionNo: number }> {
  const u = await requireUser(c, d);
  const b = parsed(RestoreReqSchema.safeParse(await readJson(c)));
  return d.db.withService(async (tx) => {
    const m = await ownedMockup(tx, u.id, id, true);
    const src = await q(tx, "select * from mockup_versions where id = $1 and mockup_id = $2", [
      b.versionId,
      m.id,
    ]);
    const v = src.rows[0];
    if (!v) throw new ApiError("NOT_FOUND", "no version");
    return insertVersion(tx, m, {
      parentId: (m.current_version_id as string | null) ?? null,
      source: "restore",
      editState: v.edit_state,
      tokens: v.tokens,
      layoutTree: v.layout_tree,
      renderHash: String(v.render_hash ?? ""),
      // 같은 스냅샷의 게이트 결과를 그대로 쓴다(렌더 입력이 같다, render_hash 동일)
      gateStatus: v.gate_status as "pending" | "passed" | "failed",
      gateReport: v.gate_report ?? null,
    });
  });
}

const sha = (x: unknown): string => createHash("sha256").update(JSON.stringify(x)).digest("hex");

/**
 * POST /api/mockups/:id/versions: EditState를 v1 스냅샷에 다시 적용(R-17) → 저장 게이트 → pending INSERT.
 * 실패 422 EDIT_GATE_FAILED{failed, violations}, 옛 base 409 VERSION_CONFLICT, 같은 키 재요청은 저장 응답 재생(6.4.4).
 */
export async function saveVersion(
  c: Ctx,
  d: Deps,
  id: string,
): Promise<{ versionId: string; versionNo: number; gateStatus: "pending" }> {
  const u = await requireUser(c, d);
  const anon = ensureAnon(c);
  const key = c.req.headers.get("idempotency-key");
  if (!key) throw new ApiError("IDEMPOTENCY_KEY_REQUIRED", "Idempotency-Key required");
  if (!IDEMPOTENCY_KEY.test(key))
    throw new ApiError("VALIDATION_FAILED", "bad Idempotency-Key", {
      issues: [{ path: "headers.idempotency-key", code: "format" }],
    });
  const raw = await readJson(c);
  const b = parsed(VersionSaveReqSchema.safeParse(raw));
  const route = `POST /api/mockups/${id}/versions`;
  const reqSha = sha(raw);
  return d.db.withService(async (tx) => {
    const m = await ownedMockup(tx, u.id, id, true);
    const prev = await q(
      tx,
      "select request_sha256, response_body from idempotency_keys where owner_key = $1 and route = $2 and key = $3",
      [`u:${u.id}`, route, key],
    );
    if (prev.rows[0]) {
      if (prev.rows[0].request_sha256 !== reqSha)
        throw new ApiError("IDEMPOTENCY_KEY_REUSED", "same key, different body");
      return prev.rows[0].response_body as {
        versionId: string;
        versionNo: number;
        gateStatus: "pending";
      };
    }
    if (m.current_version_id !== b.baseVersionId)
      throw new ApiError("VERSION_CONFLICT", "base is not current", {
        currentVersionId: m.current_version_id ?? null,
      });
    const v1r = await q(
      tx,
      "select tokens, layout_tree from mockup_versions where mockup_id = $1 and version_no = 1",
      [m.id],
    );
    const v1 = v1r.rows[0];
    if (!v1) throw new ApiError("VERSION_CONFLICT", "no v1");
    const job = await q(
      tx,
      `select g.design_spec, p.brand from generation_jobs g join projects p on p.id = g.project_id where g.id = $1`,
      [m.job_id],
    );
    const spec = ((job.rows[0]?.design_spec ?? {}) as Record<string, DesignSpec>)[
      String(m.variant)
    ];
    if (!spec) throw new ApiError("NOT_FOUND", "no spec");
    const brand = (job.rows[0]?.brand ?? {}) as { name?: string; brandColor?: string };
    const es = b.editState;
    const { tokens, tree, violations } = applyEdit(
      spec,
      { tokens: v1.tokens, layout_tree: v1.layout_tree },
      es,
      brand,
    );
    if (violations.length) {
      const failed = [...new Set(violations.map((v) => `GATE_FAILED:${v.gateId}`))];
      throw new ApiError("EDIT_GATE_FAILED", "edit gate failed", { failed, violations });
    }
    const out = await insertVersion(tx, m, {
      parentId: String(m.current_version_id),
      source: CHANGE_SOURCE_OF[b.trigger] ?? "edit_manual",
      editState: es,
      tokens,
      layoutTree: tree,
      renderHash: sha({ tokens, tree }),
    });
    const body = { ...out, gateStatus: "pending" as const };
    await q(
      tx,
      `insert into idempotency_keys (owner_key, route, key, request_sha256, status_code, response_body)
       values ($1, $2, $3, $4, 201, $5)`,
      [`u:${u.id}`, route, key, reqSha, JSON.stringify(body)],
    );
    const tv = await currentSeason(tx);
    for (const o of es.ops.slice(-EDIT_EVENT_MAX))
      if (o.kind !== "auto_fix" && o.kind !== "reset")
        await serverEvent(tx, {
          name: "mockup_edit",
          anonId: anon,
          userId: u.id,
          tv,
          props: { mockup_id: String(m.id), kind: o.kind, target: o.path.slice(0, 64) },
        });
    return body;
  });
}
/** 저장 1회당 mockup_edit 이벤트 상한(ops 최근분만, 00장 8.3). */
const EDIT_EVENT_MAX = 10;

/**
 * POST /api/mockups/:id/adoption-followup(06장 6.4.3, T-22): 소유·채택 시안만(아니면 404). 이미 응답·닫기 → 409.
 * dismissed는 followup_dismissed_at만(이벤트 없음), 그 밖은 followup_answered_at + adoption_followup_answer.
 */
export async function adoptionFollowup(c: Ctx, d: Deps, id: string, body: unknown): Promise<void> {
  const u = await requireUser(c, d);
  const b = parsed(AdoptionFollowupReqSchema.safeParse(body));
  const anon = ensureAnon(c);
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "no mockup");
  await d.db.withService(async (tx) => {
    const m = (
      await q(
        tx,
        `select id, adopted_at, followup_answered_at, followup_dismissed_at from mockups
          where id = $1 and owner_id = $2 for update`,
        [id, u.id],
      )
    ).rows[0];
    if (!m || !m.adopted_at) throw new ApiError("NOT_FOUND", "no adopted mockup");
    if (m.followup_answered_at || m.followup_dismissed_at)
      throw new ApiError("FOLLOWUP_ALREADY_ANSWERED", "followup already answered");
    if (b.answer === "dismissed") {
      await q(tx, "update mockups set followup_dismissed_at = now() where id = $1", [id]);
      return;
    }
    await q(tx, "update mockups set followup_answered_at = now() where id = $1", [id]);
    await serverEvent(tx, {
      name: "adoption_followup_answer",
      anonId: anon,
      userId: u.id,
      tv: await currentSeason(tx),
      props: { mockup_id: id, answer: b.answer },
    });
  });
}

/** POST /api/mockups/:id/feedback(06장 6.4.3, 01장 1.7): 소유자만, 마지막 값으로 덮어씀 + mockup_feedback 서버 이벤트. 204. */
export async function mockupFeedback(c: Ctx, d: Deps, id: string, body: unknown): Promise<void> {
  const u = await requireUser(c, d);
  const b = parsed(MockupFeedbackReqSchema.safeParse(body));
  const anon = ensureAnon(c);
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "no mockup");
  await d.db.withService(async (tx) => {
    const r = await q(
      tx,
      `update mockups set feedback = $3, feedback_reason = $4, feedback_at = now()
        where id = $1 and owner_id = $2 returning id`,
      [id, u.id, b.rating, b.reason ?? null],
    );
    if (r.rowCount === 0) throw new ApiError("NOT_FOUND", "no mockup");
    await serverEvent(tx, {
      name: "mockup_feedback",
      anonId: anon,
      userId: u.id,
      tv: await currentSeason(tx),
      props: { mockup_id: id, rating: b.rating, ...(b.reason ? { reason: b.reason } : {}) },
    });
  });
}
