// 06장 6.4.3 시안·버전 라우트(M6): select(v1)·GET·restore. 버전 저장(재검증)은 saveVersion(같은 파일, M6-03b).
// 버전은 append-only 전체 스냅샷(D-0614): tokens·layout_tree를 통째로 복사하고 기존 행은 고치지 않는다.
import { createHash } from "node:crypto";
import {
  AdoptionFollowupReqSchema,
  CHANGE_SOURCE_OF,
  IDEMPOTENCY_KEY,
  RestoreReqSchema,
  VersionSaveReqSchema,
  type EditState,
} from "@tastefit/api-contract";
import { judgeAbuse } from "@tastefit/compliance";
import { findRepoRoot, thresholdNumber } from "@tastefit/config";
import { q, type Row, type Tx } from "@tastefit/db";
import {
  deriveTokens,
  inFeasible,
  loadDesignData,
  presetOfType,
  ratio2,
  type DesignData,
  type DesignSpec,
} from "@tastefit/design-spec";
import { treeLint } from "@tastefit/linter";
import { GATE_FNS } from "@tastefit/scoring";
import type { Deps } from "./api";
import { requireUser } from "./auth";
import { serverEvent } from "./events";
import { ApiError, ensureAnon, parsed, readJson, type Ctx } from "./http";
import { currentSeason } from "./survey";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 소유 시안 행(잠금). 남의 것·없는 것 = 404. */
async function ownedMockup(tx: Tx, uid: string, id: string, lock = false): Promise<Row> {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "no mockup");
  const r = await q(
    tx,
    `select * from mockups where id = $1 and owner_id = $2${lock ? " for update" : ""}`,
    [id, uid],
  );
  const m = r.rows[0];
  if (!m) throw new ApiError("NOT_FOUND", "no mockup");
  return m;
}

/** 버전 INSERT(version_no = 최대 + 1) + mockups.current_version_id 갱신. */
export async function insertVersion(
  tx: Tx,
  m: Row,
  v: {
    parentId: string | null;
    source: string;
    editState: unknown;
    tokens: unknown;
    layoutTree: unknown;
    renderHash: string;
    gateStatus?: "pending" | "passed" | "failed";
    gateReport?: unknown;
  },
): Promise<{ versionId: string; versionNo: number }> {
  const n = await q(
    tx,
    "select coalesce(max(version_no), 0)::int as n from mockup_versions where mockup_id = $1",
    [m.id],
  );
  const no = Number(n.rows[0]?.n ?? 0) + 1;
  const r = await q(
    tx,
    `insert into mockup_versions (mockup_id, owner_id, version_no, parent_version_id, change_source, edit_state, tokens, layout_tree, gate_status, gate_report, render_hash)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
    [
      m.id,
      m.owner_id,
      no,
      v.parentId,
      v.source,
      JSON.stringify(v.editState ?? {}),
      JSON.stringify(v.tokens),
      JSON.stringify(v.layoutTree),
      v.gateStatus ?? "pending",
      v.gateReport === undefined ? null : JSON.stringify(v.gateReport),
      v.renderHash,
    ],
  );
  const versionId = String(r.rows[0]?.id);
  await q(tx, "update mockups set current_version_id = $2 where id = $1", [m.id, versionId]);
  return { versionId, versionNo: no };
}

/**
 * POST /api/mockups/:id/select: 최초 선택이면 v1(change_source=select, 후보 스냅샷) 생성 → 201,
 * 이미 있으면 200 + 기존 v1. v1의 게이트 상태는 생성 게이트를 통과해 노출된 후보이므로 passed(4.10, R-13).
 */
export async function selectMockup(
  c: Ctx,
  d: Deps,
  id: string,
): Promise<{ status: number; body: { versionId: string; versionNo: number } }> {
  const u = await requireUser(c, d);
  const anon = ensureAnon(c);
  return d.db.withService(async (tx) => {
    const m = await ownedMockup(tx, u.id, id, true);
    const v1 = await q(
      tx,
      "select id from mockup_versions where mockup_id = $1 and version_no = 1",
      [m.id],
    );
    if (v1.rows[0])
      return { status: 200, body: { versionId: String(v1.rows[0].id), versionNo: 1 } };
    const cand = await q(
      tx,
      "select tokens, layout_tree, render_hash, quality_report, eligible from candidates where id = $1",
      [m.candidate_id],
    );
    const cr = cand.rows[0];
    if (!cr) throw new ApiError("NOT_FOUND", "no candidate");
    const out = await insertVersion(tx, m, {
      parentId: null,
      source: "select",
      editState: {},
      tokens: cr.tokens,
      layoutTree: cr.layout_tree,
      renderHash: String(cr.render_hash ?? ""),
      // 노출 시안(생성 게이트 통과)만 passed. 폴백·픽스처처럼 게이트 통과 기록이 없으면 pending → 버전 게이트 잡이 판정
      gateStatus: cr.eligible === true || m.is_fallback === true ? "passed" : "pending",
      gateReport: cr.quality_report ?? null,
    });
    await q(tx, "update mockups set selected_at = coalesce(selected_at, now()) where id = $1", [
      m.id,
    ]);
    await serverEvent(tx, {
      name: "mockup_select",
      anonId: anon,
      userId: u.id,
      tv: await currentSeason(tx),
      props: {
        job_id: String(m.job_id),
        mockup_id: String(m.id),
        variant: String(m.variant),
        is_fallback: m.is_fallback === true,
      },
    });
    return { status: 201, body: out };
  });
}

const versionView = (v: Row): Record<string, unknown> => ({
  versionId: String(v.id),
  versionNo: Number(v.version_no),
  changeSource: String(v.change_source),
  tokens: v.tokens,
  layoutTree: v.layout_tree,
  editState: v.edit_state ?? {},
  gateStatus: String(v.gate_status),
  gateReport: v.gate_report ?? null,
  renderHash: String(v.render_hash ?? ""),
  createdAt: new Date(String(v.created_at)).toISOString(),
});

/** GET /api/mockups/:id: {mockup, currentVersion, versions, compilerVersion, assetsManifestHash}. */
export async function getMockup(c: Ctx, d: Deps, id: string): Promise<Record<string, unknown>> {
  const u = await requireUser(c, d);
  return d.db.withService(async (tx) => {
    const m = await ownedMockup(tx, u.id, id);
    const vs = await q(
      tx,
      "select * from mockup_versions where mockup_id = $1 order by version_no",
      [m.id],
    );
    const cur = vs.rows.find((v) => v.id === m.current_version_id) ?? vs.rows[vs.rows.length - 1];
    const job = await q(tx, "select config_snapshot from generation_jobs where id = $1", [
      m.job_id,
    ]);
    const snap = (job.rows[0]?.config_snapshot ?? {}) as Record<string, unknown>;
    return {
      mockup: {
        mockupId: String(m.id),
        jobId: String(m.job_id),
        projectId: String(m.project_id),
        variant: String(m.variant),
        isFallback: m.is_fallback === true,
        selectedAt: m.selected_at ? new Date(String(m.selected_at)).toISOString() : null,
        adoptedAt: m.adopted_at ? new Date(String(m.adopted_at)).toISOString() : null,
      },
      currentVersion: cur ? versionView(cur) : null,
      versions: vs.rows.map((v) => ({
        versionId: String(v.id),
        versionNo: Number(v.version_no),
        changeSource: String(v.change_source),
        gateStatus: String(v.gate_status),
        createdAt: new Date(String(v.created_at)).toISOString(),
      })),
      compilerVersion: String(snap.compilerVersion ?? "1"),
      assetsManifestHash: String(snap.assetsManifestHash ?? ""),
    };
  });
}

/** POST /api/mockups/:id/restore {versionId}: 과거 버전을 복사한 새 버전(change_source=restore) → 201. */
export async function restoreVersion(
  c: Ctx,
  d: Deps,
  id: string,
): Promise<{ versionId: string; versionNo: number }> {
  const u = await requireUser(c, d);
  const b = parsed(RestoreReqSchema.safeParse(await readJson(c)));
  return d.db.withService(async (tx) => {
    const m = await ownedMockup(tx, u.id, id, true);
    const src = await q(tx, "select * from mockup_versions where id = $1 and mockup_id = $2", [
      b.versionId,
      m.id,
    ]);
    const v = src.rows[0];
    if (!v) throw new ApiError("NOT_FOUND", "no version");
    return insertVersion(tx, m, {
      parentId: (m.current_version_id as string | null) ?? null,
      source: "restore",
      editState: v.edit_state,
      tokens: v.tokens,
      layoutTree: v.layout_tree,
      renderHash: String(v.render_hash ?? ""),
      // 같은 스냅샷의 게이트 결과를 그대로 쓴다(렌더 입력이 같다, render_hash 동일)
      gateStatus: v.gate_status as "pending" | "passed" | "failed",
      gateReport: v.gate_report ?? null,
    });
  });
}

// ── 버전 저장(4.15.2 저장 게이트, D-0623, R-17) ─────────────────────────────────────────────

/** 렌더 없이 판정하는 저장 게이트(D-0623). 실패 ID는 `GATE_FAILED:<id>`(R-13). */
type SaveGateId = "G-01" | "G-02" | "G-09" | "G-10" | "G-12" | "G-13";
interface Violation {
  gateId: SaveGateId;
  slotId?: string;
  value?: string;
  reason?: string;
}

const DESIGN = (): DesignData => (DESIGN_DATA ??= loadDesignData(findRepoRoot()));
let DESIGN_DATA: DesignData | null = null;

type Slot = Record<string, unknown>;
interface Section {
  id: string;
  block: string;
  variant: string;
  hidden?: boolean;
  slots: Record<string, Slot>;
}
interface Tree {
  nav?: { variant: string; slots: Record<string, Slot> };
  sections: Section[];
  footer?: { variant: string; slots: Record<string, Slot> };
  [k: string]: unknown;
}

/** 슬롯 값의 표시 텍스트 노드(copy.text·link.label.text). 배열 슬롯은 인덱스로 고른다. */
function textNode(slot: unknown, index: number | null): { text: string } | null {
  const v = Array.isArray(slot) ? slot[index ?? 0] : slot;
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const copy = (o.copy ?? (o.link as Record<string, unknown> | undefined)?.label) as
    { text?: unknown; copy?: { text?: unknown } } | undefined;
  const leaf = (copy && "copy" in copy ? copy.copy : copy) as { text?: unknown } | undefined;
  return leaf && typeof leaf.text === "string" ? (leaf as { text: string }) : null;
}

/** EditState → v1 트리 사본에 적용. 경로가 트리에 없으면 G-01 위반. */
function applyTree(
  v1: Tree,
  es: EditState,
): { tree: Tree; violations: Violation[]; edited: string[] } {
  const tree = JSON.parse(JSON.stringify(v1)) as Tree;
  const violations: Violation[] = [];
  const edited: string[] = [];
  const byId = new Map(tree.sections.map((s) => [s.id, s]));
  const fixed = new Set(["hero"]);
  if (es.sections.order) {
    const ids = tree.sections.map((s) => s.id);
    const same =
      es.sections.order.length === ids.length && es.sections.order.every((x) => byId.has(x));
    if (!same || es.sections.order[0] !== ids[0])
      violations.push({ gateId: "G-01", reason: "section_order" });
    else tree.sections = es.sections.order.map((x) => byId.get(x) as Section);
  }
  for (const id of es.sections.hidden ?? []) {
    const s = byId.get(id);
    if (!s || fixed.has(s.block)) violations.push({ gateId: "G-01", slotId: id, reason: "hide" });
    else s.hidden = true;
  }
  for (const [id, variant] of Object.entries(es.sections.variants ?? {})) {
    const s = byId.get(id);
    if (!s) violations.push({ gateId: "G-01", slotId: id, reason: "variant" });
    else s.variant = variant;
  }
  const slotOf = (path: string): { node: { text: string } | null; holder: Slot | null } => {
    const [, sec = "", slot = "", idx] = path.split(".");
    const owner =
      sec === "nav" ? tree.nav : sec === "footer" ? tree.footer : (byId.get(sec) ?? null);
    const raw = owner?.slots?.[slot];
    return {
      node: textNode(raw, idx === undefined ? null : Number(idx)),
      holder: (raw ?? null) as Slot | null,
    };
  };
  for (const [path, text] of Object.entries(es.texts)) {
    const { node } = slotOf(path);
    if (!node) violations.push({ gateId: "G-01", slotId: path, reason: "slot" });
    else {
      node.text = text.normalize("NFC");
      edited.push(node.text);
    }
  }
  for (const [path, assetId] of Object.entries(es.images)) {
    const { holder } = slotOf(path);
    const img = (holder as { image?: { asset_id?: string } } | null)?.image;
    if (!img) violations.push({ gateId: "G-01", slotId: path, reason: "image" });
    else img.asset_id = assetId;
  }
  return { tree, violations, edited };
}

/** 슬롯 텍스트 전부(G-10 위치별·G-13 전체). */
function textsOf(x: unknown, out: string[] = []): string[] {
  if (Array.isArray(x)) for (const v of x) textsOf(v, out);
  else if (x && typeof x === "object")
    for (const [k, v] of Object.entries(x as Record<string, unknown>))
      if (k === "text" && typeof v === "string") out.push(v);
      else textsOf(v, out);
  return out;
}

/** 토큰 쌍 대비(4.15.2 저장 시 토큰 대비 검사, 03장 3.1.3 본문 쌍). */
function tokenContrast(tokens: Record<string, unknown>): string[] {
  const color = (tokens.color ?? {}) as Record<string, { $value?: { hex?: string } }>;
  const hex = (n: string) => color[n]?.$value?.hex ?? "";
  const body = thresholdNumber("generation.contrastBodyMin");
  const pairs: [string, string][] = [
    ["fg", "bg"],
    ["fg", "surface"],
    ["fg-muted", "bg"],
    ["on-primary", "primary"],
    ["fg-inverse", "surface-inverse"],
  ];
  return pairs
    .filter(([a, b]) => hex(a) && hex(b) && ratio2(hex(a), hex(b)) < body)
    .map(([a, b]) => `${a}/${b}`);
}

const sha = (x: unknown): string => createHash("sha256").update(JSON.stringify(x)).digest("hex");

/**
 * POST /api/mockups/:id/versions: EditState를 v1 스냅샷에 다시 적용(R-17) → 저장 게이트 → pending INSERT.
 * 실패 422 EDIT_GATE_FAILED{failed, violations}, 옛 base 409 VERSION_CONFLICT, 같은 키 재요청은 저장 응답 재생(6.4.4).
 */
export async function saveVersion(
  c: Ctx,
  d: Deps,
  id: string,
): Promise<{ versionId: string; versionNo: number; gateStatus: "pending" }> {
  const u = await requireUser(c, d);
  const anon = ensureAnon(c);
  const key = c.req.headers.get("idempotency-key");
  if (!key) throw new ApiError("IDEMPOTENCY_KEY_REQUIRED", "Idempotency-Key required");
  if (!IDEMPOTENCY_KEY.test(key))
    throw new ApiError("VALIDATION_FAILED", "bad Idempotency-Key", {
      issues: [{ path: "headers.idempotency-key", code: "format" }],
    });
  const raw = await readJson(c);
  const b = parsed(VersionSaveReqSchema.safeParse(raw));
  const route = `POST /api/mockups/${id}/versions`;
  const reqSha = sha(raw);
  return d.db.withService(async (tx) => {
    const m = await ownedMockup(tx, u.id, id, true);
    const prev = await q(
      tx,
      "select request_sha256, response_body from idempotency_keys where owner_key = $1 and route = $2 and key = $3",
      [`u:${u.id}`, route, key],
    );
    if (prev.rows[0]) {
      if (prev.rows[0].request_sha256 !== reqSha)
        throw new ApiError("IDEMPOTENCY_KEY_REUSED", "same key, different body");
      return prev.rows[0].response_body as {
        versionId: string;
        versionNo: number;
        gateStatus: "pending";
      };
    }
    if (m.current_version_id !== b.baseVersionId)
      throw new ApiError("VERSION_CONFLICT", "base is not current", {
        currentVersionId: m.current_version_id ?? null,
      });
    const v1r = await q(
      tx,
      "select tokens, layout_tree from mockup_versions where mockup_id = $1 and version_no = 1",
      [m.id],
    );
    const v1 = v1r.rows[0];
    if (!v1) throw new ApiError("VERSION_CONFLICT", "no v1");
    const job = await q(
      tx,
      `select g.design_spec, p.brand from generation_jobs g join projects p on p.id = g.project_id where g.id = $1`,
      [m.job_id],
    );
    const spec = ((job.rows[0]?.design_spec ?? {}) as Record<string, DesignSpec>)[
      String(m.variant)
    ];
    if (!spec) throw new ApiError("NOT_FOUND", "no spec");
    const brand = (job.rows[0]?.brand ?? {}) as { name?: string; brandColor?: string };
    const es = b.editState;
    const violations: Violation[] = [];

    // ① L2: 4.15.1 선택지(프리셋 허용·상충·용도 금지) 밖이면 G-12 명세 무결성
    const data = DESIGN();
    const l2: DesignSpec["l2"] = { ...spec.l2 };
    for (const [k, v] of Object.entries(es.l2)) if (v !== undefined) l2[k] = String(v);
    let tokens = v1.tokens as Record<string, unknown>;
    if (Object.keys(es.l2).length) {
      const ok = inFeasible(
        l2,
        { typeId: spec.type_id, purpose: spec.purpose, signatureId: spec.signature?.id },
        data,
      );
      if (!ok) violations.push({ gateId: "G-12", reason: "edit_out_of_range" });
      else {
        const preset = presetOfType(spec.type_id, data);
        tokens = deriveTokens(
          {
            presetId: preset.id,
            l2,
            // 생성 때와 같은 입력(명세의 브랜드 색 기록, 3.13)으로 다시 만든다(G-12 일치)
            brand: spec.brand_color?.hex_in ? { hex: spec.brand_color.hex_in } : null,
          },
          data,
        ).tokenSet;
        for (const pair of tokenContrast(tokens))
          violations.push({ gateId: "G-02", value: pair, reason: "contrast" });
      }
    }
    // ② 트리: 섹션·텍스트·이미지
    const t = applyTree(v1.layout_tree as Tree, es);
    violations.push(...t.violations);
    const g01 = GATE_FNS["G-01"]?.({ spec: { ...spec, l2 }, tree: t.tree });
    if (g01 && !g01.pass) violations.push({ gateId: "G-01", reason: g01.violations.join("; ") });
    const g09 = GATE_FNS["G-09"]?.({ lint: treeLint({ ...spec, l2 }, t.tree) });
    if (g09 && !g09.pass) violations.push({ gateId: "G-09", reason: g09.violations.join("; ") });
    const where = (blk: string): string[] =>
      blk === "footer"
        ? textsOf(t.tree.footer)
        : textsOf(t.tree.sections.filter((s) => s.block === blk));
    // nav 워드마크는 렌더러가 브랜드명으로 그린다(트리에 편집 슬롯 없음) → 정적 판정은 hero·footer 텍스트만 본다
    const g10 = GATE_FNS["G-10"]?.({
      brandName: brand.name ?? "",
      nav: [brand.name ?? ""],
      hero: where("hero"),
      footer: where("footer"),
    });
    if (g10 && !g10.pass) violations.push({ gateId: "G-10", reason: g10.violations.join("; ") });
    // ③ 편집 텍스트 슬롯 남용 판정(08장 8.9.2, S-24)
    for (const a of judgeAbuse(t.edited))
      violations.push({ gateId: "G-13", value: a.term, reason: a.reason });

    if (violations.length) {
      const failed = [...new Set(violations.map((v) => `GATE_FAILED:${v.gateId}`))];
      throw new ApiError("EDIT_GATE_FAILED", "edit gate failed", { failed, violations });
    }
    const out = await insertVersion(tx, m, {
      parentId: String(m.current_version_id),
      source: CHANGE_SOURCE_OF[b.trigger] ?? "edit_manual",
      editState: es,
      tokens,
      layoutTree: t.tree,
      renderHash: sha({ tokens, tree: t.tree }),
    });
    const body = { ...out, gateStatus: "pending" as const };
    await q(
      tx,
      `insert into idempotency_keys (owner_key, route, key, request_sha256, status_code, response_body)
       values ($1, $2, $3, $4, 201, $5)`,
      [`u:${u.id}`, route, key, reqSha, JSON.stringify(body)],
    );
    const tv = await currentSeason(tx);
    for (const o of es.ops.slice(-EDIT_EVENT_MAX))
      if (o.kind !== "auto_fix" && o.kind !== "reset")
        await serverEvent(tx, {
          name: "mockup_edit",
          anonId: anon,
          userId: u.id,
          tv,
          props: { mockup_id: String(m.id), kind: o.kind, target: o.path.slice(0, 64) },
        });
    return body;
  });
}
/** 저장 1회당 mockup_edit 이벤트 상한(ops 최근분만, 00장 8.3). */
const EDIT_EVENT_MAX = 10;

/**
 * POST /api/mockups/:id/adoption-followup(06장 6.4.3, T-22): 소유·채택 시안만(아니면 404). 이미 응답·닫기 → 409.
 * dismissed는 followup_dismissed_at만(이벤트 없음), 그 밖은 followup_answered_at + adoption_followup_answer.
 */
export async function adoptionFollowup(c: Ctx, d: Deps, id: string, body: unknown): Promise<void> {
  const u = await requireUser(c, d);
  const b = parsed(AdoptionFollowupReqSchema.safeParse(body));
  const anon = ensureAnon(c);
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "no mockup");
  await d.db.withService(async (tx) => {
    const m = (
      await q(
        tx,
        `select id, adopted_at, followup_answered_at, followup_dismissed_at from mockups
          where id = $1 and owner_id = $2 for update`,
        [id, u.id],
      )
    ).rows[0];
    if (!m || !m.adopted_at) throw new ApiError("NOT_FOUND", "no adopted mockup");
    if (m.followup_answered_at || m.followup_dismissed_at)
      throw new ApiError("FOLLOWUP_ALREADY_ANSWERED", "followup already answered");
    if (b.answer === "dismissed") {
      await q(tx, "update mockups set followup_dismissed_at = now() where id = $1", [id]);
      return;
    }
    await q(tx, "update mockups set followup_answered_at = now() where id = $1", [id]);
    await serverEvent(tx, {
      name: "adoption_followup_answer",
      anonId: anon,
      userId: u.id,
      tv: await currentSeason(tx),
      props: { mockup_id: id, answer: b.answer },
    });
  });
}
