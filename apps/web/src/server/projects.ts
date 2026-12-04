// 06장 6.4.3 POST /api/projects(consent): 6.4.5 ①~⑦, 임시본 제출(consumed_at), 레퍼런스명 일치 증빙(08장 8.9.2, ASM-108 ⑤).
import { createHash } from "node:crypto";
import {
  ProjectCreateReqSchema,
  type JobSummary,
  type ProjectDetailView,
  type ProjectSummary,
} from "@tastefit/api-contract";
import { normalizeAbuse } from "@tastefit/compliance";
import { q, type Tx } from "@tastefit/db";
import type { Deps } from "./api";
import { requireConsent, requireUser } from "./auth";
import { processBrand } from "./brief";
import { ApiError, parsed, type Ctx } from "./http";

/** 06장 6.4.2 PROJECT_LIMIT. */
export const PROJECT_LIMIT = 10;
const AXES = ["expression", "temperature", "shape", "density", "depth"] as const;

export const brandHash = (name: string): string =>
  createHash("sha256").update(normalizeAbuse(name)).digest("hex");

/** diagnosis_results.profile → projects.taste_snapshot(04장 TasteResult + taxonomy_version·anchor_override). */
async function tasteSnapshot(tx: Tx, resultId: string, uid: string, anon: string | null) {
  const r = await q(
    tx,
    `select r.taxonomy_version, r.type_id, r.anchor_override_type_id, r.profile
       from diagnosis_results r join diagnosis_sessions s on s.id = r.session_id
      where r.id = $1 and (s.user_id = $2 or (s.anon_id = $3 and $3 is not null))`,
    [resultId, uid, anon],
  );
  const row = r.rows[0];
  if (!row) throw new ApiError("NOT_FOUND", "no result");
  const p = (row.profile ?? {}) as {
    kappa?: number;
    axes?: { key: string; mu: number; sigma: number; state: string }[];
  };
  const ax = new Map((p.axes ?? []).map((a) => [a.key, a]));
  const vec = (f: "mu" | "sigma") => Object.fromEntries(AXES.map((k) => [k, ax.get(k)?.[f] ?? 0]));
  return {
    taxonomy_version: String(row.taxonomy_version),
    mu: vec("mu"),
    sigma: vec("sigma"),
    kappa: p.kappa ?? 0,
    insensitive_axes: AXES.filter((k) => ax.get(k)?.state === "insensitive"),
    type_id: String(row.type_id),
    anchor_override_type_id: (row.anchor_override_type_id as string | null) ?? null,
  };
}

/** 8.9.2 레퍼런스 사이트명 일치(title·title_ko·도메인 첫 라벨, 정규화 비교). */
async function matchesReference(tx: Tx, name: string): Promise<boolean> {
  const n = normalizeAbuse(name);
  if (!n) return false;
  const r = await q(tx, "select title, title_ko, domain from reference_sites");
  return r.rows.some((x) =>
    [x.title, x.title_ko, String(x.domain ?? "").split(".")[0]]
      .filter((v): v is string => typeof v === "string" && v !== "")
      .some((v) => normalizeAbuse(v) === n),
  );
}

export async function createProject(
  c: Ctx,
  d: Deps,
  body: unknown,
): Promise<Record<string, unknown>> {
  const u = await requireConsent(c, d);
  const b = parsed(ProjectCreateReqSchema.safeParse(body));
  const now = (d.now?.() ?? new Date()).toISOString();
  const out = await d.db.withService(async (tx) => {
    const st = await q(tx, "select status from users where id = $1", [u.id]);
    if (st.rows[0]?.status !== "active" && st.rows[0]?.status !== "gen_suspended")
      throw new ApiError("ACCOUNT_SUSPENDED", "account suspended");
    const taste = await tasteSnapshot(tx, b.resultId, u.id, c.anonId);
    const cnt = await q(tx, "select count(*)::int as n from projects where owner_id = $1", [u.id]);
    if (Number(cnt.rows[0]?.n) >= PROJECT_LIMIT)
      throw new ApiError("PROJECT_LIMIT", "project limit", { limit: PROJECT_LIMIT });
    let processed;
    try {
      processed = await processBrand(tx, b.purpose, b.brand);
    } catch (e) {
      if (e instanceof ApiError && e.code === "BLOCKED_BRAND") return { blocked: e };
      throw e;
    }
    const { brand, masked } = processed;
    const hash = brandHash(brand.name);
    if (await matchesReference(tx, brand.name)) {
      if (b.brandAttested !== true)
        throw new ApiError("BRAND_ATTESTATION_REQUIRED", "brand attestation required");
      await q(
        tx,
        `insert into consents (user_id, doc_type, doc_version, agreed, shown_at, agreed_at, subject_ref)
         values ($1, 'brand_attestation', $2, true, $3, $3, $4)`,
        [u.id, now.slice(0, 10), now, hash],
      );
    }
    if (b.briefDraftId) {
      const dr = await q(
        tx,
        `update brief_drafts set consumed_at = $3
          where id = $1 and (user_id = $2 or (anon_id::text = $4 and $4 is not null))
            and consumed_at is null and expires_at > $3
          returning id`,
        [b.briefDraftId, u.id, now, c.anonId],
      );
      if (dr.rowCount === 0) throw new ApiError("NOT_FOUND", "no draft");
    }
    const r = await q(
      tx,
      `insert into projects (owner_id, result_id, taste_snapshot, purpose, brand, brand_hash, use_sample_content, brief_draft_id, title)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
      [
        u.id,
        b.resultId,
        JSON.stringify(taste),
        b.purpose,
        JSON.stringify(brand),
        hash,
        b.useSampleContent,
        b.briefDraftId ?? null,
        Array.from(brand.name).slice(0, 60).join(""),
      ],
    );
    return { view: { projectId: String(r.rows[0]?.id), maskedFields: masked } };
  });
  if ("blocked" in out) throw out.blocked;
  return out.view;
}

const ACTIVE_STATUSES = "('queued','running')";
const isoOf = (v: unknown): string => new Date(String(v)).toISOString();
const isoOrNull = (v: unknown): string | null => (v ? isoOf(v) : null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** GET /api/projects 한 쪽 크기(ASM-123). PROJECT_LIMIT 10이라 보통 한 쪽이다. */
export const PROJECT_PAGE_SIZE = 20;

type Row = Record<string, unknown>;
const summaryOf = (r: Row): ProjectSummary => ({
  projectId: String(r.id),
  title: String(r.title),
  purpose: String(r.purpose) as ProjectSummary["purpose"],
  createdAt: isoOf(r.created_at),
  updatedAt: isoOf(r.updated_at),
  activeJobId: (r.active_job_id as string | null) ?? null,
  activeJobPhase: (r.active_job_phase as ProjectSummary["activeJobPhase"]) ?? null,
  activeJobQueuedAt: isoOrNull(r.active_job_queued_at),
});
const SUMMARY_SQL = `select p.id, p.title, p.purpose, p.created_at, p.updated_at, p.use_sample_content, p.result_id,
       a.id as active_job_id, a.phase as active_job_phase, a.queued_at as active_job_queued_at
  from projects p
  left join lateral (select j.id, j.phase, j.queued_at from generation_jobs j
                      where j.project_id = p.id and j.status in ${ACTIVE_STATUSES}
                      order by j.queued_at desc limit 1) a on true`;

/** 커서 = base64url("<created_at ISO>|<id>"), (created_at desc, id desc) 순. */
function decodeCursor(s: string | null): { at: string; id: string } | null {
  if (!s) return null;
  const [at = "", id = ""] = Buffer.from(s, "base64url").toString("utf8").split("|");
  if (!UUID.test(id) || Number.isNaN(Date.parse(at)))
    throw new ApiError("VALIDATION_FAILED", "bad cursor");
  return { at, id };
}
const encodeCursor = (r: Row): string =>
  Buffer.from(`${isoOf(r.created_at)}|${String(r.id)}`, "utf8").toString("base64url");

/** 6.4.3 GET /api/projects(user, cursor). */
export async function listProjects(
  c: Ctx,
  d: Deps,
): Promise<{ items: ProjectSummary[]; nextCursor: string | null }> {
  const u = await requireUser(c, d);
  const cur = decodeCursor(c.url.searchParams.get("cursor"));
  return d.db.withService(async (tx) => {
    const r = await q(
      tx,
      `${SUMMARY_SQL}
        where p.owner_id = $1 and ($2::timestamptz is null or (p.created_at, p.id) < ($2::timestamptz, $3::uuid))
        order by p.created_at desc, p.id desc limit $4`,
      [u.id, cur?.at ?? null, cur?.id ?? null, PROJECT_PAGE_SIZE + 1],
    );
    const rows = r.rows.slice(0, PROJECT_PAGE_SIZE);
    const last = rows[rows.length - 1];
    return {
      items: rows.map(summaryOf),
      nextCursor: r.rows.length > PROJECT_PAGE_SIZE && last ? encodeCursor(last) : null,
    };
  });
}

/** 6.4.3 GET /api/projects/:id(user 소유, 남의 것·없는 것 404). 탭 복원용 activeJobId(6.2). */
export async function getProject(c: Ctx, d: Deps, projectId: string): Promise<ProjectDetailView> {
  const u = await requireUser(c, d);
  if (!UUID.test(projectId)) throw new ApiError("NOT_FOUND", "no project");
  return d.db.withService(async (tx) => {
    const p = (await q(tx, `${SUMMARY_SQL} where p.id = $1 and p.owner_id = $2`, [projectId, u.id]))
      .rows[0];
    if (!p) throw new ApiError("NOT_FOUND", "no project");
    const jobs = await q(
      tx,
      `select id, kind, status, phase, queued_at, finished_at, n_real from generation_jobs
        where project_id = $1 order by queued_at desc, id desc limit 10`,
      [projectId],
    );
    const s = summaryOf(p);
    return {
      project: {
        ...s,
        useSampleContent: p.use_sample_content === true,
        resultId: (p.result_id as string | null) ?? null,
      },
      activeJobId: s.activeJobId,
      jobs: jobs.rows.map((j): JobSummary => ({
        jobId: String(j.id),
        kind: String(j.kind) as JobSummary["kind"],
        status: String(j.status) as JobSummary["status"],
        phase: String(j.phase) as JobSummary["phase"],
        queuedAt: isoOf(j.queued_at),
        finishedAt: isoOrNull(j.finished_at),
        nReal: Number(j.n_real ?? 0),
      })),
    };
  });
}

/**
 * 6.4.3 DELETE /api/projects/:id(user 소유, 204·404). 행은 cascade로 지운다(잡·후보·시안·버전·내보내기).
 * 렌더·내보내기 객체 삭제는 worker의 deleteOwnedRenders(U-04) 몫이고 M7 보관 잡과 함께 만든다 — 그 전까지는
 * 참조 행이 0이 된 객체가 renders_orphan 대상으로 남는다(ASM-124). 진행 중 잡이 있으면 409 JOB_IN_PROGRESS.
 */
export async function deleteProject(c: Ctx, d: Deps, projectId: string): Promise<void> {
  const u = await requireUser(c, d);
  if (!UUID.test(projectId)) throw new ApiError("NOT_FOUND", "no project");
  await d.db.withService(async (tx) => {
    await q(tx, "select pg_advisory_xact_lock(hashtext($1))", [u.id]);
    const p = await q(tx, "select id from projects where id = $1 and owner_id = $2 for update", [
      projectId,
      u.id,
    ]);
    if (!p.rows[0]) throw new ApiError("NOT_FOUND", "no project");
    const act = await q(
      tx,
      `select id from generation_jobs where project_id = $1 and status in ${ACTIVE_STATUSES} limit 1`,
      [projectId],
    );
    if (act.rows[0])
      throw new ApiError("JOB_IN_PROGRESS", "job in progress", { jobId: String(act.rows[0].id) });
    // 삭제 순서(ASM-174 ⑦): 시안(→버전·공유·내보내기 cascade)을 먼저 지워 mockups→candidates RESTRICT를 피하고,
    // P7 호출 메타는 남기되 잡·사용자 연결을 끊는다(CHECK user_job ∧ job_id null → owner_id null)
    await q(
      tx,
      "update llm_calls set job_id = null, owner_id = null where job_id in (select id from generation_jobs where project_id = $1)",
      [projectId],
    );
    await q(tx, "delete from mockups where project_id = $1", [projectId]);
    await q(tx, "delete from projects where id = $1", [projectId]);
  });
}
