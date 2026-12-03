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

/** 공유 링크 → 공유 시점 버전(tokens·layout_tree) + 명세. 비공개·숨김·없음 = null(ASM-152). */
export async function loadShare(
  db: DbPort,
  shareId: string,
): Promise<{ spec: unknown; tree: unknown } | null> {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(shareId)) return null;
  const r = await db.withService((tx) =>
    q(
      tx,
      `select v.tokens, v.layout_tree, v.edit_state, m.variant, j.design_spec
         from share_links s
         join mockup_versions v on v.id = s.version_id
         join mockups m on m.id = s.mockup_id
         join generation_jobs j on j.id = m.job_id
        where s.id = $1 and s.target_type = 'mockup' and s.is_public and s.hidden_at is null`,
      [shareId],
    ),
  );
  const row = r.rows[0];
  if (!row || !row.layout_tree) return null;
  const specs = isObj(row.design_spec) ? row.design_spec : {};
  const base = specs[String(row.variant)];
  if (!isObj(base)) return null;
  // 편집 버전의 L2(EditState.l2)를 명세에 겹친다(편집 미리보기·저장 게이트와 같은 입력, R-17)
  const el2 = (isObj(row.edit_state) && isObj(row.edit_state.l2) ? row.edit_state.l2 : {}) as Obj;
  const l2 = {
    ...(isObj(base.l2) ? base.l2 : {}),
    ...Object.fromEntries(Object.entries(el2).map(([k, v]) => [k, String(v)])),
  };
  return { spec: { ...base, l2, tokens: row.tokens }, tree: row.layout_tree };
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
    loadShare: (id) => loadShare(o.db, id),
    data: data(),
    onFonts: (plan) => {
      ensureFonts(plan);
    },
  };
  return handlePreview(req, deps);
}
