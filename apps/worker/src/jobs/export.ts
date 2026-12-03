// 06장 6.4.3 내보내기 잡(형식 1개 = 1건, 04장 4.16, 08장 8.4.4): queued → running → succeeded|failed.
// 버전을 다시 컴파일해 used_assets(ASM-143)를 만들고 @tastefit/exporter로 zip을 조립해 exports 버킷
// `<owner_id>/<export_id>.zip`에 둔다. 성공 시 mark_adopted(mockupId,'export')가 true면 mockup_adopted(00장 8.3).
// 라이선스 대조 실패 = EXPORT_LICENSE_MISSING(재시도 없음, 객체 0), 그 밖의 오류 = EXPORT_ERROR.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkEvent } from "@tastefit/api-contract";
import { type AssetRegistry, type UsedAssets, registryIndex } from "@tastefit/assets";
import { materializeFonts } from "@tastefit/assets/fonts-node";
import { findRepoRoot } from "@tastefit/config";
import { q, type DbPort, type Tx } from "@tastefit/db";
import {
  exportTokens,
  loadDesignData,
  presetOfType,
  ratio2,
  type DesignData,
  type DesignSpec,
} from "@tastefit/design-spec";
import {
  type ExportFormat,
  type StyleguideInput,
  buildExport,
  colorHex,
  styleguideHtml,
} from "@tastefit/exporter";
import { compilePage } from "@tastefit/renderer";
import type { StoragePort } from "@tastefit/storage";
import { facesOf } from "../render/harness.js";

const ROOT = findRepoRoot();
const FONT_DIR = join(tmpdir(), "tastefit-export-fonts");
const APP_VERSION = process.env.APP_VERSION ?? "dev";
const CODE_LIBS: Readonly<Record<ExportFormat, string[]>> = {
  html_zip: [],
  react_zip: ["next", "react", "tailwindcss"],
  dtcg_json: [],
};

let DATA: DesignData | null = null;
const data = (): DesignData => (DATA ??= loadDesignData(ROOT));
let REG: AssetRegistry | null = null;
const defaultRegistry = (): AssetRegistry =>
  (REG ??= JSON.parse(
    readFileSync(join(ROOT, "packages/assets/registry.json"), "utf8"),
  ) as AssetRegistry);

export interface ExportDeps {
  db: DbPort;
  storage: StoragePort;
  /** 레지스트리 주입(테스트: 미등록 자산 픽스처). 없으면 packages/assets/registry.json. */
  registry?: AssetRegistry;
}

/** 브랜드명 → 파일명 슬러그(ASCII 영숫자·하이픈). 비면 `mockup-<id 앞 8자>`(ASM-144). */
export function brandSlug(name: string, mockupId: string): string {
  const s = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return s || `mockup-${mockupId.slice(0, 8)}`;
}

/** temp 서체(filesPending)의 실제 바이트 원본(subset_fonts.py FAMILY와 같은 규칙, ASM-141). */
function tempSourceId(classification: string): string {
  if (classification === "mono") return "tmp_font:noto-sans-mono-cjk-kr";
  return classification === "serif" ? "tmp_font:noto-serif-cjk-kr" : "tmp_font:noto-sans-cjk-kr";
}

/** 컴파일 결과 → used_assets(8.4.4)와 자산 바이트(서빙 절대 경로 → 바이트). */
export function collectAssets(
  html: string,
  reg: AssetRegistry,
  format: ExportFormat,
): { used: UsedAssets; files: Map<string, Uint8Array> } {
  const ix = registryIndex(reg);
  const used: UsedAssets = { fonts: [], icons: [], images: [], textures: [], code_libs: [] };
  const files = new Map<string, Uint8Array>();

  const plan = facesOf(html);
  if (plan.faces.length > 0) materializeFonts(plan, FONT_DIR);
  const fonts = new Map<string, { weights: Set<number>; files: Set<string> }>();
  const addFont = (id: string, w: number, file: string) => {
    const f = fonts.get(id) ?? { weights: new Set<number>(), files: new Set<string>() };
    f.weights.add(w);
    if (file) f.files.add(file);
    fonts.set(id, f);
  };
  for (const face of plan.faces) {
    const a = ix.fontFamily.get(face.family);
    const name = face.file.split("/").pop() ?? face.file;
    addFont(a?.asset_id ?? `font-family:${face.family}`, face.weight, name);
    if (a && a.meta.filesPending === true)
      addFont(tempSourceId(String(a.meta.classification ?? "")), face.weight, "");
    const p = join(FONT_DIR, face.file);
    if (existsSync(p)) files.set(face.file, readFileSync(p));
  }
  for (const [asset_id, f] of [...fonts].sort(([x], [y]) => (x < y ? -1 : 1)))
    used.fonts.push({
      asset_id,
      weights: [...f.weights].sort((a, b) => a - b),
      file_names: [...f.files].sort(),
    });

  const icons = new Map<string, Set<string>>();
  for (const m of html.matchAll(
    /<svg\b[^>]*\bdata-icon-set="([^"]+)"[^>]*\bdata-icon="([^"]+)"/g,
  )) {
    const set = m[1] ?? "";
    const id = ix.iconSet.get(set)?.asset_id ?? `icon-set:${set}`;
    const s = icons.get(id) ?? new Set<string>();
    s.add(m[2] ?? "");
    icons.set(id, s);
  }
  for (const [asset_id, s] of [...icons].sort(([x], [y]) => (x < y ? -1 : 1)))
    used.icons.push({ asset_id, icon_names: [...s].sort() });

  const byPath = new Map(
    reg.items.filter((a) => typeof a.meta.path === "string").map((a) => [String(a.meta.path), a]),
  );
  const seen = new Set<string>();
  for (const m of html.matchAll(/["'(]\/assets\/images\/([^"')\s]+)/g)) {
    const rel = decodeURIComponent(m[1] ?? "");
    if (seen.has(rel)) continue;
    seen.add(rel);
    const a = byPath.get(`data/images/${rel}`);
    const fileName = rel.split("/").pop() ?? rel;
    if (a?.type === "texture") used.textures.push({ asset_id: a.asset_id });
    else used.images.push({ asset_id: a?.asset_id ?? `img-path:${rel}`, file_name: fileName });
    const p = join(ROOT, "data/images", rel);
    if (existsSync(p)) files.set(`/assets/images/${rel}`, readFileSync(p));
  }
  for (const lib of CODE_LIBS[format]) used.code_libs.push({ asset_id: `tmp_code-lib:${lib}` });
  return { used, files };
}

/** 3.1.3 본문 대비 쌍(저장 게이트와 같은 목록, ASM-140) — styleguide 표기용. */
const CONTRAST_PAIRS: readonly [string, string][] = [
  ["fg", "bg"],
  ["fg", "surface"],
  ["fg-muted", "bg"],
  ["on-primary", "primary"],
  ["fg-inverse", "surface-inverse"],
];
let PAIRING_NAMES: Map<string, string> | null = null;
const pairingName = (code: string): string =>
  (PAIRING_NAMES ??= new Map(
    (
      JSON.parse(readFileSync(join(ROOT, "data/fonts/pairings.json"), "utf8")) as {
        items: { code: string; nameKo: string }[];
      }
    ).items.map((x) => [x.code, x.nameKo]),
  )).get(code) ?? "";

/** styleguide.html 입력(T-32): 그 버전 tokens·l2만. 앵커 프리셋은 "유형 기본값" 참고 행. */
export function styleguideInput(
  spec: DesignSpec,
  D: DesignData,
  m: { brand: string; presetId: string; versionNo: number },
): StyleguideInput {
  const color = (spec.tokens.color ?? {}) as Record<string, { $value?: unknown }>;
  const hex = (role: string) => colorHex(color[role]?.$value) ?? "";
  const preset = presetOfType(spec.type_id, D);
  const sig = spec.signature;
  const sigRow = sig
    ? (D.signatures.find((x) => x.sourceKo === sig.id) as { nameKo?: string } | undefined)
    : undefined;
  return {
    brand: m.brand,
    typeId: spec.type_id,
    variant: spec.variant,
    presetId: m.presetId,
    taxonomyVersion: spec.taxonomy_version,
    versionNo: m.versionNo,
    tokens: spec.tokens,
    guide: {
      pairingId: String(spec.l2["type.pairing_id"] ?? ""),
      pairingName: pairingName(String(spec.l2["type.pairing_id"] ?? "")),
      paletteId: String(spec.l2["color.palette_id"] ?? ""),
      paletteHex: ["bg", "surface", "fg", "primary", "accent"].map(hex).filter(Boolean),
      radiusFamily: String(spec.l2["shape.radius_family"] ?? ""),
    },
    pairs: CONTRAST_PAIRS.filter(([a, b]) => hex(a) && hex(b)).map(([a, b]) => ({
      fg: a,
      bg: b,
      ratio: ratio2(hex(a), hex(b)),
    })),
    signature: sig
      ? {
          id: sig.id,
          name: sigRow?.nameKo ?? sig.id,
          rule: `강도 ${sig.intensity}, 적용 ${sig.apply_to.join("·")}`,
        }
      : null,
    typeDefault: {
      pairingId: String(preset.l2["type.pairing_id"] ?? ""),
      paletteId: String(preset.l2["color.palette_id"] ?? ""),
      radiusFamily: String(preset.l2["shape.radius_family"] ?? ""),
    },
  };
}

async function workerEvent(
  tx: Tx,
  userId: string,
  name: string,
  props: Record<string, unknown>,
): Promise<void> {
  const c = checkEvent(name, props, "server");
  if (!c.ok) throw new Error(`workerEvent: ${c.issue}`);
  const anon = await q(
    tx,
    "select anon_id from identity_links where user_id = $1 order by linked_at desc limit 1",
    [userId],
  );
  const tv = await q(
    tx,
    "select version from taxonomy_releases where status = 'active' order by release_date desc, version desc limit 1",
    [],
  );
  await q(
    tx,
    `insert into events (event_id, name, ts, anon_id, user_id, session_id, source, app_version, taxonomy_version, device, props)
     values ($1, $2, now(), $3, $4, 'server', 'server', $5, $6, 'desktop', $7)`,
    [
      randomUUID(),
      name,
      String(anon.rows[0]?.anon_id ?? userId),
      userId,
      APP_VERSION,
      String(tv.rows[0]?.version ?? "unknown"),
      JSON.stringify(c.props),
    ],
  );
}

/** 내보내기 1건 처리. 이미 처리됐으면 그 상태를 돌려준다(멱등). */
export async function runExportJob(
  d: ExportDeps,
  exportId: string,
): Promise<"succeeded" | "failed" | "missing"> {
  const claimed = await d.db.withService(async (tx) => {
    const r = await q(
      tx,
      "update exports set status = 'running' where id = $1 and status = 'queued' returning id",
      [exportId],
    );
    if (r.rows[0]) return null;
    const s = await q(tx, "select status from exports where id = $1", [exportId]);
    return String(s.rows[0]?.status ?? "missing");
  });
  if (claimed === "succeeded" || claimed === "failed") return claimed;
  if (claimed !== null) return "missing";

  const t0 = Date.now();
  const row = await d.db.withService(
    async (tx) =>
      (
        await q(
          tx,
          `select e.format, e.owner_id, v.id as version_id, v.version_no, v.tokens, v.layout_tree, v.edit_state,
                  m.id as mockup_id, m.variant, m.is_fallback, g.design_spec, p.brand
             from exports e
             join mockup_versions v on v.id = e.version_id
             join mockups m on m.id = v.mockup_id
             join generation_jobs g on g.id = m.job_id
             join projects p on p.id = m.project_id
            where e.id = $1`,
          [exportId],
        )
      ).rows[0],
  );
  if (!row) return "missing";
  const format = String(row.format) as ExportFormat;
  const ownerId = String(row.owner_id);
  const mockupId = String(row.mockup_id);

  const fail = async (code: "EXPORT_LICENSE_MISSING" | "EXPORT_ERROR", why: string[]) => {
    process.stderr.write(`[export] ${exportId} ${code} ${why.slice(0, 5).join("; ")}\n`);
    await d.db.withService(async (tx) => {
      await q(
        tx,
        "update exports set status = 'failed', error_code = $2, finished_at = now() where id = $1",
        [exportId, code],
      );
      await workerEvent(tx, ownerId, "export_failed", {
        mockup_id: mockupId,
        format,
        error_code: code,
      });
    });
    return "failed" as const;
  };

  try {
    const base = ((row.design_spec ?? {}) as Record<string, DesignSpec>)[String(row.variant)];
    if (!base) return await fail("EXPORT_ERROR", ["design_spec 없음"]);
    const edits = ((row.edit_state as { l2?: Record<string, unknown> } | null)?.l2 ?? {}) as Record<
      string,
      unknown
    >;
    const l2 = { ...base.l2 };
    for (const [k, v] of Object.entries(edits)) if (v !== undefined) l2[k] = String(v);
    const tokens = row.tokens as Record<string, unknown>;
    const spec: DesignSpec = { ...base, l2, tokens };
    const D = data();
    const html = compilePage(spec, row.layout_tree, D).html;
    const reg = d.registry ?? defaultRegistry();
    const { used, files } = collectAssets(html, reg, format);
    const presetId = presetOfType(spec.type_id, D).id;
    const ext = ((tokens.$extensions as Record<string, Record<string, unknown>> | undefined)?.[
      "app.tastefit"
    ] ?? {}) as { accentTextSafe?: boolean; inverseButtonMode?: string };
    const tokenFiles = exportTokens(
      {
        tokenSet: tokens,
        accentTextSafe: ext.accentTextSafe === true,
        inverseButtonMode: ext.inverseButtonMode === "primary" ? "primary" : "invert",
      },
      { presetId, l2, taxonomyVersion: spec.taxonomy_version },
    );
    const brandName = String((row.brand as { name?: string } | null)?.name ?? "");
    const versionNo = Number(row.version_no);
    const r = buildExport({
      format,
      mockupId,
      versionNo,
      brandSlug: brandSlug(brandName, mockupId),
      variant: String(row.variant),
      typeId: spec.type_id,
      presetId,
      taxonomyVersion: spec.taxonomy_version,
      generatedAt: new Date().toISOString(),
      html,
      assetFiles: files,
      used,
      registry: reg,
      readText: (p) => readFileSync(join(ROOT, p), "utf8"),
      tokens: JSON.parse(tokenFiles["tokens/tokens.json"] ?? "{}") as Record<string, unknown>,
      tokenCss: {
        tokens: tokenFiles["tokens/tokens.css"] ?? "",
        theme: tokenFiles["tokens/theme.css"] ?? "",
      },
      styleguideHtml: styleguideHtml(
        styleguideInput(spec, D, {
          brand: brandName,
          presetId,
          versionNo,
        }),
      ),
    });
    if (!r.ok) return await fail(r.code, r.problems);

    const objectPath = `${ownerId}/${exportId}.zip`;
    const put = await d.storage.put("exports", objectPath, r.zip, {
      contentType: "application/zip",
    });
    await d.db.withService(async (tx) => {
      await q(
        tx,
        `update exports set status = 'succeeded', object_path = $2, bytes = $3, sha256 = $4, finished_at = now()
          where id = $1`,
        [exportId, objectPath, put.bytes, put.sha256],
      );
      await workerEvent(tx, ownerId, "export_complete", {
        mockup_id: mockupId,
        format,
        bytes: put.bytes,
        duration_ms: Date.now() - t0,
      });
      // 6.3.4 mark_adopted: 조건부 UPDATE 1행이면 최초 채택(00장 8.3, AC-00-10)
      const a = await q(
        tx,
        "update mockups set adopted_at = now(), adopted_via = 'export' where id = $1 and adopted_at is null returning id",
        [mockupId],
      );
      if (a.rows[0])
        await workerEvent(tx, ownerId, "mockup_adopted", {
          mockup_id: mockupId,
          via: "export",
          format,
          is_fallback: row.is_fallback === true,
          variant: String(row.variant),
        });
    });
    return "succeeded";
  } catch (e) {
    return await fail("EXPORT_ERROR", [String((e as Error).message ?? e)]);
  }
}

/** 워커 루프용: 가장 오래된 queued 내보내기 1건(없으면 null). */
export async function runNextExport(d: ExportDeps): Promise<string | null> {
  const r = await d.db.withService((tx) =>
    q(tx, "select id from exports where status = 'queued' order by created_at limit 1", []),
  );
  const id = r.rows[0]?.id;
  if (!id) return null;
  await runExportJob(d, String(id));
  return String(id);
}
