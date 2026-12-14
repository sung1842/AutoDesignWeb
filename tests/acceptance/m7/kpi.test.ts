// M7 수용 테스트: KPI SQL(00장 8.5, AC-00-04·06·13)과 ADM-01 지표 API.
// 픽스처 = 사용자 10명 시나리오 + S-17 추가 4종(공유 열람자 3·비초대 진단 완료자 2·평가 변경 1·기간 경계 넘는 선택 1).
// 기대값은 SQL이 아니라 이 파일의 JS 참조 구현(8.5 정의를 그대로 옮김)으로 계산한다.
// 계약: ASSUMPTIONS ASM-178(kpi_* SQL 함수 이름·열, ev 뷰, /api/admin/metrics 응답, A1b·A2·A3 원천 함수).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { openPipe, type Jar, type Pipe } from "../_support/pipe.js";
import { adminJar } from "./helpers.js";

interface Ev {
  name: string;
  ts: string;
  anon: string;
  user: string | null;
  props: Record<string, unknown>;
  internal?: boolean;
}
const ADMIN = "kpi-admin@example.com";
const FROM = "2027-01-03T15:00:00Z"; // 2027-01-04 00:00 KST(월)
const TO = "2027-01-10T15:00:00Z"; // 2027-01-11 00:00 KST
const at = (day: number, h = 3) =>
  new Date(Date.parse(FROM) + day * 86_400_000 + h * 3_600_000).toISOString();
/** 시나리오 구성용 인덱스(비교 기준 아님): 0..n-1, i가 앞 n명 안인가. */
const upto = (n: number): number[] => Array.from({ length: n }, (_, j) => j);
const among = (i: number, n: number): boolean => upto(n).includes(i);
let P: Pipe;
let admin: Jar;
const EVENTS: Ev[] = [];
const LINKS: { anon: string; user: string }[] = [];
const INVITED = new Set<string>();

/** 사용자 10명 시나리오 + S-17 4종을 만든다(유저 id는 실제 users 행). */
async function buildFixture(): Promise<void> {
  const mkUser = async () => {
    const id = randomUUID();
    await P.rows("insert into auth.users (id, email, created_at) values ($1, $2, now())", [
      id,
      `kpi_${id.slice(0, 8)}@example.com`,
    ]);
    await P.rows("insert into users (id) values ($1)", [id]);
    return id;
  };
  await P.rows(
    "insert into invites (code, max_uses, expires_at) values ('KPIINV01', 100, now() + interval '30 days') on conflict do nothing",
    [],
  );
  for (const i of upto(10)) {
    const anon = randomUUID();
    const user = i < 7 ? await mkUser() : null;
    const add = (
      name: string,
      day: number,
      props: Record<string, unknown> = {},
      h = 3,
      asUser = false,
    ) => EVENTS.push({ name, ts: at(day, h), anon, user: asUser ? user : null, props });
    add("landing_view", 0);
    if (among(i, 9)) add("survey_start", 0, {}, 4);
    if (among(i, 8)) {
      add("survey_complete", 0, { duration_s: 120 + i * 10 }, 5);
      add("result_view", 0, { is_shared_view: false }, 6);
    }
    if (among(i, 4)) add("result_share", 1);
    if (among(i, 7)) add("login_prompt_view", 1, {}, 5);
    if (user) {
      LINKS.push({ anon, user });
      add("login_success", 1, {}, 6, true);
      if (among(i, 5)) {
        INVITED.add(user);
        await P.rows(
          "insert into invite_redemptions (code, user_id, redeemed_at) values ('KPIINV01', $1, now())",
          [user],
        );
      }
      if (among(i, 5)) {
        const job = randomUUID();
        add("generate_request", 2, { job_id: job }, 3, true);
        add(
          "generate_complete",
          2,
          {
            job_id: job,
            status: i === 4 ? "fallback" : i === 3 ? "partial" : "succeeded",
            first_shown_ms: 30_000 + i * 1000,
            duration_ms: 50_000 + i * 2000,
            cost_usd: 0.2 + i * 0.01,
          },
          4,
          true,
        );
        if (among(i, 3)) {
          const m = randomUUID();
          add("mockup_select", 3, { job_id: job, mockup_id: m }, 3, true);
          if (among(i, 2)) add("mockup_adopted", 4, { mockup_id: m, is_fallback: false }, 3, true);
          if (i === 0)
            add("adoption_followup_answer", 6, { mockup_id: m, answer: "deployed" }, 3, true);
        }
        if (i === 0) add("mockup_edit", 5, {}, 3, true);
      }
    }
    add("result_rating", 0, { result_id: `r-${i}`, score: 3 + (i % 3) }, 7);
    if (among(i, 6)) add("paywall_view", 3);
    if (among(i, 2)) add("paywall_interest", 3, {}, 4);
  }
  // S-17 ① 공유 열람자 3명(결과 보기만, is_shared_view=true)
  for (const anon of upto(3).map(() => randomUUID()))
    EVENTS.push({
      name: "result_view",
      ts: at(2),
      anon,
      user: null,
      props: { is_shared_view: true },
    });
  // S-17 ② 비초대 진단 완료자 2명(로그인했지만 초대 없음, 생성 시도 없음)
  for (const anon of upto(2).map(() => randomUUID())) {
    const user = await mkUser();
    LINKS.push({ anon, user });
    for (const [n, h] of [
      ["landing_view", 1],
      ["survey_start", 2],
      ["survey_complete", 3],
      ["result_view", 4],
      ["login_prompt_view", 5],
    ] as const)
      EVENTS.push({
        name: n,
        ts: at(1, h),
        anon,
        user: null,
        props:
          n === "survey_complete"
            ? { duration_s: 200 }
            : n === "result_view"
              ? { is_shared_view: false }
              : {},
      });
    EVENTS.push({ name: "login_success", ts: at(1, 6), anon, user, props: {} });
  }
  // S-17 ③ 평가를 바꾼 사용자 1명(같은 result_id 마지막 평가만)
  const ra = randomUUID();
  EVENTS.push({
    name: "result_rating",
    ts: at(1, 1),
    anon: ra,
    user: null,
    props: { result_id: "r-change", score: 2 },
  });
  EVENTS.push({
    name: "result_rating",
    ts: at(1, 2),
    anon: ra,
    user: null,
    props: { result_id: "r-change", score: 5 },
  });
  // S-17 ④ 기간 경계를 넘는 선택 1건(기간 마지막 날 완료 → 다음 기간에 선택, 7일 코호트 안)
  const bu = LINKS[0]?.user ?? null;
  const ba = LINKS[0]?.anon ?? randomUUID();
  const bj = randomUUID();
  EVENTS.push({
    name: "generate_complete",
    ts: at(6, 20),
    anon: ba,
    user: bu,
    props: {
      job_id: bj,
      status: "succeeded",
      first_shown_ms: 40_000,
      duration_ms: 58_000,
      cost_usd: 0.25,
    },
  });
  EVENTS.push({
    name: "mockup_select",
    ts: at(8, 2),
    anon: ba,
    user: bu,
    props: { job_id: bj, mockup_id: randomUUID() },
  });
  // 내부 계정 이벤트(제외 대상)
  EVENTS.push({
    name: "landing_view",
    ts: at(0),
    anon: randomUUID(),
    user: null,
    props: {},
    internal: true,
  });

  for (const l of LINKS)
    await P.rows(
      "insert into identity_links (anon_id, user_id, linked_at) values ($1, $2, now())",
      [l.anon, l.user],
    );
  for (const e of EVENTS)
    await P.rows(
      `insert into events (event_id, name, ts, anon_id, user_id, session_id, source, app_version, taxonomy_version, device, is_internal, props)
       values ($1, $2, $3, $4, $5, 'kpi', 'client', 't', 't', 'desktop', $6, $7)`,
      [randomUUID(), e.name, e.ts, e.anon, e.user, e.internal ?? false, JSON.stringify(e.props)],
    );
}

// ---- JS 참조 구현(8.5) ----
const linkOf = (anon: string) => LINKS.find((l) => l.anon === anon)?.user ?? null;
const ev = () =>
  EVENTS.filter((e) => !e.internal).map((e) => ({
    ...e,
    actor: e.user ?? linkOf(e.anon) ?? e.anon,
  }));
const inRange = (e: { ts: string }) => e.ts >= FROM && e.ts < TO;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return null;
  const k = (s.length - 1) * 0.5;
  const lo = Math.floor(k);
  const hi = Math.ceil(k);
  return (s[lo] ?? 0) + ((s[hi] ?? 0) - (s[lo] ?? 0)) * (k - lo);
};
function refFunnel(beta: boolean) {
  const by = new Map<string, Set<string>>();
  for (const e of ev().filter(inRange)) {
    const tag =
      e.name === "result_view" ? (e.props.is_shared_view ? "shared_view" : "result") : e.name;
    by.set(e.actor, (by.get(e.actor) ?? new Set()).add(tag));
  }
  const S = [...by.entries()];
  const rate = (num: string, den: string, invitedOnly = false) =>
    avg(
      S.filter(([a, s]) => s.has(den) && (!invitedOnly || !beta || INVITED.has(a))).map(([, s]) =>
        s.has(num) ? 1 : 0,
      ),
    );
  return {
    f1_start_rate: rate("survey_start", "landing_view"),
    f2_complete_rate: rate("survey_complete", "survey_start"),
    f5_share_rate: rate("result_share", "result"),
    f6_login_rate: rate("login_success", "login_prompt_view", true),
    f7_generate_rate: rate("generate_request", "result", true),
  };
}
function refQuality() {
  const g = ev().filter((e) => inRange(e) && e.name === "generate_complete");
  return {
    q5_success: avg(
      g.map((e) => (["succeeded", "partial"].includes(String(e.props.status)) ? 1 : 0)),
    ),
    q6_full3: avg(g.map((e) => (e.props.status === "succeeded" ? 1 : 0))),
    first_p50_ms: median(g.map((e) => Number(e.props.first_shown_ms))),
    g5_fail: avg(g.map((e) => (e.props.status === "failed" ? 1 : 0))),
    p50_ms: median(g.map((e) => Number(e.props.duration_ms))),
    max_cost: Math.max(...g.map((e) => Number(e.props.cost_usd))),
  };
}
function refF4() {
  const last = new Map<string, { ts: string; score: number }>();
  for (const e of ev().filter((x) => inRange(x) && x.name === "result_rating")) {
    const k = String(e.props.result_id);
    const prev = last.get(k);
    if (!prev || e.ts > prev.ts) last.set(k, { ts: e.ts, score: Number(e.props.score) });
  }
  const s = [...last.values()].map((x) => x.score);
  return { f4_top2: avg(s.map((x) => ([4, 5].includes(x) ? 1 : 0))), f4_mean: avg(s) };
}
function refF8F9() {
  const all = ev();
  const done = all.filter(
    (e) =>
      inRange(e) &&
      e.name === "generate_complete" &&
      ["succeeded", "partial", "fallback"].includes(String(e.props.status)),
  );
  const f8 = avg(
    done.map((d) =>
      all.some(
        (m) =>
          m.name === "mockup_select" &&
          m.props.job_id === d.props.job_id &&
          m.ts >= d.ts &&
          Date.parse(m.ts) < Date.parse(d.ts) + 7 * 86_400_000,
      )
        ? 1
        : 0,
    ),
  );
  const ad = new Set(
    all
      .filter((e) => inRange(e) && e.name === "mockup_adopted")
      .map((e) => String(e.props.mockup_id)),
  );
  const se = new Set(
    all
      .filter((e) => inRange(e) && e.name === "mockup_select")
      .map((e) => String(e.props.mockup_id)),
  );
  return { f8, f9: se.size ? ad.size / se.size : null };
}
function refA7() {
  const r = ev().filter(inRange);
  const v = new Set(r.filter((e) => e.name === "paywall_view").map((e) => e.actor));
  const i = new Set(r.filter((e) => e.name === "paywall_interest").map((e) => e.actor));
  return { a7_interest: v.size ? i.size / v.size : null };
}
function refWam() {
  const ad = ev().filter((e) => e.name === "mockup_adopted");
  return {
    wam: new Set(ad.map((e) => String(e.props.mockup_id))).size,
    wam_fallback: new Set(
      ad.filter((e) => e.props.is_fallback).map((e) => String(e.props.mockup_id)),
    ).size,
  };
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const close = (got: unknown, want: number | null, tag: string) => {
  if (want === null) expect(got, tag).toBeNull();
  else expect(num(got), tag).toBeCloseTo(want, 6);
};
const one = async (sql: string, p: unknown[] = []) => (await P.rows(sql, p))[0] ?? {};

beforeAll(async () => {
  P = await openPipe("tastefit_m7kpi");
  P.deps.adminEmails = ADMIN;
  admin = await adminJar(P, ADMIN);
  await buildFixture();
}, 600_000);
afterAll(async () => {
  await P?.close();
});

describe("00장 8.5 KPI 쿼리 = 정의(AC-00-13)", () => {
  it("AC-00-13 퍼널 F1·F2·F5·F6·F7(베타 off·on, 공유 열람 제외, 비초대자 분모 제외)", async () => {
    for (const beta of [false, true]) {
      const got = await one("select * from kpi_funnel($1::timestamptz, $2::timestamptz, $3)", [
        FROM,
        TO,
        beta,
      ]);
      const want = refFunnel(beta);
      for (const [k, v] of Object.entries(want)) close(got[k], v, `beta=${beta} ${k}`);
    }
  });
  it("AC-00-13 F3 진단 소요 중앙값·F4 마지막 평가만·F8 7일 코호트(경계 넘는 선택 포함)·F9", async () => {
    const f3 = await one("select kpi_f3($1::timestamptz, $2::timestamptz) as v", [FROM, TO]);
    close(
      f3.v,
      median(
        ev()
          .filter((e) => inRange(e) && e.name === "survey_complete")
          .map((e) => Number(e.props.duration_s)),
      ),
      "f3",
    );
    const f4 = await one("select * from kpi_f4($1::timestamptz, $2::timestamptz)", [FROM, TO]);
    for (const [k, v] of Object.entries(refF4())) close(f4[k], v, k);
    const f89 = await one("select * from kpi_f8_f9($1::timestamptz, $2::timestamptz)", [FROM, TO]);
    for (const [k, v] of Object.entries(refF8F9())) close(f89[k], v, k);
  });
  it("AC-00-13 생성 품질 Q5·Q6·GR-4·GR-5·비용, North Star WAM, A7, 내부 계정 제외", async () => {
    const qg = await one("select * from kpi_quality($1::timestamptz, $2::timestamptz)", [FROM, TO]);
    for (const [k, v] of Object.entries(refQuality())) close(qg[k], v, k);
    const w = await P.rows("select * from kpi_wam()", []);
    const sum = (k: string) => w.reduce((a, r) => a + Number(r[k] ?? 0), 0);
    expect(sum("wam")).toBe(refWam().wam);
    expect(sum("wam_fallback")).toBe(refWam().wam_fallback);
    const a7 = await one("select * from kpi_a7($1::timestamptz, $2::timestamptz)", [FROM, TO]);
    close(a7.a7_interest, refA7().a7_interest, "a7");
    const internal = await one("select count(*)::int n from ev where is_internal", []);
    expect(Number(internal.n)).toBe(0);
  });
});

describe("지표 원천(AC-00-04)·ADM-01(AC-00-06)", () => {
  it("AC-00-04 A1·A4~A7은 events만으로(kpi_* 함수가 events·ev 외 사용자 테이블을 읽지 않음), A1b·A2·A3은 eval_judgments·블라인드 리포트로 계산", async () => {
    const defs = await P.rows(
      "select p.proname, pg_get_functiondef(p.oid) def from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'kpi\\_%'",
      [],
    );
    const names = defs.map((d) => String(d.proname));
    for (const f of [
      "kpi_funnel",
      "kpi_f3",
      "kpi_f4",
      "kpi_f8_f9",
      "kpi_quality",
      "kpi_wam",
      "kpi_a5",
      "kpi_a7",
      "kpi_f11",
      "kpi_blind",
    ])
      expect(names, f).toContain(f);
    for (const d of defs.filter((x) => !["kpi_a5", "kpi_blind"].includes(String(x.proname))))
      expect(String(d.def), String(d.proname)).not.toMatch(
        /\b(generation_jobs|candidates|mockup_versions|projects|survey_answers)\b/,
      );
    const blind = String(defs.find((d) => d.proname === "kpi_blind")?.def ?? "");
    expect(blind).toMatch(/eval_judgments/);
    const r = await P.rows("select * from kpi_blind('P-2')", []);
    expect(Array.isArray(r)).toBe(true);
  });
  it("AC-00-06 GET /api/admin/metrics?from&to → §6.1~6.4 지표의 일·주 단위 값이 §8.5 SQL 결과와 일치", async () => {
    const r = await P.call(
      admin,
      "GET",
      `/api/admin/metrics?from=${encodeURIComponent(FROM)}&to=${encodeURIComponent(TO)}`,
    );
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const body = r.body as {
      daily: Record<string, unknown>[];
      weekly: Record<string, unknown>[];
      totals: Record<string, unknown>;
    };
    expect(body.daily.length).toBe(7);
    expect(body.weekly.length).toBeGreaterThanOrEqual(1);
    const want = { ...refFunnel(false), ...refF4(), ...refF8F9(), ...refQuality(), ...refA7() };
    for (const [k, v] of Object.entries(want)) close(body.totals[k], v, `totals.${k}`);
    for (const k of ["wam", "f1_start_rate", "q5_success", "a7_interest"]) {
      expect(body.daily[0], k).toHaveProperty(k);
      expect(body.weekly[0], k).toHaveProperty(k);
    }
  });
});
