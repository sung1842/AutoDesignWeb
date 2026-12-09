// 06장 6.4.3 라우트 레지스트리(AC-06-08): 51개 전부. 구현된 라우트는 요청·응답 스키마를 갖고, 아직 없는 라우트는 담당 마일스톤만 둔다.
import { z } from "zod";
import { EventBatchSchema } from "./events.js";
import {
  AdoptionFollowupReqSchema,
  ConsentReqSchema,
  InviteRedeemReqSchema,
  MockupFeedbackReqSchema,
} from "./account.js";
import { BriefDraftReqSchema } from "./brand.js";
import { ExportReqSchema, RestoreReqSchema, VersionSaveReqSchema } from "./edit.js";
import {
  GenerationReqSchema,
  GenerationViewSchema,
  ProjectCreateReqSchema,
  ProjectDetailViewSchema,
  ProjectListViewSchema,
} from "./generation.js";
import {
  AcceptedSchema,
  AdminEvalSetCreatedSchema,
  AdminEvalSetCreateReqSchema,
  AdminListSchema,
  AdminMetricsSchema,
  BinaryZipSchema,
  BriefDraftCreatedSchema,
  BriefDraftViewSchema,
  CancelResSchema,
  ExportCreatedSchema,
  ExportViewSchema,
  MeViewSchema,
  MockupViewSchema,
  MyResultsViewSchema,
  ProjectCreatedSchema,
  RedirectSchema,
  SupportReqSchema,
  SupportResSchema,
  VersionRefSchema,
  VersionSavedSchema,
} from "./responses.js";
import {
  RightsRequestReqSchema,
  RightsRequestResSchema,
  ShareCreateReqSchema,
  ShareCreateResSchema,
  ShareReportReqSchema,
  ShareToggleReqSchema,
  ShareToggleResSchema,
  ShareViewSchema,
} from "./share.js";
import {
  AnchorOverrideReqSchema,
  RatingReqSchema,
  RatingResSchema,
  ResultViewSchema,
  StartSurveyReqSchema,
  SubmitAnswerReqSchema,
  SurveyItemsViewSchema,
  SurveyViewSchema,
  UndoReqSchema,
} from "./survey.js";

export const HealthResSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  db: z.string(),
  queue: z.string(),
});
const NoContent = z.null();

export interface RouteContract {
  milestone: `M${number}`;
  /** 요청 본문 스키마(본문 없는 메서드는 없음). */
  req?: z.ZodType;
  /** 정상 응답 스키마(204는 null). 없으면 미구현. */
  res?: z.ZodType;
}
/** 키 = "METHOD /path"(쿼리 제외, 경로 파라미터는 :name). */
export const ROUTES: Record<string, RouteContract> = {
  "GET /api/survey-items": { milestone: "M4", res: SurveyItemsViewSchema },
  "POST /api/surveys": { milestone: "M4", req: StartSurveyReqSchema, res: SurveyViewSchema },
  "GET /api/surveys": { milestone: "M5", res: MyResultsViewSchema },
  "GET /api/surveys/current": { milestone: "M4", res: SurveyViewSchema },
  "POST /api/surveys/:id/responses": {
    milestone: "M4",
    req: SubmitAnswerReqSchema,
    res: SurveyViewSchema,
  },
  "POST /api/surveys/:id/undo": { milestone: "M4", req: UndoReqSchema, res: SurveyViewSchema },
  "GET /api/surveys/:id/result": { milestone: "M4", res: ResultViewSchema },
  "POST /api/surveys/:id/rating": { milestone: "M4", req: RatingReqSchema, res: RatingResSchema },
  "PATCH /api/surveys/:id/anchor-override": {
    milestone: "M4",
    req: AnchorOverrideReqSchema,
    res: ResultViewSchema,
  },
  "DELETE /api/surveys/:id": { milestone: "M4", res: NoContent },
  "GET /auth/callback": { milestone: "M5", res: RedirectSchema },
  "GET /api/me": { milestone: "M5", res: MeViewSchema },
  "POST /api/consents": { milestone: "M5", req: ConsentReqSchema, res: NoContent },
  "POST /api/invites/redeem": { milestone: "M5", req: InviteRedeemReqSchema, res: NoContent },
  "GET /api/me/export": { milestone: "M7", res: BinaryZipSchema },
  "DELETE /api/me": { milestone: "M7", res: AcceptedSchema },
  "POST /api/brief-drafts": {
    milestone: "M5",
    req: BriefDraftReqSchema,
    res: BriefDraftCreatedSchema,
  },
  "GET /api/brief-drafts/:id": { milestone: "M5", res: BriefDraftViewSchema },
  "POST /api/projects": { milestone: "M5", req: ProjectCreateReqSchema, res: ProjectCreatedSchema },
  "GET /api/projects": { milestone: "M5", res: ProjectListViewSchema },
  "GET /api/projects/:id": { milestone: "M5", res: ProjectDetailViewSchema },
  "DELETE /api/projects/:id": { milestone: "M5", res: NoContent },
  "POST /api/projects/:id/generations": {
    milestone: "M5",
    req: GenerationReqSchema,
    res: GenerationViewSchema,
  },
  "GET /api/generations/:jobId": { milestone: "M5", res: GenerationViewSchema },
  "POST /api/generations/:jobId/cancel": { milestone: "M5", res: CancelResSchema },
  "POST /api/mockups/:id/select": { milestone: "M5", res: VersionRefSchema },
  "GET /api/mockups/:id": { milestone: "M5", res: MockupViewSchema },
  "POST /api/mockups/:id/versions": {
    milestone: "M6",
    req: VersionSaveReqSchema,
    res: VersionSavedSchema,
  },
  "POST /api/mockups/:id/restore": {
    milestone: "M6",
    req: RestoreReqSchema,
    res: VersionRefSchema,
  },
  "POST /api/mockups/:id/feedback": {
    milestone: "M6",
    req: MockupFeedbackReqSchema,
    res: NoContent,
  },
  "POST /api/mockups/:id/adoption-followup": {
    milestone: "M6",
    req: AdoptionFollowupReqSchema,
    res: NoContent,
  },
  "POST /api/mockup-versions/:id/exports": {
    milestone: "M6",
    req: ExportReqSchema,
    res: ExportCreatedSchema,
  },
  "GET /api/exports/:id": { milestone: "M6", res: ExportViewSchema },
  "POST /api/share": { milestone: "M6", req: ShareCreateReqSchema, res: ShareCreateResSchema },
  "PATCH /api/share/:shareId": {
    milestone: "M6",
    req: ShareToggleReqSchema,
    res: ShareToggleResSchema,
  },
  "DELETE /api/share/:shareId": { milestone: "M6", res: NoContent },
  "GET /api/share/:shareId": { milestone: "M6", res: ShareViewSchema },
  "POST /api/share/:shareId/report": { milestone: "M7", req: ShareReportReqSchema, res: NoContent },
  "POST /api/support": { milestone: "M7", req: SupportReqSchema, res: SupportResSchema },
  "POST /api/rights-requests": {
    milestone: "M7",
    req: RightsRequestReqSchema,
    res: RightsRequestResSchema,
  },
  "GET /api/rights-requests/:id/verify": { milestone: "M7", res: RedirectSchema },
  "POST /api/events": { milestone: "M4", req: EventBatchSchema, res: NoContent },
  "GET /api/admin/metrics": { milestone: "M7", res: AdminMetricsSchema },
  "GET /api/admin/jobs": { milestone: "M7", res: AdminListSchema },
  "GET /api/admin/reports": { milestone: "M7", res: AdminListSchema },
  "GET /api/admin/support": { milestone: "M7", res: AdminListSchema },
  "GET /api/admin/users": { milestone: "M7", res: AdminListSchema },
  "GET /api/admin/survey-items": { milestone: "M7", res: AdminListSchema },
  "POST /api/admin/eval-sets": {
    milestone: "M7",
    req: AdminEvalSetCreateReqSchema,
    res: AdminEvalSetCreatedSchema,
  },
  "GET /api/admin/audit-logs": { milestone: "M7", res: AdminListSchema },
  "GET /api/health": { milestone: "M0", res: HealthResSchema },
};
/** 6.4.3 "local 전용" 표시 라우트(api-parity·AC-06-08 수집 제외). */
export const LOCAL_ONLY_ROUTES = ["/api/_storage/[...path]"] as const;
