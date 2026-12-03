// preview 호스트(6.11.4, ASM-129): PREVIEW_ORIGIN 요청만 /render/{kind}/{id}를 처리한다. WEB_ORIGIN으로 온 요청은 404.
// 후보 = candidates.layout_tree + generation_jobs.design_spec[variant](토큰은 후보 행 값). 트리가 없으면 404.
import { findRepoRoot } from "@tastefit/config";
import { q, type DbPort } from "@tastefit/db";
import { loadDesignData } from "@tastefit/design-spec";
import { handlePreview, type PreviewDeps } from "../lib/preview";
import { ensureFonts, serveAsset } from "./static-assets";

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
let DATA: unknown = null;
const data = (): unknown => (DATA ??= loadDesignData(findRepoRoot()));

/** candidate id → 렌더 입력(소유자 포함). 형식 오류·없음 = null. */
export async function loadCandidate(
  db: DbPort,
  id: string,
): Promise<{ ownerId: string; spec: unknown; tree: unknown } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const r = await db.withService((tx) =>
    q(
      tx,
      `select c.owner_id, c.variant, c.tokens, c.layout_tree, j.design_spec
         from candidates c join generation_jobs j on j.id = c.job_id where c.id = $1`,
      [id],
    ),
  );
  const row = r.rows[0];
  if (!row || !row.layout_tree) return null;
  const specs = isObj(row.design_spec) ? row.design_spec : {};
  const base = specs[String(row.variant)];
  if (!isObj(base)) return null;
  return {
    ownerId: String(row.owner_id),
    spec: { ...base, tokens: row.tokens },
    tree: row.layout_tree,
  };
}

export interface PreviewHostEnv {
  WEB_ORIGIN: string;
  PREVIEW_ORIGIN: string;
  PREVIEW_SIGNING_SECRET: string;
  APP_ENV: string;
}

/** PREVIEW_ORIGIN 호스트 확인 후 handlePreview에 위임. */
export async function previewHost(
  req: Request,
  o: { db: DbPort; env: PreviewHostEnv; now?: () => number },
): Promise<Response> {
  const host = URL.canParse(o.env.PREVIEW_ORIGIN) ? new URL(o.env.PREVIEW_ORIGIN).host : null;
  if (!host || new URL(req.url).host !== host)
    return new Response("", { status: 404, headers: { "cache-control": "no-store" } });
  const asset = serveAsset(req, { root: findRepoRoot() });
  if (asset) return asset;
  const deps: PreviewDeps = {
    env: o.env,
    now: o.now ?? Date.now,
    loadCandidate: (id) => loadCandidate(o.db, id),
    data: data(),
    onFonts: (plan) => {
      ensureFonts(plan);
    },
  };
  return handlePreview(req, deps);
}
