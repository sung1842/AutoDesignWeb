// 내보내기 zip 조립(04장 4.16.1, 06장 6.4.3 내보내기 잡, 08장 8.4.4). 형식 공통 파일 + 형식별 폴더.
// 실패: 자산 대조 실패 → EXPORT_LICENSE_MISSING(부분 산출물 없음), 외부 참조·누락 파일 → EXPORT_ERROR.
import { type AssetRegistry, type UsedAssets, resolveExportAssets } from "@tastefit/assets";
import { withFontLicenses } from "./dtcg.js";
import { creditsComment, creditsMd, licenseFiles, licensesMd } from "./licenses.js";
import { README_IMAGES, README_TERMS, aiNoticeMd, readmeAiSection } from "./notice.js";
import { buildReactFiles } from "./react.js";
import { zipFiles } from "./zip.js";

export type ExportFormat = "html_zip" | "react_zip" | "dtcg_json";

export interface ExportInput {
  format: ExportFormat;
  mockupId: string;
  versionNo: number;
  brandSlug: string;
  variant: string;
  typeId: string;
  presetId: string;
  taxonomyVersion: string;
  /** ISO 시각. LICENSES.md 상단 주석과 README·AI 고지 날짜(앞 10자). */
  generatedAt: string;
  /** 컴파일러(§4.9) 문서 HTML. 자산 경로는 서빙 절대 경로(/fonts/…, /assets/images/…). */
  html: string;
  /** 서빙 절대 경로 → 바이트. html이 참조하는 로컬 자산 전부. */
  assetFiles: ReadonlyMap<string, Uint8Array>;
  used: UsedAssets;
  registry: AssetRegistry;
  /** license_text_path → 전문(레포 파일). */
  readText: (path: string) => string;
  /** design-spec exportTokens 산출(DTCG). */
  tokens: Record<string, unknown>;
  /** formatGuide 기반 styleguide.html(T-32, M6-02d). */
  styleguideHtml: string;
  /** design-spec exportTokens의 tokens/tokens.css·tokens/theme.css(react_zip @theme). */
  tokenCss?: { tokens: string; theme: string };
}

/** react_zip 템플릿 고정 파일(packages/exporter/templates/react-tailwind). */
export const REACT_TEMPLATE_DIR = "packages/exporter/templates/react-tailwind";
export const REACT_TEMPLATE_FILES = [
  ".gitignore",
  "eslint.config.mjs",
  "next-env.d.ts",
  "next.config.ts",
  "package.json",
  "postcss.config.mjs",
  "tsconfig.json",
] as const;

export type ExportResult =
  | { ok: true; fileName: string; zip: Buffer; files: Map<string, string | Uint8Array> }
  | { ok: false; code: "EXPORT_LICENSE_MISSING" | "EXPORT_ERROR"; problems: string[] };

export const SUPPORTED_BROWSERS =
  "Chrome/Edge ≥111, Safari·iOS Safari ≥16.4, Firefox ≥128, Samsung Internet ≥22";
/** 04장 CP-10 예시값(README 교체 목록). */
export const EXAMPLE_VALUES = [
  "02-000-0000",
  "hello@example.com",
  "서울시 ○○구 ○○로 00",
  "000-00-00000",
] as const;

const SERVE_FONT = "/fonts/";
const SERVE_IMG = "/assets/images/";

/** 텍스트 노드 중 `[예시]` 접두 문구와 CP-10 예시값(문서 순서, 중복 제거). */
export function placeholderItems(html: string): string[] {
  const body = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, "");
  const out: string[] = [];
  for (const m of body.matchAll(/>([^<>]+)</g)) {
    const t = (m[1] ?? "").replace(/\s+/g, " ").trim();
    if (!t) continue;
    if ((t.startsWith("[예시]") || EXAMPLE_VALUES.some((v) => t.includes(v))) && !out.includes(t))
      out.push(t);
  }
  return out;
}

/** E-01: 링크 슬롯(<a href>)을 뺀 외부 오리진 참조. */
export function externalRefs(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/<([a-zA-Z][\w-]*)\b[^>]*?\s(src|href|srcset|poster)="([^"]*)"/g)) {
    const tag = (m[1] ?? "").toLowerCase();
    const v = m[3] ?? "";
    if (tag === "a" && m[2] === "href") continue;
    if (/^(https?:)?\/\//i.test(v.trim())) out.push(`<${tag} ${m[2]}="${v}">`);
  }
  for (const m of text.matchAll(/url\(\s*["']?((?:https?:)?\/\/[^"')]+)/gi))
    out.push(`url(${m[1]})`);
  for (const m of text.matchAll(/@import\s+["']?((?:https?:)?\/\/[^"';]+)/gi))
    out.push(`@import ${m[1]}`);
  return out;
}

export function readmeMd(inp: ExportInput, placeholders: readonly string[]): string {
  const date = inp.generatedAt.slice(0, 10);
  const open =
    inp.format === "html_zip"
      ? "`html/index.html`을 브라우저로 여세요(인터넷 연결 없이 열립니다)."
      : inp.format === "react_zip"
        ? "`react/`에서 `npm i && npm run build` 후 `npm start`로 실행하세요."
        : "`tokens/tokens.json`(DTCG 형식)을 디자인 도구나 빌드 도구로 가져오세요.";
  return [
    `# ${inp.brandSlug} — TasteFit 시안 v${inp.versionNo}`,
    "",
    "## 열기",
    open,
    "",
    "## 버전",
    `- 유형: ${inp.typeId} · 변형: ${inp.variant} · 프리셋: ${inp.presetId} (시즌 ${inp.taxonomyVersion})`,
    `- 형식: ${inp.format}`,
    "",
    "## 교체가 필요한 예시 문구·값",
    ...(placeholders.length > 0 ? placeholders.map((p) => `- ${p}`) : ["- 없음"]),
    "",
    "## 문구를 바꿀 때",
    "글꼴은 시안에 쓰인 글자만 담은 서브셋입니다. 새 글자가 보이지 않으면 시스템 글꼴로 표시될 수 있습니다.",
    "",
    "## 지원 브라우저",
    SUPPORTED_BROWSERS,
    "",
    "## 이용 조건",
    README_TERMS,
    README_IMAGES,
    "",
    "## AI 생성 고지",
    readmeAiSection(date),
    "",
  ].join("\n");
}

function rewriteHtmlForZip(html: string): { html: string; css: string } {
  const m = /<style>([\s\S]*?)<\/style>/.exec(html);
  const css = m?.[1] ?? "";
  let out = m ? html.replace(m[0], '<link rel="stylesheet" href="styles.css">') : html;
  const rel = (s: string) =>
    s
      .replace(/(["'(])\/fonts\//g, "$1assets/fonts/")
      .replace(/(["'(])\/assets\/images\//g, "$1assets/images/");
  out = rel(out);
  return { html: out, css: `${rel(css).trim()}\n` };
}

/** 문서·CSS가 참조하는 로컬 자산 경로(서빙 절대 경로). */
function referencedAssets(html: string): string[] {
  const set = new Set<string>();
  for (const m of html.matchAll(/(?:["'(])(\/(?:fonts|assets\/images)\/[^"')\s]+)/g))
    if (m[1]) set.add(m[1]);
  return [...set].sort();
}

export function buildExport(inp: ExportInput): ExportResult {
  const resolved = resolveExportAssets(inp.registry, inp.used);
  if (!resolved.ok) return { ok: false, code: resolved.code, problems: resolved.problems };
  const assets = resolved.assets;
  const problems: string[] = [];
  const files = new Map<string, string | Uint8Array>();

  // 공통 파일(8.4.4 규칙 1·2·3, 4.16.1)
  const placeholders = placeholderItems(inp.html);
  files.set("README.md", readmeMd(inp, placeholders));
  files.set(
    "LICENSES.md",
    licensesMd(assets, inp.used, {
      generatedAt: inp.generatedAt,
      mockupId: inp.mockupId,
      versionNo: inp.versionNo,
      registryVersion: `${inp.registry.preparedAt} (${inp.registry.provenance})`,
    }),
  );
  files.set("CREDITS.md", creditsMd(assets, inp.used));
  files.set("AI_NOTICE.md", aiNoticeMd(inp.generatedAt.slice(0, 10)));
  files.set("styleguide.html", inp.styleguideHtml);
  const fontLic = assets
    .filter((a) => a.type === "font")
    .map((a) => ({ assetId: a.asset_id, spdx: a.license_spdx }));
  files.set(
    "tokens/tokens.json",
    `${JSON.stringify(withFontLicenses(inp.tokens, fontLic), null, 2)}\n`,
  );
  let licFiles: Map<string, string>;
  try {
    licFiles = licenseFiles(assets, inp.readText);
  } catch (e) {
    return { ok: false, code: "EXPORT_LICENSE_MISSING", problems: [String(e)] };
  }
  for (const [k, v] of licFiles) files.set(k, v);

  if (inp.format === "html_zip") {
    for (const p of referencedAssets(inp.html)) {
      const bytes = inp.assetFiles.get(p);
      if (!bytes) {
        problems.push(`자산 파일 없음: ${p}`);
        continue;
      }
      const rel = p.startsWith(SERVE_FONT)
        ? `html/assets/fonts/${p.slice(SERVE_FONT.length)}`
        : `html/assets/images/${p.slice(SERVE_IMG.length)}`;
      files.set(rel, bytes);
    }
    const z = rewriteHtmlForZip(inp.html);
    const credits = creditsComment(assets);
    const html = credits ? z.html.replace("</body>", `${credits}</body>`) : z.html;
    files.set("html/index.html", html);
    files.set("html/styles.css", z.css);
  } else if (inp.format === "react_zip") {
    for (const p of referencedAssets(inp.html)) {
      const bytes = inp.assetFiles.get(p);
      if (!bytes) {
        problems.push(`자산 파일 없음: ${p}`);
        continue;
      }
      const rel = p.startsWith(SERVE_FONT)
        ? `react/public/fonts/${p.slice(SERVE_FONT.length)}`
        : `react/public/images/${p.slice(SERVE_IMG.length)}`;
      files.set(rel, bytes);
    }
    const template = new Map(
      REACT_TEMPLATE_FILES.map((f) => [f, inp.readText(`${REACT_TEMPLATE_DIR}/${f}`)] as const),
    );
    const react = buildReactFiles({
      html: inp.html,
      css: /<style>([\s\S]*?)<\/style>/.exec(inp.html)?.[1] ?? "",
      tokensCss: inp.tokenCss?.tokens ?? "",
      themeCss: inp.tokenCss?.theme ?? "",
      title: /<title>([^<]*)<\/title>/.exec(inp.html)?.[1] ?? inp.brandSlug,
      description: `${inp.brandSlug} — TasteFit 시안`,
      template,
    });
    for (const [k, v] of react) files.set(k, v);
  }

  for (const [name, v] of files)
    if (typeof v === "string" && /\.(html|css|js|tsx?)$/.test(name))
      for (const r of externalRefs(v)) problems.push(`외부 참조(E-01) ${name}: ${r}`);
  if (problems.length > 0) return { ok: false, code: "EXPORT_ERROR", problems };

  const fileName = `${inp.brandSlug}-${inp.variant}-v${inp.versionNo}-${inp.format}.zip`;
  return { ok: true, fileName, zip: zipFiles(files), files };
}
