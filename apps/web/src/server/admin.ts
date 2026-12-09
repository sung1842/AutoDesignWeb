// 06장 6.4.3 관리자 API(ADM-01~13, 00장 10.1). 모든 라우트는 requireAdmin(후보 ∧ aal2, 아니면 404 은닉) 뒤에서만 돈다.
// 변경 1회 = admin_audit_logs 1행(AC-00-20), 개인정보를 돌려주는 GET = pii_view 1행(6.11.2). before/after에서 PII 키 제거.
import { createHmac, randomBytes } from "node:crypto";
import { runOptout, q, type Tx } from "@tastefit/db";
import type { Deps } from "./api";
import { requireAdmin } from "./auth";
import { ApiError, json, noContent, readJson, type Ctx } from "./http";
import { ipHmac } from "./limits";
import { addBusinessDays } from "./support";
import { z } from "zod";

type Route = [string, RegExp, (c: Ctx, d: Deps, m: RegExpExecArray) => Promise<Response>];
type Obj = Record<string, unknown>;

/** 감사 사본 재귀 상한(순환·과대 객체 방지). */
const MAX_DEPTH = 10;
const PII_KEYS = new Set([
  "email",
  "brand",
  "details",
  "requester_email",
  "requesterEmail",
  "reporter_email",
  "body",
]);
/** 6.11.2: 감사 before/after는 PII 키를 뺀 사본(6.12.1 리댁션과 같은 키 + 본문). */
export function stripPii(v: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return null;
  if (Array.isArray(v)) return v.map((x) => stripPii(x, depth + 1));
  if (v && typeof v === "object") {
    const out: Obj = {};
    for (const [k, x] of Object.entries(v)) if (!PII_KEYS.has(k)) out[k] = stripPii(x, depth + 1);
    return out;
  }
  return v;
}
const hashKey = (d: Deps): string => d.consentHashKey ?? process.env.CONSENT_HASH_KEY ?? "";
const adminHash = (d: Deps, uid: string): string =>
  createHmac("sha256", hashKey(d)).update(uid).digest("hex");

async function audit(
  tx: Tx,
  c: Ctx,
  d: Deps,
  adminId: string,
  action: string,
  targetType: string,
  targetId: string | null,
  before: unknown,
  after: unknown,
): Promise<void> {
  await q(
    tx,
    `insert into admin_audit_logs (admin_hash, action, target_type, target_id, before, after, ip_hmac)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [
      adminHash(d, adminId),
      action,
      targetType,
      targetId,
      before === null || before === undefined ? null : JSON.stringify(stripPii(before)),
      after === null || after === undefined ? null : JSON.stringify(stripPii(after)),
      ipHmac(c),
    ],
  );
}
const piiView = (
  tx: Tx,
  c: Ctx,
  d: Deps,
  adminId: string,
  targetType: string,
  targetId: string | null,
) => audit(tx, c, d, adminId, "pii_view", targetType, targetId, null, null);

const body = async (c: Ctx): Promise<Obj> => {
  const b = await readJson(c);
  if (!b || typeof b !== "object" || Array.isArray(b))
    throw new ApiError("VALIDATION_FAILED", "body", { issues: [{ path: "", code: "type" }] });
  return b as Obj;
};
const bad = (path: string): ApiError =>
  new ApiError("VALIDATION_FAILED", "invalid", { issues: [{ path, code: "invalid" }] });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nowOf = (d: Deps): Date => d.now?.() ?? new Date();
const one = async (tx: Tx, sql: string, p: unknown[]): Promise<Obj | null> =>
  ((await q(tx, sql, p)).rows[0] as Obj | undefined) ?? null;

/** 6.10.4 관리자 변경 가능 플래그와 값 형식. */
const FLAG_TYPES: Record<string, "boolean" | "number"> = {
  GEN_ENABLED: "boolean",
  SHARE_ENABLED: "boolean",
  SIGNUP_ENABLED: "boolean",
  BETA_INVITE_ONLY: "boolean",
  GEN_DAILY_BUDGET_USD: "number",
  GEN_MONTHLY_BUDGET_USD: "number",
  JOB_COST_CAP_USD: "number",
  USER_DAILY_COST_CAP_USD: "number",
  GEN_MAX_CONCURRENT_JOBS: "number",
  JUDGE_VISION_MODE: "number",
};

/** 문의 응답 기한 = 접수 후 영업일 3일(KST 월~금, 공휴일 미반영, ASM-170 ⑤). */
const SUPPORT_DUE_BUSINESS_DAYS = 3;
const dueOf = (created: Date): Date => addBusinessDays(created, SUPPORT_DUE_BUSINESS_DAYS);
/** 5.7.2 사람 라벨 척도(1~5). */
const LIKERT = [1, 2, 3, 4, 5];
const BrandName = z.string().min(1).max(80);
/** 08장 8.9.2 고위험 브랜드 범주(DDL CHECK). 지정이 없으면 public. */
const BRAND_CATEGORIES = [
  "bank",
  "card",
  "securities",
  "insurance",
  "payment",
  "crypto",
  "telecom",
  "portal",
  "commerce",
  "delivery",
  "logistics",
  "government",
  "public",
];

// ---- ADM-01 지표(00장 8.5 kpi_* 함수, ASM-178) ----
async function metricsFor(tx: Tx, from: string, to: string): Promise<Obj> {
  const row = async (sql: string): Promise<Obj> =>
    ((await q(tx, sql, [from, to])).rows[0] as Obj) ?? {};
  const wam = await q(
    tx,
    `select count(distinct props->>'mockup_id')::int wam from ev where name = 'mockup_adopted' and ts >= $1 and ts < $2`,
    [from, to],
  );
  return {
    ...(await row("select * from kpi_funnel($1::timestamptz, $2::timestamptz, false)")),
    f3: (await row("select kpi_f3($1::timestamptz, $2::timestamptz) v")).v ?? null,
    ...(await row("select * from kpi_f4($1::timestamptz, $2::timestamptz)")),
    ...(await row("select * from kpi_f8_f9($1::timestamptz, $2::timestamptz)")),
    ...(await row("select * from kpi_quality($1::timestamptz, $2::timestamptz)")),
    ...(await row("select * from kpi_a7($1::timestamptz, $2::timestamptz)")),
    wam: Number(wam.rows[0]?.wam ?? 0),
  };
}
/** 6.12.3 v_spend(ADM-02): 오늘·이번 달 원가(KST, purpose=user_job)·계정별 오늘 원가 상위 20. 상한 대비 %는 화면이 플래그로 계산. */
async function spendNow(tx: Tx): Promise<Obj> {
  const tot = await one(
    tx,
    `select coalesce(sum(cost_usd) filter (where kst_day(started_at) = kst_day(now())), 0)::float8 today_usd,
            coalesce(sum(cost_usd), 0)::float8 month_usd
       from llm_calls
      where purpose = 'user_job' and date_trunc('month', kst_day(started_at)) = date_trunc('month', kst_day(now()))`,
    [],
  );
  const top = await q(
    tx,
    `select j.owner_id user_id, coalesce(sum(l.cost_usd), 0)::float8 cost_usd
       from llm_calls l join generation_jobs j on j.id = l.job_id
      where l.purpose = 'user_job' and kst_day(l.started_at) = kst_day(now())
      group by j.owner_id order by cost_usd desc limit 20`,
    [],
  );
  return {
    todayUsd: Number(tot?.today_usd ?? 0),
    monthUsd: Number(tot?.month_usd ?? 0),
    topAccounts: top.rows,
  };
}
async function metrics(c: Ctx, d: Deps): Promise<Obj> {
  const from = new Date(c.url.searchParams.get("from") ?? "");
  const to = new Date(c.url.searchParams.get("to") ?? "");
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) throw bad("from");
  return d.db.withService(async (tx) => {
    const daily: Obj[] = [];
    for (let t = from.getTime(); t < to.getTime(); t += 86_400_000) {
      const a = new Date(t).toISOString();
      const b = new Date(Math.min(t + 86_400_000, to.getTime())).toISOString();
      daily.push({ from: a, to: b, ...(await metricsFor(tx, a, b)) });
    }
    const weekly: Obj[] = [];
    for (let t = from.getTime(); t < to.getTime(); t += 7 * 86_400_000) {
      const a = new Date(t).toISOString();
      const b = new Date(Math.min(t + 7 * 86_400_000, to.getTime())).toISOString();
      weekly.push({ from: a, to: b, ...(await metricsFor(tx, a, b)) });
    }
    return {
      daily,
      weekly,
      totals: await metricsFor(tx, from.toISOString(), to.toISOString()),
      spend: await spendNow(tx),
    };
  });
}

// ---- ADM-04 신고 처리(U-06 한 트랜잭션) ----
async function patchReport(c: Ctx, d: Deps, adminId: string, id: string): Promise<Obj> {
  const b = await body(c);
  const status = String(b.status ?? "");
  if (!["dismissed", "actioned", "hidden", "open"].includes(status)) throw bad("status");
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "no report");
  return d.db.withService(async (tx) => {
    const before = await one(
      tx,
      "select id, status, reason, share_id from reports where id = $1 for update",
      [id],
    );
    if (!before) throw new ApiError("NOT_FOUND", "no report");
    const now = nowOf(d).toISOString();
    await q(tx, "update reports set status = $2, handled_by = $3, handled_at = $4 where id = $1", [
      id,
      status,
      adminId,
      now,
    ]);
    if (status === "dismissed" || status === "actioned") {
      const holds = await q(
        tx,
        "select email_hash, report_ids from abuse_holds where $1 = any(report_ids)",
        [id],
      );
      for (const h of holds.rows) {
        const open = await q(
          tx,
          "select 1 from reports where id = any($1::uuid[]) and id <> $2 and status in ('open','hidden')",
          [h.report_ids, id],
        );
        if (open.rowCount > 0) continue;
        if (status === "actioned")
          await q(
            tx,
            `insert into sanctions (email_hash, level, until, reason_code) values ($1, 'suspended', now() + interval '1 year', 'abuse_actioned')
             on conflict (email_hash) do update set level = excluded.level, until = excluded.until`,
            [h.email_hash],
          );
        await q(tx, "delete from abuse_holds where email_hash = $1", [h.email_hash]);
        // 재가입 계정 승계 해제·전환(web이 이메일 해시를 계산, 키는 DB에 없음)
        const cands = await q(
          tx,
          `select u.id, a.email from users u join auth.users a on a.id = u.id where u.status = 'gen_suspended' and u.suspend_source = 'hold'`,
          [],
        );
        for (const u of cands.rows) {
          const eh = createHmac("sha256", hashKey(d))
            .update(
              String(u.email ?? "")
                .trim()
                .toLowerCase(),
            )
            .digest("hex");
          if (eh !== h.email_hash) continue;
          if (status === "dismissed")
            await q(tx, "update users set status = 'active', suspend_source = null where id = $1", [
              u.id,
            ]);
          else
            await q(
              tx,
              "update users set status = 'suspended', suspend_source = 'sanction' where id = $1",
              [u.id],
            );
        }
      }
      if (status === "dismissed") {
        // 그 공유에 다른 미처리 사칭·피싱 신고가 없으면 신고로 숨긴 공유를 되돌린다
        const other = await q(
          tx,
          "select 1 from reports where share_id = $1 and status in ('open','hidden') and reason in ('impersonation','phishing')",
          [before.share_id],
        );
        if (other.rowCount === 0)
          await q(
            tx,
            "update share_links set hidden_reason = null, hidden_at = null where id = $1 and hidden_reason = 'report_auto'",
            [before.share_id],
          );
      }
    }
    await audit(tx, c, d, adminId, "report_update", "report", id, before, { status });
    return { id, status };
  });
}

// ---- ADM-11 권리 요청 처리 ----
async function patchRights(c: Ctx, d: Deps, adminId: string, id: string): Promise<Obj> {
  const b = await body(c);
  const status = String(b.status ?? "");
  if (!["received", "in_progress", "done", "rejected"].includes(status)) throw bad("status");
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "no request");
  return d.db.withService(async (tx) => {
    const before = await one(
      tx,
      "select id, type, domain, status, verified_at from rights_requests where id = $1 for update",
      [id],
    );
    if (!before) throw new ApiError("NOT_FOUND", "no request");
    if (before.type === "privacy_request" && !before.verified_at)
      throw new ApiError("REQUEST_NOT_VERIFIED", "not verified");
    if (before.type === "optout_domain" && status === "done" && before.domain)
      await runOptout(tx, String(before.domain), { storage: d.storage ?? null, requestId: id });
    await q(
      tx,
      `update rights_requests set status = $2, resolution_note = coalesce($3, resolution_note),
              closed_at = case when $2 in ('done','rejected') then coalesce(closed_at, $4::timestamptz) else closed_at end
        where id = $1`,
      [
        id,
        status,
        typeof b.resolutionNote === "string" ? b.resolutionNote.slice(0, 2000) : null,
        nowOf(d).toISOString(),
      ],
    );
    await audit(tx, c, d, adminId, "rights_update", "rights_request", id, before, { status });
    return { id, status };
  });
}

// ---- ADM-07 레퍼런스 ----
const REF_STATUS: Record<string, string> = { approved: "active", rejected: "excluded" };
async function patchReference(c: Ctx, d: Deps, adminId: string, id: string): Promise<Obj> {
  const b = await body(c);
  const status = String(b.status ?? "");
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "no reference");
  return d.db.withService(async (tx) => {
    const before = await one(
      tx,
      "select id, domain, status, link_allowed from reference_sites where id = $1 for update",
      [id],
    );
    if (!before) throw new ApiError("NOT_FOUND", "no reference");
    if (status === "opted_out") {
      const rid =
        typeof b.rightsRequestId === "string" && UUID.test(b.rightsRequestId)
          ? b.rightsRequestId
          : null;
      const r = await runOptout(tx, String(before.domain), {
        storage: d.storage ?? null,
        requestId: rid,
      });
      await audit(tx, c, d, adminId, "reference_optout", "reference", id, before, {
        status,
        removedObjects: r.removedObjects,
        presetsNeedsReview: r.presetsNeedsReview,
      });
      return { id, status };
    }
    const to = REF_STATUS[status];
    if (!to) throw bad("status");
    await q(
      tx,
      "update reference_sites set status = $2, link_allowed = case when $2 = 'active' then link_allowed else false end where id = $1",
      [id, to],
    );
    await audit(tx, c, d, adminId, "reference_update", "reference", id, before, { status: to });
    return { id, status };
  });
}

// ---- 라우트 ----
const page = (c: Ctx): number =>
  Math.min(200, Math.max(1, Number(c.url.searchParams.get("limit") ?? 50) || 50));

export const ADMIN_ROUTES: Route[] = [
  ["GET", /^\/api\/admin\/metrics$/, async (c, d) => json(c, 200, await metrics(c, d))],
  [
    "GET",
    /^\/api\/admin\/flags$/,
    async (c, d) =>
      json(c, 200, {
        items: (
          await d.db.withService((tx) =>
            q(tx, "select key, value, updated_at from feature_flags order by key", []),
          )
        ).rows,
        known: Object.keys(FLAG_TYPES),
      }),
  ],
  [
    "PATCH",
    /^\/api\/admin\/flags$/,
    async (c, d) => {
      const a = await requireAdmin(c, d);
      const b = await body(c);
      const key = String(b.key ?? "");
      const t = FLAG_TYPES[key];
      if (!t) throw bad("key");
      if (typeof b.value !== t) throw bad("value");
      const out = await d.db.withService(async (tx) => {
        const before = await one(tx, "select key, value from feature_flags where key = $1", [key]);
        await q(
          tx,
          `insert into feature_flags (key, value, updated_by) values ($1, $2, $3)
           on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
          [key, JSON.stringify(b.value), a.id],
        );
        await audit(tx, c, d, a.id, "flag_update", "flag", key, before ?? { key, value: null }, {
          key,
          value: b.value,
        });
        return { key, value: b.value };
      });
      return json(c, 200, out);
    },
  ],
  [
    "GET",
    /^\/api\/admin\/jobs$/,
    async (c, d) => {
      const st = c.url.searchParams.get("status");
      const ec = c.url.searchParams.get("errorCode");
      const rows = await d.db.withService((tx) =>
        q(
          tx,
          `select id, status, error_code, queued_at, finished_at, cost_usd, n_real, n_fallback from generation_jobs
            where ($1::text is null or status = $1) and ($2::text is null or error_code = $2)
            order by queued_at desc limit $3`,
          [st, ec, page(c)],
        ),
      );
      return json(c, 200, { items: rows.rows, nextCursor: null });
    },
  ],
  [
    "GET",
    /^\/api\/admin\/jobs\/([^/]+)$/,
    async (c, d, m) => {
      const a = await requireAdmin(c, d);
      const id = m[1] ?? "";
      if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "no job");
      const out = await d.db.withService(async (tx) => {
        const job = await one(tx, "select * from generation_jobs where id = $1", [id]);
        if (!job) throw new ApiError("NOT_FOUND", "no job");
        const cands = await q(
          tx,
          "select id, variant, slot, origin, eligible, harmony_score, taste_score, rank_score, quality_report from candidates where job_id = $1 order by slot",
          [id],
        );
        await piiView(tx, c, d, a.id, "job", id);
        return { job: stripPii(job), candidates: cands.rows };
      });
      return json(c, 200, out);
    },
  ],
  [
    "GET",
    /^\/api\/admin\/reports$/,
    async (c, d) => {
      const a = await requireAdmin(c, d);
      const out = await d.db.withService(async (tx) => {
        const r = await q(
          tx,
          "select id, share_id, reason, details, reporter_email, status, created_at, handled_at from reports order by created_at desc limit $1",
          [page(c)],
        );
        await piiView(tx, c, d, a.id, "reports", null);
        return { items: r.rows };
      });
      return json(c, 200, out);
    },
  ],
  [
    "PATCH",
    /^\/api\/admin\/reports\/([^/]+)$/,
    async (c, d, m) =>
      json(c, 200, await patchReport(c, d, (await requireAdmin(c, d)).id, m[1] ?? "")),
  ],
  [
    "GET",
    /^\/api\/admin\/support$/,
    async (c, d) => {
      const a = await requireAdmin(c, d);
      const now = nowOf(d);
      const out = await d.db.withService(async (tx) => {
        const r = await q(
          tx,
          "select id, email, category, body, status, created_at, first_response_at, closed_at from support_tickets order by created_at desc limit $1",
          [page(c)],
        );
        await piiView(tx, c, d, a.id, "support", null);
        return {
          items: r.rows.map((x) => ({
            ...x,
            overdue:
              x.first_response_at === null &&
              now.getTime() > dueOf(new Date(String(x.created_at))).getTime(),
          })),
        };
      });
      return json(c, 200, out);
    },
  ],
  [
    "PATCH",
    /^\/api\/admin\/support\/([^/]+)$/,
    async (c, d, m) => {
      const a = await requireAdmin(c, d);
      const b = await body(c);
      const id = m[1] ?? "";
      const status = String(b.status ?? "");
      if (!["open", "answered", "closed"].includes(status)) throw bad("status");
      if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "no ticket");
      const out = await d.db.withService(async (tx) => {
        const before = await one(
          tx,
          "select id, status from support_tickets where id = $1 for update",
          [id],
        );
        if (!before) throw new ApiError("NOT_FOUND", "no ticket");
        const now = nowOf(d).toISOString();
        await q(
          tx,
          `update support_tickets set status = $2,
                  first_response_at = case when $2 in ('answered','closed') then coalesce(first_response_at, $3::timestamptz) else first_response_at end,
                  closed_at = case when $2 = 'closed' then coalesce(closed_at, $3::timestamptz) else closed_at end
            where id = $1`,
          [id, status, now],
        );
        await audit(tx, c, d, a.id, "support_update", "support", id, before, { status });
        return { id, status };
      });
      return json(c, 200, out);
    },
  ],
  [
    "GET",
    /^\/api\/admin\/users$/,
    async (c, d) => {
      const a = await requireAdmin(c, d);
      const term = (c.url.searchParams.get("q") ?? "").trim().toLowerCase();
      const out = await d.db.withService(async (tx) => {
        const r = await q(
          tx,
          `select u.id, a.email, u.role, u.status, u.quota_day_override, u.quota_month_override, u.created_at, u.last_login_at
             from users u join auth.users a on a.id = u.id
            where $1 = '' or lower(a.email) like '%' || $1 || '%' or u.id::text = $1
            order by u.created_at desc limit $2`,
          [term, page(c)],
        );
        await piiView(tx, c, d, a.id, "users", null);
        return { items: r.rows };
      });
      return json(c, 200, out);
    },
  ],
  [
    "PATCH",
    /^\/api\/admin\/users\/([^/]+)$/,
    async (c, d, m) => {
      const a = await requireAdmin(c, d);
      const b = await body(c);
      const id = m[1] ?? "";
      if (typeof b.reason !== "string" || !b.reason.trim()) throw bad("reason");
      if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "no user");
      const qd = b.quotaDayOverride;
      const qm = b.quotaMonthOverride;
      const st = b.status;
      if (qd !== undefined && qd !== null && typeof qd !== "number") throw bad("quotaDayOverride");
      if (qm !== undefined && qm !== null && typeof qm !== "number")
        throw bad("quotaMonthOverride");
      if (st !== undefined && !["active", "gen_suspended", "suspended"].includes(String(st)))
        throw bad("status");
      const out = await d.db.withService(async (tx) => {
        const before = await one(
          tx,
          "select id, status, quota_day_override, quota_month_override from users where id = $1 for update",
          [id],
        );
        if (!before) throw new ApiError("NOT_FOUND", "no user");
        await q(
          tx,
          `update users set quota_day_override = case when $2 then $3::int else quota_day_override end,
                  quota_month_override = case when $4 then $5::int else quota_month_override end,
                  status = coalesce($6, status),
                  suspend_source = case when $6 is null then suspend_source when $6 = 'active' then null else 'admin' end
            where id = $1`,
          [id, qd !== undefined, qd ?? null, qm !== undefined, qm ?? null, st ?? null],
        );
        const after = await one(
          tx,
          "select id, status, quota_day_override, quota_month_override from users where id = $1",
          [id],
        );
        await audit(tx, c, d, a.id, "user_update", "user", adminHash(d, id), before, {
          ...after,
          reason: b.reason,
        });
        return after;
      });
      return json(c, 200, out ?? {});
    },
  ],
  [
    "GET",
    /^\/api\/admin\/references$/,
    async (c, d) => {
      const st = c.url.searchParams.get("status");
      const r = await d.db.withService((tx) =>
        q(
          tx,
          "select id, url, domain, title, title_ko, status, role, tier, use, link_allowed, updated_at from reference_sites where ($1::text is null or status = $1) order by updated_at desc limit $2",
          [st, page(c)],
        ),
      );
      return json(c, 200, { items: r.rows });
    },
  ],
  [
    "PATCH",
    /^\/api\/admin\/references\/([^/]+)$/,
    async (c, d, m) =>
      json(c, 200, await patchReference(c, d, (await requireAdmin(c, d)).id, m[1] ?? "")),
  ],
  [
    "POST",
    /^\/api\/admin\/references\/([^/]+)\/labels$/,
    async (c, d, m) => {
      const a = await requireAdmin(c, d);
      const b = await body(c);
      const id = m[1] ?? "";
      if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "no reference");
      const axes = Array.isArray(b.axes) ? b.axes : null;
      const out = await d.db.withService(async (tx) => {
        const ref = await one(tx, "select id from reference_sites where id = $1", [id]);
        if (!ref) throw new ApiError("NOT_FOUND", "no reference");
        if (
          !axes ||
          axes.length !== 5 ||
          !axes.every((x) => typeof x === "number" && LIKERT.includes(x))
        )
          throw bad("axes");
        const r = await one(
          tx,
          `insert into reference_labels (reference_id, rater_id, session_id, purpose, axes, l2, type_primary)
           values ($1, $2, $3, 'seed', $4, $5, $6) returning id`,
          [
            id,
            adminHash(d, a.id),
            String(b.sessionId ?? "adm"),
            JSON.stringify(axes),
            JSON.stringify(b.l2 ?? {}),
            b.typePrimary ?? null,
          ],
        );
        await audit(
          tx,
          c,
          d,
          a.id,
          "reference_label",
          "reference",
          id,
          {},
          { labelId: r?.id ?? null },
        );
        return { id: r?.id ?? null };
      });
      return json(c, 201, out);
    },
  ],
  [
    "GET",
    /^\/api\/admin\/survey-items$/,
    async (c, d) =>
      json(c, 200, {
        items: (
          await d.db.withService((tx) =>
            q(
              tx,
              "select taxonomy_version, id, kind, stage, axis, level, status from survey_items order by taxonomy_version, id limit 500",
              [],
            ),
          )
        ).rows,
      }),
  ],
  [
    "PATCH",
    /^\/api\/admin\/survey-items\/([^/]+)$/,
    async (c, d, m) => {
      const a = await requireAdmin(c, d);
      const b = await body(c);
      if (typeof b.active !== "boolean") throw bad("active");
      const id = m[1] ?? "";
      const out = await d.db.withService(async (tx) => {
        const before = await one(
          tx,
          "select id, status from survey_items where id = $1 order by taxonomy_version desc limit 1",
          [id],
        );
        if (!before) throw new ApiError("NOT_FOUND", "no item");
        await q(tx, "update survey_items set status = $2 where id = $1", [
          id,
          b.active ? "active" : "retired",
        ]);
        await audit(tx, c, d, a.id, "survey_item_update", "survey_item", id, before, {
          active: b.active,
        });
        return { id, active: b.active };
      });
      return json(c, 200, out);
    },
  ],
  [
    "POST",
    /^\/api\/admin\/eval-sets$/,
    async (c, d) => {
      const a = await requireAdmin(c, d);
      const b = await body(c);
      const protocol = String(b.protocol ?? "P-1");
      if (!["P-1", "P-2", "P-3", "P-4", "P-5"].includes(protocol)) throw bad("protocol");
      const out = await d.db.withService(async (tx) => {
        const r = await one(
          tx,
          "insert into eval_sets (protocol, description, config) values ($1, $2, $3) returning id",
          [
            protocol,
            String(b.name ?? b.description ?? protocol).slice(0, 200),
            JSON.stringify(b.config ?? {}),
          ],
        );
        await audit(
          tx,
          c,
          d,
          a.id,
          "eval_set_create",
          "eval_set",
          String(r?.id ?? ""),
          {},
          { protocol },
        );
        return { id: r?.id ?? null, protocol };
      });
      return json(c, 201, out);
    },
  ],
  [
    "GET",
    /^\/api\/admin\/eval-sets\/([^/]+)$/,
    async (c, d, m) => {
      const id = m[1] ?? "";
      if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "no set");
      const out = await d.db.withService(async (tx) => {
        const s = await one(tx, "select * from eval_sets where id = $1", [id]);
        if (!s) throw new ApiError("NOT_FOUND", "no set");
        const n = await one(
          tx,
          "select count(*)::int n from eval_judgments where eval_set_id = $1",
          [id],
        );
        return { ...s, judgments: Number(n?.n ?? 0) };
      });
      return json(c, 200, out);
    },
  ],
  [
    "GET",
    /^\/api\/admin\/blocked-brands$/,
    async (c, d) => {
      const r = await d.db.withService((tx) =>
        q(
          tx,
          "select id, canonical as name, aliases, category, domains, updated_at from blocked_brands order by canonical",
          [],
        ),
      );
      return json(c, 200, { items: r.rows });
    },
  ],
  [
    "POST",
    /^\/api\/admin\/blocked-brands$/,
    async (c, d) => {
      const a = await requireAdmin(c, d);
      const b = await body(c);
      const name = typeof b.name === "string" ? b.name.trim() : "";
      if (!BrandName.safeParse(name).success) throw bad("name");
      const out = await d.db.withService(async (tx) => {
        const r = await one(
          tx,
          `insert into blocked_brands (id, canonical, aliases, category, domains) values ($5, $1, $2, $3, $4) returning id`,
          [
            name,
            Array.isArray(b.aliases) ? b.aliases.map(String) : [],
            BRAND_CATEGORIES.includes(String(b.category)) ? String(b.category) : "public",
            Array.isArray(b.domains) ? b.domains.map(String) : [],
            `adm-${randomBytes(4).toString("hex")}`,
          ],
        );
        await audit(
          tx,
          c,
          d,
          a.id,
          "blocked_brand_create",
          "blocked_brand",
          String(r?.id ?? ""),
          {},
          { name },
        );
        return { id: r?.id ?? null, name };
      });
      return json(c, 201, out);
    },
  ],
  [
    "DELETE",
    /^\/api\/admin\/blocked-brands\/([^/]+)$/,
    async (c, d, m) => {
      const a = await requireAdmin(c, d);
      const id = m[1] ?? "";
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new ApiError("NOT_FOUND", "no brand");
      await d.db.withService(async (tx) => {
        const before = await one(
          tx,
          "select id, canonical as name from blocked_brands where id = $1",
          [id],
        );
        if (!before) throw new ApiError("NOT_FOUND", "no brand");
        await q(tx, "delete from blocked_brands where id = $1", [id]);
        await audit(tx, c, d, a.id, "blocked_brand_delete", "blocked_brand", id, before, {});
      });
      return noContent(c);
    },
  ],
  [
    "GET",
    /^\/api\/admin\/rights-requests$/,
    async (c, d) => {
      const a = await requireAdmin(c, d);
      const all = c.url.searchParams.get("includeUnverified") === "1";
      const out = await d.db.withService(async (tx) => {
        const r = await q(
          tx,
          `select id, type, domain, target_url, requester_email, requester_role, details, status, received_at, due_at, verified_at, closed_at,
                  (status not in ('done','rejected') and due_at < $2::timestamptz) as overdue
             from rights_requests where ($1 or status <> 'awaiting_verification') order by received_at desc limit $3`,
          [all, nowOf(d).toISOString(), page(c)],
        );
        await piiView(tx, c, d, a.id, "rights_requests", null);
        return { items: r.rows };
      });
      return json(c, 200, out);
    },
  ],
  [
    "PATCH",
    /^\/api\/admin\/rights-requests\/([^/]+)$/,
    async (c, d, m) =>
      json(c, 200, await patchRights(c, d, (await requireAdmin(c, d)).id, m[1] ?? "")),
  ],
  [
    "GET",
    /^\/api\/admin\/invites$/,
    async (c, d) =>
      json(c, 200, {
        items: (
          await d.db.withService((tx) =>
            q(
              tx,
              "select code, max_uses, used_count, expires_at, created_at from invites order by created_at desc",
              [],
            ),
          )
        ).rows,
      }),
  ],
  [
    "POST",
    /^\/api\/admin\/invites$/,
    async (c, d) => {
      const a = await requireAdmin(c, d);
      const b = await body(c);
      const max =
        typeof b.maxUses === "number" && Number.isInteger(b.maxUses) && b.maxUses > 0
          ? b.maxUses
          : null;
      if (!max) throw bad("maxUses");
      const code =
        typeof b.code === "string" && /^[A-Z0-9]{8,16}$/.test(b.code)
          ? b.code
          : randomBytes(5).toString("hex").toUpperCase();
      const exp =
        typeof b.expiresAt === "string"
          ? b.expiresAt
          : new Date(nowOf(d).getTime() + 30 * 86_400_000).toISOString();
      const out = await d.db.withService(async (tx) => {
        await q(
          tx,
          "insert into invites (code, max_uses, expires_at, created_by) values ($1, $2, $3, $4)",
          [code, max, exp, a.id],
        );
        await audit(
          tx,
          c,
          d,
          a.id,
          "invite_create",
          "invite",
          code,
          {},
          { maxUses: max, expiresAt: exp },
        );
        return { code, maxUses: max, expiresAt: exp };
      });
      return json(c, 201, out);
    },
  ],
  [
    "GET",
    /^\/api\/admin\/audit-logs$/,
    async (c, d) =>
      json(c, 200, {
        items: (
          await d.db.withService((tx) =>
            q(
              tx,
              "select id, admin_hash, action, target_type, target_id, before, after, created_at from admin_audit_logs order by created_at desc limit $1",
              [page(c)],
            ),
          )
        ).rows,
      }),
  ],
  [
    "GET",
    /^\/api\/health\/deep$/,
    async (c, d) => {
      const out = await d.db.withService(async (tx) => {
        const qd = await one(
          tx,
          "select count(*)::int n, extract(epoch from (now() - min(queued_at)))::float8 s from generation_jobs where status = 'queued'",
          [],
        );
        const w = await q(
          tx,
          "select worker_id id, extract(epoch from (now() - last_beat_at))::float8 last_beat_s from worker_heartbeats",
          [],
        );
        const sp = await one(
          tx,
          "select coalesce(sum(cost_usd), 0)::float8 s from llm_calls where purpose = 'user_job' and kst_day(started_at) = kst_day(now())",
          [],
        );
        return {
          db: "ok",
          queueDepth: Number(qd?.n ?? 0),
          oldestQueuedS: qd?.s ?? null,
          workers: w.rows.map((r) => ({ id: r.id, lastBeatS: r.last_beat_s })),
          spendTodayUsd: Number(sp?.s ?? 0),
        };
      });
      return json(c, 200, out);
    },
  ],
];

/** handle()이 /api/admin/*·/api/health/deep에서 부른다: 관리자 확인(아니면 404) 후 라우트 실행, 없는 경로도 404. */
export async function adminDispatch(c: Ctx, d: Deps): Promise<Response | null> {
  const p = c.url.pathname;
  if (!p.startsWith("/api/admin/") && p !== "/api/admin" && p !== "/api/health/deep") return null;
  await requireAdmin(c, d);
  for (const [method, re, fn] of ADMIN_ROUTES) {
    const m = re.exec(p);
    if (m && method === c.req.method) return fn(c, d, m);
  }
  throw new ApiError("NOT_FOUND", "no route");
}
