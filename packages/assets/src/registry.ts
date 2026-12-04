// 08장 8.4.1 자산 레지스트리(원본 packages/assets/registry.json)와 8.4.4 생성 규칙 4 대조. 순수(isomorphic).
// temp 묶음: 모든 asset_id `tmp_` 접두사(9.2), verified_by 'temp-agent'·verified_at null 허용(S-10).

export type AssetType = "font" | "icon_set" | "image" | "texture" | "code_lib";
export const ASSET_TYPE_ORDER: readonly AssetType[] = [
  "font",
  "icon_set",
  "image",
  "texture",
  "code_lib",
];
export const ALLOWED_SPDX = [
  "OFL-1.1",
  "Apache-2.0",
  "MIT",
  "ISC",
  "CC0-1.0",
  "LicenseRef-Unsplash",
  "LicenseRef-TasteFit-Generated",
] as const;
export type AssetSpdx = (typeof ALLOWED_SPDX)[number];

export interface Asset {
  asset_id: string;
  type: AssetType;
  name: string;
  version: string | null;
  source_url: string;
  author: string;
  copyright_notice: string | null;
  license_spdx: AssetSpdx;
  license_url: string;
  license_text_path: string;
  commercial_use: boolean;
  attribution_required: boolean;
  redistribution_in_export: boolean;
  modification_allowed: boolean;
  reserved_font_names: string[];
  official_subset: boolean;
  verified_at: string | null;
  verified_by: string;
  meta: Record<string, unknown>;
}
export interface AssetRegistry {
  bundle: "assets";
  schemaVersion: 1;
  provenance: "temp" | "human";
  preparedAt: string;
  preparedBy: string;
  items: Asset[];
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** 레지스트리 구조 검사. 빈 배열이면 통과. `licenseFiles`는 존재하는 license_text_path 집합. */
export function registryIssues(reg: unknown, licenseFiles: ReadonlySet<string>): string[] {
  const out: string[] = [];
  if (!isObj(reg) || reg.bundle !== "assets" || !Array.isArray(reg.items))
    return ["봉투 형식 아님(bundle:'assets', items[])"];
  const temp = reg.provenance === "temp";
  const seen = new Set<string>();
  for (const it of reg.items as unknown[]) {
    if (!isObj(it)) {
      out.push("항목이 객체가 아님");
      continue;
    }
    const a = it as unknown as Asset;
    const id = String(a.asset_id);
    if (seen.has(id)) out.push(`${id}: asset_id 중복`);
    seen.add(id);
    if (temp && !id.startsWith("tmp_")) out.push(`${id}: temp 묶음 id는 tmp_ 접두사`);
    if (!ASSET_TYPE_ORDER.includes(a.type)) out.push(`${id}: type ${String(a.type)}`);
    if (!(ALLOWED_SPDX as readonly string[]).includes(a.license_spdx))
      out.push(`${id}: 허용 밖 라이선스 ${String(a.license_spdx)}`);
    if (a.type === "font" && !["OFL-1.1", "Apache-2.0"].includes(a.license_spdx))
      out.push(`${id}: 폰트는 OFL-1.1·Apache-2.0만`);
    if (!a.license_text_path || !licenseFiles.has(a.license_text_path))
      out.push(`${id}: license_text_path 없음(${String(a.license_text_path)})`);
    if (!Array.isArray(a.reserved_font_names)) out.push(`${id}: reserved_font_names 배열 아님`);
    for (const k of [
      "commercial_use",
      "attribution_required",
      "redistribution_in_export",
      "modification_allowed",
      "official_subset",
    ] as const)
      if (typeof a[k] !== "boolean") out.push(`${id}: ${k} boolean 아님`);
    if (a.verified_by !== "temp-agent" && !a.verified_at)
      out.push(`${id}: verified_by≠temp-agent인데 verified_at 없음(S-10)`);
  }
  return out;
}

/** asset-license-verify 판정(07장 G6, AC-08-23). release=true면 temp 항목이 하나라도 있으면 fail. */
export function verifyStatus(
  reg: AssetRegistry,
  opts: { release: boolean },
): { status: "pass" | "temp" | "fail"; temp: number } {
  const temp = reg.items.filter((a) => a.verified_by === "temp-agent" || !a.verified_at).length;
  // 사람 확인자로 적혔는데 확인 일시가 없으면 어느 모드에서든 fail(S-10)
  if (reg.items.some((a) => a.verified_by !== "temp-agent" && !a.verified_at))
    return { status: "fail", temp };
  if (temp === 0) return { status: "pass", temp };
  return { status: opts.release ? "fail" : "temp", temp };
}

export interface UsedAssets {
  fonts: { asset_id: string; weights: number[]; file_names: string[] }[];
  icons: { asset_id: string; icon_names: string[] }[];
  images: { asset_id: string; file_name: string }[];
  textures: { asset_id: string }[];
  code_libs: { asset_id: string }[];
}

export function usedAssetIds(u: UsedAssets): string[] {
  return [
    ...u.fonts.map((x) => x.asset_id),
    ...u.icons.map((x) => x.asset_id),
    ...u.images.map((x) => x.asset_id),
    ...u.textures.map((x) => x.asset_id),
    ...u.code_libs.map((x) => x.asset_id),
  ];
}

/**
 * 8.4.4 생성 규칙 4: 미등록·license_text_path 없음·redistribution_in_export=false가 하나라도 있으면
 * EXPORT_LICENSE_MISSING. 통과하면 LICENSES.md 정렬 순서(유형 → asset_id)의 자산 목록.
 */
export function resolveExportAssets(
  reg: AssetRegistry,
  used: UsedAssets,
):
  | { ok: true; assets: Asset[] }
  | { ok: false; code: "EXPORT_LICENSE_MISSING"; problems: string[] } {
  const byId = new Map(reg.items.map((a) => [a.asset_id, a]));
  const problems: string[] = [];
  const picked = new Map<string, Asset>();
  for (const id of usedAssetIds(used)) {
    const a = byId.get(id);
    if (!a) problems.push(`${id}: 미등록`);
    else if (!a.license_text_path) problems.push(`${id}: license_text_path 없음`);
    else if (!a.redistribution_in_export) problems.push(`${id}: 재배포 불가`);
    else if (!a.commercial_use) problems.push(`${id}: 상업 이용 불가`);
    else picked.set(id, a);
  }
  if (problems.length > 0)
    return { ok: false, code: "EXPORT_LICENSE_MISSING", problems: [...new Set(problems)].sort() };
  const assets = [...picked.values()].sort(
    (x, y) =>
      ASSET_TYPE_ORDER.indexOf(x.type) - ASSET_TYPE_ORDER.indexOf(y.type) ||
      (x.asset_id < y.asset_id ? -1 : x.asset_id > y.asset_id ? 1 : 0),
  );
  return { ok: true, assets };
}

/** 렌더 DOM의 data-icon-set 값·font-family 이름 → asset_id 조회용 색인(AC-08-17). */
export function registryIndex(reg: AssetRegistry): {
  iconSet: Map<string, Asset>;
  fontFamily: Map<string, Asset>;
} {
  const iconSet = new Map<string, Asset>();
  const fontFamily = new Map<string, Asset>();
  for (const a of reg.items) {
    const m = a.meta;
    if (a.type === "icon_set" && typeof m.set === "string") iconSet.set(m.set, a);
    if (a.type === "font") {
      for (const k of ["family", "subsetFamily"] as const)
        if (typeof m[k] === "string") fontFamily.set(m[k] as string, a);
    }
  }
  return { iconSet, fontFamily };
}

/** 렌더 DOM에서 모은 자산 참조(harness.domAssets, AC-08-17). url은 같은 오리진 경로(/fonts/…, /assets/…) 또는 원문. */
export interface DomAssets {
  /** computed font-family 값(요소마다, 중복 제거). */
  fontFamilies: string[];
  /** 문서의 @font-face 규칙: family와 src 항목 원문. */
  fontFaces: { family: string; src: string[] }[];
  iconSets: string[];
  /** img src·srcset·CSS url()(스타일시트·인라인). */
  urls: string[];
}

/** CSS 일반 글꼴군 키워드(자산 아님). */
const GENERIC_FAMILIES = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-serif",
  "ui-sans-serif",
  "ui-monospace",
  "ui-rounded",
  "emoji",
  "math",
  "fangsong",
  "inherit",
  "initial",
  "unset",
]);
const unquote = (s: string): string =>
  s
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
/** `a, "b c", serif` → ["a", "b c", "serif"]. */
export function splitFamilies(v: string): string[] {
  return v
    .split(",")
    .map(unquote)
    .filter((x) => x !== "");
}

/**
 * AC-08-17(08장 8.4.1): 렌더 DOM의 서체·아이콘 세트·이미지·CSS url()이 레지스트리 `commercial_use = true` 항목인가.
 * 위반 문자열 목록(빈 배열 = 통과). 예외(ASM-158): CSS 일반 글꼴군, src가 전부 local()인 @font-face(사용자 기기 서체를
 * 가리키는 메트릭 폴백 — 파일을 싣지 않는다).
 */
export function domAssetViolations(dom: DomAssets, reg: AssetRegistry): string[] {
  const ix = registryIndex(reg);
  const out = new Set<string>();
  const localOnly = new Set(
    dom.fontFaces
      .filter((f) => f.src.length > 0 && f.src.every((s) => /^\s*local\(/i.test(s)))
      .map((f) => f.family),
  );
  const shipped = new Set(
    dom.fontFaces.filter((f) => !localOnly.has(f.family)).map((f) => f.family),
  );
  const okAsset = (a: Asset | undefined): boolean => a !== undefined && a.commercial_use;
  for (const v of dom.fontFamilies)
    for (const fam of splitFamilies(v)) {
      if (GENERIC_FAMILIES.has(fam.toLowerCase())) continue;
      if (localOnly.has(fam) && !shipped.has(fam)) continue;
      const a = ix.fontFamily.get(fam);
      if (!a) out.add(`font-family:${fam} 미등록`);
      else if (!okAsset(a)) out.add(`font-family:${fam} 상업 이용 불가(${a.asset_id})`);
    }
  for (const s of dom.iconSets) {
    const a = ix.iconSet.get(s);
    if (!a) out.add(`icon-set:${s} 미등록`);
    else if (!okAsset(a)) out.add(`icon-set:${s} 상업 이용 불가(${a.asset_id})`);
  }
  const byPath = new Map(
    reg.items.filter((a) => typeof a.meta.path === "string").map((a) => [String(a.meta.path), a]),
  );
  for (const raw of dom.urls) {
    const u = unquote(raw);
    if (u === "" || u.startsWith("#")) continue;
    const font = /^\/fonts\/(.+?)-\d{3}-[0-9a-f]+\.woff2$/.exec(u);
    const img = /^\/assets\/images\/(.+)$/.exec(u);
    if (font) {
      const a = ix.fontFamily.get(`tf-${font[1] ?? ""}`);
      if (!a) out.add(`url:${u} 미등록 서체 파일`);
      else if (!okAsset(a)) out.add(`url:${u} 상업 이용 불가(${a.asset_id})`);
    } else if (img) {
      const a = byPath.get(`data/images/${decodeURIComponent(img[1] ?? "")}`);
      if (!a) out.add(`url:${u} 미등록`);
      else if (!okAsset(a)) out.add(`url:${u} 상업 이용 불가(${a.asset_id})`);
    } else out.add(`url:${u} 레지스트리 밖 경로`);
  }
  return [...out].sort();
}
