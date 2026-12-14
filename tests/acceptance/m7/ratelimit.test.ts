// M7 수용 테스트: 6.10.1 레이트리밋 전 행(09장 9.4.9 통과 조건 ①: 06장 한도 + 1번째 요청 → 429 + Retry-After).
// AC-06-19(생성 계정 2회/분)는 M5 quota.test가 원천이고, 여기서는 나머지 행(생성 IP·진단·응답·임시본·내려받기·프로젝트·
// 버전·내보내기·공유·신고/문의/권리 요청·이벤트·매직링크)을 한 행씩 본다. 공유 페이지 조회(view:min:ip)는 M6 AC-06-27.
// 계약: ASSUMPTIONS ASM-167(사용자 키는 인증·익명 확인 직후, 소유·본문 검증 전에 센다 / Deps.rateLimits /
// requestMagicLink 셋째 인자 {ip}). 시계는 Deps.now로 고정해 모든 요청이 같은 창에 든다.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { createDbPort, q, type DbPort } from "../../../packages/db/src/index.js";
import {
  latestMagicLink,
  seedSimilarSites,
  seedSurveyFixture,
} from "../../../packages/db/src/testing/fixtures.js";
import { createLocalAuth } from "../../../packages/auth/src/index.js";
import { handle, rateLimitsFor, type Deps } from "../../../apps/web/src/server/api.js";
import { requestMagicLink } from "../../../apps/web/src/server/auth.js";
import { ROOT, run } from "../_support/sh.js";

const DB_URL = "postgres://tastefit_app:tastefit_app@127.0.0.1:54322/tastefit_m7rl";
const ENV = { DATABASE_URL_DIRECT: DB_URL, DATABASE_URL_POOLED: DB_URL, STACK_PROFILE: "native" };
const ORIGIN = "http://localhost:3000";
/** 고정 시계: UTC 자정·정시·정분 + 5초(KST 정오 무렵). 창 경계를 넘지 않는다. */
const CLOCK = Date.parse("2027-01-05T03:00:05Z");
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
async function call(
  jar: Jar,
  method: string,
  path: string,
  body?: unknown,
  extra: Record<string, string> = {},
): Promise<Res> {
  const h = new Headers({ origin: ORIGIN, "x-forwarded-for": "198.51.100.1", ...extra });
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
type View = {
  id: string;
  resultId: string | null;
  question: { seq: number; itemKey: string; items: string[] } | null;
};
const ip = (n: number) => ({ "x-forwarded-for": `203.0.113.${n}` });

/** 429 RATE_LIMITED + Retry-After(정수 1..windowS) = 본문 retryAfterS. */
function expectLimited(r: Res, windowS: number, tag: string): void {
  expect(r.status, `${tag} ${JSON.stringify(r.body)}`).toBe(429);
  const e = r.body.error as { code?: string; retryAfterS?: number } | undefined;
  expect(e?.code, tag).toBe("RATE_LIMITED");
  const ra = r.headers.get("retry-after");
  expect(ra, tag).toMatch(/^\d+$/);
  const n = Number(ra);
  expect(n, tag).toBeGreaterThanOrEqual(1);
  expect(n, tag).toBeLessThanOrEqual(windowS);
  expect(e?.retryAfterS, tag).toBe(n);
}
/** 한도 N회는 429가 아니고 N+1번째가 429. */
async function limitPlusOne(
  n: number,
  windowS: number,
  tag: string,
  send: (i: number) => Promise<Res>,
  ok?: (r: Res, i: number) => void | Promise<void>,
): Promise<void> {
  for (let i = 0; i < n; i++) {
    const r = await send(i);
    expect(r.status, `${tag} #${i + 1} ${JSON.stringify(r.body)}`).not.toBe(429);
    await ok?.(r, i);
  }
  expectLimited(await send(n), windowS, `${tag} #${n + 1}`);
}

async function surveyDone(jar: Jar, extra: Record<string, string> = {}): Promise<View> {
  let v = (await call(jar, "POST", "/api/surveys", { entry: "landing" }, extra))
    .body as unknown as View;
  while (v.question)
    v = (
      await call(
        jar,
        "POST",
        `/api/surveys/${v.id}/responses`,
        {
          seq: v.question.seq,
          itemKey: v.question.itemKey,
          shownItemIds: v.question.items,
          answer: "option",
          chosenItemId: v.question.items[0],
          latencyMs: 1500,
          clientTs: new Date(CLOCK).toISOString(),
        },
        extra,
      )
    ).body as unknown as View;
  return v;
}
let userSeq = 0;
/** 진단 완료·로그인·동의까지 마친 사용자(프로젝트 없음). */
async function user(extra: Record<string, string> = {}): Promise<{ jar: Jar; resultId: string }> {
  const jar = new Jar();
  const v = await surveyDone(jar, extra);
  const addr = `rl_${randomUUID().slice(0, 8)}@example.com`;
  // 매직링크 IP 한도(auth:day:ip)를 사용자마다 다른 IP로 피한다
  await requestMagicLink(
    deps,
    { email: addr, next: "/me", turnstileToken: "local-ok" },
    { ip: `192.0.2.${++userSeq}` },
  );
  const link = new URL(await latestMagicLink(db, addr));
  await call(jar, "GET", `${link.pathname}${link.search}`, undefined, extra);
  await call(
    jar,
    "POST",
    "/api/consents",
    {
      items: ["age_14", "terms", "privacy_notice"].map((docType) => ({
        docType,
        docVersion: "2026-11-16",
        agreed: true,
      })),
    },
    extra,
  );
  return { jar, resultId: String(v.resultId) };
}
const BRAND = {
  name: "온결 베이커리",
  description: "망원동에서 매일 아침 굽는 사워도우 빵집",
  primaryAction: "reserve",
};
const project = (u: { jar: Jar; resultId: string }, extra: Record<string, string> = {}) =>
  call(
    u.jar,
    "POST",
    "/api/projects",
    { resultId: u.resultId, purpose: "local_business", brand: BRAND, useSampleContent: false },
    extra,
  );

beforeAll(async () => {
  const up = await run("pnpm", ["-s", "db:native", "up"], ROOT);
  expect(up.code, up.out).toBe(0);
  const r = await run("pnpm", ["-s", "db:reset"], ROOT, ENV);
  expect(r.code, r.out).toBe(0);
  const s = await run("pnpm", ["-s", "db:seed"], ROOT, ENV);
  expect(s.code, s.out).toBe(0);
  db = createDbPort(DB_URL);
  await seedSurveyFixture(db);
  await seedSimilarSites(db);
  process.env.LLM_MODE = "mock";
  process.env.IP_HMAC_KEY = randomBytes(32).toString("base64url");
  deps = {
    db,
    webOrigin: ORIGIN,
    now: () => new Date(CLOCK),
    rateLimits: true,
    auth: createLocalAuth({ db, secret: randomBytes(32).toString("base64url"), webOrigin: ORIGIN }),
  };
}, 180_000);
afterAll(async () => {
  await db?.close();
});

describe("Deps.rateLimits 운영 조립(ASM-167)", () => {
  it("APP_ENV가 local이 아니면 항상 켜진다(production·staging·preview·test)", () => {
    for (const e of ["production", "staging", "preview", "test"])
      expect(rateLimitsFor(e), e).toBe(true);
    expect(rateLimitsFor(undefined)).toBe(true);
  });
});

describe("6.10.1 한도 + 1 → 429 RATE_LIMITED + Retry-After", () => {
  it("AC-06-19 같은 계정이 1분 안에 생성 요청 3회 → 3번째 429 RATE_LIMITED, Retry-After 1~60", async () => {
    const IP = ip(9);
    const u = await user(IP);
    const pid = String((await project(u, IP)).body.projectId);
    await limitPlusOne(
      2,
      60,
      "gen:min:u",
      async () => {
        const r = await call(
          u.jar,
          "POST",
          `/api/projects/${pid}/generations`,
          { kind: "initial" },
          { ...IP, "idempotency-key": `k_${randomUUID()}` },
        );
        if (r.status === 202)
          expect(
            (await call(u.jar, "POST", `/api/generations/${String(r.body.jobId)}/cancel`, {}, IP))
              .status,
          ).toBe(202);
        return r;
      },
      (r) => expect(r.status, JSON.stringify(r.body)).toBe(202),
    );
  });

  it("생성 요청 IP 5회/분(gen:min:ip): 계정 3개가 같은 IP에서 6번째 요청 → 429", async () => {
    const IP = ip(10);
    const users = [await user(IP), await user(IP), await user(IP)];
    const pids: string[] = [];
    for (const u of users) pids.push(String((await project(u, IP)).body.projectId));
    // 계정 한도(2회/분)에 걸리지 않게 u1·u1·u2·u2·u3 → 6번째 u3(계정 2번째)
    const order = [0, 0, 1, 1, 2, 2];
    await limitPlusOne(
      5,
      60,
      "gen:min:ip",
      async (i) => {
        const k = order[i] ?? 0;
        const u = users[k];
        if (!u) throw new Error("user");
        const r = await call(
          u.jar,
          "POST",
          `/api/projects/${pids[k] ?? ""}/generations`,
          { kind: "initial" },
          { ...IP, "idempotency-key": `k_${randomUUID()}` },
        );
        if (r.status === 202)
          expect(
            (await call(u.jar, "POST", `/api/generations/${String(r.body.jobId)}/cancel`, {}, IP))
              .status,
          ).toBe(202);
        return r;
      },
      (r) => expect(r.status, JSON.stringify(r.body)).toBe(202),
    );
  });

  it("진단 세션 생성 IP 20회/일(survey:day:ip)", async () => {
    await limitPlusOne(
      20,
      86_400,
      "survey:day:ip",
      () => call(new Jar(), "POST", "/api/surveys", { entry: "landing" }, ip(20)),
      (r) => expect([200, 201]).toContain(r.status),
    );
  });

  it("진단 응답 세션당 120회/분(resp:min:s): 같은 세션 121번째 → 429", async () => {
    const jar = new Jar();
    const v = (await call(jar, "POST", "/api/surveys", { entry: "landing" }, ip(21)))
      .body as unknown as View;
    const qn = v.question;
    expect(qn).not.toBeNull();
    // 같은 본문 재제출(멱등 처리)도 요청 수로 센다
    const body = {
      seq: qn?.seq,
      itemKey: qn?.itemKey,
      shownItemIds: qn?.items,
      answer: "option",
      chosenItemId: qn?.items[0],
      latencyMs: 1500,
      clientTs: new Date(CLOCK).toISOString(),
    };
    await limitPlusOne(120, 60, "resp:min:s", () =>
      call(jar, "POST", `/api/surveys/${v.id}/responses`, body, ip(21)),
    );
  });

  it("브리프 임시본 익명당 10회/시간(draft:hour:a)", async () => {
    const jar = new Jar();
    const v = await surveyDone(jar, ip(22));
    await limitPlusOne(
      10,
      3600,
      "draft:hour:a",
      () =>
        call(
          jar,
          "POST",
          "/api/brief-drafts",
          {
            resultId: v.resultId,
            purpose: "local_business",
            brand: BRAND,
            useSampleContent: false,
          },
          ip(22),
        ),
      (r) => expect(r.status, JSON.stringify(r.body)).toBe(201),
    );
  });

  it("내 데이터 내려받기 계정당 3회/일(meexp:day:u)", async () => {
    const u = await user(ip(23));
    await limitPlusOne(
      3,
      86_400,
      "meexp:day:u",
      () => call(u.jar, "GET", "/api/me/export", undefined, ip(23)),
      (r) => expect(r.status).toBe(200),
    );
  });

  it("프로젝트 생성 계정당 30회/일(proj:day:u): 동시 보유 한도(PROJECT_LIMIT)를 피하려고 만들 때마다 삭제", async () => {
    const u = await user(ip(24));
    await limitPlusOne(
      30,
      86_400,
      "proj:day:u",
      () => project(u, ip(24)),
      async (r) => {
        expect(r.status, JSON.stringify(r.body)).toBe(201);
        const del = await call(
          u.jar,
          "DELETE",
          `/api/projects/${String(r.body.projectId)}`,
          undefined,
          ip(24),
        );
        expect(del.status).toBe(204);
      },
    );
  });

  it("버전 저장 계정당 30회/분(ver:min:u): 소유 확인 전에 센다", async () => {
    const u = await user(ip(25));
    await limitPlusOne(30, 60, "ver:min:u", () =>
      call(
        u.jar,
        "POST",
        `/api/mockups/${randomUUID()}/versions`,
        {
          baseVersionId: randomUUID(),
          editState: {},
          trigger: "manual",
        },
        { ...ip(25), "idempotency-key": `k_${randomUUID()}` },
      ),
    );
  });

  it("내보내기 계정당 30회/시간(exp:hour:u): 소유 확인 전에 센다", async () => {
    const u = await user(ip(26));
    await limitPlusOne(30, 3600, "exp:hour:u", () =>
      call(
        u.jar,
        "POST",
        `/api/mockup-versions/${randomUUID()}/exports`,
        { format: "html_zip" },
        {
          ...ip(26),
          "idempotency-key": `k_${randomUUID()}`,
        },
      ),
    );
  });

  it("공유 생성·전환 계정당 30회/일(share:day:u)·익명당 30회/일(share:day:a)", async () => {
    const u = await user(ip(27));
    await limitPlusOne(
      30,
      86_400,
      "share:day:u",
      () =>
        call(u.jar, "POST", "/api/share", { targetType: "result", targetId: u.resultId }, ip(27)),
      (r) => expect([200, 201]).toContain(r.status),
    );
    const a = new Jar();
    const v = await surveyDone(a, ip(28));
    await limitPlusOne(
      30,
      86_400,
      "share:day:a",
      () => call(a, "POST", "/api/share", { targetType: "result", targetId: v.resultId }, ip(28)),
      (r) => expect([200, 201]).toContain(r.status),
    );
  });

  it("신고·문의·권리 요청은 한 키를 나눈다: 익명당 5회/시간(rep:hour:a)", async () => {
    const jar = new Jar();
    const v = await surveyDone(jar, ip(30));
    const sh = await call(
      jar,
      "POST",
      "/api/share",
      { targetType: "result", targetId: v.resultId },
      ip(30),
    );
    const shareId = String(sh.body.shareId);
    const sends = [
      () =>
        call(
          jar,
          "POST",
          "/api/support",
          {
            category: "bug",
            email: "a@example.com",
            body: "시작 버튼이 눌리지 않아요. 확인 부탁드려요",
            turnstileToken: "local-ok",
          },
          ip(30),
        ),
      () =>
        call(
          jar,
          "POST",
          `/api/share/${shareId}/report`,
          { reason: "other", details: "확인 부탁", turnstileToken: "local-ok" },
          ip(30),
        ),
      () =>
        call(
          jar,
          "POST",
          "/api/rights-requests",
          {
            type: "abuse_report",
            requesterEmail: "a@example.com",
            requesterRole: "other",
            details: "확인 부탁드립니다",
            turnstileToken: "local-ok",
          },
          ip(30),
        ),
    ];
    await limitPlusOne(5, 3600, "rep:hour:a", (i) => (sends[i % 3] ?? sends[0])!());
  });

  it("신고·문의·권리 요청 IP 10회/일(rep:day:ip): 익명 3명이 같은 IP에서 11번째 → 429", async () => {
    const IP = ip(31);
    const jars = [new Jar(), new Jar(), new Jar()];
    await limitPlusOne(
      10,
      86_400,
      "rep:day:ip",
      (i) =>
        call(
          jars[Math.floor(i / 5)] ?? new Jar(),
          "POST",
          "/api/support",
          {
            category: "other",
            email: "b@example.com",
            body: `문의 드립니다 번호 ${i} 확인 부탁`,
            turnstileToken: "local-ok",
          },
          IP,
        ),
      (r) => expect(r.status, JSON.stringify(r.body)).toBe(201),
    );
  });

  it("이벤트 익명당 120개/분(evt:min:a)", async () => {
    const jar = new Jar();
    await limitPlusOne(
      120,
      60,
      "evt:min:a",
      () =>
        call(
          jar,
          "POST",
          "/api/events",
          {
            events: [
              {
                eventId: randomUUID(),
                name: "landing_view",
                sessionId: "tab-1",
                device: "desktop",
                clientTs: new Date(CLOCK).toISOString(),
                props: { path: "/" },
              },
            ],
          },
          ip(32),
        ),
      (r) => expect(r.status).toBe(204),
    );
  });

  it("매직링크 IP 10회/일(auth:day:ip): 11번째 → RATE_LIMITED(retryAfterS 1..86400)", async () => {
    for (let i = 0; i < 10; i++)
      await requestMagicLink(
        deps,
        { email: `ml_${i}@example.com`, next: "/me", turnstileToken: "local-ok" },
        { ip: "203.0.113.40" },
      );
    const err = await requestMagicLink(
      deps,
      { email: "ml_x@example.com", next: "/me", turnstileToken: "local-ok" },
      { ip: "203.0.113.40" },
    ).then(
      () => null,
      (e: unknown) => e as { code?: string; details?: { retryAfterS?: number } },
    );
    expect(err?.code).toBe("RATE_LIMITED");
    const ra = Number(err?.details?.retryAfterS);
    expect(ra).toBeGreaterThanOrEqual(1);
    expect(ra).toBeLessThanOrEqual(86_400);
    // 다른 IP는 영향 없음
    await requestMagicLink(
      deps,
      { email: "ml_y@example.com", next: "/me", turnstileToken: "local-ok" },
      { ip: "203.0.113.41" },
    );
  });

  it("창이 지나면 다시 허용된다(진단 세션 IP 창 +1일)", async () => {
    const prev = deps.now;
    deps.now = () => new Date(CLOCK + 86_400_000);
    try {
      const r = await call(new Jar(), "POST", "/api/surveys", { entry: "landing" }, ip(20));
      expect([200, 201]).toContain(r.status);
    } finally {
      deps.now = prev;
    }
  });
});

describe("rate_limits 보관 48시간 카운터(6.10.1 키 형식)", () => {
  it("행 키는 6.10.1 키 접두사를 쓰고 IP 원문을 담지 않는다", async () => {
    const r = (await db.withService((tx) => q(tx, "select key from rate_limits", []))).rows.map(
      (x) => String(x.key),
    );
    for (const p of [
      "gen:min:ip:",
      "survey:day:ip:",
      "resp:min:s:",
      "draft:hour:a:",
      "meexp:day:u:",
      "proj:day:u:",
      "ver:min:u:",
      "exp:hour:u:",
      "share:day:u:",
      "share:day:a:",
      "rep:hour:a:",
      "rep:day:ip:",
      "evt:min:a:",
      "auth:day:ip:",
    ])
      expect(
        r.some((k) => k.startsWith(p)),
        p,
      ).toBe(true);
    expect(r.join("\n")).not.toMatch(/203\.0\.113\.|198\.51\.100\./);
  });
});
