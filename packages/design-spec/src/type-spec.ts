// 03장 3.1.5 타입 스케일 상수(순수, isomorphic. tokens·tokens-css 공용).
/** 3.1.5 공식 상수: boost 적용 단계·상한(base 배수)·모바일 상한 px·음수 단계 하한·보간 기준 뷰포트. */
export const TYPE_SPEC = {
  boostFrom: 5,
  h1MaxX: 6,
  displayMaxX: 8,
  mobileH1Max: 44,
  mobileDisplayMax: 52,
  minNegPx: 12,
  mobileBaseMin: 16,
  vwMobile: 375,
  vwDesktop: 1280,
} as const;

/** 3.1.5 타입 단계(키·클래스·n). */
export const TYPE_STEPS: readonly { key: string; step: string; n: number }[] = [
  { key: "caption", step: "t-caption", n: -2 },
  { key: "small", step: "t-small", n: -1 },
  { key: "body", step: "t-body", n: 0 },
  { key: "lead", step: "t-lead", n: 1 },
  { key: "h4", step: "t-4", n: 2 },
  { key: "h3", step: "t-3", n: 3 },
  { key: "h2", step: "t-2", n: 4 },
  { key: "h1", step: "t-1", n: 5 },
  { key: "display", step: "t-display", n: 6 },
];

/** 3.1.5 보간: 375에서 m, 1280에서 d, clamp(m, A + B·vw/100, d). 반올림 없음. */
export function expectedSizeImpl(
  tokens: Record<string, unknown>,
  step: string,
  vw: number,
): number {
  const s = TYPE_STEPS.find((x) => x.step === step || x.key === step);
  if (!s) throw new Error(`expectedSize: 단계 없음 ${step}`);
  const tok = (tokens.type as Record<string, unknown> | undefined)?.[s.key] as
    { $value?: unknown; $extensions?: Record<string, unknown> } | undefined;
  if (!tok) throw new Error(`expectedSize: 토큰 없음 type.${s.key}`);
  const d = (tok.$value as { fontSize: { value: number } }).fontSize.value;
  const m =
    (tok.$extensions?.["app.tastefit"] as { mobileSize?: number } | undefined)?.mobileSize ?? d;
  const B = (d - m) / ((TYPE_SPEC.vwDesktop - TYPE_SPEC.vwMobile) / 100);
  const A = m - B * (TYPE_SPEC.vwMobile / 100);
  return Math.min(d, Math.max(m, A + (B * vw) / 100));
}
