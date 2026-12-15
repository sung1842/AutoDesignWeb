// 04장 4.1 생성 잡 S1~S9(Mock·live 공통 오케스트레이션, ASM-109). M5-06a 범위:
//   S1 명세 ×3 → S2 카피 1 + 레이아웃 6(스키마 수리 1회) → S3 확정 트리 → S4 컴파일 → S5 평가(evaluateCandidate)
//   → S7 비전 채점(기록 전용) → S6 수정 루프 → S8 선택·폴백 → S9 저장, R-15 종료 상태(phase 순서 4.1, ASM-137).
// 취소 신호·180s 강제 종료는 runJob(ASM-126).
import { createLogger } from "@tastefit/config";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  compileSpecs,
  expectedSize,
  loadDesignData,
  resolveTree,
  templateDeck,
  buildFallback,
  industryTags,
  maxCharsJob,
  type DesignData,
  type DesignSpec,
  type RawTree,
} from "@tastefit/design-spec";
import { findRepoRoot, thresholdNumber, withDotenv } from "@tastefit/config";
import { maskText } from "@tastefit/compliance";
import { flagValue, q, type DbPort, type Row, type Tx } from "@tastefit/db";
import { CopyDeckSchema, LayoutTreeRawSchema, type DeckPurpose } from "@tastefit/layout-schema";
import { lintAll } from "@tastefit/linter";
import {
  createLiveProvider,
  createMockProvider,
  loadModels,
  requestHash,
  type CallKind,
  type CacheState,
  type LiveProvider,
  type LlmRole,
  type MockProvider,
  type MockResult,
  type MockUsage,
} from "@tastefit/llm";
import { compilePage } from "@tastefit/renderer";
import {
  createJobBudget,
  diversityViolations,
  type JobBudget,
  type SeqInfo,
} from "@tastefit/pipeline";
import { qualityColumns, selectVisible, type CandidateScore } from "@tastefit/scoring";
import { evaluateCandidate, type EvaluateOptions } from "../quality/evaluate.js";
import { openHarness, type Harness } from "../render/harness.js";
import { finishGenerationJob } from "./finish.js";
import { JOB_BEAT_MS } from "./queue.js";

const LOG = createLogger("worker");

const VARIANTS = ["v_true", "v_fit", "v_bal"] as const;
/** 4.11.2 사양 상수: 잡당 레이아웃 repair_quality 상한(AC-04-23). */
const REPAIR = { maxCallsPerJob: 3 } as const;
/** 6.9.4 ③ 사양 상수: 실측 입력 토큰 안전 계수. */
const ESTIMATE = { inputSafety: 1.1 } as const;
/** 6.10.4 JOB_COST_CAP_USD 기본값. */
const JOB_CAP_DEFAULT = 0.3;
type Variant = (typeof VARIANTS)[number];
type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);

export interface GenerationDeps {
  db: DbPort;
  harness: Harness;
  provider?: MockProvider;
  now?: () => Date;
  axe?: EvaluateOptions["axe"];
}

export const openPipelineHarness = (): Promise<Harness> => openHarness();

let DATA: DesignData | null = null;
const data = (): DesignData => (DATA ??= loadDesignData(findRepoRoot()));

/** models.yaml pricing 키: live = 실제 처리자/모델(AD-038), mock = 고정 mock 단가(S-13). */
function priceKey(provider: MockProvider, role: LlmRole, isFallback: boolean): string {
  if (isLive(provider)) return provider.pricingKey(role, isFallback);
  return role === "judge_vision" || role === "ref_tagger" ? "mock/mock-vision" : "mock/mock-page";
}
const isLive = (p: MockProvider): p is LiveProvider => (p as Partial<LiveProvider>).mode === "live";
/** 4.10.5 비전 채점 입력: 1280 첫 화면(800px) PNG base64. */
const FIRST_VIEW = { w: 1280, h: 800 } as const;
async function firstViewPng(h: Harness, html: string): Promise<string> {
  const sharp = (await import("sharp")).default;
  const { png } = await h.screenshot(html, FIRST_VIEW.w);
  const meta = await sharp(png).metadata();
  const out = await sharp(png)
    .extract({
      left: 0,
      top: 0,
      width: FIRST_VIEW.w,
      height: Math.min(FIRST_VIEW.h, meta.height ?? FIRST_VIEW.h),
    })
    .png()
    .toBuffer();
  return out.toString("base64");
}
/** 06장 6.13.2 RENDER_MAX_CONTEXTS(기본 3): 동시에 평가(렌더)할 후보 수. */
const renderContexts = (): number => {
  const n = Number(process.env.RENDER_MAX_CONTEXTS ?? "");
  return Number.isInteger(n) && n >= 1 ? n : RENDER_CONTEXTS_DEFAULT;
};
const RENDER_CONTEXTS_DEFAULT = 3;
/** 항목을 최대 n개씩 동시에 처리(순서와 무관한 작업용). */
async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const t = items[next++] as T;
      await fn(t);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
}
/** 6.9.4 비용식(호출마다 소수 5자리 half-up). */
function costOf(role: LlmRole, r: Extract<MockResult, { kind: "ok" }>, key: string): number {
  const m = loadModels();
  const p = m.pricing[key];
  if (!p) return 0;
  const u = r.usage;
  const raw =
    ((u.tokensIn / 1e6) * p.input_per_mtok +
      (u.cachedTokensIn / 1e6) * p.cached_input_per_mtok +
      (u.cacheWriteTokensIn / 1e6) * p.cache_write_per_mtok +
      (u.tokensOut / 1e6) * p.output_per_mtok +
      u.images * p.per_image) *
    r.priceMultiplier;
  return Math.round(raw * 1e5 + Number.EPSILON) / 1e5;
}
const STATUS_OF: Record<MockResult["kind"], string> = {
  ok: "ok",
  rate_limited: "rate_limited",
  provider_error: "provider_error",
  refused: "output_rejected",
  aborted: "timeout",
};

interface Ctx {
  d: GenerationDeps;
  job: Row;
  project: Row;
  provider: MockProvider;
  snapshot: Obj;
  budget: JobBudget;
  /** 예산으로 호출을 생략한 적이 있으면 잡 오류 코드 COST_CAP(종료 상태와 별개, 6.4.2). */
  costCapped: boolean;
  /** usage_overrun A11(잡당 1회, 6.9.4 ⑥). */
  overrunAlerted: boolean;
  /** R-25 SLO: started_at + fallbackAtSec에 abort("slo") — 진행 중 호출은 aborted, 이후 호출은 출발하지 않는다(6.10, AC-06-40). */
  slo: AbortSignal;
  /** 취소("cancel", 6.2.3 T-20)·강제 종료("kill", 6.2.4 t_kill) 신호. 발생 시 slo도 함께 끊는다. */
  stop: AbortSignal;
}

type CallSpec = {
  role: LlmRole;
  callKind: CallKind;
  candidateIndex: number | null;
  candidateId?: string | null;
  input: unknown;
  attempt?: number;
  isFallback?: boolean;
  cacheState?: CacheState;
  /** 공급자 응답 직후(정산 대기열에 넣은 뒤, 정산 완료 전) 동기 호출 — U-01 사건 t1. */
  onResponse?: (ok: boolean) => void;
};
/** 6.9.4 ③ 추정식: Σ블록(실측 토큰 × 1.1) × 블록 단가 + maxOutputTokens × 출력 단가 + 이미지 × per_image, 소수 5자리 half-up. */
function estimateOf(
  role: LlmRole,
  pv: { usage: MockUsage; estimateMultiplier: number },
  key: string,
): number {
  const m = loadModels();
  const p = m.pricing[key];
  if (!p) return 0;
  const u = pv.usage;
  const k = ESTIMATE.inputSafety;
  const raw =
    ((u.tokensIn * k * p.input_per_mtok +
      u.cachedTokensIn * k * p.cached_input_per_mtok +
      u.cacheWriteTokensIn * k * p.cache_write_per_mtok +
      m.roles[role].primary.params.maxOutputTokens * p.output_per_mtok) /
      1e6 +
      u.images * p.per_image) *
    pv.estimateMultiplier;
  return Math.round(raw * 1e5 + Number.EPSILON) / 1e5;
}
/** llm_calls 1행. */
async function recordCall(
  x: Ctx,
  o: CallSpec,
  started: Date,
  r: MockResult | { kind: "skipped" },
  errorCode: string | null,
  cost = 0,
  status?: string,
): Promise<void> {
  const roles = (x.snapshot.roles ?? {}) as Record<string, Obj>;
  const rs = roles[o.role] ?? {};
  const ok = r.kind === "ok" ? r : null;
  const live = isLive(x.provider) ? x.provider.entryOf(o.role, o.isFallback === true) : null;
  await x.d.db.withService((tx) =>
    q(
      tx,
      `insert into llm_calls (job_id, owner_id, candidate_id, role, call_kind, purpose, processor_id, model, prompt_id, prompt_version,
         prompt_sha256, attempt, is_fallback, mode, tokens_in, tokens_out, cached_tokens_in, cache_write_tokens_in, cost_usd, latency_ms,
         started_at, first_token_at, status, error_code, request_hash)
       values ($1,$2,$3,$4,$5,$24,$6,$7,$8,$9,$10,$11,$12,$25,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
      [
        x.job.id,
        x.job.owner_id,
        o.candidateId ?? null,
        o.role,
        o.callKind,
        live ? live.processor_id : String(rs.processorId ?? "mock"),
        live
          ? live.model
          : o.isFallback
            ? `${String(rs.model ?? "mock-page")}#fallback`
            : String(rs.model ?? "mock-page"),
        String(rs.promptId ?? o.role),
        Number(rs.promptVersion ?? 1),
        String(rs.promptSha256 ?? ""),
        o.attempt ?? 1,
        o.isFallback === true,
        ok?.usage.tokensIn ?? 0,
        ok?.usage.tokensOut ?? 0,
        ok?.usage.cachedTokensIn ?? 0,
        ok?.usage.cacheWriteTokensIn ?? 0,
        cost,
        ok?.latencyMs ?? (r.kind === "aborted" ? Date.now() - started.getTime() : null),
        started.toISOString(),
        ok ? new Date().toISOString() : null,
        status ?? (r.kind === "skipped" ? "budget_skipped" : STATUS_OF[r.kind]),
        errorCode,
        requestHash(o.role, `${o.role}@v${Number(rs.promptVersion ?? 1)}`, o.input ?? null),
        // T-21(06장 6.10.3): eval:golden 잡은 config_snapshot.purpose='eval' → GEN_* 예산·spend_today 밖(ASM-171 ②)
        x.snapshot.purpose === "eval" ? "eval" : "user_job",
        live ? "live" : "mock",
      ],
    ),
  );
}

/** 호출 1회(예약 → 호출 → 정산) + llm_calls 1행. */
/** U-01 두 번째 물결 출발 상한(t0 + 3s, 06장 6.9.4 ③·V-01. 사양 상수). */
const WAVE2_DELAY_MS = 3000;
/** 6.2.3 취소 신호 폴링 간격(≤ 1s). */
const CANCEL_POLL_MS = 1000;

/** models.yaml 역할별 호출 타임아웃(ms, 6.9.2). 폴백 호출은 첫 폴백 항목 값. */
function callTimeoutMs(o: CallSpec): number {
  const r = loadModels().roles[o.role];
  const e = o.isFallback ? (r.fallbacks[0] ?? r.primary) : r.primary;
  return e.timeout_ms;
}

/** invoke 결과 + 재시도 판단용 표식(skipped = 예산 거부, timedOut = 호출 타임아웃, slo = 잡 SLO). */
type CallResult = MockResult & { skipped?: true; timedOut?: true; slo?: true };

async function invoke(x: Ctx, o: CallSpec): Promise<CallResult> {
  // SLO 이후에는 새 호출을 출발시키지 않는다(폴백 경로, 6.10)
  if (x.slo.aborted) return { kind: "aborted", slo: true };
  const started = new Date();
  const ac = new AbortController();
  // 6.9.4 ③ 추정 → 예약(spent + reserved + est ≤ capEff, ⑤ 단계 생략 기준)
  const pv = x.provider.preview({
    role: o.role,
    callKind: o.callKind,
    candidateIndex: o.candidateIndex,
    attempt: o.attempt ?? 1,
    ...(o.cacheState ? { cacheState: o.cacheState } : {}),
  });
  const pkey = priceKey(x.provider, o.role, o.isFallback === true);
  const est = estimateOf(o.role, pv, pkey);
  const hold = await x.budget.reserve(est, { role: o.role, callKind: o.callKind });
  if (!hold.ok) {
    x.costCapped = true;
    await recordCall(
      x,
      o,
      started,
      { kind: "skipped" },
      hold.reason === "cost_cap" ? "COST_CAP" : hold.reason.toUpperCase(),
    );
    return { kind: "provider_error", httpStatus: 0, skipped: true };
  }
  let r: MockResult;
  let thrown: string | null = null;
  const onSlo = (): void => ac.abort("slo");
  x.slo.addEventListener("abort", onSlo, { once: true });
  const tmo = setTimeout(() => ac.abort("timeout"), callTimeoutMs(o));
  tmo.unref();
  try {
    r = await x.provider.complete({
      role: o.role,
      callKind: o.callKind,
      candidateIndex: o.candidateIndex,
      attempt: o.attempt ?? 1,
      input: o.input,
      signal: ac.signal,
      ...(o.isFallback ? { isFallback: true } : {}),
      ...(o.cacheState ? { cacheState: o.cacheState } : {}),
    });
  } catch (e) {
    // 공급자 예외는 호출 실패로 기록하고 잡은 계속(AC-04-22 처리되지 않은 예외 0)
    thrown = (e as { code?: string }).code ?? "E_PROVIDER";
    r = { kind: "provider_error", httpStatus: 0 };
  } finally {
    clearTimeout(tmo);
    x.slo.removeEventListener("abort", onSlo);
  }
  // abort 사유: SLO(잡 120s) = aborted, 호출 타임아웃 = timeout
  const abortStatus =
    r.kind === "aborted" ? (ac.signal.reason === "slo" ? "aborted" : "timeout") : undefined;
  const ok = r.kind === "ok" ? r : null;
  const cost = ok ? costOf(o.role, ok, pkey) : 0;
  // ④ settle(실비) | release(usage 없음)
  const settled = ok ? x.budget.settle(hold.id, cost) : Promise.resolve();
  if (!ok) x.budget.release(hold.id);
  o.onResponse?.(ok !== null);
  await settled;
  await recordCall(
    x,
    o,
    started,
    r,
    r.kind === "ok"
      ? null
      : abortStatus === "aborted"
        ? "SLO_ABORT"
        : abortStatus === "timeout"
          ? "TIMEOUT"
          : (thrown ?? r.kind),
    cost,
    abortStatus,
  );
  // ⑥ 실제 청구가 상한을 넘으면 A11 1건(잡당 1회), 이후 예약은 판정식으로 전부 실패
  if (x.budget.spent > x.budget.capEff && !x.overrunAlerted) {
    x.overrunAlerted = true;
    // alerts 테이블은 06장 6.3.3 DDL에 없다(ASM-111 ①): 잡 경고 A11 + 로그로 남기고 관측(M7)에서 알림으로 옮긴다
    process.stderr.write(
      `[alert] A11 job=${String(x.job.id)} spent=${x.budget.spent} capEff=${x.budget.capEff}\n`,
    );
    await x.d.db.withService((tx) =>
      q(
        tx,
        "update generation_jobs set warnings = array_append(warnings, 'A11') where id = $1 and not ('A11' = any(warnings))",
        [x.job.id],
      ),
    );
  }
  return abortStatus === "aborted"
    ? { ...r, slo: true }
    : abortStatus === "timeout"
      ? { ...r, timedOut: true }
      : r;
}

/**
 * 06장 6.9.2 retry(models.yaml): 429는 Retry-After(상한 respect_retry_after_max_ms)만큼 기다려 max회,
 * 5xx·네트워크·타임아웃은 backoff_ms 뒤 max회, 같은 모델 연속 실패가 switch_to_fallback_after_consecutive_failures에
 * 이르면 첫 폴백 모델로 바꾼다(llm_calls.is_fallback). 예산 거부·안전 거부·SLO 중단·성공은 그대로 돌려준다.
 * attempt는 호출마다 1씩 늘린다(재시도마다 새 예약 1개, AC-06-62 ②).
 */
async function callLlm(x: Ctx, o: CallSpec): Promise<CallResult> {
  const m = loadModels();
  const hasFallback = (m.roles[o.role].fallbacks.length ?? 0) > 0;
  let isFallback = o.isFallback === true;
  let attempt = o.attempt ?? 1;
  let consecutive = 0;
  let n429 = 0;
  let n5xx = 0;
  let first = true;
  for (;;) {
    const r = await invoke(x, {
      ...o,
      attempt,
      isFallback,
      ...(first ? {} : { onResponse: undefined }),
    });
    first = false;
    if (r.kind === "ok" || r.kind === "refused" || r.skipped || r.slo) return r;
    let waitMs: number;
    if (r.kind === "rate_limited") {
      if (n429 >= m.retry.rate_limited.max) return r;
      n429++;
      waitMs = Math.min(r.retryAfterMs, m.retry.rate_limited.respect_retry_after_max_ms);
    } else {
      consecutive++;
      if (
        !isFallback &&
        hasFallback &&
        consecutive >= m.retry.switch_to_fallback_after_consecutive_failures
      ) {
        isFallback = true;
        consecutive = 0;
        n5xx = 0;
        attempt++;
        continue;
      }
      if (n5xx >= m.retry.network_or_5xx.max) return r;
      n5xx++;
      waitMs = m.retry.network_or_5xx.backoff_ms;
    }
    if (!(await sleepUnlessAborted(waitMs, x.slo))) return { kind: "aborted", slo: true };
    attempt++;
  }
}
/** SLO 신호로 끊기는 대기. 끝까지 기다렸으면 true. */
function sleepUnlessAborted(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise((done) => {
    const t = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      done(true);
    }, ms);
    t.unref();
    const stop = (): void => {
      clearTimeout(t);
      done(false);
    };
    signal.addEventListener("abort", stop, { once: true });
  });
}
const setJob = (db: DbPort, id: unknown, fields: Obj): Promise<unknown> => {
  const keys = Object.keys(fields);
  return db.withService((tx) =>
    q(
      tx,
      // 취소·종료된 잡의 phase 등을 덮어쓰지 않는다(6.2.3)
      `update generation_jobs set ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")} where id = $1 and status in ('queued', 'running')`,
      [id, ...keys.map((k) => fields[k])],
    ),
  );
};

/**
 * gen_layout 입력의 "명세 요약"(04장 4.7.1 표): 실수는 소수 3자리(R-01)로 줄여 보낸다.
 * 긴 소수 자릿수가 전화·식별번호 패턴과 겹쳐 LLM 페이로드 PII 검사(AC-08-31)를 흐리지 않게 한다(ASM-195).
 */
export function promptSummary<T>(v: T): T {
  const walk = (x: unknown): unknown => {
    if (typeof x === "number") return Number.isInteger(x) ? x : Math.round(x * 1000) / 1000;
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === "object")
      return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y)]));
    return x;
  };
  return walk(v) as T;
}

/** 4.11.2 카피 원인 규칙(덱 패치 대상). */
const COPY_RULES = new Set(["AIL-13", "AIL-14", "AIL-19", "AIL-21", "AIL-23"]);
/** 문장 단위 규칙(옵션 하나로 판정 가능). */
const PER_TEXT_RULES = new Set(["AIL-13", "AIL-21", "AIL-23"]);
const PROPOSE_END = /해\s?보세요[.!?…~]*$/u;
const optionTexts = (v: unknown): string[] =>
  typeof v === "string"
    ? [v]
    : isObj(v)
      ? Object.values(v).flatMap(optionTexts)
      : Array.isArray(v)
        ? v.flatMap(optionTexts)
        : [];
/** 옵션 하나가 카피 원인 규칙에 걸리는지(페이지 단위 규칙은 근사: AIL-19 = 권유형 종결, AIL-14 = hero 키 전체). */
function optionBad(key: string, opt: unknown, brand: Obj, hit: Set<string>): boolean {
  const texts = optionTexts(opt);
  const per = lintAll(
    { copy: texts.map((t) => ({ role: key, text: t })), brand },
    { stages: ["C"] },
  )
    .filter((f) => f.severity === "error" || f.severity === "warn")
    .some((f) => PER_TEXT_RULES.has(f.rule) && hit.has(f.rule));
  if (per) return true;
  if (hit.has("AIL-19") && texts.some((t) => PROPOSE_END.test(t.trim()))) return true;
  return hit.has("AIL-14") && (key === "hero.headline" || key === "hero.sub");
}
/** 덱 키 → 위반 옵션 index 집합. */
function badDeckOptions(deck: Obj, brand: Obj, hit: Set<string>): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  for (const [k, v] of Object.entries(deck)) {
    if (!Array.isArray(v)) continue;
    const bad = new Set<number>();
    v.forEach((opt, i) => {
      if (optionBad(k, opt, brand, hit)) bad.add(i);
    });
    if (bad.size > 0) out.set(k, bad);
  }
  return out;
}
/** 위반 옵션만 패치 덱 값으로 → 여전히 위반이면 같은 키의 깨끗한 다른 index → 없으면 템플릿 문구. */
function patchDeck(
  deck: Obj,
  bad: Map<string, Set<number>>,
  patched: Obj | null,
  tpl: Obj,
  brand: Obj,
  hit: Set<string>,
): Obj {
  const next: Obj = { ...deck };
  for (const [k, idx] of bad) {
    const cur = [...(deck[k] as unknown[])];
    const from = Array.isArray(patched?.[k]) ? (patched?.[k] as unknown[]) : [];
    for (const i of idx) if (from[i] !== undefined) cur[i] = from[i];
    const ok = (o: unknown): boolean => !optionBad(k, o, brand, hit);
    const clean = cur.filter(ok);
    const t = Array.isArray(tpl[k]) ? (tpl[k] as unknown[]) : [];
    for (const i of idx)
      if (!ok(cur[i])) cur[i] = clean.find((o) => o !== cur[i]) ?? t[i] ?? t[0] ?? cur[i];
    next[k] = cur;
  }
  return next;
}

/** LLM 카피 출력 정리: URL 제거·PII 마스킹(08장 8.7.5 LLM 출력 슬롯, TC-S-11). */
function sanitizeDeck(v: unknown): unknown {
  if (typeof v === "string")
    return maskText(
      v
        .replace(/https?:\/\/\S+|www\.\S+/gi, "")
        .replace(/\s{2,}/g, " ")
        .trim(),
    );
  if (Array.isArray(v)) return v.map(sanitizeDeck);
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sanitizeDeck(x)]));
  return v;
}
const parseJson = (t: string): unknown => {
  try {
    return JSON.parse(t) as unknown;
  } catch {
    return undefined;
  }
};

/** S3 병합 전 검사: 모든 덱 참조(deck:key#i)가 덱 범위 안(범위 밖은 스키마 수리 대상, 9.6.2 mixed 3). */
function deckRefsOk(raw: unknown, deck: Obj): boolean {
  const refs = JSON.stringify(raw).match(/deck:[a-z_.]+#\d/g) ?? [];
  return refs.every((ref) => {
    const m = /^deck:([a-z_.]+)#(\d)$/.exec(ref);
    const list = m ? deck[m[1] ?? ""] : undefined;
    // contact.*는 LLM이 만들지 않고 컴파일러가 예시값을 넣는다(4.6.2). 그 밖에 덱에 없는 키는 범위 밖
    if (list === undefined) return (m?.[1] ?? "").startsWith("contact.");
    return Array.isArray(list) && Number(m?.[2]) < list.length;
  });
}

/** S2 카피: initial → repair_schema 1회 → fallback 모델 1회(잡 경과 ≤ 60s) → 템플릿 덱(4.7.1·S-12). refused면 null. */
async function copyDeck(
  x: Ctx,
  brand: Obj,
  purpose: DeckPurpose,
  maxChars: number,
): Promise<{ deck: Obj; source: "llm" | "template" } | "refused"> {
  // 4.6.2 maxChars_job: 프롬프트 변수(덱 hero.headline 3옵션 중 ≥ 1개가 이 값 이하)
  const input = { brand, purpose, maxCharsJob: maxChars };
  const schema = CopyDeckSchema(purpose);
  const tries: { callKind: CallKind; isFallback: boolean }[] = [
    { callKind: "initial", isFallback: false },
    { callKind: "repair_schema", isFallback: false },
    { callKind: "initial", isFallback: true },
  ];
  for (const t of tries) {
    const r = await callLlm(x, { role: "gen_copy", candidateIndex: null, input, ...t });
    if (r.kind === "refused") return "refused";
    if (r.kind !== "ok") continue;
    const p = schema.safeParse(parseJson(r.text));
    if (p.success) return { deck: sanitizeDeck(p.data) as Obj, source: "llm" };
  }
  const deck = templateDeck(purpose, data().root, {
    name: String(brand.name ?? ""),
    description: String(brand.description ?? ""),
    key_points: Array.isArray(brand.keyPoints) ? (brand.keyPoints as string[]) : [],
  });
  return { deck: deck as unknown as Obj, source: "template" };
}

interface Cand {
  id: string;
  slot: number;
  variant: Variant;
  spec: DesignSpec;
  valid: boolean;
  tree: unknown;
  html: string;
  cols: ReturnType<typeof qualityColumns> | null;
  /** 4.11.2 axis_gaps(reliable 축 상위 3·≥0.10, tasteMatch 결과). 수리 피드백에 넣는다. */
  gaps?: AxisGapLike[];
}
interface AxisGapLike {
  axis: string;
  target: number;
  actual: number;
}
let HINTS: Map<string, string> | null = null;
/** 4.11.2 axis_gaps 피드백(config/axis_hints.json 고정 문장, 방향 2종 × 5축). */
export function axisGapFeedback(
  gaps: readonly AxisGapLike[],
): { axis: string; target: number; actual: number; hint: string }[] {
  HINTS ??= new Map(
    (
      JSON.parse(readFileSync(join(findRepoRoot(), "config/axis_hints.json"), "utf8")) as {
        items: { id: string; hint: string }[];
      }
    ).items.map((h) => [h.id, h.hint]),
  );
  const r2 = (x: number): number => Math.round(x * 100) / 100;
  return gaps.map((g) => ({
    axis: g.axis,
    target: r2(g.target),
    actual: r2(g.actual),
    hint: HINTS?.get(`${g.axis}:${g.target >= g.actual ? "up" : "down"}`) ?? "",
  }));
}

async function insertCandidate(
  x: Ctx,
  c: { slot: number; variant: Variant; spec: DesignSpec; origin: string; round: number },
): Promise<string> {
  const r = await x.d.db.withService((tx) =>
    q(
      tx,
      `insert into candidates (job_id, owner_id, variant, slot, origin, round, tokens, schema_valid)
       values ($1, $2, $3, $4, $5, $6, $7, false) returning id`,
      [
        x.job.id,
        x.job.owner_id,
        c.variant,
        c.slot,
        c.origin,
        c.round,
        JSON.stringify(c.spec.tokens),
      ],
    ),
  );
  return String(r.rows[0]?.id);
}

/** S3~S5: 원시 트리 → 확정 트리 → 컴파일 → 평가 → candidates 갱신. */
async function evaluate(
  x: Ctx,
  c: Cand,
  raw: RawTree | null,
  deck: Obj,
  brand: Obj,
  fallback = false,
): Promise<void> {
  const D = data();
  if (raw) {
    c.tree = resolveTree(raw, D, {
      deck: deck as never,
      brand: {
        name: String(brand.name ?? ""),
        description: String(brand.description ?? ""),
        key_points: Array.isArray(brand.keyPoints) ? (brand.keyPoints as string[]) : [],
      },
      seed: `${c.spec.spec_id}:${c.slot}`,
      navVariant: c.spec.layout_constraints.allowed_variants.nav?.[0] ?? "nav.split",
      mediaMode: String(c.spec.l2["media.mode"]),
      budget: { tokens: c.spec.tokens, sizeOf: expectedSize },
      purpose: c.spec.purpose,
      industryMatched: industryTags(brand, D.imageTagKeywords).some((t) =>
        t.startsWith(`${c.spec.purpose}.`),
      ),
    });
  }
  let report;
  let gaps: AxisGapLike[] = [];
  try {
    c.html = compilePage(c.spec, c.tree, D).html;
    ({ report, axisGaps: gaps } = await evaluateCandidate(
      x.d.harness,
      { spec: c.spec, tree: c.tree, html: c.html },
      D,
      {
        brand,
        candidateId: c.id,
        fallback,
        origin: fallback ? "fallback" : "llm",
        ...(x.d.axe ? { axe: x.d.axe } : {}),
      },
    ));
  } catch (e) {
    // 컴파일·렌더 실패 후보는 노출 불가(RENDER_ERROR), 잡은 계속
    process.stderr.write(
      `[generation] ${String(c.id)} RENDER_ERROR ${String((e as Error).message ?? e)}\n`,
    );
    c.valid = false;
    return;
  }
  c.cols = qualityColumns(report);
  c.gaps = gaps;
  c.valid = true;
  await x.d.db.withService((tx) =>
    q(
      tx,
      `update candidates set layout_tree = $2, schema_valid = true, quality_report = $3, harmony_score = $4, taste_score = $5,
         rank_score = $6, eligible = $7, render_hash = $8 where id = $1`,
      [
        c.id,
        JSON.stringify(c.tree),
        JSON.stringify(c.cols?.quality_report),
        c.cols?.harmony_score,
        c.cols?.taste_score,
        c.cols?.rank_score,
        c.cols?.eligible,
        createHash("sha256").update(c.html).digest("hex"),
      ],
    ),
  );
}

/** 4.12 R-15. 템플릿 덱이면 succeeded 대신 partial(S-12). */
export function jobStatus(nReal: number, nFallback: number, template: boolean): string {
  const s =
    nReal === 3 ? "succeeded" : nReal >= 1 ? "partial" : nFallback >= 1 ? "fallback" : "failed";
  return template && s === "succeeded" ? "partial" : s;
}

/** 잡 1건 실행. 예상 밖 예외는 잡을 failed(RENDER_ERROR)로 닫고 돌려준다(무한 대기·미처리 예외 0, AC-04-22). */
export async function runGenerationJob(
  d: GenerationDeps,
  jobId: string,
  o: { claimedBy?: string } = {},
): Promise<{ status: string }> {
  // 6.12.1 추적: web X-Request-Id → generation_jobs.request_id → worker 로그 requestId·jobId
  const rid = await d.db
    .withService((tx) => q(tx, "select request_id from generation_jobs where id = $1", [jobId]))
    .then((r) => String(r.rows[0]?.request_id ?? ""))
    .catch(() => "");
  const t0 = Date.now();
  LOG.info("job start", { requestId: rid, jobId, queue: "generate" });
  try {
    const r = await runJob(d, jobId, o);
    LOG.info("job end", {
      requestId: rid,
      jobId,
      queue: "generate",
      status: r.status,
      durationMs: Date.now() - t0,
    });
    return r;
  } catch (e) {
    LOG.error("job failed", {
      requestId: rid,
      jobId,
      queue: "generate",
      errorCode: "RENDER_ERROR",
    });
    process.stderr.write(`[generation] ${jobId} ${String((e as Error).stack ?? e)}\n`);
    await setJob(d.db, jobId, { error_message: String((e as Error).message ?? e).slice(0, 500) });
    await finishGenerationJob(d.db, jobId, {
      now: d.now?.() ?? new Date(),
      errorCode: "RENDER_ERROR",
    });
    return { status: "failed" };
  }
}

async function runJob(
  d: GenerationDeps,
  jobId: string,
  o: { claimedBy?: string },
): Promise<{ status: string }> {
  const now = (): string => (d.now?.() ?? new Date()).toISOString();
  const jr = await d.db.withService((tx) =>
    q(tx, "select * from generation_jobs where id = $1", [jobId]),
  );
  const job = jr.rows[0];
  if (!job) throw new Error(`job 없음 ${jobId}`);
  // queued(직접 실행) 또는 claimNext가 이 워커에 넘긴 running 잡만 실행
  const claimed =
    job.status === "running" && o.claimedBy !== undefined && job.worker_id === o.claimedBy;
  if (job.status !== "queued" && !claimed) return { status: String(job.status) };
  const pr = await d.db.withService((tx) =>
    q(tx, "select * from projects where id = $1", [job.project_id]),
  );
  const project = pr.rows[0] ?? {};
  const snapshot = (job.config_snapshot ?? {}) as Obj;
  // 잡 생성 시 고정한 모드(config_snapshot.llmMode, 6.9.3): live = 실제 공급자(AD-038), 그 밖 = MockProvider
  const provider =
    d.provider ??
    (snapshot.llmMode === "live"
      ? createLiveProvider({ env: withDotenv(findRepoRoot()) })
      : createMockProvider({
          scenario: (snapshot.mockScenario as string | undefined) ?? undefined,
        }));
  const jobCap = await d.db.withService((tx) => flagValue(tx, "JOB_COST_CAP_USD", JOB_CAP_DEFAULT));
  const slo = new AbortController();
  const sloTimer = setTimeout(
    () => slo.abort("slo"),
    thresholdNumber("generation.fallbackAtSec") * 1000,
  );
  sloTimer.unref();
  // 6.2.4 t_kill: 남은 작업 전부 중단(새 호출 없음, 진행 중 호출 aborted), 노출 0이면 폴백 동기 생성 → 실패 시 GEN_TIMEOUT
  const stop = new AbortController();
  stop.signal.addEventListener("abort", () => slo.abort("slo"), { once: true });
  const killTimer = setTimeout(
    () => stop.abort("kill"),
    thresholdNumber("generation.killAtSec") * 1000,
  );
  killTimer.unref();
  // 6.2.3 취소 신호: status='canceled' 감지(폴링 ≤ 1s) → abort. 진행 중 callLlm은 aborted로 기록된다
  let polls = 0;
  const cancelPoll = setInterval(() => {
    // 10번째 폴링마다 잡 하트비트(6.2.5 10s, reconcile WORKER_LOST 판정)
    const beatNow = ++polls % (JOB_BEAT_MS / CANCEL_POLL_MS) === 0;
    void d.db
      .withService((tx) =>
        beatNow
          ? q(
              tx,
              "update generation_jobs set heartbeat_at = now() where id = $1 and status = 'running' returning status",
              [jobId],
            ).then(async (u) =>
              u.rowCount ? u : q(tx, "select status from generation_jobs where id = $1", [jobId]),
            )
          : q(tx, "select status from generation_jobs where id = $1", [jobId]),
      )
      .then((r) => {
        if (r.rows[0]?.status === "canceled") stop.abort("cancel");
      })
      .catch(() => undefined);
  }, CANCEL_POLL_MS);
  cancelPoll.unref();
  const canceled = (): boolean => stop.signal.aborted && stop.signal.reason === "cancel";
  try {
    const x: Ctx = {
      d,
      job,
      project,
      provider,
      snapshot,
      budget: createJobBudget({ jobCapUsd: Number(jobCap) }),
      costCapped: false,
      overrunAlerted: false,
      slo: slo.signal,
      stop: stop.signal,
    };
    const D = data();
    const purpose = String(project.purpose) as DeckPurpose;
    const brand = (project.brand ?? {}) as Obj;
    const taste = project.taste_snapshot as Obj;
    await setJob(d.db, jobId, {
      status: "running",
      phase: "compiling",
      started_at: now(),
      progress_pct: 5,
    });

    // S1
    const specs = compileSpecs(
      {
        taste: taste as never,
        purpose,
        brand: brand.brandColor ? ({ brand_color: brand.brandColor } as never) : null,
        jobSeed: String(job.job_seed),
        industryTags: industryTags(brand, D.imageTagKeywords),
      },
      D,
    );
    const snap2 = {
      ...snapshot,
      taxonomyVersion: D.taxonomyVersion,
      normalizerVersion: String(
        (taste.taxonomy_version as string | undefined) ?? D.taxonomyVersion,
      ),
      rendererVersion: "1",
      compilerVersion: "1",
      originalityVersion: String(snapshot.originalitySha256 ?? ""),
    };
    x.snapshot = snap2;
    await setJob(d.db, jobId, {
      design_spec: JSON.stringify(specs),
      config_snapshot: JSON.stringify(snap2),
      phase: "generating",
      progress_pct: 15,
    });

    // S2 레이아웃 6 + 스키마 수리
    const cands: Cand[] = [];
    const raws: (RawTree | null)[] = [];
    const layoutCall = async (
      i: number,
      c: Cand,
      callKind: CallKind,
      extra: Obj = {},
      firstState?: CacheState,
      onResponse?: (ok: boolean) => void,
    ): Promise<RawTree | null> => {
      const base = { spec: c.spec, purpose, brand, ...extra };
      for (const kind of [callKind, "repair_schema"] as const) {
        // 수리 호출은 확정 덱(범위·키)을 함께 준다
        const deckNow = kind === "repair_schema" ? await deckP : null;
        if (kind === "repair_schema" && !deckNow) return null;
        const r = await callLlm(x, {
          role: "gen_layout",
          callKind: kind,
          candidateIndex: i,
          candidateId: c.id,
          input: promptSummary(deckNow ? { ...base, deck: deckNow } : base),
          ...(kind === callKind && onResponse ? { onResponse } : {}),
          cacheState:
            kind === callKind && firstState
              ? firstState
              : i === 0 && callKind === "initial"
                ? "cache_write"
                : "cached",
        });
        if (r.kind !== "ok") return null;
        const p = LayoutTreeRawSchema.safeParse(parseJson(r.text));
        if (!p.success) continue;
        const deck = await deckP;
        if (!deck) return null;
        if (deckRefsOk(p.data, deck)) return p.data as unknown as RawTree;
      }
      return null;
    };
    for (let i = 0; i < VARIANTS.length * 2; i++) {
      const variant = VARIANTS[Math.floor(i / 2)] ?? "v_true";
      const spec = specs[variant];
      const id = await insertCandidate(x, { slot: i, variant, spec, origin: "llm", round: 0 });
      cands.push({ id, slot: i, variant, spec, valid: false, tree: null, html: "", cols: null });
    }
    // U-01 두 물결(6.9.4 ③, V-01): 후보 0이 t0에 출발하고, 후보 1~5는 t1 = min(후보 0 사건 t1, t0 + 3s)에 함께 출발한다.
    // 후보 0이 t1 전에 실패했으면 1~5의 추정 cacheState는 cache_write, 아니면(진행 중·완료) cached.
    // 예약은 출발 순서(후보 1 → 5)대로 동기 호출되므로 거부 집합이 결정론이다(AC-06-61).
    // S2 카피 ∥ 후보 0(U-01 t0 동시 출발). 레이아웃 첫 호출은 덱 참조만 쓰므로 카피를 기다리지 않는다.
    // 사건 t1 = 후보 0 응답(Mock·비스트리밍). 그 정산 → 후보 1~5 예약·출발을 다른 정산보다 먼저 대기열에 넣는다(6.9.4 ③).
    const c0 = cands[0] as Cand;
    const t0 = Date.now();
    let onT1: (ok: boolean) => void = () => undefined;
    const t1 = new Promise<boolean>((res) => {
      onT1 = res;
    });
    const p0 = layoutCall(0, c0, "initial", {}, undefined, (ok) => onT1(ok));
    const copyP = copyDeck(x, brand, purpose, maxCharsJob(specs, D));
    const deckP = copyP.then((cp) => (cp === "refused" ? null : cp.deck));
    // 후보 0이 응답 없이 끝나면(예약 거부·SLO) t1은 오지 않으므로 p0 종료도 실패로 본다
    void p0.then(() => onT1(false));
    let wave: ReturnType<typeof setTimeout> | undefined;
    const at1 = await Promise.race([
      t1,
      new Promise<"timeout">((ok) => {
        wave = setTimeout(() => ok("timeout"), WAVE2_DELAY_MS);
        wave.unref();
      }),
    ]);
    clearTimeout(wave);
    const failedEarly = at1 === false;
    // 후보 0이 t1 전에 실패했으면 1~5는 t0 + 3s에 그대로 출발한다
    const left = t0 + WAVE2_DELAY_MS - Date.now();
    if (failedEarly && left > 0) await new Promise((ok) => setTimeout(ok, left).unref());
    const rest = cands
      .slice(1)
      .map((c, k) => layoutCall(k + 1, c, "initial", {}, failedEarly ? "cache_write" : "cached"));
    raws.push(await p0, ...(await Promise.all(rest)));
    // S2 카피 결과(레이아웃 6이 모두 끝난 뒤 판정해 남은 호출이 잡 종료 뒤에 기록되지 않게 한다)
    const copy = await copyP;
    if (canceled()) return { status: "canceled" };
    if (copy === "refused") {
      await setJob(d.db, jobId, { error_message: "content_policy: 공급자 안전 거부" });
      await finishGenerationJob(d.db, jobId, {
        now: d.now?.() ?? new Date(),
        errorCode: "BLOCKED_BRAND",
      });
      return { status: "failed" };
    }
    await setJob(d.db, jobId, {
      copy_deck: JSON.stringify(copy.deck),
      copy_source: copy.source,
      progress_pct: 30,
    });
    if (copy.source === "template")
      await d.db.withService((tx) =>
        q(
          tx,
          "update generation_jobs set warnings = array_append(warnings, 'COPY_FALLBACK') where id = $1 and not ('COPY_FALLBACK' = any(warnings))",
          [jobId],
        ),
      );

    // 4.8 다양성: 위반 후보만 재호출 1회(origin diversity, round 1). 재호출도 위반이면 eligible=false(DIVERSITY)
    const info = (i: number, r: RawTree | null): SeqInfo | null =>
      r
        ? {
            index: i,
            hero: r.sections.find((s) => s.block === "hero")?.variant ?? "",
            blocks: r.sections.map((s) => s.block),
            allowedHeroes: cands[i]?.spec.layout_constraints.hero_variants ?? [],
          }
        : null;
    const heroAllowed = new Set(VARIANTS.flatMap((v) => specs[v].layout_constraints.hero_variants))
      .size;
    const divFail = new Set<number>();
    const first = diversityViolations(
      raws.map((r, i) => info(i, r)),
      heroAllowed,
    );
    for (const [i, violations] of [...first].sort((a, b) => a[0] - b[0])) {
      const old = cands[i];
      if (!old) continue;
      await x.d.db.withService((tx) =>
        q(tx, "update candidates set schema_valid = true where id = $1", [old.id]),
      );
      const id = await insertCandidate(x, {
        slot: i,
        variant: old.variant,
        spec: old.spec,
        origin: "diversity",
        round: 1,
      });
      const c: Cand = { ...old, id, valid: false, tree: null, html: "", cols: null };
      cands[i] = c;
      raws[i] = await layoutCall(i, c, "diversity", { violations, keep: ["footer"] });
      const again = diversityViolations(
        raws.map((r, k) => info(k, r)),
        heroAllowed,
      );
      if (again.has(i)) divFail.add(i);
    }
    // 06장 6.8.2 세마포어: 후보 평가를 머신당 RENDER_MAX_CONTEXTS(기본 3)개까지 동시에
    const evalAll = (): Promise<void> =>
      pool([...cands.entries()], renderContexts(), async ([i, c]) => {
        const raw = raws[i] ?? null;
        if (!raw) return;
        await evaluate(x, c, raw, copy.deck, brand);
        if (divFail.has(i) && c.cols) {
          c.cols = {
            ...c.cols,
            eligible: false,
            rank_score: null,
            quality_report: { ...c.cols.quality_report, hide_reason: "DIVERSITY", visible: false },
          };
          await x.d.db.withService((tx) =>
            q(
              tx,
              "update candidates set eligible = false, rank_score = null, quality_report = $2 where id = $1",
              [c.id, JSON.stringify(c.cols?.quality_report)],
            ),
          );
        }
      });
    await evalAll();
    // 4.11.2 카피 패치(ASM-131): 노출 불가 후보에 카피 원인 위반(AIL-13·14·19·21·23)이 있으면 gen_copy repair_quality 1회,
    // 위반 덱 키만 바꾸고(남으면 같은 키의 다른 index → 템플릿 문구) 모든 후보를 재병합·재검사한다
    const copyHit = cands.some(
      (c) =>
        c.cols &&
        !c.cols.eligible &&
        [...c.cols.quality_report.lint.error, ...c.cols.quality_report.lint.warn].some((r) =>
          COPY_RULES.has(r),
        ),
    );
    if (copyHit && copy.source === "llm" && !x.slo.aborted && !canceled()) {
      const hitRules = new Set(
        cands.flatMap((c) =>
          c.cols ? [...c.cols.quality_report.lint.error, ...c.cols.quality_report.lint.warn] : [],
        ),
      );
      const bad = badDeckOptions(copy.deck, brand, hitRules);
      if (bad.size > 0) {
        const r = await callLlm(x, {
          role: "gen_copy",
          callKind: "repair_quality",
          candidateIndex: null,
          input: {
            brand,
            purpose,
            maxCharsJob: maxCharsJob(specs, D),
            deck: copy.deck,
            violations: [...bad.keys()].map((k) => ({ rule: "copy", where: `deck:${k}` })),
          },
        });
        const p = r.kind === "ok" ? CopyDeckSchema(purpose).safeParse(parseJson(r.text)) : null;
        const patched = p?.success ? (sanitizeDeck(p.data) as Obj) : null;
        const tpl = templateDeck(purpose, D.root, {
          name: String(brand.name ?? ""),
          description: String(brand.description ?? ""),
          key_points: Array.isArray(brand.keyPoints) ? (brand.keyPoints as string[]) : [],
        }) as unknown as Obj;
        copy.deck = patchDeck(copy.deck, bad, patched, tpl, brand, hitRules);
        await evalAll();
      }
    }
    if (canceled()) return { status: "canceled" };
    await setJob(d.db, jobId, { phase: "scoring", progress_pct: 70 });

    // 4.12 점진 노출(R-14): 변형 v의 두 후보 점수가 확정되면(수정 대상 없음) 즉시 선택·mockups INSERT.
    // n_real·n_fallback도 같은 트랜잭션에서 올린다(취소 시 차감 판정이 노출 수를 본다, 6.2.3). ASM-128
    let nReal = 0;
    let nFallback = 0;
    const exposed = new Set<Variant>();
    const scoresOf = (): CandidateScore[] =>
      cands
        .filter((c) => c.valid && c.cols)
        .map((c) => ({
          id: c.id,
          variant: c.variant,
          patternSlot: c.slot % 2,
          tm: c.cols?.quality_report.tasteMatch ?? 0,
          harmony: c.cols?.quality_report.harmony ?? 0,
          eligible: c.cols?.eligible === true,
        }));
    const insertMockup = async (v: Variant, candId: string, isFallback: boolean): Promise<void> => {
      await d.db.withService(async (tx: Tx) => {
        await q(
          tx,
          `insert into mockups (job_id, project_id, owner_id, candidate_id, variant, is_fallback) values ($1, $2, $3, $4, $5, $6)`,
          [jobId, job.project_id, job.owner_id, candId, v, isFallback],
        );
        await q(
          tx,
          `update generation_jobs set ${isFallback ? "n_fallback = n_fallback + 1" : "n_real = n_real + 1"} where id = $1`,
          [jobId],
        );
      });
      exposed.add(v);
      if (isFallback) nFallback++;
      else nReal++;
    };
    const exposeReal = async (v: Variant): Promise<void> => {
      if (exposed.has(v) || canceled()) return;
      const id = selectVisible(scoresOf())[v];
      if (id) await insertMockup(v, id, false);
    };

    // 4.11.2 수정 루프: 후보당 최대 1회(round 1, origin repair), 잡당 repair_quality ≤ 3.
    // 대상 = 노출 불가 후보 중 수정 가능한 사유. 우선순위: eligible 0개 변형 → 1개 변형, 같은 순위는 H+TM 큰 순
    const REPAIRABLE_GATES = new Set([
      "G-01",
      "G-04",
      "G-05",
      "G-06",
      "G-08",
      "G-09",
      "G-10",
      "G-11",
    ]);
    const eligibleIn = (v: Variant): number =>
      cands.filter((c) => c.variant === v && c.cols?.eligible).length;
    const targets = cands
      .map((c, i) => ({ c, i }))
      .filter(({ c, i }) => {
        const r = c.cols?.quality_report;
        if (!c.valid || !r || c.cols?.eligible || divFail.has(i)) return false;
        const gateFail = r.hard.filter((g) => g.status === "fail").map((g) => g.id);
        if (gateFail.some((g) => !REPAIRABLE_GATES.has(g))) return false;
        return true;
      })
      .sort(
        (a, b) =>
          eligibleIn(a.c.variant) - eligibleIn(b.c.variant) ||
          (b.c.cols?.harmony_score ?? 0) +
            (b.c.cols?.taste_score ?? 0) -
            ((a.c.cols?.harmony_score ?? 0) + (a.c.cols?.taste_score ?? 0)) ||
          a.i - b.i,
      )
      .slice(0, REPAIR.maxCallsPerJob);
    const pendingRepair = new Set(targets.map((t) => t.c.variant));
    for (const v of VARIANTS) if (!pendingRepair.has(v)) await exposeReal(v);
    // S7 비전 채점(기록 전용, 변형 내 쌍 × 위치 교환 2회). 04장 4.1 phase 순서(scoring → repairing)대로 수정 루프 전에
    // 순차로 둔다: 예산 생략 순서가 judge_vision → repair_quality로 결정론(06장 6.9.4 ⑦ cost_ramp, ASM-137)
    for (const v of VARIANTS) {
      const pair = cands.filter((c) => c.variant === v && c.valid);
      if (pair.length < 2) continue;
      const [a, b] = [pair[0], pair[1]];
      if (!a || !b) continue;
      // live: 첫 화면 스크린샷 A·B를 함께 보낸다(4.10.5, 1280×800). mock은 id만(요청 해시 불변)
      const shots = isLive(x.provider)
        ? new Map(
            await Promise.all(
              [a, b].map(async (c) => [c.id, await firstViewPng(x.d.harness, c.html)] as const),
            ),
          )
        : null;
      for (const [p1, p2] of [
        [a, b],
        [b, a],
      ] as const)
        await callLlm(x, {
          role: "judge_vision",
          candidateIndex: p1.slot,
          candidateId: p1.id,
          callKind: "initial",
          input: shots
            ? {
                candidates: [{ id: p1.id }, { id: p2.id }],
                purpose,
                images: [p1, p2].map((c) => ({
                  mediaType: "image/png",
                  base64: shots.get(c.id) ?? "",
                })),
              }
            : { candidates: [{ id: p1.id }, { id: p2.id }] },
        });
    }

    if (targets.length) await setJob(d.db, jobId, { phase: "repairing", repair_rounds: 1 });
    for (const { c: old, i } of targets) {
      const r = old.cols?.quality_report;
      if (!r) continue;
      const violations = [
        ...r.hard
          .filter((g) => g.status === "fail")
          .map((g) => ({
            rule: g.id,
            where: "sections[*]",
            message: JSON.stringify(g.measured).slice(0, 200),
            fix_hint: "",
          })),
        ...[...r.lint.error, ...r.lint.warn].map((rule) => ({
          rule,
          where: "sections[*]",
          message: rule,
          fix_hint: "",
        })),
      ];
      const id = await insertCandidate(x, {
        slot: i,
        variant: old.variant,
        spec: old.spec,
        origin: "repair",
        round: 1,
      });
      const c: Cand = { ...old, id, valid: false, tree: null, html: "", cols: null };
      const rr = await callLlm(x, {
        role: "gen_layout",
        callKind: "repair_quality",
        candidateIndex: i,
        candidateId: id,
        input: promptSummary({
          spec: c.spec,
          purpose,
          brand,
          deck: copy.deck,
          violations,
          axis_gaps: axisGapFeedback(old.gaps ?? []),
          keep: ["footer"],
        }),
        cacheState: "cached",
      });
      const p = rr.kind === "ok" ? LayoutTreeRawSchema.safeParse(parseJson(rr.text)) : null;
      if (!p?.success) continue;
      await evaluate(x, c, p.data as unknown as RawTree, copy.deck, brand);
      // 수리 결과가 더 낫거나 노출 가능하면 그 후보로 바꾼다
      if (c.cols?.eligible || (c.cols?.rank_score ?? -1) > (old.cols?.rank_score ?? -1))
        cands[i] = c;
    }

    if (canceled()) return { status: "canceled" };
    for (const v of VARIANTS) await exposeReal(v);
    // S8 선택·폴백
    if (canceled()) return { status: "canceled" };
    await setJob(d.db, jobId, { phase: "selecting", progress_pct: 85 });
    for (const v of VARIANTS) {
      await exposeReal(v);
      if (exposed.has(v)) continue;
      let candId: string | null = null;
      let isFallback = false;
      if (!candId) {
        await setJob(d.db, jobId, { phase: "fallback" });
        const fb = buildFallback(
          {
            typeId: String(taste.anchor_override_type_id ?? taste.type_id),
            purpose,
            variant: v,
            spec: specs[v],
            brand,
          },
          D,
        );
        const id = await insertCandidate(x, {
          slot: VARIANTS.indexOf(v) * 2,
          variant: v,
          spec: fb.spec,
          origin: "fallback",
          round: 0,
        });
        const c: Cand = {
          id,
          slot: VARIANTS.indexOf(v) * 2,
          variant: v,
          spec: fb.spec,
          valid: false,
          tree: fb.tree,
          html: "",
          cols: null,
        };
        await evaluate(x, c, null, copy.deck, brand, true);
        if (c.cols?.eligible) {
          candId = id;
          isFallback = true;
        }
      }
      if (!candId) continue;
      if (canceled()) return { status: "canceled" };
      await insertMockup(v, candId, isFallback);
    }
    const cost = await d.db.withService((tx) =>
      q(
        tx,
        "select coalesce(sum(cost_usd), 0)::float8 as c, coalesce(sum(tokens_in),0)::int as i, coalesce(sum(tokens_out),0)::int as o from llm_calls where job_id = $1",
        [jobId],
      ),
    );
    await setJob(d.db, jobId, {
      n_real: nReal,
      n_fallback: nFallback,
      cost_usd: Number(cost.rows[0]?.c ?? 0),
      tokens_in: Number(cost.rows[0]?.i ?? 0),
      tokens_out: Number(cost.rows[0]?.o ?? 0),
    });
    // R-15 판정 + 환불(fallback·failed)은 finish 한 곳에서(6.3.4 finish_generation_job)
    const { status } = await finishGenerationJob(d.db, jobId, {
      now: d.now?.() ?? new Date(),
      errorCode:
        nReal + nFallback === 0
          ? stop.signal.reason === "kill"
            ? "GEN_TIMEOUT"
            : "NO_ELIGIBLE"
          : x.costCapped
            ? "COST_CAP"
            : null,
    });
    return { status };
  } finally {
    clearTimeout(sloTimer);
    clearTimeout(killTimer);
    clearInterval(cancelPoll);
  }
}
