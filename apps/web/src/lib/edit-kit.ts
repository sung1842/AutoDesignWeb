// S09 편집 미리보기 토큰 키트(01장 1.8.5 브라우저 계산, 05g·ASM-159): 서버가 선택지별 토큰 조각을 미리 만들고
// 브라우저는 조각을 병합해 deriveTokens(l2)와 같은 tokenSet을 얻는다. 이 파일은 import 0(클라이언트 번들 안전).

/** tokenSet 최상위 그룹 하나: 의존 L2 키(정렬)와 "k=v|k=v" → 그룹 값. */
export interface KitGroup {
  keys: string[];
  table: Record<string, unknown>;
}
export interface TokenKit {
  /** v1 l2(문자열 값). */
  l2: Record<string, string>;
  /** v1 tokenSet 전체. 의존 키가 없는 그룹은 이 값 그대로. */
  base: Record<string, unknown>;
  groups: Record<string, KitGroup>;
  /** color 그룹 표 키 → 본문 대비 위반 쌍(저장 게이트 G-02와 같은 목록). */
  contrast: Record<string, string[]>;
}

export const kitKey = (keys: readonly string[], l2: Record<string, string>): string =>
  keys.map((k) => `${k}=${l2[k] ?? ""}`).join("|");

/** l2(v1 + 편집) → tokenSet. 키트에 없는 조합이면 null(서버 계산으로 대체). */
export function kitTokens(
  kit: TokenKit,
  edits: Record<string, string | number | undefined>,
): { tokens: Record<string, unknown>; contrast: string[] } | null {
  const l2: Record<string, string> = { ...kit.l2 };
  for (const [k, v] of Object.entries(edits)) if (v !== undefined) l2[k] = String(v);
  const tokens: Record<string, unknown> = { ...kit.base };
  for (const [g, grp] of Object.entries(kit.groups)) {
    const key = kitKey(grp.keys, l2);
    if (!(key in grp.table)) return null;
    tokens[g] = grp.table[key];
  }
  const color = kit.groups.color;
  const contrast = color ? (kit.contrast[kitKey(color.keys, l2)] ?? []) : [];
  return { tokens, contrast };
}
