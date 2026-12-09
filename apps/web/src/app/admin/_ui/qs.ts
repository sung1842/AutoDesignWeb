/** 비어 있지 않은 검색 조건만 쿼리 문자열로(빈 값 = 필터 없음). */
export function qs(p: Record<string, string | undefined>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v && v.trim()) u.set(k, v.trim());
  const s = u.toString();
  return s ? `?${s}` : "";
}
