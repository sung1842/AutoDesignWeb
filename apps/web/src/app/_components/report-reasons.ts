/** 1.10.3 신고 사유 enum(00장 §10.3·08장 8.9.5, api-contract ShareReportReqSchema와 같은 순서). */
export const REPORT_REASONS = [
  "impersonation",
  "phishing",
  "copyright",
  "trademark",
  "inappropriate",
  "other",
] as const;
