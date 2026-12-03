// 내보내기 ③ DTCG JSON(04장 4.16.1, 9.4.8 ⑤, E-09). tokens.json은 design-spec exportTokens 산출을 받는다
// (exporter → design-spec 직접 의존 없음, 9.1.3 표). 여기서는 형식 검사와 라이선스 확장 메타(8.4 생성 규칙 1)만 한다.

type Node = { [k: string]: unknown };
const isObj = (x: unknown): x is Node => typeof x === "object" && x !== null && !Array.isArray(x);

/** DTCG 형식 검사: `$` 키가 아닌 하위는 그룹 또는 토큰, 토큰은 `$value`·`$type` 필수. 반환 = 위반 경로. */
export function dtcgIssues(json: unknown, path: string[] = []): string[] {
  if (!isObj(json)) return [`${path.join(".") || "<root>"}: 객체 아님`];
  const out: string[] = [];
  const isToken = "$value" in json;
  if (isToken) {
    if (!("$type" in json) || typeof json.$type !== "string")
      out.push(`${path.join(".")}: $type 없음`);
    return out;
  }
  const children = Object.keys(json).filter((k) => !k.startsWith("$"));
  if (path.length > 0 && children.length === 0) out.push(`${path.join(".")}: 빈 그룹`);
  for (const k of children) out.push(...dtcgIssues(json[k], [...path, k]));
  return out;
}

/** 토큰 잎 경로 → 값(별칭 `{a.b}`는 문자열 그대로). DesignTokens와 1:1 대조용. */
export function dtcgLeaves(json: unknown, path: string[] = [], out = new Map<string, unknown>()) {
  if (!isObj(json)) return out;
  if ("$value" in json) {
    out.set(path.join("."), json.$value);
    return out;
  }
  for (const k of Object.keys(json).filter((x) => !x.startsWith("$")))
    dtcgLeaves(json[k], [...path, k], out);
  return out;
}

/** 8.4 생성 규칙 1: `$extensions.tastefit.licenses`에 폰트 asset_id·SPDX 목록. 입력 순서와 무관하게 정렬. */
export function withFontLicenses(
  json: Node,
  fonts: readonly { assetId: string; spdx: string }[],
): Node {
  const ext = isObj(json.$extensions) ? { ...json.$extensions } : {};
  const prev = isObj(ext.tastefit) ? ext.tastefit : {};
  const licenses = [...fonts]
    .sort((a, b) => a.assetId.localeCompare(b.assetId))
    .map((f) => ({ asset_id: f.assetId, spdx: f.spdx }));
  return { ...json, $extensions: { ...ext, tastefit: { ...prev, licenses } } };
}
