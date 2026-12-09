// 07장 7.8.1 통계: Wilson 95% 구간, 단측 이항 검정(H0 p=0.5, α=0.05, 00장 가설 검정과 같은 데이터).
export const Z95 = 1.959963984540054;

export function wilson(k: number, n: number, z = Z95): { low: number; high: number } {
  if (n <= 0) return { low: 0, high: 1 };
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const r = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return { low: (c - r) / d, high: (c + r) / d };
}

/** P(X ≥ k), X ~ Bin(n, 0.5) — 단측 p값(로그 공간 합으로 큰 n에서도 안정). */
export function binomUpperP(k: number, n: number): number {
  if (n <= 0) return 1;
  const lnC = (a: number, b: number): number => lnFact(a) - lnFact(b) - lnFact(a - b);
  let s = 0;
  for (let i = Math.max(0, k); i <= n; i++) s += Math.exp(lnC(n, i) - n * Math.LN2);
  return Math.min(1, s);
}
function lnFact(n: number): number {
  let s = 0;
  for (let i = 2; i <= n; i++) s += Math.log(i);
  return s;
}

/** 쌍 판정 → 대상 쪽 승수. target = 비교 대상 ref(system·candidate), tie는 분모 제외. */
export function tally(
  rows: { left_ref: string; right_ref: string; chosen: string | null }[],
  target: (ref: string) => boolean,
): { wins: number; n: number; ties: number } {
  let wins = 0;
  let n = 0;
  let ties = 0;
  for (const r of rows) {
    if (r.chosen === "tie") {
      ties++;
      continue;
    }
    if (r.chosen !== "left" && r.chosen !== "right") continue;
    n++;
    if (target(r.chosen === "left" ? r.left_ref : r.right_ref)) wins++;
  }
  return { wins, n, ties };
}
