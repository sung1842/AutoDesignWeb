// 06장 6.4.3 인증·계정 라우트 스키마(M5). MeView 나머지 필드(quota·retest·adoptionFollowup)는 M5-07·08에서 채운다.
import { z } from "zod";

export const CONSENT_DOC_TYPES = [
  "terms",
  "privacy_notice",
  "age_14",
  "privacy_consent",
  "brand_attestation",
  "showcase_optin",
] as const;
export const ConsentReqSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            docType: z.enum(CONSENT_DOC_TYPES),
            docVersion: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            agreed: z.boolean(),
          })
          .strict(),
      )
      .min(1)
      .max(10),
  })
  .strict();
export type ConsentReq = z.infer<typeof ConsentReqSchema>;

/** 매직링크 요청(S04 서버 액션 입력, ASM-103 ①). */
export const MagicLinkReqSchema = z
  .object({
    email: z.string().trim().max(254).email(),
    next: z.string().max(2048).optional(),
    turnstileToken: z.string(),
  })
  .strict();
export type MagicLinkReq = z.infer<typeof MagicLinkReqSchema>;

/** POST /api/invites/redeem(00장 7.2). 코드는 대문자 정규화. */
export const InviteRedeemReqSchema = z
  .object({ code: z.string().trim().toUpperCase().max(32) })
  .strict();

/** POST /api/mockups/:id/adoption-followup(06장 6.4.3, T-22). */
export const FOLLOWUP_ANSWERS = [
  "deployed",
  "handed_off",
  "reference_only",
  "unused",
  "dismissed",
] as const;
export const AdoptionFollowupReqSchema = z.object({ answer: z.enum(FOLLOWUP_ANSWERS) }).strict();
export type AdoptionFollowupReq = z.infer<typeof AdoptionFollowupReqSchema>;

/** 06장 6.4.3 POST /api/mockups/:id/feedback {rating, reason?}(01장 1.7 S08 시안 피드백). 사유는 "별로예요"일 때만. */
export const FEEDBACK_REASONS = [
  "ai_feel",
  "not_my_taste",
  "broken_layout",
  "bad_copy",
  "other",
] as const;
export const MockupFeedbackReqSchema = z
  .object({ rating: z.enum(["up", "down"]), reason: z.enum(FEEDBACK_REASONS).optional() })
  .strict()
  .refine((v) => v.rating === "down" || v.reason === undefined, {
    path: ["reason"],
    message: "reason only for down",
  });
export type MockupFeedbackReq = z.infer<typeof MockupFeedbackReqSchema>;
