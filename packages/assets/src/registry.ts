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
