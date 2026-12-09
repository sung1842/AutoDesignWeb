// S02 진단 상태 목록(01장 1.12.1, ASM-208). 서버 페이지와 클라이언트 화면이 함께 쓴다("use client" 밖).
export const S02_STATES = [
  "loading",
  "stimulus_failed",
  "offline",
  "session_expired",
  "taxonomy_changed",
  "seq_conflict",
  "back_one",
  "transition",
  "early_stop",
  "fast_toast",
] as const;
export type S02State = (typeof S02_STATES)[number];
