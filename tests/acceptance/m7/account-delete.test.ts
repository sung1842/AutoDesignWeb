// M7 수용 테스트: 계정 삭제 연쇄(09장 9.4.9 ③, 06장 6.2.5 account-delete ⑤→⑤b→①→②→③b→③→④→⑥→⑥b→⑦·AC-06-44·53,
// 08장 AC-08-34). DELETE /api/me → 202(로그인 차단·공유 비공개 즉시) → 워커 runAccountDelete → 개인 테이블 0·Storage 0.
// 계약: ASSUMPTIONS ASM-169(큐 원천 users.status='deleting', 워커 함수·강제 실패 주입, 해시는 워커 CONSENT_HASH_KEY).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFsStorage, type StoragePort } from "../../../packages/storage/src/index.js";
import { latestMagicLink } from "../../../packages/db/src/testing/fixtures.js";
import { requestMagicLink } from "../../../apps/web/src/server/auth.js";
import { Jar, openPipe, VARIANTS, type Pipe } from "../_support/pipe.js";

interface DeleteDeps {
  db: unknown;
  storage: StoragePort;
  auth: unknown;
  consentHashKey: string;
  /** 테스트 전용: 이 단계를 마친 직후 1회 throw(AC-06-53 재시도 동일성). */
  failAfter?: string;
}
interface DelMod {
  runAccountDelete: (d: DeleteDeps, userId: string) => Promise<{ done: boolean; steps: string[] }>;
  /** users.status='deleting'인 사용자 id(가장 오래된 순). 워커 폴링 원천. */
  pendingAccountDeletes: (db: unknown) => Promise<string[]>;
}

const KEY = randomBytes(32).toString("base64url");
const hmac = (s: string) => createHmac("sha256", KEY).update(s).digest("base64url");
const IMG = Buffer.from("RIFF0000WEBPVP8 del");
let P: Pipe;
let storage: StoragePort;
let W: DelMod;
const dd = (o: Partial<DeleteDeps> = {}): DeleteDeps => ({
  db: P.db,
  storage,
  auth: P.deps.auth,
  consentHashKey: KEY,
  ...o,
});
const n = async (sql: string, p: unknown[] = []) => Number((await P.rows(sql, p))[0]?.n ?? 0);

/** 06장 AC-06-44 목록 + 귀속 행(identity_links·invite_redemptions). */
const PERSONAL: [string, string][] = [
  ["users", "id"],
  ["projects", "owner_id"],
  ["generation_jobs", "owner_id"],
  ["candidates", "owner_id"],
  ["mockups", "owner_id"],
  ["mockup_versions", "owner_id"],
  ["exports", "owner_id"],
  ["share_links", "owner_user_id"],
  ["consents", "user_id"],
  ["quota_ledger", "user_id"],
  ["brief_drafts", "user_id"],
  ["diagnosis_sessions", "user_id"],
  ["identity_links", "user_id"],
  ["invite_redemptions", "user_id"],
];

let uid = "";
let email = "";
let jar: Jar;
let shareId = "";
let reportId = "";
let evidencePath = "";
let evidenceSha = "";
let payloadPath = "";
let nConsents = 0;
let auditBefore = 0;

beforeAll(async () => {
  P = await openPipe("tastefit_m7del", { CONSENT_HASH_KEY: KEY });
  P.deps.consentHashKey = KEY;
  storage = createFsStorage({
    root: mkdtempSync(join(tmpdir(), "tf-m7del-")),
    webOrigin: "http://localhost:3000",
    secret: "m7-del-test-secret-000000000000000",
  });
  P.deps.storage = storage;
  W = (await import("../../../apps/worker/src/jobs/account-delete.js")) as unknown as DelMod;

  const j = await P.job("ok");
  jar = j.jar;
  uid = String(j.row.owner_id);
  email = String((await P.rows("select email from auth.users where id = $1", [uid]))[0]?.email);
  let ms = await P.rows("select id from mockups where job_id = $1", [j.jobId]);
  if (ms.length === 0) {
    for (const [i, v] of VARIANTS.entries()) {
      const c = await P.rows(
        "select id from candidates where job_id = $1 and slot = $2 and origin = 'llm' and schema_valid order by created_at limit 1",
        [j.jobId, i * 2],
      );
      await P.rows(
        `insert into mockups (job_id, project_id, owner_id, candidate_id, variant, is_fallback)
         values ($1, $2, $3, $4, $5, false)`,
        [j.jobId, j.projectId, uid, c[0]?.id, v],
      );
    }
    ms = await P.rows("select id from mockups where job_id = $1", [j.jobId]);
  }
  const sel = await P.call(jar, "POST", `/api/mockups/${String(ms[0]?.id)}/select`);
  expect([200, 201], JSON.stringify(sel.body)).toContain(sel.status);

  // 렌더·내보내기·LLM 원문 객체
  const hashes = await P.rows(
    "select distinct render_hash from candidates where owner_id = $1 and render_hash is not null",
    [uid],
  );
  for (const h of hashes)
    await storage.put("renders", `${uid}/${String(h.render_hash)}/desktop.webp`, IMG);
  await storage.put("renders", `${uid}/thumb_${randomUUID()}/desktop.webp`, IMG);
  await storage.put("exports", `${uid}/${randomUUID()}.zip`, Buffer.from("PK"));
  const c0 = await P.rows("select id from llm_calls where owner_id = $1 limit 1", [uid]);
  payloadPath = `${new Date().toISOString().slice(0, 10)}/${String(c0[0]?.id)}.json.gz`;
  await storage.put("llm-payloads", payloadPath, Buffer.from("x"));
  await P.rows("update llm_calls set payload_path = $2 where id = $1", [c0[0]?.id, payloadPath]);

  // 결과 공유 1개(공개) + 그 공유에 대한 미처리 피싱 신고(증거 = 렌더 객체 1개)
  const rid = String(
    (
      await P.rows(
        "select id from diagnosis_sessions where user_id = $1 and completed_at is not null limit 1",
        [uid],
      )
    )[0]?.id,
  );
  const res = (await P.rows("select id from diagnosis_results where session_id = $1", [rid]))[0];
  const sh = await P.call(jar, "POST", "/api/share", {
    targetType: "result",
    targetId: String(res?.id),
  });
  expect([200, 201], JSON.stringify(sh.body)).toContain(sh.status);
  shareId = String(sh.body.shareId);
  evidencePath = `${uid}/${String(hashes[0]?.render_hash)}/desktop.webp`;
  evidenceSha = createHash("sha256").update(IMG).digest("hex");
  reportId = String(
    (
      await P.rows(
        `insert into reports (share_id, reason, reporter_anon_id, ip_hmac, status, evidence)
         values ($1, 'phishing', $2, 'h', 'open', $3) returning id`,
        [shareId, randomUUID(), JSON.stringify({ objectPaths: [`renders/${evidencePath}`] })],
      )
    )[0]?.id,
  );
  nConsents = await n("select count(*)::int n from consents where user_id = $1", [uid]);
  expect(nConsents).toBeGreaterThan(0);
  await P.rows(
    "insert into admin_audit_logs (action, target_type, target_id) values ('test_pre', 'test', 'x')",
    [],
  );
  auditBefore = await n(
    "select count(*)::int n from admin_audit_logs where action <> 'account_deleted'",
    [],
  );
}, 600_000);
afterAll(async () => {
  await P?.close();
});

describe("DELETE /api/me(6.4.3)", () => {
  it("확인 문구가 없거나 다르면 400, 행 변화 없음", async () => {
    expect((await P.call(jar, "DELETE", "/api/me", {})).status).toBe(400);
    expect((await P.call(jar, "DELETE", "/api/me", { confirm: "삭제" })).status).toBe(400);
    expect(
      await n("select count(*)::int n from users where id = $1 and status = 'active'", [uid]),
    ).toBe(1);
  });
  it("{confirm:'탈퇴'} → 202, 즉시 로그인 차단(/api/me 401)·공유 404·status=deleting·대기 목록에 오름", async () => {
    const r = await P.call(jar, "DELETE", "/api/me", { confirm: "탈퇴" });
    expect(r.status, JSON.stringify(r.body)).toBe(202);
    expect((await P.call(jar, "GET", "/api/me")).status).toBe(401);
    expect((await P.call(new Jar(), "GET", `/api/share/${shareId}`)).status).toBe(404);
    expect(
      await n("select count(*)::int n from users where id = $1 and status = 'deleting'", [uid]),
    ).toBe(1);
    expect(await W.pendingAccountDeletes(P.db)).toContain(uid);
  });
});

describe("account-delete 잡(6.2.5 ⑤~⑦)", () => {
  it("AC-06-53 단계 ③ 직후 강제 실패 → 재실행 후 최종 상태가 같다", async () => {
    await expect(W.runAccountDelete(dd({ failAfter: "③" }), uid)).rejects.toThrow();
    const r = await W.runAccountDelete(dd(), uid);
    expect(r.done).toBe(true);
    // 실행 순서(U-03): ⑤ → ⑤b → ① → ② → ③b → ③ → ④ → ⑥ → ⑥b → ⑦ 중 남은 단계
    const order = ["⑤", "⑤b", "①", "②", "③b", "③", "④", "⑥", "⑥b", "⑦"];
    const idx = r.steps.map((s) => order.indexOf(s));
    expect(idx.every((v, i) => v >= 0 && (i === 0 || v > (idx[i - 1] ?? -1)))).toBe(true);
    // 한 번 더 돌려도 성공(멱등)
    expect((await W.runAccountDelete(dd(), uid)).done).toBe(true);
    expect(await W.pendingAccountDeletes(P.db)).not.toContain(uid);
  }, 120_000);

  it("09장 M7 ③ · AC-06-44 · AC-08-34 개인 데이터 테이블 전부 0행, renders/<uid>/·exports/<uid>/ 객체 0", async () => {
    for (const [t, c] of PERSONAL)
      expect(await n(`select count(*)::int n from ${t} where ${c} = $1`, [uid]), t).toBe(0);
    expect(await storage.list("renders", `${uid}/`)).toEqual([]);
    expect(await storage.list("exports", `${uid}/`)).toEqual([]);
    expect(await n("select count(*)::int n from events where user_id = $1", [uid])).toBe(0);
    expect((await P.call(new Jar(), "GET", `/api/share/${shareId}`)).status).toBe(404);
  });

  it("AC-06-53 llm-payloads 0·consents 0·consents_archive 같은 수(user_hash)·auth.users 0·auth 기록 0", async () => {
    expect(await storage.get("llm-payloads", payloadPath)).toBeNull();
    expect(
      await n("select count(*)::int n from consents_archive where user_hash = $1", [hmac(uid)]),
    ).toBe(nConsents);
    expect(await n("select count(*)::int n from auth.users where id = $1", [uid])).toBe(0);
    expect(await n("select count(*)::int n from auth.sessions where user_id = $1", [uid])).toBe(0);
    expect(
      await n(
        "select count(*)::int n from auth.audit_log_entries where payload->>'actor_id' = $1",
        [uid],
      ),
    ).toBe(0);
    expect(await n("select count(*)::int n from llm_calls where owner_id = $1", [uid])).toBe(0);
  });

  it("⑤b·③b 미처리 피싱 신고 → abuse_holds(email_hash) + 증거가 abuse-evidence/<report_id>/로 옮겨지고 sha256 일치", async () => {
    const holds = await P.rows("select report_ids from abuse_holds where email_hash = $1", [
      hmac(email.trim().toLowerCase()),
    ]);
    expect(holds.length).toBe(1);
    expect((holds[0]?.report_ids as string[]).map(String)).toContain(reportId);
    const rep = (await P.rows("select evidence from reports where id = $1", [reportId]))[0];
    const paths = (rep?.evidence as { objectPaths: string[] }).objectPaths;
    expect(paths.length).toBe(1);
    expect(paths[0]).toMatch(new RegExp(`^abuse-evidence/${reportId}/`));
    const obj = await storage.get(
      "abuse-evidence",
      String(paths[0]).replace(/^abuse-evidence\//, ""),
    );
    expect(obj).not.toBeNull();
    expect(
      createHash("sha256")
        .update(obj ?? Buffer.alloc(0))
        .digest("hex"),
    ).toBe(evidenceSha);
  });

  it("⑦ 감사 행 account_deleted 1개(target_id=user_hash, uid 원문 없음), 다른 감사 행 수 불변", async () => {
    const rows = await P.rows(
      "select target_type, target_id from admin_audit_logs where action = 'account_deleted'",
      [],
    );
    expect(rows.length).toBe(1);
    expect(rows[0]?.target_type).toBe("user");
    expect(rows[0]?.target_id).toBe(hmac(uid));
    expect(
      await n(
        "select count(*)::int n from admin_audit_logs where action <> 'account_deleted' and action <> 'retention_sweep'",
        [],
      ),
    ).toBe(auditBefore);
    expect(
      await n(
        "select count(*)::int n from admin_audit_logs where target_id = $1 or before::text like $2 or after::text like $2",
        [uid, `%${uid}%`],
      ),
    ).toBe(0);
  });
});

describe("정지 계정 탈퇴·재가입(⑤, AC-06-53)", () => {
  it("suspended 계정 삭제 → sanctions(email_hash, level) → 같은 이메일 재로그인 시 users.status = suspended", async () => {
    const u = await P.user();
    const me = await P.call(u.jar, "GET", "/api/me");
    const id = String(me.body.id);
    const mail = String(
      (await P.rows("select email from auth.users where id = $1", [id]))[0]?.email,
    );
    await P.rows("update users set status = 'suspended', suspend_source = 'admin' where id = $1", [
      id,
    ]);
    expect((await P.call(u.jar, "DELETE", "/api/me", { confirm: "탈퇴" })).status).toBe(202);
    expect((await W.runAccountDelete(dd(), id)).done).toBe(true);
    const s = await P.rows("select level, until from sanctions where email_hash = $1", [
      hmac(mail.trim().toLowerCase()),
    ]);
    expect(s[0]?.level).toBe("suspended");
    const j2 = new Jar();
    await requestMagicLink(P.deps, { email: mail, next: "/me", turnstileToken: "local-ok" });
    const link = new URL(await latestMagicLink(P.db, mail));
    await P.call(j2, "GET", `${link.pathname}${link.search}`);
    const id2 = String((await P.call(j2, "GET", "/api/me")).body.id);
    expect(id2).not.toBe(id);
    expect(
      await n("select count(*)::int n from users where id = $1 and status = 'suspended'", [id2]),
    ).toBe(1);
  }, 120_000);
});
