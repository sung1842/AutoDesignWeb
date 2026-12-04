// M7 수용 테스트: 보관 기간 잡(09장 9.4.9 ④ 89일 유지·91일 삭제, 06장 6.6 RetentionRule·AC-06-43·54, 08장 8.7.7·AC-08-09·33).
// 시계는 실시계 + 오프셋을 runRetention({now})로 주입하고 오름차순(+8d → +31d → +89d → +91d → +366d)으로 돌린다.
// 계약: ASSUMPTIONS ASM-168(runRetention 반환 {results, failed}, RETENTION_RULES, retention:sweep 종료 코드).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { createFsStorage, type StoragePort } from "../../../packages/storage/src/index.js";
import { Jar, openPipe, VARIANTS, type Pipe } from "../_support/pipe.js";
import { ROOT, run } from "../_support/sh.js";

interface RuleRec {
  id: string;
  table?: string;
  bucket?: string;
  where: string;
  storageColumns?: string[];
  batch: number;
}
interface Report {
  results: { rule: string; deleted: number; error?: string }[];
  failed: string[];
}
interface RetentionMod {
  runRetention: (
    db: unknown,
    o: { now: Date; storage?: StoragePort; rules?: RuleRec[] },
  ) => Promise<Report>;
}
interface RulesMod {
  RETENTION_RULES: RuleRec[];
}

const DAY = 86_400_000;
const BASE = Date.now();
const at = (d: number) => new Date(BASE + d * DAY);
let P: Pipe;
let storage: StoragePort;
let R: RetentionMod;
let RULES: RuleRec[];
const sweep = (d: number, rules?: RuleRec[]) =>
  R.runRetention(P.db, { now: at(d), storage, ...(rules ? { rules } : {}) });
const n = async (sql: string, p: unknown[] = []) => Number((await P.rows(sql, p))[0]?.n ?? 0);
const has = async (bucket: string, path: string) => (await storage.get(bucket, path)) !== null;
const IMG = Buffer.from("RIFF0000WEBPVP8 test");

// 픽스처 식별자
let jobId = "";
let ownerId = "";
let anonSession = "";
let userSession = "";
const exposed: string[] = []; // 노출 시안의 후보 render_hash
const unexposed: string[] = []; // 노출되지 않은 후보 render_hash(노출과 공유하지 않는 것)
let refCapture = "";
const refPaths: string[] = [];
let evDone = "";
let evOpen = "";
let payloadPath = "";
let auditOld = "";
let auditRecent = "";
let ridUnverified = "";
let ridVerified = "";

beforeAll(async () => {
  P = await openPipe("tastefit_m7ret");
  storage = createFsStorage({
    root: mkdtempSync(join(tmpdir(), "tf-m7ret-")),
    webOrigin: "http://localhost:3000",
    secret: "m7-ret-test-secret-000000000000000",
  });
  P.deps.storage = storage;
  R = (await import("../../../apps/worker/src/jobs/retention.js")) as unknown as RetentionMod;
  RULES = ((await import("../../../apps/worker/src/retention/rules.js")) as unknown as RulesMod)
    .RETENTION_RULES;

  // ① 생성 잡 1건: 노출 시안 3개(없으면 후보에서 만든다, ASM-143 방식) + 나머지 후보는 미노출
  const j = await P.job("ok");
  jobId = j.jobId;
  ownerId = String(j.row.owner_id);
  let ms = await P.rows("select candidate_id from mockups where job_id = $1", [jobId]);
  if (ms.length === 0) {
    for (const [i, v] of VARIANTS.entries()) {
      const c = await P.rows(
        "select id from candidates where job_id = $1 and slot = $2 and origin = 'llm' and schema_valid order by created_at limit 1",
        [jobId, i * 2],
      );
      await P.rows(
        `insert into mockups (job_id, project_id, owner_id, candidate_id, variant, is_fallback)
         values ($1, $2, $3, $4, $5, false)`,
        [jobId, j.projectId, ownerId, c[0]?.id, v],
      );
    }
    ms = await P.rows("select candidate_id from mockups where job_id = $1", [jobId]);
  }
  const used = new Set(ms.map((m) => String(m.candidate_id)));
  const cands = await P.rows("select id, render_hash from candidates where job_id = $1", [jobId]);
  for (const c of cands) {
    let h = c.render_hash ? String(c.render_hash) : "";
    if (!h) {
      h = randomBytes(16).toString("hex");
      await P.rows("update candidates set render_hash = $2 where id = $1", [c.id, h]);
    }
    (used.has(String(c.id)) ? exposed : unexposed).push(h);
  }
  const ex = new Set(exposed);
  unexposed.splice(0, unexposed.length, ...unexposed.filter((h) => !ex.has(h)));
  expect(unexposed.length).toBeGreaterThan(0);
  for (const h of [...exposed, ...unexposed])
    await storage.put("renders", `${ownerId}/${h}/desktop.webp`, IMG);

  // ② 진단 세션: 미귀속 익명 1개 + 귀속(잡 사용자) 1개
  const anon = new Jar();
  const s = await P.call(anon, "POST", "/api/surveys", { entry: "landing" });
  anonSession = String(s.body.id);
  userSession = String(
    (await P.rows("select id from diagnosis_sessions where user_id = $1 limit 1", [ownerId]))[0]
      ?.id,
  );

  // ③ 레퍼런스 캡처(지금 수집) + 객체
  const ref = await P.rows("select id from reference_sites limit 1", []);
  refCapture = randomUUID();
  refPaths.push(
    `${String(ref[0]?.id)}/${refCapture}/first.webp`,
    `${String(ref[0]?.id)}/${refCapture}/full.webp`,
  );
  await P.rows(
    `insert into reference_captures (id, reference_id, captured_at, extractor_version, status, screenshot_first_path, screenshot_full_path)
     values ($1, $2, $3, 'x@1', 'ok', $4, $5)`,
    [refCapture, ref[0]?.id, new Date(BASE).toISOString(), refPaths[0], refPaths[1]],
  );
  for (const p of refPaths) await storage.put("ref-screenshots", p, IMG);

  // ④ 신고 증거: 검토 종료(dismissed, handled_at 지금) 1건 + 미처리(open) 1건
  const shareId = randomBytes(16).toString("base64url").slice(0, 22);
  const mk = async (status: string, handled: boolean) => {
    const id = randomUUID();
    await P.rows(
      `insert into reports (id, share_id, reason, reporter_anon_id, ip_hmac, status, handled_at, evidence)
       values ($1, $2, 'phishing', $3, 'h', $4, $5, $6)`,
      [
        id,
        shareId,
        randomUUID(),
        status,
        handled ? new Date(BASE).toISOString() : null,
        JSON.stringify({ objectPaths: [`abuse-evidence/${id}/desktop.webp`] }),
      ],
    );
    await storage.put("abuse-evidence", `${id}/desktop.webp`, IMG);
    return id;
  };
  evDone = await mk("dismissed", true);
  evOpen = await mk("open", false);

  // ⑤ LLM 원문 객체(P6 30일)
  const call0 = await P.rows("select id from llm_calls where job_id = $1 limit 1", [jobId]);
  payloadPath = `${new Date(BASE).toISOString().slice(0, 10)}/${String(call0[0]?.id)}.json.gz`;
  await storage.put("llm-payloads", payloadPath, Buffer.from("x"));
  await P.rows("update llm_calls set payload_path = $2 where id = $1", [call0[0]?.id, payloadPath]);

  // ⑥ 감사 로그: 400일 전·300일 전(AC-06-54, U-05)
  auditOld = randomUUID();
  auditRecent = randomUUID();
  await P.rows(
    `insert into admin_audit_logs (action, target_type, target_id, created_at) values
     ('test_old', 'test', $1, now() - interval '400 days'), ('test_recent', 'test', $2, now() - interval '300 days')`,
    [auditOld, auditRecent],
  );

  // ⑦ 기타 규칙 대상
  await P.rows(
    `insert into consents_archive (user_hash, doc_type, doc_version, agreed, archived_at) values ('uh_ret', 'terms', '2026-11-16', true, now())`,
    [],
  );
  await P.rows(
    `insert into sanctions (email_hash, level, until, reason_code) values ('eh_ret', 'suspended', now() + interval '10 days', 'test')`,
    [],
  );
  const rr = async (status: string) =>
    String(
      (
        await P.rows(
          `insert into rights_requests (type, requester_email, requester_role, details, status, due_at)
           values ('privacy_request', 'r@example.com', 'owner', '확인', $1, now() + interval '10 days') returning id`,
          [status],
        )
      )[0]?.id,
    );
  ridUnverified = await rr("awaiting_verification");
  ridVerified = await rr("received");
  await P.rows(
    "insert into rate_limits (key, window_start, count) values ('test:ret', now(), 1)",
    [],
  );
  await P.rows(
    'insert into auth.audit_log_entries (id, payload, created_at) values (gen_random_uuid(), \'{"action":"test"}\', now())',
    [],
  );
}, 600_000);
afterAll(async () => {
  await P?.close();
});

describe("RetentionRule 원천(06장 6.6)", () => {
  it("규칙 레코드에 06장 예시·08장 8.7.7 행 ID가 모두 있다", () => {
    const ids = RULES.map((r) => r.id);
    for (const id of [
      "anon_survey_30d",
      "brief_drafts_24h",
      "candidates_unexposed_30d",
      "renders_orphan",
      "consents_archive_1y",
      "sanctions_expired",
      "abuse_holds_expired",
      "rights_unverified_7d",
      "abuse_evidence_90d",
      "admin_audit_1y",
      "auth_audit_90d",
      "ref_shot_90d",
      "idempotency_24h",
      "rate_limits_48h",
    ])
      expect(ids, id).toContain(id);
    for (const r of RULES) {
      expect(r.batch, r.id).toBe(1000);
      expect(r.table ?? r.bucket, r.id).toBeTruthy();
    }
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("시계 오름차순 실행", () => {
  it("AC-06-54 +8d: 미확인 privacy_request 0행·확인된 행 유지, 멱등 키·레이트 카운터 0행", async () => {
    const r = await sweep(8);
    expect(r.failed).toEqual([]);
    expect(
      await n("select count(*)::int n from rights_requests where id = $1", [ridUnverified]),
    ).toBe(0);
    expect(
      await n("select count(*)::int n from rights_requests where id = $1", [ridVerified]),
    ).toBe(1);
    expect(await n("select count(*)::int n from idempotency_keys", [])).toBe(0);
    expect(await n("select count(*)::int n from rate_limits", [])).toBe(0);
  });

  it("AC-06-43 · AC-06-54 +31d: 미귀속 익명 세션·미노출 후보·전용 렌더 삭제, 귀속 세션·노출 후보·렌더 유지", async () => {
    const r = await sweep(31);
    expect(r.failed).toEqual([]);
    expect(
      await n("select count(*)::int n from diagnosis_sessions where id = $1", [anonSession]),
    ).toBe(0);
    expect(
      await n("select count(*)::int n from diagnosis_sessions where id = $1", [userSession]),
    ).toBe(1);
    expect(
      await n(
        "select count(*)::int n from candidates c where c.job_id = $1 and not exists (select 1 from mockups m where m.candidate_id = c.id)",
        [jobId],
      ),
    ).toBe(0);
    expect(await n("select count(*)::int n from mockups where job_id = $1", [jobId])).toBe(3);
    for (const h of exposed)
      expect(await has("renders", `${ownerId}/${h}/desktop.webp`), h).toBe(true);
    for (const h of unexposed)
      expect(await has("renders", `${ownerId}/${h}/desktop.webp`), h).toBe(false);
    expect(await has("llm-payloads", payloadPath)).toBe(false);
    expect(await n("select count(*)::int n from sanctions where email_hash = 'eh_ret'", [])).toBe(
      0,
    );
  });

  it("AC-06-54 실패 규칙 1개를 주입해도 다른 규칙은 돌고, 규칙별 삭제 건수·실패 ID가 감사 로그에 남는다", async () => {
    const before = await n(
      "select count(*)::int n from admin_audit_logs where action = 'retention_sweep'",
      [],
    );
    const boom: RuleRec = { id: "boom_test", table: "no_such_table", where: "true", batch: 1000 };
    const r = await sweep(31, [...RULES, boom]);
    expect(r.failed).toEqual(["boom_test"]);
    expect(r.results.filter((x) => !x.error).length).toBe(RULES.length);
    const logs = await P.rows(
      "select after from admin_audit_logs where action = 'retention_sweep' order by created_at desc limit $1",
      [RULES.length + 1],
    );
    expect(logs.length).toBe(RULES.length + 1);
    expect(
      await n("select count(*)::int n from admin_audit_logs where action = 'retention_sweep'", []),
    ).toBe(before + RULES.length + 1);
    const after = logs.map((l) => l.after as { rule: string; deleted?: number; error?: string });
    expect(after.find((a) => a.rule === "boom_test")?.error).toBeTruthy();
    for (const a of after.filter((x) => x.rule !== "boom_test"))
      expect(typeof a.deleted, a.rule).toBe("number");
  });

  it("09장 M7 ④ · AC-08-09 +89d: 레퍼런스 스크린샷·검토 종료 증거 유지", async () => {
    const r = await sweep(89);
    expect(r.failed).toEqual([]);
    for (const p of refPaths) expect(await has("ref-screenshots", p), p).toBe(true);
    expect(await has("abuse-evidence", `${evDone}/desktop.webp`)).toBe(true);
    expect(
      await n(
        "select count(*)::int n from reference_captures where id = $1 and screenshot_deleted_at is null",
        [refCapture],
      ),
    ).toBe(1);
  });

  it("09장 M7 ④ · AC-08-09 · AC-06-54 +91d: 스크린샷 객체 0·screenshot_deleted_at 기록, 종료 증거 0·미처리 증거 유지, auth 기록 0", async () => {
    const r = await sweep(91);
    expect(r.failed).toEqual([]);
    for (const p of refPaths) expect(await has("ref-screenshots", p), p).toBe(false);
    expect(
      await n(
        "select count(*)::int n from reference_captures where id = $1 and screenshot_deleted_at is not null",
        [refCapture],
      ),
    ).toBe(1);
    expect(await has("abuse-evidence", `${evDone}/desktop.webp`)).toBe(false);
    expect(await has("abuse-evidence", `${evOpen}/desktop.webp`)).toBe(true);
    expect(
      await n(
        "select count(*)::int n from auth.audit_log_entries where created_at < $1::timestamptz - interval '90 days'",
        [at(91).toISOString()],
      ),
    ).toBe(0);
    expect(
      await n(
        "select count(*)::int n from auth.sessions where coalesce(updated_at, created_at) < $1::timestamptz - interval '90 days'",
        [at(91).toISOString()],
      ),
    ).toBe(0);
  });

  it("AC-06-54 · AC-08-33 +366d: consents_archive 만료 0, 감사 로그 400일 행 0·300일 행 유지(실시계 상한), 1년 지난 이벤트에 식별자 0", async () => {
    const r = await sweep(366);
    expect(r.failed).toEqual([]);
    expect(
      await n("select count(*)::int n from consents_archive where user_hash = 'uh_ret'", []),
    ).toBe(0);
    expect(
      await n("select count(*)::int n from admin_audit_logs where target_id = $1", [auditOld]),
    ).toBe(0);
    expect(
      await n("select count(*)::int n from admin_audit_logs where target_id = $1", [auditRecent]),
    ).toBe(1);
    expect(
      await n(
        "select count(*)::int n from events where ts < $1::timestamptz - interval '1 year' and (user_id is not null or anon_id is not null)",
        [at(366).toISOString()],
      ),
    ).toBe(0);
  });
});

describe("retention:sweep 명령(08장 8.7.7 일일 배치)", () => {
  it("AC-06-54 RETENTION_NOW=+31d·+366d 실행 종료 코드 0, admin_audit_1y 오류 0", async () => {
    const url = "postgres://tastefit_app:tastefit_app@127.0.0.1:54322/tastefit_m7ret";
    const env = {
      DATABASE_URL_DIRECT: url,
      DATABASE_URL_POOLED: url,
      STACK_PROFILE: "native",
      APP_ENV: "local",
    };
    for (const rn of ["+31d", "+366d"]) {
      const before = await n(
        "select count(*)::int n from admin_audit_logs where action = 'retention_sweep'",
        [],
      );
      const r = await run("pnpm", ["-s", "retention:sweep"], ROOT, { ...env, RETENTION_NOW: rn });
      expect(r.code, `${rn} ${r.out}`).toBe(0);
      const errs = await P.rows(
        "select after from admin_audit_logs where action = 'retention_sweep' order by created_at desc limit $1",
        [
          Math.max(
            0,
            (await n(
              "select count(*)::int n from admin_audit_logs where action = 'retention_sweep'",
              [],
            )) - before,
          ),
        ],
      );
      expect(errs.length, rn).toBe(RULES.length);
      expect(
        errs.filter((e) => (e.after as { error?: string }).error),
        rn,
      ).toEqual([]);
    }
    expect(
      await n("select count(*)::int n from admin_audit_logs where target_id = $1", [auditRecent]),
    ).toBe(1);
  }, 120_000);
});
