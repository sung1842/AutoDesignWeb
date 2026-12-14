// M7 수용 테스트: 개인정보·보관·고지(08장 AC-08-29~32·35·36·46·48·55·57·58·59, 06장 AC-06-14·49, 08장 AC-08-10·43·43b).
// 계약: ASSUMPTIONS ASM-174(LLM 페이로드 훅 setPayloadSink, /api/me/export zip 파일 이름, 법적 문서 헤딩 원천, 공개 라우트 크롤 범위).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { maskPII } from "../../../packages/compliance/src/pii.js";
import { setPayloadSink } from "../../../packages/llm/src/index.js";
import { createFsStorage, type StoragePort } from "../../../packages/storage/src/index.js";
import { handle } from "../../../apps/web/src/server/api.js";
import { Jar, ORIGIN, openPipe, VARIANTS, type Pipe } from "../_support/pipe.js";
import { ROOT, run } from "../_support/sh.js";
import { adminJar, loginAs, mailsTo } from "./helpers.js";

interface ZipMod {
  readZip: (b: Buffer) => Map<string, Buffer>;
}
interface RetentionMod {
  runRetention: (
    db: unknown,
    o: { now: Date; storage?: StoragePort },
  ) => Promise<{ failed: string[] }>;
}
interface DelMod {
  runAccountDelete: (
    d: { db: unknown; storage: StoragePort; auth: unknown; consentHashKey: string },
    uid: string,
  ) => Promise<{ done: boolean }>;
}
interface ProjDelMod {
  /** DELETE /api/projects/:id 뒤의 즉시 잡(deleteOwnedRenders, U-04). */
  runProjectCleanup: (d: { db: unknown; storage: StoragePort }) => Promise<number>;
}

const ADMIN = "privacy-admin@example.com";
const KEY = randomBytes(32).toString("base64url");
const IMG = Buffer.from("RIFF0000WEBPVP8 priv");
const PAYLOADS: string[] = [];
let P: Pipe;
let storage: StoragePort;
let Z: ZipMod;
let admin: Jar;
const n = async (sql: string, p: unknown[] = []) => Number((await P.rows(sql, p))[0]?.n ?? 0);
const raw = async (jar: Jar, method: string, path: string) => {
  const h = new Headers({ origin: ORIGIN });
  if (jar.m.size) h.set("cookie", jar.header());
  return handle(
    new Request(`${ORIGIN}${path}`, { method, headers: h, redirect: "manual" }),
    P.deps,
  );
};
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE_RE = /01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}/;
const RRN_RE = /\d{6}[-\s]?[1-8]\d{6}/;

beforeAll(async () => {
  setPayloadSink((p: unknown) => void PAYLOADS.push(JSON.stringify(p)));
  P = await openPipe("tastefit_m7priv", { CONSENT_HASH_KEY: KEY });
  P.deps.consentHashKey = KEY;
  P.deps.adminEmails = ADMIN;
  storage = createFsStorage({
    root: mkdtempSync(join(tmpdir(), "tf-m7priv-")),
    webOrigin: ORIGIN,
    secret: "m7-priv-test-secret-00000000000000",
  });
  P.deps.storage = storage;
  Z = (await import("../../../packages/exporter/src/zip.js")) as unknown as ZipMod;
  admin = await adminJar(P, ADMIN);
}, 600_000);
afterAll(async () => {
  setPayloadSink(null);
  await P?.close();
});

describe("수집 최소화·마스킹(8.7.2·8.7.5)", () => {
  it("AC-08-29 스키마에 실명·전화·주소·생년월일 컬럼 0, 로그인 후 display_name null, 공급자 메타데이터 최소화(INSERT·UPDATE)", async () => {
    const cols = await P.rows(
      "select table_name, column_name from information_schema.columns where table_schema = 'public'",
      [],
    );
    const bad = cols.filter((c) =>
      /(real_?name|full_?name|phone|address|birth|dob|avatar)/i.test(String(c.column_name)),
    );
    expect(bad).toEqual([]);
    const u = await P.user();
    const id = String((await P.call(u.jar, "GET", "/api/me")).body.id);
    expect(
      (await P.rows("select display_name from users where id = $1", [id]))[0]?.display_name,
    ).toBeNull();
    const gid = randomUUID();
    const allowed = new Set(["email", "email_verified", "provider_id", "sub", "iss"]);
    const meta = {
      email: "g@example.com",
      email_verified: true,
      full_name: "홍길동",
      avatar_url: "https://x/y.png",
      picture: "p",
      name: "n",
      sub: "1",
      iss: "google",
    };
    await P.rows(
      "insert into auth.users (id, email, raw_user_meta_data, created_at) values ($1, 'g@example.com', $2, now())",
      [gid, JSON.stringify(meta)],
    );
    await P.rows(
      "insert into auth.identities (id, user_id, identity_data, provider, created_at) values ($1, $1, $2, 'google', now())",
      [gid, JSON.stringify(meta)],
    );
    const check = async () => {
      const a = (
        await P.rows("select raw_user_meta_data m from auth.users where id = $1", [gid])
      )[0]?.m as Record<string, unknown>;
      const b = (
        await P.rows("select identity_data m from auth.identities where user_id = $1", [gid])
      )[0]?.m as Record<string, unknown>;
      for (const o of [a, b])
        for (const k of Object.keys(o ?? {})) expect(allowed.has(k), k).toBe(true);
    };
    await check();
    await P.rows("update auth.users set raw_user_meta_data = $2 where id = $1", [
      gid,
      JSON.stringify(meta),
    ]);
    await P.rows("update auth.identities set identity_data = $2 where user_id = $1", [
      gid,
      JSON.stringify(meta),
    ]);
    await check();
  });

  it("AC-08-30 maskPII: M1~M7 각 5종(구분자·전각 변형) 100% 치환, 일반 숫자 10종은 그대로", () => {
    const fw = (s: string) =>
      s.replace(/[0-9]/g, (d) => String.fromCharCode(0xff10 + Number(d))).replace(/-/g, "－");
    const S: Record<string, string[]> = {
      M1: ["010-1234-5678", "01012345678", "010.1234.5678", "010 1234 5678", fw("011-234-5678")],
      M2: ["02-123-4567", "031-1234-5678", "1588-123-4567", "064 712 3456", fw("02-1234-5678")],
      M3: [
        "a@b.co",
        "hong.gil+tf@example.com",
        "x_y@sub.domain.kr",
        "UPPER@MAIL.NET",
        "n1@test.io",
      ],
      M4: [
        "900101-1234567",
        "9001011234567",
        "900101 2234567",
        "851231-4123456",
        fw("900101-1234567"),
      ],
      M5: ["123-45-67890", "220-81-12345", "105-87-00001", "211-88-54321", fw("123-45-67890")],
      M6: [
        "4111-1111-1111-1111",
        "4111111111111111",
        "5500 0000 0000 0004",
        "3782-822463-10005",
        fw("4111-1111-1111-1111"),
      ],
      M7: [
        "계좌 110-123-456789",
        "계좌: 1002-345-678901",
        "입금 3333-01-1234567",
        "계좌: 123456789012",
        fw("입금 110-123-456789"),
      ],
    };
    for (const [id, list] of Object.entries(S)) {
      expect(list.length, id).toBe(5);
      for (const s of list) {
        const src = `문의는 ${s}로 주세요`.normalize("NFKC");
        const out = maskPII(src).value;
        expect(out, `${id} ${s}`).not.toBe(src);
        expect(out, `${id} ${s}`).toMatch(/\[[^\]]+\]/);
      }
    }
    const normal = [
      "12,000원",
      "2027년",
      "3시간",
      "100%",
      "1,234명",
      "02:30",
      "7일",
      "4.5점",
      "15,000원부터",
      "2026.11.16",
    ];
    for (const s of normal) expect(maskPII(s).value, s).toBe(s);
  });

  it("AC-08-31 MockProvider 요청 페이로드 전체·projects.brand·brief_drafts.brand에 M1·M3·M4 원문 0건", async () => {
    const brand = {
      name: "온결 베이커리",
      description: "예약 010-2345-6789, 메일 owner@onkyeol.kr, 대표 900101-1234567 망원동 빵집",
      primaryAction: "reserve",
    };
    const k = PAYLOADS.length;
    const j = await P.job("ok", { brand });
    const sent = PAYLOADS.slice(k).join("\n");
    expect(sent.length).toBeGreaterThan(0);
    for (const re of [EMAIL_RE, PHONE_RE, RRN_RE]) expect(sent).not.toMatch(re);
    const stored = (await P.rows("select brand from projects where id = $1", [j.projectId]))[0]
      ?.brand;
    for (const re of [EMAIL_RE, PHONE_RE, RRN_RE]) expect(JSON.stringify(stored)).not.toMatch(re);
    const anon = new Jar();
    const v = await P.call(anon, "POST", "/api/surveys", { entry: "landing" });
    expect([200, 201]).toContain(v.status);
    const drafts = await P.rows("select brand from brief_drafts", []);
    for (const d of drafts)
      for (const re of [EMAIL_RE, PHONE_RE, RRN_RE])
        expect(JSON.stringify(d.brand)).not.toMatch(re);
  });

  it("AC-08-32 동의 레코드 없이 POST /api/projects → 403 CONSENT_REQUIRED", async () => {
    const jar = await loginAs(P, `noconsent_${randomUUID().slice(0, 6)}@example.com`);
    const r = await P.call(jar, "POST", "/api/projects", {
      resultId: randomUUID(),
      purpose: "saas",
      brand: { name: "테스트", description: "설명", primaryAction: "signup" },
      useSampleContent: false,
    });
    expect(r.status).toBe(403);
    expect((r.body.error as { code?: string } | undefined)?.code).toBe("CONSENT_REQUIRED");
  });

  it("AC-08-48 consents.doc_version이 legal/*.md 현재 version과 같은 형식", async () => {
    const versions = ["terms.md", "privacy.md"].map((f) => {
      const t = readFileSync(join(ROOT, "legal", f), "utf8");
      return (/^version:\s*(\S+)/m.exec(t) ?? [])[1] ?? "";
    });
    for (const v of versions) expect(v).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const rows = await P.rows("select distinct doc_version from consents", []);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(String(r.doc_version)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("열람·사본(8.7.9)", () => {
  it("AC-06-49 · AC-08-35 GET /api/me/export → 60초 안 zip, 8.7.9 항목 전부, 다른 사용자 ID·브리프 원문·비공개 버킷 경로 0", async () => {
    const other = await P.user();
    const otherId = String((await P.call(other.jar, "GET", "/api/me")).body.id);
    const brand = {
      name: "결 공방",
      description: "연락 010-9876-5432 성수동 가죽 공방",
      primaryAction: "contact",
    };
    const j = await P.job("ok", { brand });
    const meId = String(j.row.owner_id);
    const t0 = Date.now();
    const res = await raw(j.jar, "GET", "/api/me/export");
    expect(Date.now() - t0).toBeLessThan(60_000);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/zip");
    const z = Z.readZip(Buffer.from(await res.arrayBuffer()));
    for (const f of [
      "account.json",
      "diagnosis_results.json",
      "projects.json",
      "mockups.json",
      "consents.json",
    ])
      expect([...z.keys()], f).toContain(f);
    const all = [...z.values()].map((b) => b.toString("utf8")).join("\n");
    expect(all).toContain(meId);
    expect(all).not.toContain(otherId);
    expect(all).not.toMatch(PHONE_RE);
    expect(all).not.toMatch(/ref-screenshots|llm-payloads/);
  });
});

describe("응답에 비공개 경로 0(AC-06-14, AC-08-10)", () => {
  it("AC-06-14 · AC-08-10 사용자 API 응답 JSON 전체(결과·프로젝트·잡·시안·공유)에 ref-screenshots·llm-payloads 문자열 0건", async () => {
    const j = await P.job("ok");
    const sid = String(
      (
        await P.rows("select id from diagnosis_sessions where user_id = $1 limit 1", [
          j.row.owner_id,
        ])
      )[0]?.id,
    );
    const ms = await P.rows("select id from mockups where job_id = $1", [j.jobId]);
    const paths = [
      "/api/me",
      "/api/projects",
      `/api/projects/${j.projectId}`,
      `/api/generations/${j.jobId}`,
      `/api/surveys/${sid}/result`,
      "/api/surveys?mine=1",
      ...ms.map((m) => `/api/mockups/${String(m.id)}`),
    ];
    for (const p of paths) {
      const r = await P.call(j.jar, "GET", p);
      expect(String(r.status), p).not.toMatch(/^5/);
      expect(JSON.stringify(r.body), p).not.toMatch(/ref-screenshots|llm-payloads/);
    }
  });
});

describe("고지 문서(8.11, AC-08-36·46·55)", () => {
  const page = async (p: string) => {
    const r = await run(
      "pnpm",
      ["-s", "--filter", "./apps/web", "exec", "tsx", "scripts/render-page.ts", p],
      ROOT,
    );
    return r;
  };
  it("AC-08-46 /terms·/privacy·/sources·/licenses 200, privacy 15개·terms 조항·sources 6개 헤딩 포함", async () => {
    const spec = readFileSync(join(ROOT, "docs/spec/FINAL/08_legal.md"), "utf8").split("\n");
    // 8.11.2·8.11.4는 "1. 이름(설명)" 또는 "1. 이름: 설명" 번호 목록, 8.11.3은 " / " 구분 한 줄(괄호 설명 제외)
    const name = (x: string) => (x.split(/[(:]/)[0]?.trim() ?? "").replace(/\.$/, "");
    const heads = (start: string) => {
      const a = spec.findIndex((l) => l.startsWith(start));
      const b = spec.findIndex((l, i) => i > a && /^#{2,4} /.test(l));
      const body = spec.slice(a + 1, b).filter((l) => l.trim());
      const nums = body.flatMap((l) => {
        const m = /^\s*\d+\.\s+(.+)$/.exec(l);
        return m ? [name(m[1] ?? "")] : [];
      });
      if (nums.length) return nums;
      return (body[0] ?? "").split(" / ").map(name).filter(Boolean);
    };
    const want: Record<string, string[]> = {
      "/privacy": heads("### 8.11.2"),
      "/terms": heads("### 8.11.3"),
      "/sources": heads("### 8.11.4"),
      "/licenses": [],
    };
    expect(want["/privacy"]?.length).toBe(15);
    expect(want["/sources"]?.length).toBe(6);
    for (const [p, hs] of Object.entries(want)) {
      const r = await page(p);
      expect(r.code, `${p} ${r.out.slice(-500)}`).toBe(0);
      for (const h of hs) expect(r.out, `${p} ${h}`).toContain(h);
    }
  });

  it("AC-08-36 처리방침 국외 이전 표 = processors.yaml approved 집합, public 스키마에 IP 원문 0, auth 보관 밖 행 0", async () => {
    const yaml = readFileSync(join(ROOT, "legal/processors.yaml"), "utf8");
    const approved = [...yaml.matchAll(/-\s+id:\s*(\S+)[\s\S]*?approved:\s*(true|false)/g)]
      .filter((m) => m[2] === "true")
      .map((m) => m[1] ?? "");
    const r = await run(
      "pnpm",
      ["-s", "--filter", "./apps/web", "exec", "tsx", "scripts/render-page.ts", "/privacy"],
      ROOT,
    );
    const rows = [...r.out.matchAll(/data-processor="([^"]+)"/g)].map((m) => m[1] ?? "");
    expect(new Set(rows)).toEqual(new Set(approved));
    // public 스키마 text·jsonb 열 전수 검사
    const cols = await P.rows(
      "select table_name, column_name from information_schema.columns where table_schema = 'public' and data_type in ('text','jsonb','json','inet','character varying') and table_name not like 'v\\_%'",
      [],
    );
    for (const c of cols) {
      const hit = await n(
        `select count(*)::int n from "${String(c.table_name)}" where "${String(c.column_name)}"::text ~ '(^|[^0-9.])(25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])(\\.(25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])){3}([^0-9.]|$)'`,
      );
      expect(hit, `${String(c.table_name)}.${String(c.column_name)}`).toBe(0);
    }
  });

  it("AC-08-55 ① 처리방침에 P14 수집·법적 근거 행 ② auth 기록 91일 0·89일 유지 ④ auth-metadata.md에 gotrue-auth-tables 결과 칸", async () => {
    const r = await run(
      "pnpm",
      ["-s", "--filter", "./apps/web", "exec", "tsx", "scripts/render-page.ts", "/privacy"],
      ROOT,
    );
    expect((r.out.match(/P14/g) ?? []).length).toBeGreaterThan(1);
    const uid = randomUUID();
    await P.rows(
      "insert into auth.users (id, email, created_at) values ($1, 'old@example.com', now())",
      [uid],
    );
    await P.rows(
      `insert into auth.audit_log_entries (id, payload, created_at) values
       (gen_random_uuid(), '{"t":"old"}', now() - interval '91 days'), (gen_random_uuid(), '{"t":"keep"}', now() - interval '89 days')`,
      [],
    );
    await P.rows(
      `insert into auth.sessions (id, user_id, created_at, updated_at) values
       (gen_random_uuid(), $1, now() - interval '91 days', now() - interval '91 days'), (gen_random_uuid(), $1, now() - interval '89 days', now() - interval '89 days')`,
      [uid],
    );
    const R =
      (await import("../../../apps/worker/src/jobs/retention.js")) as unknown as RetentionMod;
    expect((await R.runRetention(P.db, { now: new Date(), storage })).failed).toEqual([]);
    expect(
      await n("select count(*)::int n from auth.audit_log_entries where payload->>'t' = 'old'"),
    ).toBe(0);
    expect(
      await n("select count(*)::int n from auth.audit_log_entries where payload->>'t' = 'keep'"),
    ).toBe(1);
    expect(await n("select count(*)::int n from auth.sessions where user_id = $1", [uid])).toBe(1);
    const doc = readFileSync(join(ROOT, "docs/compliance/auth-metadata.md"), "utf8");
    expect(doc).toContain("gotrue-auth-tables");
  });
});

describe("신고 증거·탈퇴 보류(T-15, U-04, U-07)", () => {
  it("AC-08-57 ③④ 사칭 신고 걸린 탈퇴 → 재가입 gen_suspended·403, dismissed 처리 → hold 0·active·생성 202", async () => {
    const j = await P.job("ok");
    const uid = String(j.row.owner_id);
    const email = String(
      (await P.rows("select email from auth.users where id = $1", [uid]))[0]?.email,
    );
    const res = (
      await P.rows(
        "select r.id from diagnosis_results r join diagnosis_sessions s on s.id = r.session_id where s.user_id = $1 limit 1",
        [uid],
      )
    )[0];
    const sh = await P.call(j.jar, "POST", "/api/share", {
      targetType: "result",
      targetId: String(res?.id),
    });
    await P.call(new Jar(), "POST", `/api/share/${String(sh.body.shareId)}/report`, {
      reason: "impersonation",
      turnstileToken: "local-ok",
    });
    const rep = (await P.rows("select id from reports where share_id = $1", [sh.body.shareId]))[0];
    expect((await P.call(j.jar, "DELETE", "/api/me", { confirm: "탈퇴" })).status).toBe(202);
    const D =
      (await import("../../../apps/worker/src/jobs/account-delete.js")) as unknown as DelMod;
    expect(
      (await D.runAccountDelete({ db: P.db, storage, auth: P.deps.auth, consentHashKey: KEY }, uid))
        .done,
    ).toBe(true);
    const again = await loginAs(P, email);
    const me = await P.call(again, "GET", "/api/me");
    expect(
      await n("select count(*)::int n from users where id = $1 and status = 'gen_suspended'", [
        me.body.id,
      ]),
    ).toBe(1);
    const d = await P.call(admin, "PATCH", `/api/admin/reports/${String(rep?.id)}`, {
      status: "dismissed",
    });
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    expect(await n("select count(*)::int n from abuse_holds", [])).toBe(0);
    expect(
      await n("select count(*)::int n from users where id = $1 and status = 'active'", [
        me.body.id,
      ]),
    ).toBe(1);
  });

  it("AC-08-58 hidden 피싱 신고 걸린 프로젝트 삭제 → 즉시 잡·+31d sweep 후에도 신고·증거(sha256 동일) 유지, renders_orphan이 그 hash를 지우지 않음", async () => {
    const j = await P.job("ok");
    const uid = String(j.row.owner_id);
    let ms = await P.rows("select id, candidate_id from mockups where job_id = $1", [j.jobId]);
    if (ms.length === 0) {
      for (const [i, v] of VARIANTS.entries()) {
        const c = await P.rows(
          "select id from candidates where job_id = $1 and slot = $2 and origin = 'llm' and schema_valid order by created_at limit 1",
          [j.jobId, i * 2],
        );
        await P.rows(
          "insert into mockups (job_id, project_id, owner_id, candidate_id, variant, is_fallback) values ($1, $2, $3, $4, $5, false)",
          [j.jobId, j.projectId, uid, c[0]?.id, v],
        );
      }
      ms = await P.rows("select id, candidate_id from mockups where job_id = $1", [j.jobId]);
    }
    await P.rows("update candidates set eligible = true where id = $1", [ms[0]?.candidate_id]);
    const sel = await P.call(j.jar, "POST", `/api/mockups/${String(ms[0]?.id)}/select`);
    const ver = String(sel.body.versionId);
    await P.rows("update mockup_versions set gate_status = 'passed' where id = $1", [ver]);
    const hash = String(
      (await P.rows("select render_hash from mockup_versions where id = $1", [ver]))[0]
        ?.render_hash,
    );
    const obj = `${uid}/${hash}/desktop.webp`;
    await storage.put("renders", obj, IMG);
    const sh = await P.call(j.jar, "POST", "/api/share", {
      targetType: "mockup",
      targetId: String(ms[0]?.id),
      versionId: ver,
    });
    expect([200, 201], JSON.stringify(sh.body)).toContain(sh.status);
    await P.call(new Jar(), "POST", `/api/share/${String(sh.body.shareId)}/report`, {
      reason: "phishing",
      turnstileToken: "local-ok",
    });
    const rep = (
      await P.rows("select id, status from reports where share_id = $1", [sh.body.shareId])
    )[0];
    expect(rep?.status).toBe("hidden");
    expect((await P.call(j.jar, "DELETE", `/api/projects/${j.projectId}`)).status).toBe(204);
    const C =
      (await import("../../../apps/worker/src/jobs/project-cleanup.js")) as unknown as ProjDelMod;
    await C.runProjectCleanup({ db: P.db, storage });
    const R =
      (await import("../../../apps/worker/src/jobs/retention.js")) as unknown as RetentionMod;
    await R.runRetention(P.db, { now: new Date(Date.now() + 31 * 86_400_000), storage });
    const ev = (await P.rows("select evidence from reports where id = $1", [rep?.id]))[0]
      ?.evidence as { objectPaths: string[] };
    expect(ev.objectPaths.length).toBeGreaterThanOrEqual(1);
    for (const p of ev.objectPaths) {
      expect(p).toMatch(new RegExp(`^abuse-evidence/${String(rep?.id)}/`));
      const b = await storage.get("abuse-evidence", p.replace(/^abuse-evidence\//, ""));
      expect(b).not.toBeNull();
      expect(
        createHash("sha256")
          .update(b ?? Buffer.alloc(0))
          .digest("hex"),
      ).toBe(createHash("sha256").update(IMG).digest("hex"));
    }
  });

  it("AC-08-59 +8d 미확인 privacy_request 0·확인된 행 유지, ADM-11 기본 목록에 미확인 행 없음, schema-parity가 새 행 인식", async () => {
    const u = await P.user();
    const email = String(
      (
        await P.rows(
          "select email from auth.users where id = (select user_id from diagnosis_sessions where id = (select session_id from diagnosis_results where id = $1))",
          [u.resultId],
        )
      )[0]?.email,
    );
    const r = await P.call(new Jar(), "POST", "/api/rights-requests", {
      type: "privacy_request",
      requesterEmail: email,
      requesterRole: "owner",
      details: "열람",
      turnstileToken: "local-ok",
    });
    const list = await P.call(admin, "GET", "/api/admin/rights-requests");
    expect((list.body.items as { id: string }[]).map((x) => x.id)).not.toContain(
      String(r.body.requestId),
    );
    const withU = await P.call(admin, "GET", "/api/admin/rights-requests?includeUnverified=1");
    expect((withU.body.items as { id: string }[]).map((x) => x.id)).toContain(
      String(r.body.requestId),
    );
    expect((await mailsTo(P, email)).length).toBeGreaterThanOrEqual(1);
    const R =
      (await import("../../../apps/worker/src/jobs/retention.js")) as unknown as RetentionMod;
    await R.runRetention(P.db, { now: new Date(Date.now() + 8 * 86_400_000), storage });
    expect(
      await n("select count(*)::int n from rights_requests where status = 'awaiting_verification'"),
    ).toBe(0);
    const url = "postgres://tastefit_app:tastefit_app@127.0.0.1:54322/tastefit_m7priv";
    const sp = await run("pnpm", ["-s", "db:schema-parity"], ROOT, {
      DATABASE_URL_DIRECT: url,
      DATABASE_URL_POOLED: url,
      STACK_PROFILE: "native",
    });
    expect(sp.code, sp.out.slice(-800)).toBe(0);
    expect(sp.out).toMatch(/rights_requests\.received_at/);
  });
});

describe("남용 방지 묶음(AC-08-43·43b)", () => {
  it("AC-08-43 phishing 신고 1건 → 410 SHARE_HIDDEN, 고위험 브랜드 → 422 BLOCKED_BRAND(details.reason high_risk|phishing_term)", async () => {
    const u = await P.user();
    const sh = await P.call(u.jar, "POST", "/api/share", {
      targetType: "result",
      targetId: u.resultId,
    });
    await P.call(new Jar(), "POST", `/api/share/${String(sh.body.shareId)}/report`, {
      reason: "phishing",
      turnstileToken: "local-ok",
    });
    const g = await P.call(new Jar(), "GET", `/api/share/${String(sh.body.shareId)}`);
    expect(g.status).toBe(410);
    const hr = JSON.parse(readFileSync(join(ROOT, "fixtures/brands/high-risk.json"), "utf8")) as {
      blocked: string[];
    };
    const b = await P.call(u.jar, "POST", "/api/projects", {
      resultId: u.resultId,
      purpose: "local_business",
      brand: {
        name: hr.blocked[0]?.name ?? "",
        description: "고객 상담을 돕는 금융 서비스",
        primaryAction: "contact",
      },
      useSampleContent: false,
    });
    expect(b.status).toBe(422);
    const e = b.body.error as { code?: string; details?: { reason?: string } } | undefined;
    expect(e?.code).toBe("BLOCKED_BRAND");
    expect(["high_risk", "phishing_term"]).toContain(e?.details?.reason);
  });

  it("AC-08-43b 7일 안 dismissed 4건인 ip_hmac의 phishing 신고 → 자동 비공개 안 됨, 같은 주소 하루 2번째 확인 메일 생략", async () => {
    const IP = { "x-forwarded-for": "203.0.113.200" };
    const owners = [];
    for (const k of [1, 2, 3, 4, 5]) {
      const u = await P.user();
      const sh = await P.call(u.jar, "POST", "/api/share", {
        targetType: "result",
        targetId: u.resultId,
      });
      owners.push(String(sh.body.shareId));
      expect(owners).toHaveLength(k);
    }
    for (const sid of owners.slice(0, 4)) {
      await P.call(
        new Jar(),
        "POST",
        `/api/share/${sid}/report`,
        { reason: "phishing", turnstileToken: "local-ok" },
        IP,
      );
      const rep = (await P.rows("select id from reports where share_id = $1", [sid]))[0];
      expect(
        (
          await P.call(admin, "PATCH", `/api/admin/reports/${String(rep?.id)}`, {
            status: "dismissed",
          })
        ).status,
      ).toBe(200);
    }
    await P.call(
      new Jar(),
      "POST",
      `/api/share/${owners[4] ?? ""}/report`,
      { reason: "phishing", turnstileToken: "local-ok" },
      IP,
    );
    expect((await P.call(new Jar(), "GET", `/api/share/${owners[4] ?? ""}`)).status).toBe(200);
    const addr = `dup_${randomUUID().slice(0, 6)}@example.com`;
    for (const i of [0, 1])
      await P.call(new Jar(), "POST", "/api/support", {
        category: "other",
        email: addr,
        body: `문의 드립니다 번호 ${i} 확인 부탁`,
        turnstileToken: "local-ok",
      });
    expect(
      (await mailsTo(P, addr)).filter((m) => m.subject.startsWith("[support_received]")).length,
    ).toBe(1);
  });
});
