// 01장 1.8.6 EditOp·EditState, 04장 4.15.1 컨트롤 범위, 06장 6.4.3 버전 라우트(M6). 모양 결정은 ASM-138.
// 스타일 필드는 enum·ID·정수 인덱스만(연속 수치 0, AC-04-31). 서버는 이것을 tokens·layout_tree에 다시 적용한다(R-17).
import { z } from "zod";

/** 4.15.1 L2 스텝·후보 경로와 선택지(유형 허용 범위 검사는 서버·클라이언트 공통 로직이 한다). */
export const EDIT_L2 = {
  "type.pairing_id": z.string().regex(/^FP\d{2}$/),
  "color.palette_id": z.string().regex(/^PAL-T\d-[0-3]$/),
  "shape.radius_family": z.enum(["sharp", "soft", "round", "pill"]),
  "space.density": z.enum(["airy", "regular", "compact"]),
  "depth.shadow_level": z.number().int().min(0).max(2),
  "type.scale_ratio": z.enum(["1.2", "1.25", "1.333"]),
} as const;
export type EditL2Key = keyof typeof EDIT_L2;
export const EDIT_L2_KEYS = Object.keys(EDIT_L2) as EditL2Key[];

const SECTION_ID = /^[a-z][a-z0-9-]{1,23}$/;
/** 트리 슬롯 경로: `slots.<sectionId|nav|footer>.<slot>[.<index>[.sub]]`(sub = 목록 항목 둘째 줄, ASM-148). */
export const SLOT_PATH = /^slots\.[a-z][a-z0-9-]{1,23}\.[a-zA-Z_]{1,32}(\.\d{1,2}(\.sub)?)?$/;
const ASSET_ID = /^[a-z0-9_.:-]{1,64}$/;

const OpValue = z.union([
  z.string().max(400),
  z.number().int(),
  z.boolean(),
  z.array(z.string().max(64)).max(24),
]);
export const EDIT_OP_KINDS = [
  "step",
  "candidate",
  "section_order",
  "section_hide",
  "text",
  "auto_fix",
  "reset",
] as const;
export const EditOpSchema = z
  .object({
    opId: z.string().min(1).max(64),
    kind: z.enum(EDIT_OP_KINDS),
    path: z.string().min(1).max(120),
    before: OpValue,
    after: OpValue,
    ts: z.string().datetime(),
    causedBy: z.string().min(1).max(64).optional(),
  })
  .strict();
export type EditOp = z.infer<typeof EditOpSchema>;
/** 1.8.6 undo/redo 최근 50 op. */
export const EDIT_OPS_MAX = 50;

/** v1(선택 시점) 대비 적용된 값만 담는다. 비어 있으면 v1 그대로. */
export const EditStateSchema = z
  .object({
    l2: z
      .object(Object.fromEntries(EDIT_L2_KEYS.map((k) => [k, EDIT_L2[k].optional()])))
      .strict()
      .default({}),
    sections: z
      .object({
        order: z.array(z.string().regex(SECTION_ID)).max(16).optional(),
        hidden: z.array(z.string().regex(SECTION_ID)).max(16).optional(),
        variants: z.record(z.string().regex(SECTION_ID), z.string().max(40)).optional(),
      })
      .strict()
      .default({}),
    texts: z.record(z.string().regex(SLOT_PATH), z.string().max(400)).default({}),
    images: z.record(z.string().regex(SLOT_PATH), z.string().regex(ASSET_ID)).default({}),
    ops: z.array(EditOpSchema).max(EDIT_OPS_MAX).default([]),
  })
  .strict();
export type EditState = z.infer<typeof EditStateSchema>;

export const VERSION_TRIGGERS = ["autosave", "manual", "pre_export", "pre_share"] as const;
export const VersionSaveReqSchema = z
  .object({
    baseVersionId: z.string().uuid(),
    editState: EditStateSchema,
    trigger: z.enum(VERSION_TRIGGERS),
  })
  .strict();
export const RestoreReqSchema = z.object({ versionId: z.string().uuid() }).strict();
export const EXPORT_FORMATS = ["html_zip", "react_zip", "dtcg_json"] as const;
export const ExportReqSchema = z.object({ format: z.enum(EXPORT_FORMATS) }).strict();
export const GATE_STATUSES = ["pending", "passed", "failed"] as const;
/** 06장 6.4.3 trigger → mockup_versions.change_source(D-0115). */
export const CHANGE_SOURCE_OF: Record<(typeof VERSION_TRIGGERS)[number], string> = {
  autosave: "edit_autosave",
  manual: "edit_manual",
  pre_export: "pre_export",
  pre_share: "pre_share",
};
