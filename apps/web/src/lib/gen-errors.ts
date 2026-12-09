// 생성 요청 거부(S06 브리프 제출·S07/S08 다시 만들기)의 1.12 문구·행동(ASM-211). 원문 코드·영문 message는 보이지 않는다.
import { KO, t, type CopyKey } from "../copy/ko";

/** 서버 거부 코드 → 1.12 문구(원문 코드는 보이지 않는다). */
export type ServerErr = {
  code: string;
  reason?: string | undefined;
  retryAfterS?: number | undefined;
  jobId?: string | undefined;
};
export type ErrBody = {
  code: string;
  retryAfterS?: number;
  details?: { reason?: string; jobId?: string };
};
export const toErr = (e: ErrBody | undefined): ServerErr => ({
  code: e?.code ?? "INTERNAL",
  reason: e?.details?.reason,
  retryAfterS: e?.retryAfterS,
  jobId: e?.details?.jobId,
});
/** 1.12 표 행동 버튼(링크). */
export function serverAction(e: ServerErr): { href: string; key: CopyKey } | null {
  switch (e.code) {
    case "BLOCKED_BRAND":
      return { href: "/support", key: "brief.support" };
    case "JOB_IN_PROGRESS":
      return e.jobId ? { href: `/g/${e.jobId}`, key: "brief.jobProgress" } : null;
    case "PROJECT_LIMIT":
      return { href: "/me", key: "brief.cleanup" };
    case "QUOTA_DAY":
    case "QUOTA_MONTH":
      return { href: "/me", key: e.reason === "cost_cap" ? "brief.myRecords" : "brief.toMe" };
    default:
      return null;
  }
}
export function serverText(e: ServerErr, left?: number): string {
  if (e.code === "QUOTA_DAY" && e.reason === "cost_cap") return KO["brief.quotaCostCap"];
  if (e.code === "BLOCKED_BRAND") {
    const k = `brief.blocked.${e.reason ?? ""}`;
    return k in KO ? KO[k as CopyKey] : KO["brief.blocked"];
  }
  if (e.code === "RATE_LIMITED")
    return t("error.RATE_LIMITED", { retryAfterS: left ?? e.retryAfterS ?? 60 });
  const k = `error.${e.code}`;
  return k in KO ? KO[k as CopyKey] : KO["error.INTERNAL"];
}
