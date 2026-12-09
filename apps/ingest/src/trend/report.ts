// 05장 5.10.4 MVP 월간 트렌드 리포트 초안(ASM-199). 순수 함수: 입력 = 관측 표본(레퍼런스 쪽 데이터)뿐, 사용자 로그 미사용(R-35).
// 점유율 = 라플라스 p̂ = (k+1)/(n+2), 구간 = 95% Wilson(k, n). n < 20이면 "표본 부족"(5.10.2). AUX는 4절에만(합산 금지).
export type Tier = "T1" | "T2" | "T3";
export interface TrendObs {
  tier: Tier;
  source: string;
  /** 특징 ID → 보유 여부(null = 측정 불가, n에서 뺀다). */
  features: Record<string, boolean | null>;
  /** L1 5축(expression, temperature, shape, density, depth). */
  l1: number[];
}
export interface TrendAux {
  keyword: string;
  source: string;
  date: string;
  index: number;
  note?: string;
}
export interface TrendReportInput {
  month: string;
  normalizerVersion: string;
  featureDefVersion: number;
  extractorVersion: string;
  /** 이번 달 관측. */
  thisMonth: TrendObs[];
  /** 최근 3개월 창. */
  window: TrendObs[];
  /** 직전 3개월 창. */
  prevWindow: TrendObs[];
  aux: TrendAux[];
  /** 시드(활성 세트) L1. */
  seedL1: number[][];
}

const TIERS: Tier[] = ["T1", "T2", "T3"];
const AXES = ["expression", "temperature", "shape", "density", "depth"];
/** 5.10.2 "표본 부족" 하한(사양 상수). */
export const TREND_MIN_N = 20;
const Z95 = 1.959963984540054;

/** 95% Wilson 점수 구간. n = 0이면 [0, 1]. */
export function wilson(k: number, n: number): [number, number] {
  if (n === 0) return [0, 1];
  const p = k / n;
  const z2 = Z95 * Z95;
  const den = 1 + z2 / n;
  const mid = (p + z2 / (2 * n)) / den;
  const half = (Z95 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / den;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}
const laplace = (k: number, n: number): number => (k + 1) / (n + 2);
const f2 = (x: number): string => x.toFixed(2);

function count(xs: TrendObs[], tier: Tier, f: string): { k: number; n: number } {
  let k = 0;
  let n = 0;
  for (const o of xs) {
    if (o.tier !== tier) continue;
    const v = o.features[f];
    if (v === null || v === undefined) continue;
    n++;
    if (v) k++;
  }
  return { k, n };
}
const short = (n: number): boolean => n < TREND_MIN_N;
function cell(c: { k: number; n: number }): string {
  if (short(c.n)) return `표본 부족 (${c.k}/${c.n})`;
  const [lo, hi] = wilson(c.k, c.n);
  return `${f2(laplace(c.k, c.n))} [${f2(lo)}, ${f2(hi)}] (${c.k}/${c.n})`;
}
function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const i = (sorted.length - 1) * q;
  const a = Math.floor(i);
  const b = Math.ceil(i);
  return (sorted[a] ?? 0) + ((sorted[b] ?? 0) - (sorted[a] ?? 0)) * (i - a);
}
function medIqr(vs: number[]): string {
  if (vs.length === 0) return "—";
  const s = [...vs].sort((x, y) => x - y);
  return `${f2(quantile(s, 0.5))} [${f2(quantile(s, 0.25))}, ${f2(quantile(s, 0.75))}]`;
}

export function buildTrendReport(i: TrendReportInput, featureIds?: string[]): string {
  const feats =
    featureIds ??
    [...new Set([...i.window, ...i.prevWindow].flatMap((o) => Object.keys(o.features)))].sort();
  const L: string[] = [];
  L.push(`# 트렌드 월간 리포트 ${i.month} (내부용 — 외부 공개 금지)`);
  L.push(
    `- 정규화기 ${i.normalizerVersion} · 특징 정의 v${i.featureDefVersion} · 추출기 ${i.extractorVersion}`,
  );
  L.push("- 해석 주의: 3개월 창 기준. n=45에서 ±0.13 미만 차이는 판별 불가. 사용자 로그 미사용.");
  L.push(
    "",
    "## 1. 표본",
    "| 티어 | 이번 달 n | 3개월 창 n | 직전 3개월 n | 소스별 n | 캡처 성공률 |",
  );
  L.push("|---|---|---|---|---|---|");
  for (const t of TIERS) {
    const w = i.window.filter((o) => o.tier === t);
    const bySrc = new Map<string, number>();
    for (const o of w) bySrc.set(o.source, (bySrc.get(o.source) ?? 0) + 1);
    const src = [...bySrc].sort(([a], [b]) => a.localeCompare(b)).map(([s, n]) => `${s} ${n}`);
    L.push(
      `| ${t} | ${i.thisMonth.filter((o) => o.tier === t).length} | ${w.length} | ${i.prevWindow.filter((o) => o.tier === t).length} | ${src.join(" · ") || "—"} | — |`,
    );
  }
  L.push(
    "",
    "## 2. 특징 점유율 (3개월 창)",
    "| 특징 | T1 p̂ [95% CI] (k/n) | T2 | T3 | Δ T1 vs 직전 | 표시 |",
  );
  L.push("|---|---|---|---|---|---|");
  for (const f of feats) {
    const cur = TIERS.map((t) => count(i.window, t, f));
    const now = cur[0] ?? { k: 0, n: 0 };
    const prev = count(i.prevWindow, "T1", f);
    let delta = "표본 부족";
    let mark = "표본 부족";
    if (!short(now.n) && !short(prev.n)) {
      delta = f2(laplace(now.k, now.n) - laplace(prev.k, prev.n));
      const [a0, a1] = wilson(now.k, now.n);
      const [b0, b1] = wilson(prev.k, prev.n);
      mark = a1 < b0 || b1 < a0 ? "변화 후보" : "";
    }
    L.push(`| ${f} | ${cur.map(cell).join(" | ")} | ${delta} | ${mark} |`);
  }
  L.push(
    "",
    "## 3. 축 분포 (중앙값 [IQR])",
    "| 축 | T1 | T2 | T3 | 시드(활성 세트) |",
    "|---|---|---|---|---|",
  );
  AXES.forEach((a, k) => {
    const per = TIERS.map((t) =>
      medIqr(
        i.window
          .filter((o) => o.tier === t)
          .map((o) => o.l1[k] ?? NaN)
          .filter(Number.isFinite),
      ),
    );
    const seed = medIqr(i.seedL1.map((v) => v[k] ?? NaN).filter(Number.isFinite));
    L.push(`| ${a} | ${per.join(" | ")} | ${seed} |`);
  });
  L.push(
    "",
    "## 4. 관심도 보조 지표 (AUX, 합산 금지)",
    "| 키워드 | 소스 | 조회일 | 지수 | 비고 |",
    "|---|---|---|---|---|",
  );
  for (const x of i.aux)
    L.push(`| ${x.keyword} | ${x.source} | ${x.date} | ${x.index} | ${x.note ?? ""} |`);
  L.push("", "## 5. 이벤트 메모", "(해당 월 이벤트와 관찰 — 정성, 운영자 작성)");
  L.push("", "## 6. 관찰 메모 (운영자, 최대 3건)", "- 특징 / 근거 표 행 / 판단(관망 | 시즌 후보)");
  L.push(
    "",
    "## 7. 시즌 백로그 반영",
    "- 레퍼런스 추가·은퇴 후보 ID, 프리셋·택소노미 변경 제안(→03장), 트렌드 특징 정의 변경 제안",
    "",
  );
  return L.join("\n");
}
