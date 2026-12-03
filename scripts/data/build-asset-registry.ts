// pnpm assets:registry — 08장 8.4.1 자산 레지스트리 temp(packages/assets/registry.json)를 temp 데이터 묶음에서 만든다.
//   원천: data/fonts/registry.json(B6), data/images/manifest.json(B8), 아이콘 세트 3종(03장 3.9, 임시 자체 도형 BLK-011),
//   temp 폰트 대체 원본(Noto CJK KR, 9.2 B6), 내보내기 코드 의존성(8.4.4 code_libs).
//   결정성: 시각은 원천 preparedAt 최댓값, 정렬은 유형 → asset_id. human 레지스트리는 덮어쓰지 않는다.
//   모든 항목 verified_by 'temp-agent'·verified_at null(S-10) → 사람 원문 확인은 HUMAN_TODO.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  ASSET_TYPE_ORDER,
  type Asset,
  type AssetRegistry,
  registryIssues,
} from "../../packages/assets/src/registry.js";

const ROOT = join(import.meta.dirname, "../..");
const OUT = join(ROOT, "packages/assets/registry.json");
const LIC_DIR = "packages/assets/licenses";
const lic = (spdx: string) => `${LIC_DIR}/${spdx}.txt`;
const AUTHOR_TBD = "미확인(temp, 사람 확인 필요)";

interface FontIn {
  id: string;
  code: string;
  family: string;
  script: string;
  classification: string;
  license: "OFL-1.1" | "Apache-2.0";
  licenseUrl: string;
  sourceUrl: string;
  reservedFontName: boolean;
  subsetFamily: string;
  filesPending?: boolean;
}
interface ImageIn {
  id: string;
  path: string;
  sha256: string;
  tags: string[];
  focalPoint: number[];
  dominantColor: string;
  altKo: string;
  source: string;
  author: string;
  license: string;
  hasPeople: boolean;
  hasRecognizableFace: boolean;
  hasLogoOrTrademark: boolean;
}
interface Bundle<T> {
  provenance: string;
  preparedAt: string;
  items: T[];
}
const read = <T>(p: string) => JSON.parse(readFileSync(join(ROOT, p), "utf8")) as Bundle<T>;

const base = {
  version: null,
  copyright_notice: null,
  commercial_use: true,
  redistribution_in_export: true,
  modification_allowed: true,
  official_subset: false,
  verified_at: null,
  verified_by: "temp-agent",
} as const;

export function buildRegistry(): AssetRegistry {
  const fonts = read<FontIn>("data/fonts/registry.json");
  const images = read<ImageIn>("data/images/manifest.json");
  const items: Asset[] = [];

  for (const f of fonts.items)
    items.push({
      ...base,
      asset_id: `tmp_font:${f.code}`,
      type: "font",
      name: f.family,
      source_url: f.sourceUrl,
      author: AUTHOR_TBD,
      license_spdx: f.license,
      license_url: f.licenseUrl,
      license_text_path: lic(f.license),
      attribution_required: false,
      reserved_font_names: f.reservedFontName ? [f.family] : [],
      meta: {
        dataId: f.id,
        family: f.family,
        subsetFamily: f.subsetFamily,
        script: f.script,
        classification: f.classification,
        filesPending: f.filesPending === true,
      },
    });

  // temp 대체 원본(subset_fonts.py FAMILY). mono도 Noto(OFL), DejaVu(Bitstream Vera)는 허용 목록 밖이라 쓰지 않는다(ASM-141).
  for (const [code, family, url] of [
    ["noto-sans-cjk-kr", "Noto Sans CJK KR", "https://github.com/notofonts/noto-cjk"],
    ["noto-serif-cjk-kr", "Noto Serif CJK KR", "https://github.com/notofonts/noto-cjk"],
    ["noto-sans-mono-cjk-kr", "Noto Sans Mono CJK KR", "https://github.com/notofonts/noto-cjk"],
  ] as const)
    items.push({
      ...base,
      asset_id: `tmp_font:${code}`,
      type: "font",
      name: family,
      source_url: url,
      author: AUTHOR_TBD,
      license_spdx: "OFL-1.1",
      license_url: "https://openfontlicense.org/open-font-license-official-text/",
      license_text_path: lic("OFL-1.1"),
      attribution_required: false,
      reserved_font_names: [],
      meta: {
        family,
        role: "temp-fallback-source",
        note: "B6 원본 파일 전 temp 렌더 대체(9.2 B6)",
      },
    });

  for (const set of ["iconoir", "phosphor", "tabler"] as const)
    items.push({
      ...base,
      asset_id: `tmp_icon-set:${set}`,
      type: "icon_set",
      name: `${set} (temp 자체 도형)`,
      source_url:
        "https://github.com/sung1842/AutoDesignWeb/blob/main/packages/assets/src/icons.ts",
      author: "TasteFit(temp 자체 도형)",
      license_spdx: "LicenseRef-TasteFit-Generated",
      license_url: lic("LicenseRef-TasteFit-Generated"),
      license_text_path: lic("LicenseRef-TasteFit-Generated"),
      attribution_required: false,
      reserved_font_names: [],
      // 실제 세트(MIT, 03장 3.9.1)로 교체되면 license_spdx MIT·verified_*를 사람이 채운다(BLK-011).
      meta: { set, intendedLicense: "MIT", provenance: "temp" },
    });

  for (const im of images.items) {
    const texture = im.tags.some((t) => t.startsWith("common.texture"));
    if (im.license !== "LicenseRef-TasteFit-Generated" && im.license !== "CC0-1.0")
      throw new Error(`${im.id}: temp 생성기가 모르는 이미지 라이선스 ${im.license}`);
    items.push({
      ...base,
      asset_id: im.id,
      type: texture ? "texture" : "image",
      name: im.id.replace(/^tmp_img:/, ""),
      source_url: im.path,
      author: im.author,
      license_spdx: im.license,
      license_url:
        im.license === "CC0-1.0"
          ? "https://creativecommons.org/publicdomain/zero/1.0/legalcode"
          : lic("LicenseRef-TasteFit-Generated"),
      license_text_path: lic(im.license),
      attribution_required: false,
      reserved_font_names: [],
      meta: {
        path: im.path,
        sha256: im.sha256,
        tags: im.tags,
        focalPoint: im.focalPoint,
        altKo: im.altKo,
        dominantColor: im.dominantColor,
        hasPeople: im.hasPeople,
        hasRecognizableFace: im.hasRecognizableFace,
        hasLogoOrTrademark: im.hasLogoOrTrademark,
      },
    });
  }

  for (const [name, url] of [
    ["next", "https://github.com/vercel/next.js"],
    ["react", "https://github.com/facebook/react"],
    ["tailwindcss", "https://github.com/tailwindlabs/tailwindcss"],
  ] as const)
    items.push({
      ...base,
      asset_id: `tmp_code-lib:${name}`,
      type: "code_lib",
      name,
      source_url: url,
      author: AUTHOR_TBD,
      license_spdx: "MIT",
      license_url: "https://opensource.org/license/mit",
      license_text_path: lic("MIT"),
      attribution_required: true,
      reserved_font_names: [],
      meta: { note: "버전은 내보내기 템플릿(M6-02c)에서 고정" },
    });

  items.sort(
    (x, y) =>
      ASSET_TYPE_ORDER.indexOf(x.type) - ASSET_TYPE_ORDER.indexOf(y.type) ||
      (x.asset_id < y.asset_id ? -1 : 1),
  );
  const preparedAt = [fonts.preparedAt, images.preparedAt].sort().at(-1) ?? "";
  return {
    bundle: "assets",
    schemaVersion: 1,
    provenance: "temp",
    preparedAt,
    preparedBy: "assets:registry",
    items,
  };
}

export function licenseFileSet(): Set<string> {
  return new Set(readdirSync(join(ROOT, LIC_DIR)).map((f) => `${LIC_DIR}/${f}`));
}

if (process.argv[1] === import.meta.filename) {
  if (existsSync(OUT)) {
    const cur = JSON.parse(readFileSync(OUT, "utf8")) as { provenance?: string };
    if (cur.provenance !== "temp") {
      console.error("assets:registry: human 레지스트리는 덮어쓰지 않는다");
      process.exit(1);
    }
  }
  const reg = buildRegistry();
  const issues = registryIssues(reg, licenseFileSet());
  if (issues.length > 0) {
    console.error(issues.slice(0, 20).join("\n"));
    process.exit(1);
  }
  writeFileSync(OUT, `${JSON.stringify(reg, null, 2)}\n`);
  console.log(`assets:registry: ${reg.items.length}건 → packages/assets/registry.json`);
}
