// 01장 1.12.1 S10·S11 상태 목록(ASM-208). 서버 페이지와 클라이언트 모달이 함께 쓴다("use client" 밖).
export const S10_STATES = [
  "gate_pending",
  "building",
  "gate_failed",
  "export_failed",
  "rate_limited",
  "placeholder_warning",
  "done",
] as const;
export type S10State = (typeof S10_STATES)[number];
export const S11_STATES = [
  "off",
  "share_disabled",
  "version_gate_not_passed",
  "on",
  "stale_version",
] as const;
export type S11State = (typeof S11_STATES)[number];
