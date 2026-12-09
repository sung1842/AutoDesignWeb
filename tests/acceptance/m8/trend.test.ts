// M8 수용 테스트: 트렌드 월간 리포트(05장 5.10.2·5.10.4, AC-02-32, AC-05-27·28·29·30·31).
// 계약: ASSUMPTIONS ASM-199(apps/ingest/src/trend/report.ts buildTrendReport·wilson 입력·출력 형식, Phase 2 표시 목록, 마이그레이션 리뷰 체크리스트 경로).
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  buildTrendReport,
  wilson,
  type TrendObs,
  type TrendReportInput,
} from "../../../apps/ingest/src/trend/report.js";
import { ROOT } from "../_support/sh.js";

const FEATURES = (
  JSON.parse(readFileSync(join(ROOT, "config/trend-features.json"), "utf8")) as {
    features: { id: string }[];
  }
).features.map((f) => f.id);

/** 결정적 의사 난수(테스트 픽스처). */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}
/** 특징 보유 비율 약 1/3(픽스처). */
const PICK = [true, false, false];
function obs(n: number, tier: TrendObs["tier"], seed: number): TrendObs[] {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => ({
    tier,
    source: `src-${i % 3}`,
    features: Object.fromEntries(
      FEATURES.map((f) => [f, PICK[Math.floor(r() * PICK.length)] ?? false]),
    ),
    l1: Array.from({ length: 5 }, () => r()),
  }));
}
const INPUT: TrendReportInput = {
  month: "2026-11",
  normalizerVersion: "2026-S0",
  featureDefVersion: 1,
  extractorVersion: "x1",
  thisMonth: [...obs(15, "T1", 1), ...obs(10, "T2", 2), ...obs(5, "T3", 3)],
  window: [...obs(45, "T1", 4), ...obs(30, "T2", 5), ...obs(12, "T3", 6)],
  prevWindow: [...obs(40, "T1", 7), ...obs(25, "T2", 8), ...obs(8, "T3", 9)],
  aux: [{ keyword: "글래스모피즘", source: "manual", date: "2026-11-03", index: 71 }],
  seedL1: obs(60, "T1", 10).map((o) => o.l1),
};
const section = (md: string, n: number): string => {
  const a = md.indexOf(`\n## ${n}.`);
  const b = md.indexOf("\n## ", a + 1);
  return md.slice(a, b < 0 ? undefined : b);
};

describe("월간 리포트 형식(5.10.4)", () => {
  it("AC-05-27 2절 모든 점유율 셀에 k/n과 95% Wilson 구간, n < 20 셀은 '표본 부족'", () => {
    const md = buildTrendReport(INPUT);
    const s2 = section(md, 2);
    const rows = s2.split("\n").filter((l) => /^\| TF\d{2}/.test(l));
    expect(rows).toHaveLength(FEATURES.length);
    for (const row of rows) {
      const cells = row
        .split("|")
        .slice(2, 5)
        .map((c) => c.trim());
      // T1 n=45, T2 n=30 → 구간, T3 n=12 → 표본 부족
      for (const c of cells.slice(0, 2))
        expect(c).toMatch(/^\d\.\d{2} \[\d\.\d{2}, \d\.\d{2}\] \(\d+\/\d+\)$/);
      expect(cells[2]).toMatch(/표본 부족/);
      expect(cells[2]).toMatch(/\(\d+\/\d+\)/);
    }
  });

  it("AC-05-27 wilson(k, n) = 95% Wilson 점수 구간(독립 계산과 일치), n = 0이면 [0, 1]", () => {
    const z = 1.959963984540054;
    for (const [k, n] of [
      [0, 20],
      [9, 30],
      [20, 45],
      [45, 45],
    ] as const) {
      const p = k / n;
      const den = 1 + (z * z) / n;
      const mid = (p + (z * z) / (2 * n)) / den;
      const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
      const [lo, hi] = wilson(k, n);
      expect(lo).toBeCloseTo(Math.max(0, mid - half), 9);
      expect(hi).toBeCloseTo(Math.min(1, mid + half), 9);
    }
    expect(wilson(0, 0)).toEqual([0, 1]);
  });

  it("AC-05-29 AUX 지표는 4절에만 있고 점유율(1~3절) 계산에 들어가지 않는다", () => {
    const a = buildTrendReport(INPUT);
    const b = buildTrendReport({
      ...INPUT,
      aux: [{ keyword: "브루탈리즘", source: "manual", date: "2026-11-09", index: 99 }],
    });
    for (const n of [1, 2, 3]) expect(section(b, n)).toBe(section(a, n));
    expect(section(a, 4)).toMatch(/글래스모피즘/);
    for (const n of [1, 2, 3, 5, 6, 7]) expect(section(a, n)).not.toMatch(/글래스모피즘/);
  });

  it("AC-05-30 머리말에 '내부용 — 외부 공개 금지', 플랫폼 로고·이미지 0건", () => {
    const md = buildTrendReport(INPUT);
    expect(md.split("\n")[0]).toMatch(/내부용 — 외부 공개 금지/);
    expect(md).not.toMatch(/!\[|<img|<svg|<picture/i);
  });

  it("AC-05-28 리포트에 '사용자 로그 미사용' 고정 문구", () => {
    expect(buildTrendReport(INPUT)).toMatch(/사용자 로그 미사용/);
  });
});

describe("트렌드 집계 격리(R-35)", () => {
  const FORBIDDEN = [
    "survey_answers",
    "impressions",
    "events",
    "generation_jobs",
    "candidates",
    "mockup_versions",
  ];
  const files = (d: string, out: string[] = []): string[] => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) files(p, out);
      else if (/\.ts$/.test(n)) out.push(p);
    }
    return out;
  };
  const trendFiles = files(join(ROOT, "apps/ingest/src/trend"));

  it("AC-02-32 트렌드 집계 모듈이 survey_answers·impressions를 import·조회하지 않는다", () => {
    expect(trendFiles.length).toBeGreaterThan(0);
    for (const f of trendFiles) {
      const t = readFileSync(f, "utf8");
      for (const name of ["survey_answers", "impressions"])
        expect(t, f).not.toMatch(new RegExp(`\\b${name}\\b`));
    }
  });

  it("AC-05-28 트렌드 모듈(import 대상 포함)이 사용자 데이터 테이블 6개를 SQL·import로 참조하지 않는다", () => {
    const seen = new Set<string>();
    const visit = (f: string): void => {
      if (seen.has(f) || !existsSync(f)) return;
      seen.add(f);
      const t = readFileSync(f, "utf8");
      for (const name of FORBIDDEN) {
        // SQL 식별자(from·join·into·update 뒤) 또는 모듈 이름
        const sql = new RegExp(`\\b(from|join|into|update)\\s+${name}\\b`, "i");
        expect(t, `${f}: ${name}`).not.toMatch(sql);
        expect(t, `${f}: ${name}`).not.toMatch(new RegExp(`from ["'][^"']*${name}[^"']*["']`));
      }
      for (const m of t.matchAll(/from\s+["'](\.[^"']+)["']/g)) {
        const rel = (m[1] ?? "").replace(/\.js$/, ".ts");
        visit(join(f, "..", rel));
      }
    };
    for (const f of trendFiles) visit(f);
  });
});

describe("Phase 2 표시(5.12)", () => {
  it("AC-05-31 자동 SourceAdapter 스케줄·급등 감지·군집이 꺼져 있거나 미구현, 마이그레이션 리뷰 체크리스트에 5.12 additive 항목", () => {
    const flags = JSON.parse(
      readFileSync(join(ROOT, "config/feature-flags.json"), "utf8"),
    ) as Record<string, unknown>;
    const PHASE2: [string, RegExp][] = [
      ["TREND_AUTO_SOURCES", /scheduleSourceAdapter|SourceAdapter\s*\{/],
      ["TREND_SURGE_DETECTION", /detectSurge|surgeDetect/],
      ["TREND_STYLE_CLUSTERS", /clusterStyles|styleCluster/],
    ];
    const code: string[] = [];
    const walk = (d: string): void => {
      for (const n of readdirSync(d)) {
        if (["node_modules", "dist", ".next"].includes(n)) continue;
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(n)) code.push(readFileSync(p, "utf8"));
      }
    };
    for (const d of ["apps", "packages"]) walk(join(ROOT, d));
    const all = code.join("\n");
    for (const [flag, impl] of PHASE2)
      expect(flags[flag] === true && impl.test(all), flag).toBe(false);
    const doc = join(ROOT, "docs/runbooks/migration-review.md");
    expect(existsSync(doc)).toBe(true);
    const t = readFileSync(doc, "utf8");
    expect(t).toMatch(/additive/);
    expect(t).toMatch(/5\.12/);
  });
});
