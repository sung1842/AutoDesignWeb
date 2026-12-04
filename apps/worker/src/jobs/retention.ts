// 06장 6.6 retention 잡(일 1회, 6.2.5 크론 03:00 KST). 규칙 레코드(retention/rules.ts)를 순서대로 1,000행씩 별도 트랜잭션으로 실행.
// 한 규칙이 실패해도 다음 규칙은 계속하고, 규칙마다 admin_audit_logs(action='retention_sweep', after={rule, deleted, error?}) 1행(ASM-168).
// 시계는 RETENTION_NOW 주입(테스트 전용, prod 기동 거부)으로 바꿀 수 있다. DB 함수·트리거는 실시계다(U-05).
import { q, type DbPort, type Tx } from "@tastefit/db";
import type { StoragePort } from "@tastefit/storage";
import { RETENTION_RULES, type RetentionRule } from "../retention/rules.js";

export interface RetentionResult {
  rule: string;
  deleted: number;
  error?: string;
}
export interface RetentionReport {
  results: RetentionResult[];
  failed: string[];
}

/** RETENTION_NOW 해석: `+25h`·`+31d`(상대) 또는 ISO 시각. 없으면 현재. */
export function retentionNow(raw: string | undefined, base: Date = new Date()): Date {
  if (!raw) return base;
  const m = /^\+(\d+)([hd])$/.exec(raw.trim());
  if (m) return new Date(base.getTime() + Number(m[1]) * (m[2] === "h" ? 3_600_000 : 86_400_000));
  const t = Date.parse(raw);
  if (Number.isNaN(t)) throw new Error(`RETENTION_NOW 형식 오류: ${raw}`);
  return new Date(t);
}

/** where의 $now를 $1로 바꾼 SQL 조각. */
const whereOf = (r: RetentionRule): string => r.where.replace(/\$now/g, "$1::timestamptz");

/** table 규칙: 1,000행씩 삭제를 반복(트랜잭션 분리). */
async function deleteBatches(db: DbPort, r: RetentionRule, now: string): Promise<number> {
  const table = r.table ?? "";
  if (!/^[a-z_]+(\.[a-z_]+)?$/.test(table)) throw new Error(`table 이름 형식: ${table}`);
  let total = 0;
  for (;;) {
    const n = await db.withService(
      async (tx) =>
        (
          await q(
            tx,
            `delete from ${table} where ctid in (select ctid from ${table} where ${whereOf(r)} limit ${r.batch})`,
            [now],
          )
        ).rowCount,
    );
    total += n;
    if (n < r.batch) return total;
  }
}

type Handler = (
  db: DbPort,
  r: RetentionRule,
  now: Date,
  storage: StoragePort | null,
) => Promise<number>;
const needStorage = (s: StoragePort | null): StoragePort => {
  if (!s) throw new Error("storage 없음");
  return s;
};

/** 객체 열 규칙: 객체 삭제 후 열을 비우거나(삭제 표시) 행을 남긴다. */
async function objectColumns(
  db: DbPort,
  r: RetentionRule,
  now: string,
  storage: StoragePort,
  after: (tx: Tx, ids: unknown[]) => Promise<void>,
): Promise<number> {
  const cols = r.storageColumns ?? [];
  let total = 0;
  for (;;) {
    const rows = await db.withService((tx) =>
      q(
        tx,
        `select ctid::text as k, id, ${cols.join(", ")} from ${r.table} where ${whereOf(r)} limit ${r.batch}`,
        [now],
      ),
    );
    if (rows.rows.length === 0) return total;
    for (const row of rows.rows)
      for (const c of cols) {
        const p = row[c];
        if (typeof p === "string" && p)
          await storage.remove(r.bucket ?? "", p.replace(new RegExp(`^${r.bucket}/`), ""));
      }
    await db.withService((tx) =>
      after(
        tx,
        rows.rows.map((x) => x.id),
      ),
    );
    total += rows.rows.length;
    if (rows.rows.length < r.batch) return total;
  }
}

const HANDLERS: Record<string, Handler> = {
  admin_audit_1y: async (db, _r, now) =>
    db.withService(async (tx) => {
      // U-05: 주입 시계가 DB 검사를 넘지 않게 least($now, now())
      const r = await q(
        tx,
        "select purge_audit_logs(least($1::timestamptz, now()) - interval '1 year') n",
        [now.toISOString()],
      );
      return Number(r.rows[0]?.n ?? 0);
    }),
  auth_audit_90d: async (db, r, now) => {
    const a = await deleteBatches(db, r, now.toISOString());
    const s = await db.withService(
      async (tx) =>
        (
          await q(
            tx,
            "delete from auth.sessions where coalesce(updated_at, created_at) < $1::timestamptz - interval '90 days'",
            [now.toISOString()],
          )
        ).rowCount,
    );
    return a + s;
  },
  abuse_holds_expired: async (db, r, now) => {
    // U-06: 미처리 신고가 남은 hold는 until을 90일 연장
    await db.withService((tx) =>
      q(
        tx,
        `update abuse_holds set until = $1::timestamptz + interval '90 days'
          where until < $1::timestamptz and exists (select 1 from reports p where p.id = any(abuse_holds.report_ids) and p.status in ('open','hidden'))`,
        [now.toISOString()],
      ),
    );
    return deleteBatches(db, r, now.toISOString());
  },
  renders_orphan: async (db, _r, _now, s) => {
    const storage = needStorage(s);
    let n = 0;
    for (const path of await storage.list("renders", "")) {
      const [owner, hash] = path.split("/");
      if (!owner || !hash) continue;
      const used = await db.withService(
        async (tx) =>
          (
            await q(
              tx,
              `select (exists (select 1 from candidates c where c.render_hash = $1)
                 or exists (select 1 from mockup_versions v where v.render_hash = $1)
                 or exists (select 1 from reports r where r.evidence->'objectPaths' ? $2)) as used`,
              [hash, `renders/${path}`],
            )
          ).rows[0]?.used === true,
      );
      if (used) continue;
      await storage.remove("renders", path);
      n++;
    }
    return n;
  },
  exports_7d: async (db, r, now, s) =>
    objectColumns(db, r, now.toISOString(), needStorage(s), (tx, ids) =>
      q(tx, "update exports set object_path = null where id = any($1::uuid[])", [ids]).then(
        () => undefined,
      ),
    ),
  llm_payloads_30d: async (db, r, now, s) =>
    objectColumns(db, r, now.toISOString(), needStorage(s), (tx, ids) =>
      q(tx, "update llm_calls set payload_path = null where id = any($1::uuid[])", [ids]).then(
        () => undefined,
      ),
    ),
  ref_shot_90d: async (db, r, now, s) =>
    objectColumns(db, r, now.toISOString(), needStorage(s), (tx, ids) =>
      q(tx, "update reference_captures set screenshot_deleted_at = $2 where id = any($1::uuid[])", [
        ids,
        now.toISOString(),
      ]).then(() => undefined),
    ),
  abuse_evidence_90d: async (db, _r, now, s) => {
    const storage = needStorage(s);
    const done = await db.withService((tx) =>
      q(
        tx,
        "select id from reports where status in ('dismissed','actioned') and handled_at < $1::timestamptz - interval '90 days'",
        [now.toISOString()],
      ),
    );
    let n = 0;
    for (const r of done.rows)
      for (const p of await storage.list("abuse-evidence", `${String(r.id)}/`)) {
        await storage.remove(
          "abuse-evidence",
          p.startsWith(`${String(r.id)}/`) ? p : `${String(r.id)}/${p}`,
        );
        n++;
      }
    return n;
  },
};

async function auditRule(db: DbPort, res: RetentionResult): Promise<void> {
  await db.withService((tx) =>
    q(
      tx,
      "insert into admin_audit_logs (admin_hash, action, target_type, target_id, after) values (null, 'retention_sweep', 'retention', $1, $2)",
      [res.rule, JSON.stringify(res)],
    ),
  );
}

export async function runRetention(
  db: DbPort,
  o: { now?: Date; storage?: StoragePort | null; rules?: RetentionRule[] } = {},
): Promise<RetentionReport> {
  const now = o.now ?? retentionNow(process.env.RETENTION_NOW);
  const storage = o.storage ?? null;
  const results: RetentionResult[] = [];
  for (const r of o.rules ?? RETENTION_RULES) {
    let res: RetentionResult;
    try {
      const h = HANDLERS[r.id];
      const deleted = h
        ? await h(db, r, now, storage)
        : await deleteBatches(db, r, now.toISOString());
      res = { rule: r.id, deleted };
    } catch (e) {
      res = { rule: r.id, deleted: 0, error: String((e as Error).message ?? e).slice(0, 300) };
    }
    results.push(res);
    await auditRule(db, res).catch(() => undefined);
  }
  return { results, failed: results.filter((x) => x.error).map((x) => x.rule) };
}
