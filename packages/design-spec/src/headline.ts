// 03장 3.8.1 헤드라인 줄 예산(S-39·T-30·U-11, ASM-064): 순수·isomorphic(node import 0).
// S09 브라우저 미리보기(ASM-164)와 서버(standard.ts resolve·저장 재적용)가 같은 함수를 쓴다.
export { TYPE_STEPS, TYPE_SPEC, expectedSizeImpl } from "./type-spec.js";

/** 3.1.5a 헤드라인 역할의 기본 단계(조건부 variant 포함). */
export function headlineStep(variant: string): string | null {
  if (variant === "hero.type-only" || variant === "hero.full-bleed-image") return "t-display";
  if (variant.startsWith("hero.")) return "t-1";
  if (variant === "cta.big-type") return "t-display";
  if (variant.startsWith("cta.")) return "t-2";
  return null;
}

/** 3.8.1 계수: 한글 평균 글자 폭 0.95, keep-all 손실 0.85, 콘텐츠 폭 상한 1200, 375 텍스트 폭 343, 거터 보정 24. */
export const HEADLINE_SPEC = {
  glyphW: 0.95,
  keepAll: 0.85,
  contentMax: 1200,
  mobileText: 343,
  gutter: 24,
  orphanMax: 2,
  desktopVw: 1280,
} as const;
/** 3.8.1 단계 1단 하향. */
export const LOWER_STEP: Readonly<Record<string, string>> = { "t-display": "t-1", "t-1": "t-2" };
/** 3.8.1 줄 예산 데스크톱 2줄·375 3줄. */
export const HEADLINE_LINES: Readonly<Record<number, number>> = { 1280: 2, 375: 3 };

export function textWidthPx(
  vw: number,
  cols: { lg: number; base: number },
  containerPx: number,
): number {
  return vw >= HEADLINE_SPEC.desktopVw
    ? Math.floor(
        (Math.min(containerPx, HEADLINE_SPEC.contentMax) * cols.lg) / 12 - HEADLINE_SPEC.gutter,
      )
    : Math.floor((HEADLINE_SPEC.mobileText * cols.base) / 4);
}

/** 3.8.1 headlineBudget: maxChars와 한 줄 글자 수(perLine). */
export function headlineBudget(
  sizePx: number,
  vw: number,
  cols: { lg: number; base: number },
  containerPx: number,
): { maxChars: number; perLine: number } {
  const perLine = Math.max(
    1,
    Math.floor(textWidthPx(vw, cols, containerPx) / (sizePx * HEADLINE_SPEC.glyphW)),
  );
  return {
    maxChars: Math.floor(perLine * (HEADLINE_LINES[vw] ?? 2) * HEADLINE_SPEC.keepAll),
    perLine,
  };
}

/** 토큰 계산 판정: 예산 안이고 마지막 줄(글자 수 근사)이 1~2자가 아니다(1줄 2자 이하도 고아로 본다). */
export function headlineFits(
  text: string,
  step: string,
  tokens: Record<string, unknown>,
  cols: { lg: number; base: number },
  containerPx: number,
  sizeOf: (tokens: Record<string, unknown>, step: string, vw: number) => number,
): boolean {
  const n = [...text.replace(/\s+/g, "")].length;
  for (const vw of [1280, 375]) {
    const { maxChars, perLine } = headlineBudget(sizeOf(tokens, step, vw), vw, cols, containerPx);
    if (n > maxChars) return false;
    const last = n - Math.floor((n - 1) / perLine) * perLine;
    if (last <= HEADLINE_SPEC.orphanMax) return false;
  }
  return true;
}
