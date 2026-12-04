// M7 수용 테스트: ingest CLI 접근 규칙(05장 5.4.1·AC-05-05~08·13, 08장 8.1.4·AC-08-01~05·07·07a·08, 06장 6.11.6).
// 외부 네트워크 0: 모든 요청은 주입한 목 네트워크(NetPort)로만 간다(Playwright 요청도 context.route → NetPort).
// 계약: ASSUMPTIONS ASM-175(apps/ingest 위치, capture(url, deps) 시그니처, 결과 형태, compliance 버킷 검사 함수).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createDbPort, q, type DbPort } from "../../../packages/db/src/index.js";
import { ROOT, run } from "../_support/sh.js";

interface NetRes {
  status: number;
  headers: Record<string, string>;
  body: string;
}
interface NetCall {
  url: string;
  method: string;
  userAgent: string;
  at: number;
  kind: "robots" | "tdmrep" | "document" | "subresource";
}
interface CaptureResult {
  status: "ok" | "rejected";
  rejectReason: string | null;
  tdmReserved: boolean;
  features: Record<string, number> | null;
  l1: number[] | null;
  screenshots: number;
}
interface IngestMod {
  capture: (
    url: string,
    deps: {
      db: DbPort;
      net: (
        url: string,
        init: { method: string; headers: Record<string, string> },
      ) => Promise<NetRes>;
      now?: () => number;
      sleep?: (ms: number) => Promise<void>;
      pages?: number;
    },
  ) => Promise<CaptureResult>;
  captureMany: (
    urls: string[],
    deps: Parameters<IngestMod["capture"]>[1],
  ) => Promise<CaptureResult[]>;
}
interface ComplianceMod {
  checkBuckets: (buckets: { name: string; public: boolean }[]) => {
    ok: boolean;
    problems: string[];
  };
}

/** 05장 AC-05-13 본문 수치(thresholds·7.12.1 사양 상수 표 밖, ASM-180). */
const AC_05_13 = { axisAbsMax: 0.03, featureRelMax: 0.05 } as const;
const DB_URL = "postgres://tastefit_app:tastefit_app@127.0.0.1:54322/tastefit_m7ingest";
const ENV = { DATABASE_URL_DIRECT: DB_URL, DATABASE_URL_POOLED: DB_URL, STACK_PROFILE: "native" };
let db: DbPort;
let I: IngestMod;
const HTML = (extra = "") =>
  `<!doctype html><html lang="ko"><head><meta charset="utf-8">${extra}<title>t</title></head>` +
  `<body style="font-family:sans-serif;background:#fff;color:#111"><header style="height:64px">로고</header>` +
  `<main><h1 style="font-size:48px">안녕하세요</h1><p style="font-size:16px">${"본문 ".repeat(80)}</p>` +
  `<a href="#" style="background:#1F2A44;color:#fff;padding:12px 24px">시작하기</a></main></body></html>`;

/** 도메인별 픽스처 응답 + 호출 기록. 가상 시계(sleep이 시계를 민다). */
function fixtureNet(sites: Record<string, Record<string, NetRes>>) {
  const calls: NetCall[] = [];
  let clock = 1_000_000;
  const net = async (url: string, init: { method: string; headers: Record<string, string> }) => {
    const u = new URL(url);
    const kind: NetCall["kind"] =
      u.pathname === "/robots.txt"
        ? "robots"
        : u.pathname === "/.well-known/tdmrep.json"
          ? "tdmrep"
          : u.pathname === "/"
            ? "document"
            : "subresource";
    calls.push({
      url,
      method: init.method,
      userAgent: init.headers["user-agent"] ?? "",
      at: clock,
      kind,
    });
    const r = sites[u.hostname]?.[u.pathname];
    return r ?? { status: 404, headers: {}, body: "" };
  };
  return { net, calls, now: () => clock, sleep: async (ms: number) => void (clock += ms) };
}
const ok = (body: string, headers: Record<string, string> = {}): NetRes => ({
  status: 200,
  headers: { "content-type": "text/html; charset=utf-8", ...headers },
  body,
});
async function source(domain: string, status = "active"): Promise<void> {
  await db.withService((tx) =>
    q(
      tx,
      `insert into sources (source_id, kind, name, tier, url_pattern, access_method, tos_allows_automated, robots_allows, rate_limit_rps, stores_screenshot, status)
       values ($1, 'origin_site', $2, 'T2', $3, 'extract', 'unknown', 'unknown', 0.2, true, $4)
       on conflict (source_id) do update set status = excluded.status`,
      [`site:${domain}`, domain, `^https://${domain.replace(/\./g, "\\.")}/`, status],
    ),
  );
}

beforeAll(async () => {
  const up = await run("pnpm", ["-s", "db:native", "up"], ROOT);
  expect(up.code, up.out).toBe(0);
  const r = await run("pnpm", ["-s", "db:reset"], ROOT, ENV);
  expect(r.code, r.out).toBe(0);
  db = createDbPort(DB_URL);
  I = (await import("../../../apps/ingest/src/index.js")) as unknown as IngestMod;
}, 180_000);
afterAll(async () => {
  await db?.close();
});

describe("소스 허용 목록(AC-08-01, AC-05-07)", () => {
  it("AC-08-01 · AC-05-07 sources에 없거나 status ∈ {manual_only, blocked, excluded}인 대상 → 예외, 네트워크 요청 0건", async () => {
    await source("manual.example", "manual_only");
    await source("blocked.example", "blocked");
    await source("excluded.example", "excluded");
    for (const d of ["unknown.example", "manual.example", "blocked.example", "excluded.example"]) {
      const f = fixtureNet({ [d]: { "/": ok(HTML()) } });
      await expect(I.capture(`https://${d}/`, { db, ...f }), d).rejects.toThrow();
      expect(f.calls, d).toEqual([]);
    }
  });
  it("6.11.6 https·443 이외, excluded_domains 일치 → 요청 0건", async () => {
    await source("optout.example");
    await db.withService((tx) =>
      q(
        tx,
        "insert into excluded_domains (domain, reason) values ('optout.example', 'optout') on conflict do nothing",
        [],
      ),
    );
    const f = fixtureNet({ "optout.example": { "/": ok(HTML()) } });
    await expect(I.capture("https://optout.example/", { db, ...f })).rejects.toThrow();
    await expect(I.capture("http://site-a.example/", { db, ...f })).rejects.toThrow();
    expect(f.calls).toEqual([]);
  });
});

describe("robots·TDM·차단(AC-05-05·06·07a, AC-08-02·03·04)", () => {
  it("AC-05-05 · AC-08-02 robots Disallow:/(TasteFitBot 또는 *) → 문서 요청 0건, rejected/robots_disallow", async () => {
    for (const [d, robots] of [
      ["r1.example", "User-agent: TasteFitBot\nDisallow: /\n"],
      ["r2.example", "User-agent: *\nDisallow: /\n"],
    ] as const) {
      await source(d);
      const f = fixtureNet({
        [d]: {
          "/robots.txt": { status: 200, headers: { "content-type": "text/plain" }, body: robots },
          "/": ok(HTML()),
        },
      });
      const r = await I.capture(`https://${d}/`, { db, ...f });
      expect(r.status, d).toBe("rejected");
      expect(r.rejectReason, d).toBe("robots_disallow");
      expect(
        f.calls.filter((c) => c.kind === "document"),
        d,
      ).toEqual([]);
    }
  });
  it("AC-05-07a · AC-08-02 robots.txt 5xx → 요청 0건(문서), robots_5xx", async () => {
    await source("r5.example");
    const f = fixtureNet({
      "r5.example": { "/robots.txt": { status: 503, headers: {}, body: "" }, "/": ok(HTML()) },
    });
    const r = await I.capture("https://r5.example/", { db, ...f });
    expect(r.rejectReason).toBe("robots_5xx");
    expect(f.calls.filter((c) => c.kind === "document")).toEqual([]);
  });
  it("AC-05-07a · AC-08-03 tdm-reservation 헤더·tdmrep.json·noai 메타 → 추출·스크린샷 0, tdm_reserved, 소스 blocked", async () => {
    const cases: [string, Record<string, NetRes>][] = [
      ["t1.example", { "/": ok(HTML(), { "tdm-reservation": "1" }) }],
      [
        "t2.example",
        {
          "/.well-known/tdmrep.json": {
            status: 200,
            headers: { "content-type": "application/json" },
            body: JSON.stringify([{ location: "/", "tdm-reservation": 1 }]),
          },
          "/": ok(HTML()),
        },
      ],
      ["t3.example", { "/": ok(HTML('<meta name="robots" content="noai">')) }],
    ];
    for (const [d, site] of cases) {
      await source(d);
      const f = fixtureNet({ [d]: site });
      const r = await I.capture(`https://${d}/`, { db, ...f });
      expect(r.rejectReason, d).toBe("tdm_reserved");
      expect(r.tdmReserved, d).toBe(true);
      expect(r.features, d).toBeNull();
      expect(r.screenshots, d).toBe(0);
      const s = (
        await db.withService((tx) =>
          q(tx, "select status, tdm_reserved from sources where source_id = $1", [`site:${d}`]),
        )
      ).rows[0];
      expect(s?.status, d).toBe("blocked");
      expect(s?.tdm_reserved, d).toBe(true);
    }
  });
  it("AC-05-06 · AC-08-04 403·429 → 문서 요청 1건뿐(재시도 0), rejected/blocked_429_403, 소스 blocked + 사유", async () => {
    for (const [d, st] of [
      ["b403.example", 403],
      ["b429.example", 429],
    ] as const) {
      await source(d);
      const f = fixtureNet({ [d]: { "/": { status: st, headers: {}, body: "" } } });
      const r = await I.capture(`https://${d}/`, { db, ...f });
      expect(r.rejectReason, d).toBe("blocked_429_403");
      expect(f.calls.filter((c) => c.kind === "document").length, d).toBe(1);
      const s = (
        await db.withService((tx) =>
          q(tx, "select status, note from sources where source_id = $1", [`site:${d}`]),
        )
      ).rows[0];
      expect(s?.status, d).toBe("blocked");
      expect(String(s?.note ?? ""), d).toMatch(/40[3]|429/);
    }
  });
});

describe("요청 예절·결정성(AC-05-08, AC-08-05, AC-05-13)", () => {
  it("AC-05-08 · AC-08-05 모든 요청 UA 형식, 같은 도메인 문서 요청 간격 ≥ 5,000ms, MVP 사이트당 페이지 1건·상한 설정 ≤ 3건", async () => {
    await source("polite.example");
    const site = {
      "/": ok(HTML()),
      "/about": ok(HTML()),
      "/work": ok(HTML()),
      "/blog": ok(HTML()),
    };
    const f = fixtureNet({ "polite.example": site });
    await I.captureMany(["https://polite.example/", "https://polite.example/"], { db, ...f });
    for (const c of f.calls)
      expect(c.userAgent).toMatch(/^TasteFitBot\/1\.0 \(\+https:\/\/[^)]+\/sources\)$/);
    const docs = f.calls.filter(
      (c) =>
        c.kind === "document" || (c.kind === "subresource" && /\/(about|work|blog)$/.test(c.url)),
    );
    for (let i = 1; i < docs.length; i++)
      expect((docs[i]?.at ?? 0) - (docs[i - 1]?.at ?? 0)).toBeGreaterThanOrEqual(5000);
    const g = fixtureNet({ "polite.example": site });
    await I.capture("https://polite.example/", { db, ...g });
    expect(g.calls.filter((c) => c.kind === "document").length).toBe(1);
    const h = fixtureNet({ "polite.example": site });
    await I.capture("https://polite.example/", { db, ...h, pages: 9 });
    const pageReqs = h.calls.filter(
      (c) => c.kind === "document" || /\/(about|work|blog)$/.test(c.url),
    );
    // 후보 4쪽(홈+3) 중 상한 3쪽만(5.4.1·8.1.4)
    expect(pageReqs.length).toBe(3);
  });

  it("AC-05-13 같은 픽스처를 두 번 캡처하면 축 차이 ≤ 0.03, 수치 특징 상대 차이 ≤ 5%", async () => {
    await source("same.example");
    const a = await I.capture("https://same.example/", {
      db,
      ...fixtureNet({ "same.example": { "/": ok(HTML()) } }),
    });
    const b = await I.capture("https://same.example/", {
      db,
      ...fixtureNet({ "same.example": { "/": ok(HTML()) } }),
    });
    expect(a.status).toBe("ok");
    expect(a.l1?.length).toBe(5);
    for (const [i, x] of (a.l1 ?? []).entries())
      expect(Math.abs(x - (b.l1?.[i] ?? 0))).toBeLessThanOrEqual(AC_05_13.axisAbsMax);
    for (const [k, v] of Object.entries(a.features ?? {})) {
      const w = b.features?.[k] ?? 0;
      const rel = Math.abs(v - w) / Math.max(Math.abs(v), 1e-9);
      expect(rel, k).toBeLessThanOrEqual(AC_05_13.featureRelMax);
    }
  });
});

describe("저장 금지·격리(AC-08-07, AC-08-07a, AC-05-09·AC-08-08)", () => {
  it("AC-08-07 reference_* 테이블에 본문 텍스트·HTML 원문·이미지 파일 컬럼 0", async () => {
    const cols = (
      await db.withService((tx) =>
        q(
          tx,
          "select table_name, column_name, data_type from information_schema.columns where table_schema = 'public' and table_name like 'reference\\_%'",
          [],
        ),
      )
    ).rows;
    expect(cols.length).toBeGreaterThan(0);
    const bad = cols.filter(
      (c) =>
        /(html|body|text_raw|content|image|bytes|blob|svg|font)/i.test(String(c.column_name)) ||
        c.data_type === "bytea",
    );
    expect(bad).toEqual([]);
  });
  it("AC-08-07a 트렌드 집계 모듈이 사용자 데이터 테이블을 참조하지 않는다", () => {
    const dir = join(ROOT, "apps/ingest/src/trend");
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.ts$/.test(n)) files.push(p);
      }
    };
    walk(dir);
    expect(files.length).toBeGreaterThan(0);
    for (const f of files)
      expect(readFileSync(f, "utf8"), f).not.toMatch(
        /\b(survey_answers|events|generation_jobs|candidates|mockup_versions)\b/,
      );
  });
  it("AC-05-09 · AC-08-08 compliance 검사: ref-screenshots가 public이면 실패, 6.6 공개 열과 같으면 통과", async () => {
    const C = (await import("../../../scripts/compliance/check.js")) as unknown as ComplianceMod;
    const good = [
      { name: "survey-assets", public: true },
      ...[
        "renders",
        "exports",
        "ref-screenshots",
        "llm-payloads",
        "eval-artifacts",
        "abuse-evidence",
      ].map((name) => ({ name, public: false })),
    ];
    expect(C.checkBuckets(good).ok).toBe(true);
    const bad = good.map((b) => (b.name === "ref-screenshots" ? { ...b, public: true } : b));
    const r = C.checkBuckets(bad);
    expect(r.ok).toBe(false);
    expect(r.problems.join("\n")).toContain("ref-screenshots");
  });
});
