// M7 수용 테스트: 운영·관측(00장 AC-00-18·20, 06장 6.12 AC-06-07c·29·30·31, 08장 AC-08-56 ①).
// 로그는 @tastefit/config setLogSink로 모든 줄을 모으고, 알림은 worker runAlerts({notify})로 본다.
// 계약: ASSUMPTIONS ASM-173(의존성 없는 JSON 로거·리댁션, runAlerts·alert_state rule_id, 플래그 캐시 ≤60초, 관리자 변경 요청 모양).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { setLogSink } from "../../../packages/config/src/index.js";
import { Jar, openPipe, type Pipe } from "../_support/pipe.js";
import { adminJar } from "./helpers.js";

interface AlertEvent {
  rule: string;
  severity: string;
  [k: string]: unknown;
}
interface AlertsMod {
  runAlerts: (d: {
    db: unknown;
    notify: (e: AlertEvent) => Promise<void>;
    now?: Date;
  }) => Promise<AlertEvent[]>;
}

const ADMIN = "watch@example.com";
const LOGS: string[] = [];
let P: Pipe;
let A: AlertsMod;
let admin: Jar;
let clock = Date.now();
const n = async (sql: string, p: unknown[] = []) => Number((await P.rows(sql, p))[0]?.n ?? 0);
const auditCount = () =>
  n("select count(*)::int n from admin_audit_logs where action <> 'pii_view'");
const fired: AlertEvent[] = [];
const alerts = (at = clock) =>
  A.runAlerts({ db: P.db, now: new Date(at), notify: async (e) => void fired.push(e) });

beforeAll(async () => {
  setLogSink((line: string) => void LOGS.push(line));
  P = await openPipe("tastefit_m7ops");
  P.deps.adminEmails = ADMIN;
  P.deps.now = () => new Date(clock);
  A = (await import("../../../apps/worker/src/jobs/alerts.js")) as unknown as AlertsMod;
  admin = await adminJar(P, ADMIN, () => clock);
}, 600_000);
afterAll(async () => {
  setLogSink(null);
  await P?.close();
});

describe("관리자 변경·감사(AC-00-18, AC-00-20, AC-08-56 ①)", () => {
  it("AC-00-18 어드민에서 GEN_ENABLED=false → 60초 안에 신규 생성 요청 503 GEN_DISABLED", async () => {
    const u = await P.user();
    const p = await P.call(u.jar, "POST", "/api/projects", {
      resultId: u.resultId,
      purpose: "local_business",
      brand: {
        name: "온결 베이커리",
        description: "망원동 사워도우 빵집",
        primaryAction: "reserve",
      },
      useSampleContent: false,
    });
    expect(p.status).toBe(201);
    const f = await P.call(admin, "PATCH", "/api/admin/flags", {
      key: "GEN_ENABLED",
      value: false,
    });
    expect(f.status, JSON.stringify(f.body)).toBe(200);
    clock += 60_000;
    try {
      const g = await P.call(
        u.jar,
        "POST",
        `/api/projects/${String(p.body.projectId)}/generations`,
        { kind: "initial" },
        { "idempotency-key": `k_${randomUUID()}` },
      );
      expect(g.status).toBe(503);
      expect((g.body.error as { code?: string } | undefined)?.code).toBe("GEN_DISABLED");
    } finally {
      expect(
        (await P.call(admin, "PATCH", "/api/admin/flags", { key: "GEN_ENABLED", value: true }))
          .status,
      ).toBe(200);
      clock += 60_000;
    }
  });

  it("AC-00-20 ADM-02·04·06·07·10 변경 1회마다 admin_audit_logs 정확히 1행, before·after 채움", async () => {
    const u = await P.user();
    const uid = String((await P.call(u.jar, "GET", "/api/me")).body.id);
    const share = await P.call(u.jar, "POST", "/api/share", {
      targetType: "result",
      targetId: u.resultId,
    });
    await P.call(new Jar(), "POST", `/api/share/${String(share.body.shareId)}/report`, {
      reason: "other",
      details: "확인",
      turnstileToken: "local-ok",
    });
    const rep = (
      await P.rows("select id from reports where share_id = $1", [share.body.shareId])
    )[0];
    const ref = (await P.rows("select id from reference_sites limit 1", []))[0];
    const changes: [string, string, unknown][] = [
      ["PATCH", "/api/admin/flags", { key: "BETA_INVITE_ONLY", value: false }],
      ["PATCH", `/api/admin/reports/${String(rep?.id)}`, { status: "dismissed" }],
      ["PATCH", `/api/admin/users/${uid}`, { quotaDayOverride: 5, reason: "베타 테스터" }],
      ["PATCH", `/api/admin/references/${String(ref?.id)}`, { status: "rejected" }],
      ["POST", "/api/admin/blocked-brands", { name: "사칭은행" }],
    ];
    for (const [m, path, body] of changes) {
      const before = await auditCount();
      const r = await P.call(admin, m, path, body);
      expect([200, 201], `${m} ${path} ${JSON.stringify(r.body)}`).toContain(r.status);
      expect(await auditCount(), path).toBe(before + 1);
      const last = (
        await P.rows(
          "select before, after from admin_audit_logs where action <> 'pii_view' order by created_at desc limit 1",
          [],
        )
      )[0];
      expect(last?.before, path).not.toBeNull();
      expect(last?.after, path).not.toBeNull();
    }
    const bb = await P.call(admin, "GET", "/api/admin/blocked-brands");
    const id = (bb.body.items as { id: string; name: string }[]).find(
      (x) => x.name === "사칭은행",
    )?.id;
    const before = await auditCount();
    expect((await P.call(admin, "DELETE", `/api/admin/blocked-brands/${String(id)}`)).status).toBe(
      204,
    );
    expect(await auditCount()).toBe(before + 1);
  });

  it("AC-08-56 ① admin_audit_logs UPDATE는 service role에서도 실패", async () => {
    await expect(
      P.rows("update admin_audit_logs set action = 'x' where true", []),
    ).rejects.toThrow();
  });
});

describe("알림(6.12.4)", () => {
  it("AC-06-31 하트비트 3분 정지 → A5 웹훅 1회, 1시간 안에는 재호출 없음", async () => {
    await P.rows(
      `insert into worker_heartbeats (worker_id, last_beat_at, version, running_jobs) values ('w-test', $1, 't', 0)
       on conflict (worker_id) do update set last_beat_at = excluded.last_beat_at`,
      [new Date(clock - 180_000).toISOString()],
    );
    const k = fired.length;
    await alerts();
    expect(fired.slice(k).filter((e) => e.rule === "A5").length).toBe(1);
    await alerts(clock + 30 * 60_000);
    await alerts(clock + 59 * 60_000);
    expect(fired.slice(k).filter((e) => e.rule === "A5").length).toBe(1);
    await P.rows("update worker_heartbeats set last_beat_at = $1 where worker_id = 'w-test'", [
      new Date(clock).toISOString(),
    ]);
  });

  it("AC-06-07c 직접 UPDATE로 cost_usd > 0.30 → 다음 alerts에서 그 잡 A11 1건, 반복 실행에도 dedupe 중복 0", async () => {
    const j = await P.job("ok");
    await P.rows("update generation_jobs set cost_usd = 0.31 where id = $1", [j.jobId]);
    const k = fired.length;
    clock += 2 * 3_600_000;
    await alerts();
    await alerts(clock + 5 * 60_000);
    await alerts(clock + 2 * 3_600_000);
    const a11 = fired.slice(k).filter((e) => e.rule === "A11" && e.jobId === j.jobId);
    expect(a11.length).toBe(1);
    expect(
      await n("select count(*)::int n from alert_state where rule_id = $1", [`A11:${j.jobId}`]),
    ).toBe(1);
  }, 300_000);
});

describe("로그(6.12.1)", () => {
  it("AC-06-30 생성 잡 1건을 requestId로 web 로그 → generation_jobs → worker 로그 → llm_calls까지 잇는다", async () => {
    const j = await P.job("ok");
    const reqId = String(
      (await P.rows("select request_id from generation_jobs where id = $1", [j.jobId]))[0]
        ?.request_id,
    );
    expect(reqId).not.toBe("");
    const parsed = LOGS.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(parsed.some((x) => x.service === "web" && x.requestId === reqId)).toBe(true);
    expect(
      parsed.some((x) => x.service === "worker" && x.requestId === reqId && x.jobId === j.jobId),
    ).toBe(true);
    expect(
      await n("select count(*)::int n from llm_calls where job_id = $1", [j.jobId]),
    ).toBeGreaterThan(0);
  }, 300_000);

  it("AC-06-29 수집한 모든 로그 줄(JSON 1줄·공통 필드)에서 이메일·전화·IPv4 패턴 0건", async () => {
    // PII가 든 요청을 일부러 보낸다
    await P.call(
      new Jar(),
      "POST",
      "/api/support",
      {
        category: "bug",
        email: "leak-check@example.com",
        body: "연락처 010-1234-5678, 제 IP는 203.0.113.99 입니다",
        turnstileToken: "local-ok",
      },
      { "x-forwarded-for": "203.0.113.99" },
    );
    expect(LOGS.length).toBeGreaterThan(10);
    for (const l of LOGS) {
      const x = JSON.parse(l) as Record<string, unknown>;
      for (const k of ["ts", "level", "service", "env", "version"]) expect(x, k).toHaveProperty(k);
    }
    const all = LOGS.join("\n");
    expect(all).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    expect(all).not.toMatch(/01[016789][- ]?\d{3,4}[- ]?\d{4}/);
    expect(all).not.toMatch(/\b(?:\d{1,3}\.){3}\d{1,3}\b/);
  });
});
