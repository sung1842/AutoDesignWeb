// S06 브리프 상태 목록(01장 1.12.1, ASM-208)과 "예시로 채우기" 고정 예시(1.5.5.4, ASM-209).
// 서버 페이지와 클라이언트 폼이 함께 쓴다("use client" 밖).
import type { Purpose } from "@tastefit/api-contract";

export const S06_STATES = [
  "field_errors",
  "pii_masked",
  "blocked_brand_high_risk",
  "blocked_brand_phishing",
  "attestation_required",
  "invite_required",
  "quota_day",
  "quota_month",
  "job_in_progress",
  "project_limit",
  "rate_limited",
  "gen_paused",
  "draft_restored",
  "autosubmit",
  "sample_filled",
] as const;
export type S06State = (typeof S06_STATES)[number];

export interface SampleBrief {
  name: string;
  description: string;
  primaryAction: string;
  audience: string;
  keyPoints: string;
  brandColor: string;
}
/** 용도별 고정 예시 브리프 1종(가상 브랜드, 실존 상호와 겹치지 않게 일반 명사 조합). 04장 예시 데이터 확정 전 temp. */
export const SAMPLE_BRIEFS: Record<Purpose, SampleBrief> = {
  saas: {
    name: "모아일정",
    description: "작은 팀이 일정과 할 일을 한 화면에서 함께 관리하는 협업 도구",
    primaryAction: "signup",
    audience: "5~20명 규모 스타트업 팀",
    keyPoints: "일정과 할 일을 한 화면에\n팀원 초대는 링크 하나로\n주간 요약을 자동으로",
    brandColor: "",
  },
  portfolio: {
    name: "김하늘 디자인",
    description: "브랜드와 패키지를 중심으로 작업하는 그래픽 디자이너의 작업 모음",
    primaryAction: "view_work",
    audience: "브랜드를 새로 만드는 작은 회사",
    keyPoints: "브랜드 아이덴티티 작업\n패키지 디자인\n작은 팀과의 긴 협업",
    brandColor: "",
  },
  local_business: {
    name: "골목빵집 온기",
    description: "매일 아침 직접 굽는 천연 발효 빵과 커피를 파는 동네 빵집",
    primaryAction: "visit",
    audience: "출근길 동네 주민",
    keyPoints: "매일 아침 7시 첫 빵\n천연 발효종 사용\n당일 생산 당일 판매",
    brandColor: "",
  },
};
