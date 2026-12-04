// 06장 6.4.2 오류 코드 카탈로그(진단·이벤트 경로에서 쓰는 것 + 공통). ErrorBody는 6.4.1.
import { z } from "zod";

export const ERROR_STATUS = {
  VALIDATION_FAILED: 400,
  IDEMPOTENCY_KEY_REQUIRED: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN_ORIGIN: 403,
  CONSENT_REQUIRED: 403,
  INVITE_REQUIRED: 403,
  ACCOUNT_SUSPENDED: 403,
  TURNSTILE_FAILED: 403,
  NOT_FOUND: 404,
  DRAFT_EXPIRED: 410,
  SHARE_HIDDEN: 410,
  BLOCKED_BRAND: 422,
  IDEMPOTENCY_KEY_REUSED: 422,
  BRAND_ATTESTATION_REQUIRED: 422,
  EDIT_GATE_FAILED: 422,
  SEQ_CONFLICT: 409,
  JOB_IN_PROGRESS: 409,
  JOB_ALREADY_FINISHED: 409,
  PROJECT_LIMIT: 409,
  INVITE_EXHAUSTED: 409,
  UNDO_NOT_ALLOWED: 409,
  VERSION_GATE_NOT_PASSED: 409,
  VERSION_CONFLICT: 409,
  FOLLOWUP_ALREADY_ANSWERED: 409,
  SURVEY_NOT_COMPLETED: 409,
  REQUEST_NOT_VERIFIED: 409,
  VERIFY_LINK_INVALID: 410,
  RATE_LIMITED: 429,
  QUOTA_DAY: 429,
  QUOTA_MONTH: 429,
  INTERNAL: 500,
  SURVEY_ITEMS_INSUFFICIENT: 503,
  GEN_BUDGET_EXCEEDED: 503,
  GEN_DISABLED: 503,
  SHARE_DISABLED: 503,
  SIGNUP_DISABLED: 503,
} as const;
export type ErrorCode = keyof typeof ERROR_STATUS;

export const ErrorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    retryAfterS: z.number().optional(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});
export type ErrorBody = z.infer<typeof ErrorBodySchema>;
