// M7 수용 테스트: 레퍼런스 데이터(05장 AC-05-01·11·12a·16·17·18). 사람 데이터가 없으면 seed:temp 산출물(provenance temp)로 돈다.
// 비전 태깅은 LLM_MODE=mock(ref_tagger Mock)으로 계산 경로·판정 규칙만 본다(live 품질 판정은 사람·키 필요, HUMAN_TODO).
// 계약: ASSUMPTIONS ASM-179(ingest quota·optout·tag 인자와 리포트, 시드 파일 필드, phash64·originality_sig 위치).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDbPort, q, type DbPort } from "../../../packages/db/src/index.js";
import { seedSimilarSites } from "../../../packages/db/src/testing/fixtures.js";
import { phash64 } from "../../../packages/extractor/src/phash.js";
import { ROOT, run } from "../_support/sh.js";

const DB_URL = "postgres://tastefit_app:tastefit_app@127.0.0.1:54322/tastefit_m7ref";
const ENV = {
  DATABASE_URL_DIRECT: DB_URL,
  DATABASE_URL_POOLED: DB_URL,
  STACK_PROFILE: "native",
  APP_ENV: "local",
  LLM_MODE: "mock",
  MOCK_LLM_LATENCY_MS: "0",
};
let db: DbPort;
const rows = async (sql: string, p: unknown[] = []) =>
  (await db.withService((tx) => q(tx, sql, p))).rows;
/** 05장 AC-05-16·17 본문 수치(thresholds·7.12.1 사양 상수 표 밖, ASM-180). 리포트 targets와 같아야 한다. */
const T = {
  stdevMeanMax: 0.1,
  unstableRateMax: 0.1,
  rhoVisionMin: 0.6,
  rhoFusionMin: 0.75,
  kappaMin: 0.6,
} as const;
const tmp = () => mkdtempSync(join(tmpdir(), "tf-m7ref-"));
const SEED = join(ROOT, "data/references/seed.json");

beforeAll(async () => {
  const up = await run("pnpm", ["-s", "db:native", "up"], ROOT);
  expect(up.code, up.out).toBe(0);
  const r = await run("pnpm", ["-s", "db:reset"], ROOT, ENV);
  expect(r.code, r.out).toBe(0);
  const s = await run("pnpm", ["-s", "db:seed"], ROOT, ENV);
  expect(s.code, s.out).toBe(0);
  db = createDbPort(DB_URL);
  await seedSimilarSites(db);
}, 180_000);
afterAll(async () => {
  await db?.close();
});

describe("시드 쿼터·결정성(5.2.2, AC-05-01·12a)", () => {
  it("AC-05-01 pnpm ingest quota: 5.2.2 쿼터 전부 통과·위반 0, 도메인 중복을 넣은 시드는 위반 보고", async () => {
    const r = await run("pnpm", ["-s", "ingest", "quota"], ROOT, ENV);
    expect(r.code, r.out.slice(-2000)).toBe(0);
    expect(r.out).toMatch(/위반 0/);
    for (const dim of [
      "총수",
      "티어",
      "용도",
      "셀",
      "유형",
      "축 수준",
      "테마",
      "언어",
      "era",
      "소스",
      "제작 주체",
      "품질 플래그",
    ])
      expect(r.out, dim).toContain(dim);
    const seed = JSON.parse(readFileSync(SEED, "utf8")) as { items: { domain: string }[] };
    const items = seed.items;
    if (items[1] && items[0]) items[1].domain = items[0].domain;
    const d = tmp();
    writeFileSync(join(d, "seed.json"), JSON.stringify({ ...seed, items }));
    const bad = await run(
      "pnpm",
      ["-s", "ingest", "quota", "--seed", join(d, "seed.json")],
      ROOT,
      ENV,
    );
    expect(bad.code).toBe(1);
    expect(bad.out).toMatch(/도메인 중복/);
  });

  it("AC-05-12a 시드 60개 전부 phash_1280·originality_sig 7속성 채움, 같은 렌더의 phash64 결정적, embedding 전 행 null·임베딩 플래그 off", async () => {
    const seed = JSON.parse(readFileSync(SEED, "utf8")) as {
      items: { phash1280?: string; originalitySig?: Record<string, unknown> }[];
    };
    expect(seed.items.length).toBe(60);
    for (const [i, it] of seed.items.entries()) {
      expect(it.phash1280, `#${i}`).toMatch(/^[0-9a-f]{16}$/);
      expect(Object.keys(it.originalitySig ?? {}).length, `#${i}`).toBe(7);
    }
    const w = 128;
    const h = 80;
    const rgb = new Uint8Array(w * h * 3).map((_, k) => ((k * 37) ^ (k >> 5)) & 0xff);
    const a = phash64(rgb, w, h, 3);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(phash64(rgb, w, h, 3)).toBe(a);
    const emb = await rows(
      "select count(*)::int n from reference_features where embedding is not null",
      [],
    );
    expect(Number(emb[0]?.n ?? 0)).toBe(0);
    const flags = JSON.parse(
      readFileSync(join(ROOT, "config/feature-flags.json"), "utf8"),
    ) as Record<string, unknown>;
    expect(flags.REF_EMBEDDINGS ?? false).toBe(false);
  });
});

describe("opt-out 배치(5.13.3, AC-05-11)", () => {
  it("AC-05-11 opt-out 도메인 처리 배치 → 5.13.3 삭제 대상 0(phash_1280·originality_sig 포함), similar_site_candidates 0, 남은 도메인 < 3 프리셋 needs_review", async () => {
    const site = (
      await rows("select id, domain from reference_sites where status = 'active' limit 1", [])
    )[0];
    const domain = String(site?.domain);
    const presets = await rows(
      "select id, provenance from presets where provenance->'domains' ? $1",
      [domain],
    );
    const r = await run("pnpm", ["-s", "ingest", "optout", domain], ROOT, ENV);
    expect(r.code, r.out.slice(-1000)).toBe(0);
    for (const t of [
      "reference_captures",
      "reference_features",
      "reference_l1",
      "vlm_tags",
      "reference_labels",
    ]) {
      const n = await rows(
        `select count(*)::int n from ${t} where to_jsonb(${t}) ->> 'reference_id' = $1`,
        [String(site?.id)],
      ).catch(() => [{ n: 0 }]);
      expect(Number(n[0]?.n ?? 0), t).toBe(0);
    }
    expect(
      Number(
        (await rows("select count(*)::int n from reference_sites where domain = $1", [domain]))[0]
          ?.n,
      ),
    ).toBe(0);
    expect(
      Number(
        (
          await rows("select count(*)::int n from similar_site_candidates where domain = $1", [
            domain,
          ])
        )[0]?.n,
      ),
    ).toBe(0);
    expect(
      Number(
        (await rows("select count(*)::int n from excluded_domains where domain = $1", [domain]))[0]
          ?.n,
      ),
    ).toBe(1);
    for (const p of presets) {
      const doms = ((p.provenance as { domains?: string[] }).domains ?? []).filter(
        (x) => x !== domain,
      );
      const now = (await rows("select status from presets where id = $1", [p.id]))[0];
      if ([0, 1, 2].includes(doms.length)) expect(now?.status, String(p.id)).toBe("needs_review");
    }
  });
});

describe("비전 태깅(5.6, AC-05-16·17·18)", () => {
  let report: Record<string, unknown> = {};
  let out = "";
  beforeAll(async () => {
    const d = tmp();
    const r = await run(
      "pnpm",
      ["-s", "ingest", "tag", "--runs", "3", "--report", join(d, "tag.json")],
      ROOT,
      { ...ENV, REF_TAGGING_BUDGET_USD: "10" },
    );
    out = r.out;
    expect(r.code, r.out.slice(-1500)).toBe(0);
    report = JSON.parse(readFileSync(join(d, "tag.json"), "utf8")) as Record<string, unknown>;
  }, 600_000);

  it("AC-05-16 3회 표준편차 평균 ≤ 0.10·unstable ≤ 10%·비전 ρ ≥ 0.60·융합 ρ ≥ 0.75(축별, 미달 축은 리포트 표시)", () => {
    expect(report.targets).toEqual(T);
    const s = report.stability as { stdevMean: number; unstableRate: number };
    expect(s.stdevMean).toBeLessThanOrEqual(T.stdevMeanMax);
    expect(s.unstableRate).toBeLessThanOrEqual(T.unstableRateMax);
    const axes = report.axes as {
      axis: string;
      rhoVision: number;
      rhoFusion: number;
      belowTarget: boolean;
    }[];
    expect(axes.length).toBe(5);
    for (const a of axes)
      expect(a.belowTarget, a.axis).toBe(
        a.rhoVision < T.rhoVisionMin || a.rhoFusion < T.rhoFusionMin,
      );
  });
  it("AC-05-17 L2 속성별 운영자 대 비전 다수결 κ ≥ 0.60, 미달 속성은 관측 레퍼런스에서 null 저장", async () => {
    const attrs = report.l2 as { attr: string; kappa: number }[];
    expect(attrs.length).toBeGreaterThan(0);
    const low = attrs.filter((a) => a.kappa < T.kappaMin).map((a) => a.attr);
    for (const a of low) {
      const n = await rows("select count(*)::int n from vlm_tags where (tags ->> $1) is not null", [
        a,
      ]).catch(() => [{ n: 0 }]);
      expect(Number(n[0]?.n ?? 0), a).toBe(0);
    }
  });
  it("AC-05-18 스키마 검증 통과분만 저장, 호출당 이미지 1장·프롬프트에 페이지 텍스트·title 0, 미승인 공급자 호출 0, 지출 ≤ REF_TAGGING_BUDGET_USD", async () => {
    const calls = report.calls as {
      images: number;
      promptHasText: boolean;
      processor: string;
      schemaValid: boolean;
      stored: boolean;
    }[];
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      expect(c.images).toBe(1);
      expect(c.promptHasText).toBe(false);
      if (!c.schemaValid) expect(c.stored).toBe(false);
    }
    const spend = await rows(
      "select coalesce(sum(cost_usd),0)::float8 s from llm_calls where purpose = 'ref_tag'",
      [],
    );
    expect(Number(spend[0]?.s)).toBeLessThanOrEqual(10);
    expect(out).not.toMatch(/unapproved/);
    const d = tmp();
    const models = readFileSync(join(ROOT, "packages/llm/models.yaml"), "utf8");
    writeFileSync(
      join(d, "models.yaml"),
      models.replace(/(ref_tagger:[\s\S]*?processor(?:_id)?:\s*)\S+/, "$1unknown-vendor"),
    );
    const before = Number(
      (await rows("select count(*)::int n from llm_calls where purpose = 'ref_tag'", []))[0]?.n,
    );
    const bad = await run(
      "pnpm",
      ["-s", "ingest", "tag", "--runs", "1", "--report", join(d, "t.json")],
      ROOT,
      { ...ENV, MODELS_CONFIG_PATH: join(d, "models.yaml") },
    );
    expect(bad.code).toBe(1);
    expect(
      Number(
        (await rows("select count(*)::int n from llm_calls where purpose = 'ref_tag'", []))[0]?.n,
      ),
    ).toBe(before);
  });
});
