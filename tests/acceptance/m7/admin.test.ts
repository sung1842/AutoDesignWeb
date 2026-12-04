// M7 수용 테스트: 관리자 접근 통제(09장 9.4.9 통과 조건 ②, 00장 AC-00-19, 06장 6.11.2 AC-06-57, 6.5.4 AC-06-60 ③).
// 관리자 = users.role='admin' ∧ 요청 시점 ADMIN_EMAILS ∧ 세션 aal2. 하나라도 거짓이면 /api/admin/*·/api/health/deep 전부 404.
// aal2는 local AuthPort TOTP(RFC 6238, SHA-1·30초·6자리)로 올린다. 계약: ASSUMPTIONS ASM-166.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { createDbPort, q, type DbPort } from "../../../packages/db/src/index.js";
import { latestMagicLink, seedSurveyFixture } from "../../../packages/db/src/testing/fixtures.js";
import { createLocalAuth } from "../../../packages/auth/src/index.js";
import { handle, type Deps } from "../../../apps/web/src/server/api.js";
import { requestMagicLink } from "../../../apps/web/src/server/auth.js";
import { ROOT, run } from "../_support/sh.js";

const DB_URL = "postgres://tastefit_app:tastefit_app@127.0.0.1:54322/tastefit_m7admin";
const ENV = { DATABASE_URL_DIRECT: DB_URL, DATABASE_URL_POOLED: DB_URL, STACK_PROFILE: "native" };
const ORIGIN = "http://localhost:3000";
const ADMIN = "ops@example.com";
const USER = "plain@example.com";
let clock = Date.parse("2027-01-05T03:00:05Z");
let db: DbPort;
let deps: Deps;

class Jar {
  m = new Map<string, string>();
  header(): string {
    return [...this.m].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  take(h: Headers): void {
    for (const sc of h.getSetCookie()) {
      const [kv = ""] = sc.split(";");
      const [k = "", v = ""] = kv.split("=");
      this.m.set(k.trim(), v.trim());
    }
  }
}
type Res = { status: number; headers: Headers; body: Record<string, unknown> };
async function call(jar: Jar, method: string, path: string, body?: unknown): Promise<Res> {
  const h = new Headers({ origin: ORIGIN, "x-forwarded-for": "198.51.100.7" });
  if (method !== "GET") h.set("content-type", "application/json");
  if (jar.m.size) h.set("cookie", jar.header());
  const res = await handle(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: h,
      redirect: "manual",
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
    deps,
  );
  jar.take(res.headers);
  const t = await res.text();
  return {
    status: res.status,
    headers: res.headers,
    body: t.startsWith("{") ? (JSON.parse(t) as Record<string, unknown>) : {},
  };
}
const rows = async (sql: string, p: unknown[] = []) =>
  (await db.withService((tx) => q(tx, sql, p))).rows;

// ---- RFC 6238 TOTP(테스트 쪽 독립 구현) ----
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32(s: string): Buffer {
  let bits = "";
  for (const ch of s.replace(/=+$/, "").toUpperCase()) {
    const v = B32.indexOf(ch);
    if (v < 0) throw new Error(`base32 ${ch}`);
    bits += v.toString(2).padStart(5, "0");
  }
  const out: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}
function totp(secret: string, at: number): string {
  const ctr = Buffer.alloc(8);
  ctr.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const h = createHmac("sha1", base32(secret)).update(ctr).digest();
  const o = (h[h.length - 1] ?? 0) & 0x0f;
  const n = (h.readUInt32BE(o) & 0x7fffffff) % 1_000_000;
  return String(n).padStart(6, "0");
}

async function login(email: string): Promise<Jar> {
  const jar = new Jar();
  await requestMagicLink(
    deps,
    { email, next: "/me", turnstileToken: "local-ok" },
    { ip: `192.0.2.${Math.floor(Math.random() * 200) + 1}` },
  );
  const link = new URL(await latestMagicLink(db, email));
  await call(jar, "GET", `${link.pathname}${link.search}`);
  return jar;
}
/** ADMIN의 TOTP 비밀(첫 등록에서 받는다). 검증된 요소가 생기면 재등록은 404(ASM-166 ③). */
let secret = "";
async function enroll(jar: Jar): Promise<void> {
  const e = await call(jar, "POST", "/api/auth/mfa/enroll", {});
  expect(e.status, JSON.stringify(e.body)).toBe(200);
  secret = String(e.body.secret);
  expect(secret).toMatch(/^[A-Z2-7]{16,}$/);
  expect(String(e.body.otpauthUri)).toMatch(/^otpauth:\/\/totp\//);
}
/** 관리자 후보(aal1) → TOTP 검증 → aal2 세션. 같은 30초 스텝의 코드 재사용을 피하려고 시계를 한 스텝 민다. */
async function elevate(jar: Jar): Promise<void> {
  if (!secret) await enroll(jar);
  clock += 30_000;
  const v = await call(jar, "POST", "/api/auth/mfa/verify", { code: totp(secret, clock) });
  expect(v.status, JSON.stringify(v.body)).toBe(204);
}

const ID = randomUUID();
/** 06장 6.4.3 관리자 API 전부(+ /api/health/deep). 하나라도 빠지면 AC-00-19 "모든 라우트 열거" 위반. */
const ADMIN_ROUTES: [string, string, unknown?][] = [
  ["GET", "/api/admin/metrics?from=2027-01-01&to=2027-01-05"],
  ["GET", "/api/admin/flags"],
  ["PATCH", "/api/admin/flags", { key: "GEN_ENABLED", value: false }],
  ["GET", "/api/admin/jobs"],
  ["GET", `/api/admin/jobs/${ID}`],
  ["GET", "/api/admin/reports"],
  ["PATCH", `/api/admin/reports/${ID}`, { status: "dismissed" }],
  ["GET", "/api/admin/support"],
  ["PATCH", `/api/admin/support/${ID}`, { status: "closed" }],
  ["GET", "/api/admin/users?q=a"],
  ["PATCH", `/api/admin/users/${ID}`, { quotaDayOverride: 5, reason: "x" }],
  ["GET", "/api/admin/references"],
  ["PATCH", `/api/admin/references/${ID}`, { status: "approved" }],
  ["POST", `/api/admin/references/${ID}/labels`, { labels: {} }],
  ["GET", "/api/admin/survey-items"],
  ["PATCH", `/api/admin/survey-items/${ID}`, { active: false }],
  ["POST", "/api/admin/eval-sets", { name: "x" }],
  ["GET", `/api/admin/eval-sets/${ID}`],
  ["GET", "/api/admin/blocked-brands"],
  ["POST", "/api/admin/blocked-brands", { name: "x" }],
  ["DELETE", `/api/admin/blocked-brands/${ID}`],
  ["GET", "/api/admin/rights-requests"],
  ["PATCH", `/api/admin/rights-requests/${ID}`, { status: "rejected" }],
  ["GET", "/api/admin/invites"],
  ["POST", "/api/admin/invites", { maxUses: 1 }],
  ["GET", "/api/admin/audit-logs"],
  ["GET", "/api/health/deep"],
];
/** aal2 관리자에게 200이어야 하는 조회(본문·대상 없이 부를 수 있는 것). */
const ADMIN_LISTS = ADMIN_ROUTES.filter(([m, p]) => m === "GET" && !p.includes(ID));

async function allHidden(jar: Jar, tag: string): Promise<void> {
  for (const [m, p, b] of ADMIN_ROUTES) {
    const r = await call(jar, m, p, b);
    expect(r.status, `${tag} ${m} ${p} ${JSON.stringify(r.body)}`).toBe(404);
    // 존재 은닉: 일반 404와 같은 본문(관리자·권한 단어 없음)
    expect(JSON.stringify(r.body), `${tag} ${m} ${p}`).not.toMatch(/admin|forbidden|mfa|aal/i);
  }
}
const PII_KEYS = ["email", "brand", "details", "requester_email"];
function piiKeys(v: unknown, out: string[] = []): string[] {
  if (Array.isArray(v)) for (const x of v) piiKeys(x, out);
  else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v)) {
      if (PII_KEYS.includes(k)) out.push(k);
      piiKeys(x, out);
    }
  return out;
}

beforeAll(async () => {
  const up = await run("pnpm", ["-s", "db:native", "up"], ROOT);
  expect(up.code, up.out).toBe(0);
  const r = await run("pnpm", ["-s", "db:reset"], ROOT, ENV);
  expect(r.code, r.out).toBe(0);
  const s = await run("pnpm", ["-s", "db:seed"], ROOT, ENV);
  expect(s.code, s.out).toBe(0);
  db = createDbPort(DB_URL);
  await seedSurveyFixture(db);
  process.env.IP_HMAC_KEY = randomBytes(32).toString("base64url");
  deps = {
    db,
    webOrigin: ORIGIN,
    adminEmails: ` ${ADMIN.toUpperCase()} , someone@example.com`,
    consentHashKey: randomBytes(32).toString("base64url"),
    now: () => new Date(clock),
    auth: createLocalAuth({ db, secret: randomBytes(32).toString("base64url"), webOrigin: ORIGIN }),
  };
}, 180_000);
afterAll(async () => {
  await db?.close();
});

describe("AC-00-19 비관리자 → /api/admin/* 전부 404(모든 라우트 열거)", () => {
  it("AC-00-19 익명·일반 계정·aal1 관리자 모두 404, 본문에 존재 단서 없음", async () => {
    await allHidden(new Jar(), "anon");
    await allHidden(await login(USER), "user");
    const a1 = await login(ADMIN);
    expect((await call(a1, "GET", "/api/me")).body.role).toBe("admin");
    await allHidden(a1, "admin-aal1");
  });
  it("일반 계정은 MFA 등록도 404(관리자 후보만)", async () => {
    const u = await login(USER);
    expect((await call(u, "POST", "/api/auth/mfa/enroll", {})).status).toBe(404);
    expect((await call(u, "POST", "/api/auth/mfa/verify", { code: "000000" })).status).toBe(404);
  });
  it("틀린 TOTP 코드는 400이고 aal2가 되지 않는다", async () => {
    const a = await login(ADMIN);
    await enroll(a);
    const good = totp(secret, clock);
    const bad = good === "123456" ? "654321" : "123456";
    const v = await call(a, "POST", "/api/auth/mfa/verify", { code: bad });
    expect(v.status).toBe(400);
    expect((await call(a, "GET", "/api/admin/users?q=a")).status).toBe(404);
  });
});

describe("AC-06-57 aal2 관리자·pii_view·ADMIN_EMAILS 즉시 반영", () => {
  it("AC-06-57 aal1 → 404, aal2 → 관리자 조회 전부 200, /api/admin/users는 pii_view 감사 1행", async () => {
    const a = await login(ADMIN);
    expect((await call(a, "GET", "/api/admin/users?q=plain")).status).toBe(404);
    await elevate(a);
    for (const [m, p] of ADMIN_LISTS) {
      const r = await call(a, m, p);
      expect(r.status, `${m} ${p} ${JSON.stringify(r.body)}`).toBe(200);
    }
    const before = await rows(
      "select count(*)::int as n from admin_audit_logs where action = 'pii_view' and target_type = 'users'",
    );
    const r = await call(a, "GET", "/api/admin/users?q=plain");
    expect(r.status).toBe(200);
    const after = await rows(
      "select count(*)::int as n from admin_audit_logs where action = 'pii_view' and target_type = 'users'",
    );
    expect(Number(after[0]?.n) - Number(before[0]?.n)).toBe(1);
    const last = await rows(
      "select admin_hash, ip_hmac from admin_audit_logs where action = 'pii_view' order by created_at desc limit 1",
    );
    expect(String(last[0]?.admin_hash)).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(String(last[0]?.ip_hmac ?? "")).not.toContain("198.51.100.7");
  });
  it("AC-06-57 감사 행 before/after 어디에도 PII 키(email·brand·details·requester_email) 0개", async () => {
    const a = await login(ADMIN);
    await elevate(a);
    // 변경 작업 1회(ADM-02) + PII 조회 몇 개로 행을 만든다
    expect(
      (await call(a, "PATCH", "/api/admin/flags", { key: "GEN_ENABLED", value: true })).status,
    ).toBe(200);
    for (const p of ["/api/admin/support", "/api/admin/reports", "/api/admin/rights-requests"])
      expect((await call(a, "GET", p)).status, p).toBe(200);
    const all = await rows("select before, after from admin_audit_logs");
    expect(all.length).toBeGreaterThan(0);
    for (const row of all) expect(piiKeys([row.before, row.after])).toEqual([]);
  });
  it("AC-06-57 · AC-06-60 ③ ADMIN_EMAILS에서 뺀 직후 같은 aal2 세션 요청 → 404, 다시 로그인하면 role=user", async () => {
    const a = await login(ADMIN);
    await elevate(a);
    expect((await call(a, "GET", "/api/admin/flags")).status).toBe(200);
    const prev = deps.adminEmails;
    deps.adminEmails = "someone@example.com";
    try {
      await allHidden(a, "delisted-aal2");
      const again = await login(ADMIN);
      expect((await call(again, "GET", "/api/me")).body.role).toBe("user");
    } finally {
      deps.adminEmails = prev;
    }
  });
  it("검증된 요소가 있으면 재등록 404, 2스텝 지난 코드·같은 스텝 재사용 거부, ±1 스텝은 허용", async () => {
    const a = await login(ADMIN);
    expect(secret).not.toBe("");
    expect((await call(a, "POST", "/api/auth/mfa/enroll", {})).status).toBe(404);
    clock += 60_000;
    const old = totp(secret, clock - 90_000);
    expect((await call(a, "POST", "/api/auth/mfa/verify", { code: old })).status).toBe(400);
    const prevStep = totp(secret, clock - 30_000);
    expect((await call(a, "POST", "/api/auth/mfa/verify", { code: prevStep })).status).toBe(204);
    expect((await call(a, "GET", "/api/admin/flags")).status).toBe(200);
    const b = await login(ADMIN);
    expect((await call(b, "POST", "/api/auth/mfa/verify", { code: prevStep })).status).toBe(400);
    expect((await call(b, "GET", "/api/admin/flags")).status).toBe(404);
  });
  it("aal2 세션도 로그아웃(signOut) 뒤에는 404", async () => {
    const a = await login(ADMIN);
    await elevate(a);
    expect((await call(a, "GET", "/api/admin/audit-logs")).status).toBe(200);
    const sid = await rows("select id from auth.sessions order by created_at desc limit 1");
    expect(sid.length).toBe(1);
    await db.withService((tx) =>
      q(tx, "update auth.sessions set not_after = now() - interval '1 second'", []),
    );
    await allHidden(a, "signed-out");
  });
});
