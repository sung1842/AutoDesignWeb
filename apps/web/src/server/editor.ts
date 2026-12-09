// S09 /edit/[mockupId] 서버 측(01장 1.8, ASM-148): 소유 확인 → v1 명세·트리 → 선택지·현재 미리보기.
// 미리보기 서버 액션도 이 파일의 previewFor를 쓴다(저장 게이트와 같은 applyEdit).
import { EditStateSchema, type EditState } from "@tastefit/api-contract";
import { q, type Row, type Tx } from "@tastefit/db";
import { standardTree, type Deck, type DesignSpec } from "@tastefit/design-spec";
import type { Deps } from "./api";
import { requireUser } from "./auth";
import type { TokenKit } from "../lib/edit-kit";
import type { CompileKit } from "../lib/edit-preview";
import { DESIGN } from "./edit";
import { buildCompileKit, buildTokenKit } from "./edit-kit";
import {
  editOptions,
  harmonyName,
  previewEdit,
  type EditOptions,
  type EditPreview,
} from "./edit-options";
import { ApiError, type Ctx } from "./http";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Source {
  mockup: Row;
  spec: DesignSpec;
  brand: { name?: string };
  v1: { tokens: unknown; layout_tree: unknown };
  current: Row | null;
  deck: Deck | null;
}

async function source(tx: Tx, uid: string, id: string): Promise<Source> {
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "no mockup");
  const m = (await q(tx, "select * from mockups where id = $1 and owner_id = $2", [id, uid]))
    .rows[0];
  if (!m) throw new ApiError("NOT_FOUND", "no mockup");
  const vs = await q(tx, "select * from mockup_versions where mockup_id = $1 order by version_no", [
    m.id,
  ]);
  const v1 = vs.rows.find((v) => Number(v.version_no) === 1);
  if (!v1) throw new ApiError("NOT_FOUND", "not selected");
  const job = await q(
    tx,
    `select g.design_spec, g.copy_deck, p.brand from generation_jobs g join projects p on p.id = g.project_id where g.id = $1`,
    [m.job_id],
  );
  const spec = ((job.rows[0]?.design_spec ?? {}) as Record<string, DesignSpec>)[String(m.variant)];
  if (!spec) throw new ApiError("NOT_FOUND", "no spec");
  return {
    mockup: m,
    spec,
    brand: (job.rows[0]?.brand ?? {}) as { name?: string },
    v1: { tokens: v1.tokens, layout_tree: v1.layout_tree },
    current: vs.rows.find((v) => v.id === m.current_version_id) ?? null,
    deck: (job.rows[0]?.copy_deck ?? null) as Deck | null,
  };
}

export interface GateItem {
  code: string;
  viewport: string | null;
  sectionId: string | null;
}
export interface EditorView {
  mockupId: string;
  jobId: string;
  brandName: string;
  adopted: boolean;
  isFallback: boolean;
  options: EditOptions;
  /** 텍스트 v1 값(경로 → 문자열), 이미지 v1 값. */
  saved: {
    versionId: string;
    versionNo: number;
    gateStatus: string;
    gateFailed: GateItem[];
    editState: EditState;
  };
  versions: { versionId: string; versionNo: number; createdAt: string; gateStatus: string }[];
  preview: EditPreview;
  original: EditPreview;
  /** 브라우저 미리보기용 토큰 키트(05g, ASM-159). */
  kit: TokenKit;
  /** 브라우저 컴파일 키트(05g3, ASM-160). */
  compile: CompileKit;
}

/** gate_report.hard[] 실패 항목 → 화면 목록(1.8.6). */
function gateItems(report: unknown): GateItem[] {
  const hard = ((report as { hard?: unknown[] } | null)?.hard ?? []) as Record<string, unknown>[];
  return hard
    .filter((h) => h.status === "fail")
    .map((h) => {
      const where = Array.isArray(h.where) ? (h.where[0] as Record<string, unknown>) : null;
      return {
        code: String(h.code ?? `GATE_FAILED:${String(h.id)}`),
        viewport: where?.viewport ? String(where.viewport) : null,
        sectionId: where?.sectionId ? String(where.sectionId) : null,
      };
    });
}

export async function loadEditor(
  c: Ctx,
  d: Deps,
  id: string,
  webOrigin: string,
): Promise<EditorView> {
  const u = await requireUser(c, d);
  return d.db.withService(async (tx) => {
    const s = await source(tx, u.id, id);
    const cur = s.current;
    const es = EditStateSchema.parse(cur?.edit_state ?? {});
    const vs = await q(
      tx,
      "select id, version_no, created_at, gate_status from mockup_versions where mockup_id = $1 order by version_no desc limit 20",
      [s.mockup.id],
    );
    const empty = EditStateSchema.parse({});
    const options = editOptions(s.spec, s.v1.layout_tree, undefined, s.deck);
    const kit = buildTokenKit(s.spec, options);
    return {
      mockupId: String(s.mockup.id),
      jobId: String(s.mockup.job_id),
      brandName: s.brand.name ?? "",
      adopted: s.mockup.adopted_at !== null,
      isFallback: s.mockup.is_fallback === true,
      options,
      saved: {
        versionId: String(cur?.id ?? ""),
        versionNo: Number(cur?.version_no ?? 1),
        gateStatus: String(cur?.gate_status ?? "passed"),
        gateFailed: gateItems(cur?.gate_report ?? null),
        editState: es,
      },
      versions: vs.rows.map((v) => ({
        versionId: String(v.id),
        versionNo: Number(v.version_no),
        createdAt: new Date(String(v.created_at)).toISOString(),
        gateStatus: String(v.gate_status),
      })),
      preview: previewEdit(s.spec, s.v1, es, s.brand, webOrigin),
      original: previewEdit(s.spec, s.v1, empty, s.brand, webOrigin),
      kit,
      compile: buildCompileKit(s.spec, s.v1, kit, options, webOrigin),
    };
  });
}

/** 조작 직후 미리보기(서버 액션). 입력은 EditState 스키마로 검증한다. */
export async function previewFor(
  c: Ctx,
  d: Deps,
  id: string,
  raw: unknown,
  webOrigin: string,
): Promise<EditPreview> {
  const u = await requireUser(c, d);
  const es = EditStateSchema.parse(raw);
  const s = await d.db.withService((tx) => source(tx, u.id, id));
  return previewEdit(s.spec, s.v1, es, s.brand, webOrigin);
}

/** 버전 게이트 상태 폴링용(저장 뒤 pending → passed|failed). */
export async function versionStatus(
  c: Ctx,
  d: Deps,
  id: string,
  versionId: string,
): Promise<{ gateStatus: string; gateFailed: GateItem[] }> {
  const u = await requireUser(c, d);
  return d.db.withService(async (tx) => {
    if (!UUID.test(id) || !UUID.test(versionId)) throw new ApiError("NOT_FOUND", "no version");
    const r = await q(
      tx,
      "select gate_status, gate_report from mockup_versions where id = $1 and mockup_id = $2 and owner_id = $3",
      [versionId, id, u.id],
    );
    const v = r.rows[0];
    if (!v) throw new ApiError("NOT_FOUND", "no version");
    return { gateStatus: String(v.gate_status), gateFailed: gateItems(v.gate_report) };
  });
}

/** S11 공유 설정 상태(소유 시안의 공유 링크·공유 시점 버전 번호). 링크가 없으면 null. */
export async function shareState(
  c: Ctx,
  d: Deps,
  id: string,
): Promise<{
  shareId: string;
  isPublic: boolean;
  versionNo: number;
  currentNo: number;
  url: string;
} | null> {
  const u = await requireUser(c, d);
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "no mockup");
  return d.db.withService(async (tx) => {
    const r = await q(
      tx,
      `select s.id, s.is_public, v.version_no,
              (select c.version_no from mockup_versions c where c.id = m.current_version_id) as current_no
         from share_links s join mockups m on m.id = s.mockup_id
         left join mockup_versions v on v.id = s.version_id
        where s.mockup_id = $1 and m.owner_id = $2`,
      [id, u.id],
    );
    const s = r.rows[0];
    if (!s) return null;
    return {
      shareId: String(s.id),
      isPublic: s.is_public === true,
      versionNo: Number(s.version_no ?? 0),
      currentNo: Number(s.current_no ?? 0),
      url: `${d.webOrigin}/p/${String(s.id)}`,
    };
  });
}

/** 01장 1.12.1 S09 상태(ASM-208). S10·S11 모달 상태는 각 모달이 받는다. */
export const S09_STATES = [
  "loading",
  "save_failed",
  "version_conflict",
  "edit_gate_failed",
  "contrast_rejected",
  "gate_failed",
  "gate_pending",
  "auto_fixed",
  "harmony_low",
  "mobile_readonly",
  "narrow_edit",
] as const;
export type S09State = (typeof S09_STATES)[number];

/** 상태 화면용 고정 EditorView(DB 없음, T1·saas 표준 트리, 시각 회귀 결정성. ASM-208). */
export function editorFixture(state: S09State | null, webOrigin: string): EditorView {
  const data = DESIGN();
  const { spec, tree } = standardTree("T1", "saas", data);
  const s = spec as DesignSpec;
  const v1 = { tokens: s.tokens, layout_tree: tree };
  const es = EditStateSchema.parse({});
  const options = editOptions(s, tree, data);
  const kit = buildTokenKit(s, options, data);
  const preview = previewEdit(s, v1, es, { name: "한결" }, webOrigin, data);
  const ID = "00000000-0000-4000-8000-0000000000e0";
  const VID = "00000000-0000-4000-8000-0000000000e1";
  const gateStatus =
    state === "gate_failed" ? "failed" : state === "gate_pending" ? "pending" : "passed";
  return {
    mockupId: ID,
    jobId: "00000000-0000-4000-8000-0000000000a0",
    brandName: "한결",
    adopted: false,
    isFallback: false,
    options,
    saved: {
      versionId: VID,
      versionNo: 2,
      gateStatus,
      gateFailed:
        state === "gate_failed"
          ? [
              {
                code: "GATE_FAILED:G-05",
                viewport: "375",
                sectionId: options.sections[0]?.id ?? null,
              },
              { code: "GATE_FAILED:G-06", viewport: "768", sectionId: null },
            ]
          : [],
      editState: es,
    },
    versions: [{ versionId: VID, versionNo: 2, createdAt: "2026-12-01T09:10:00.000Z", gateStatus }],
    preview:
      state === "harmony_low"
        ? { ...preview, harmony: preview.harmonyFloor - 8, harmonyWorst: harmonyName("H3") }
        : preview,
    original: preview,
    kit,
    compile: buildCompileKit(s, v1, kit, options, webOrigin, data),
  };
}
