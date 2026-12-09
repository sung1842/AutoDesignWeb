// 06장 6.4.3 응답 계약(ROUTES res) — M5~M7 라우트. 필드는 구현 응답(apps/web/src/server/*)과 같고, 화면이 쓰는 키는 필수로 둔다.
// 확장 필드는 허용(z.looseObject)해 하위 호환 추가가 계약 위반이 되지 않게 한다(6.13.4 expand 규칙). ASM-190.
import { z } from "zod";

const iso = z.string().min(1);
const id = z.string().min(1);

/** GET /api/surveys?mine=1(T-16 shareStatus). */
export const MyResultsViewSchema = z.object({
  items: z.array(
    z.looseObject({
      resultId: id,
      surveyId: id,
      typeId: z.string(),
      taxonomyVersion: z.string(),
      completedAt: z.union([iso, z.null()]),
      shareId: z.union([id, z.null()]),
      shareStatus: z.union([z.enum(["public", "private", "under_review"]), z.null()]),
    }),
  ),
  nextCursor: z.null(),
});
/** 302 리다이렉트(본문 없음): /auth/callback, /api/rights-requests/:id/verify. */
export const RedirectSchema = z.null();
/** GET /api/me(MeView). */
export const MeViewSchema = z.looseObject({
  id,
  email: z.string(),
  role: z.enum(["user", "admin"]),
  consentsOk: z.boolean(),
  inviteOk: z.boolean(),
  quota: z.looseObject({
    dayLimit: z.number(),
    dayUsed: z.number(),
    monthLimit: z.number(),
    monthUsed: z.number(),
  }),
  retest: z.union([z.looseObject({ resultId: id, eligible: z.boolean() }), z.null()]),
  adoptionFollowup: z.union([z.looseObject({ mockupId: id }), z.null()]),
});
/** GET /api/me/export: application/zip 본문(JSON 아님). */
export const BinaryZipSchema = z.instanceof(Uint8Array).or(z.string());
/** 202 접수(본문 없음): DELETE /api/me. */
export const AcceptedSchema = z.null();
export const BriefDraftCreatedSchema = z.object({
  briefDraftId: id,
  expiresAt: iso,
  maskedFields: z.record(z.string(), z.unknown()),
});
export const BriefDraftViewSchema = z.looseObject({
  briefDraftId: id,
  resultId: id,
  purpose: z.enum(["saas", "portfolio", "local_business"]),
  brand: z.record(z.string(), z.unknown()),
  useSampleContent: z.boolean(),
  expiresAt: iso,
});
export const ProjectCreatedSchema = z.object({
  projectId: id,
  maskedFields: z.record(z.string(), z.unknown()),
});
export const CancelResSchema = z.object({ refunded: z.boolean() });
export const VersionRefSchema = z.looseObject({ versionId: id, versionNo: z.number().int() });
export const VersionSavedSchema = VersionRefSchema.extend({ gateStatus: z.literal("pending") });
export const MockupViewSchema = z.looseObject({
  mockup: z.looseObject({
    mockupId: id,
    jobId: id,
    projectId: id,
    variant: z.enum(["v_true", "v_fit", "v_bal"]),
    isFallback: z.boolean(),
    selectedAt: z.union([iso, z.null()]),
    adoptedAt: z.union([iso, z.null()]),
  }),
  currentVersion: z.union([z.record(z.string(), z.unknown()), z.null()]),
  versions: z.array(
    z.looseObject({
      versionId: id,
      versionNo: z.number().int(),
      changeSource: z.string(),
      gateStatus: z.enum(["pending", "passed", "failed"]),
      createdAt: iso,
    }),
  ),
  compilerVersion: z.string(),
  assetsManifestHash: z.string(),
});
export const ExportCreatedSchema = z.object({ exportId: id });
export const ExportViewSchema = z.looseObject({
  status: z.string(),
  format: z.string(),
  bytes: z.number().optional(),
  downloadUrl: z.string().optional(),
  errorCode: z.string().optional(),
});
/** POST /api/support(익명 창구, T-09·T-16). */
export const SupportReqSchema = z
  .object({
    category: z.enum(["account", "generation", "export", "privacy", "rights", "bug", "other"]),
    email: z.string().email().max(254),
    body: z.string().min(10).max(2000),
    turnstileToken: z.string().min(1),
  })
  .strict();
export const SupportResSchema = z.object({ ticketId: id, dueBy: iso });

/** 관리자 목록 공통(00장 10.1 ADM 표: 행 객체 배열). */
export const AdminListSchema = z.looseObject({
  items: z.array(z.record(z.string(), z.unknown())),
});
export const AdminMetricsSchema = z.looseObject({
  daily: z.array(z.record(z.string(), z.unknown())),
  weekly: z.array(z.record(z.string(), z.unknown())),
  totals: z.record(z.string(), z.unknown()),
  spend: z.looseObject({ todayUsd: z.number(), monthUsd: z.number() }),
});
export const AdminEvalSetCreateReqSchema = z.looseObject({
  protocol: z.enum(["P-1", "P-2", "P-3", "P-4", "P-5"]),
  description: z.string().optional(),
  name: z.string().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
});
export const AdminEvalSetCreatedSchema = z.object({
  id: z.union([id, z.null()]),
  protocol: z.string(),
});
