// S07 생성 대기 → S08 시안 비교(01장 1.6·1.7). 같은 경로에서 상태에 따라 바뀐다.
import type { GenerationView } from "@tastefit/api-contract";
import { cookies } from "next/headers";
import { forcedState } from "../../../lib/dev-state";
import { jobProjectId, jobPurpose, jobVariantPlain } from "../../../server/generations";
import { makeCtx } from "../../../server/http";
import { appDeps } from "../../../server/next";
import { Gen } from "./gen";

export const dynamic = "force-dynamic";

const STATES = [
  "queued",
  "failed_timeout",
  "failed_general",
  "queued_long",
  "slow_90s",
  "fallback_phase",
  "load_failed",
  "succeeded",
  "partial",
  "fallback",
] as const;
type State = (typeof STATES)[number];
/** 상태 화면 고정 시각(시각 회귀 결정성). */
const T0 = Date.parse("2026-12-01T09:00:00.000Z");
const iso = (s: number): string => new Date(T0 + s * 1000).toISOString();
const ID = "00000000-0000-4000-8000-0000000000a0";
function card(variant: "v_true" | "v_fit" | "v_bal", i: number, isFallback = false) {
  return {
    mockupId: `00000000-0000-4000-8000-00000000000${i}`,
    variant,
    isFallback,
    harmonyScore: 90,
    tasteScore: 85,
    previewUrl: "",
    screenshotUrl: "",
    labelKey: `variant.${variant}` as const,
    photoSubstituted: false,
    brandColorNotice: null,
    useSampleContent: false,
    movedAxes: [],
    diffFromTrue: [],
  };
}
/** 01장 1.12.1 S07·S08 상태 → 고정 GenerationView(ASM-208). */
function fixture(state: State): { view: GenerationView | null; err: number | null; nowMs: number } {
  const base = {
    jobId: ID,
    progressPct: 0,
    queuePosition: null,
    queuedAt: iso(0),
    startedAt: null,
    finishedAt: null,
    mockups: [],
    errorCode: null,
    pollAfterMs: null,
    copySource: "llm" as const,
  };
  const three = [card("v_true", 1), card("v_fit", 2), card("v_bal", 3)];
  const v = (x: Partial<GenerationView>): GenerationView => ({ ...base, ...x }) as GenerationView;
  switch (state) {
    case "queued":
      return {
        view: v({ status: "queued", phase: "queued", queuePosition: 3 }),
        err: null,
        nowMs: T0 + 20_000,
      };
    case "queued_long":
      return {
        view: v({ status: "queued", phase: "queued", queuePosition: 2 }),
        err: null,
        nowMs: T0 + 75_000,
      };
    case "slow_90s":
      return {
        view: v({
          status: "running",
          phase: "rendering",
          progressPct: 60,
          startedAt: iso(5),
          mockups: [card("v_true", 1)],
        }),
        err: null,
        nowMs: T0 + 100_000,
      };
    case "fallback_phase":
      return {
        view: v({
          status: "running",
          phase: "fallback",
          progressPct: 80,
          startedAt: iso(5),
          mockups: [card("v_true", 1)],
        }),
        err: null,
        nowMs: T0 + 130_000,
      };
    case "failed_timeout":
      return {
        view: v({
          status: "failed",
          phase: "done",
          progressPct: 100,
          startedAt: iso(5),
          finishedAt: iso(185),
          errorCode: "GEN_TIMEOUT",
        }),
        err: null,
        nowMs: T0 + 190_000,
      };
    case "failed_general":
      return {
        view: v({
          status: "failed",
          phase: "done",
          progressPct: 100,
          startedAt: iso(5),
          finishedAt: iso(60),
          errorCode: "NO_ELIGIBLE",
        }),
        err: null,
        nowMs: T0 + 65_000,
      };
    case "load_failed":
      return { view: null, err: 500, nowMs: T0 };
    case "succeeded":
      return {
        view: v({
          status: "succeeded",
          phase: "done",
          progressPct: 100,
          startedAt: iso(5),
          finishedAt: iso(55),
          mockups: three,
        }),
        err: null,
        nowMs: T0 + 60_000,
      };
    case "partial":
      return {
        view: v({
          status: "partial",
          phase: "done",
          progressPct: 100,
          startedAt: iso(5),
          finishedAt: iso(70),
          mockups: [card("v_true", 1), card("v_fit", 2), card("v_bal", 3, true)],
        }),
        err: null,
        nowMs: T0 + 75_000,
      };
    case "fallback":
      return {
        view: v({
          status: "fallback",
          phase: "done",
          progressPct: 100,
          startedAt: iso(5),
          finishedAt: iso(150),
          mockups: [card("v_true", 1, true), card("v_fit", 2, true), card("v_bal", 3, true)],
        }),
        err: null,
        nowMs: T0 + 155_000,
      };
  }
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ jobId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { jobId } = await params;
  const state = forcedState(await searchParams, STATES);
  if (state)
    return (
      <Gen
        jobId={ID}
        purpose="local_business"
        projectId="00000000-0000-4000-8000-0000000000b0"
        fixture={{ state, ...fixture(state) }}
      />
    );
  const jar = await cookies();
  // v_fit 설명의 {용도 라벨}(1.15.3). 소유 잡이 아니면 null → 카드 API가 404를 보여 준다
  const c = makeCtx(new Request("http://local/", { headers: { cookie: jar.toString() } }));
  const purpose = await jobPurpose(c, appDeps(), jobId);
  const plain = await jobVariantPlain(c, appDeps(), jobId);
  const projectId = await jobProjectId(c, appDeps(), jobId);
  return <Gen jobId={jobId} purpose={purpose} plain={plain} projectId={projectId} />;
}
