// pnpm ingest tag --runs N --report <file> — 05장 5.6 비전 태깅(ref_tagger), ASM-179 ③·ASM-227.
// 대상: active reference_sites. 운영자 1차 라벨(op·primary)이 있으면 평가 집합(ρ·κ), 없으면 관측 집합(저장·융합).
// 순서: 평가 집합 태깅 → 축 ρ·L2 κ 계산 → 관측 집합 태깅(κ 미달 속성은 null로 저장, 5.7.3·AC-05-17).
// 호출 전: models.yaml ref_tagger 처리자가 processors.yaml에 있어야 하고(live는 승인·effective_from까지, 5.6.1),
// 지출 추정이 REF_TAGGING_BUDGET_USD를 넘으면 중단(5.6.3). 지출은 llm_calls.purpose='ref_tag'(T-21).
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { createDbPort, q, type DbPort } from "../../../packages/db/src/index.js";
import {
  buildLivePrompt,
  createLiveProvider,
  createMockProvider,
  loadModels,
  loadProcessors,
  loadPrompt,
  processorProblem,
  promptVersionId,
  requestHash,
  type MockCall,
  type MockProvider,
  type MockResult,
  type Models,
} from "../../../packages/llm/src/index.js";
import { storageFromEnv } from "../../../packages/storage/src/index.js";

type Obj = Record<string, unknown>;
const ROOT = resolve(import.meta.dirname, "../../..");

export const AXES = ["expression", "temperature", "shape", "density", "depth"] as const;
/** 5.6.2 l2 키 ↔ 03장 택소노미 키(ASM-227 ①). texture_grain은 대응 사람 라벨이 없어 κ 측정 불가 → 항상 null 저장. */
export const L2_TAXONOMY: Readonly<Record<string, string>> = {
  depth_id: "depth.style",
  layout_pattern_id: "layout.grid_mode",
  palette_structure_id: "color.palette_id",
  image_style_id: "media.mode",
};
/** 05장 AC-05-16·17 본문 수치(thresholds·SC 표 밖, ASM-180 ①). 리포트 targets로 그대로 낸다. */
export const TAG_TARGETS = {
  stdevMeanMax: 0.1,
  unstableRateMax: 0.1,
  rhoVisionMin: 0.6,
  rhoFusionMin: 0.75,
  kappaMin: 0.6,
} as const;
const BUDGET_DEFAULT_USD = 10; // 06장 env 표 REF_TAGGING_BUDGET_USD 기본(05장 D-05C)
const PROMPT_VERSION = 1;
const FOLDS = 5; // 5.6.4 MSE_cv(5.7.4와 같은 5-fold)
const EVIDENCE_MAX = 30;

export interface VlmOutput {
  axes: Record<string, { score: number; evidence: string }>;
  l2: Record<string, string | boolean | null>;
  confidence: number;
}

function taxonomyValues(): Map<string, string[]> {
  const t = JSON.parse(readFileSync(join(ROOT, "data/taxonomy/taxonomy.json"), "utf8")) as {
    items: { id: string; values: string[] }[];
  };
  return new Map(t.items.map((i) => [i.id, i.values]));
}
export function l2Enums(): Record<string, string[]> {
  const tax = taxonomyValues();
  return Object.fromEntries(Object.entries(L2_TAXONOMY).map(([k, t]) => [k, tax.get(t) ?? []]));
}

/** 5.6.2 스키마 검증. 구조 위반은 null(무효), l2 범위 밖 값은 그 값만 폐기(null). */
export function validateVlm(raw: unknown, enums: Record<string, string[]>): VlmOutput | null {
  const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
  if (!isObj(raw) || !isObj(raw.axes) || !isObj(raw.l2)) return null;
  const axes: VlmOutput["axes"] = {};
  for (const a of AXES) {
    const v = raw.axes[a];
    if (!isObj(v)) return null;
    const s = v.score;
    if (typeof s !== "number" || !Number.isInteger(s) || s < 1 || s > 5) return null;
    if (typeof v.evidence !== "string" || Array.from(v.evidence).length > EVIDENCE_MAX) return null;
    axes[a] = { score: s, evidence: v.evidence };
  }
  const c = raw.confidence;
  if (typeof c !== "number" || !(c >= 0 && c <= 1)) return null;
  const l2: VlmOutput["l2"] = {};
  for (const [k, vals] of Object.entries(enums)) {
    const v = raw.l2[k];
    l2[k] = typeof v === "string" && vals.includes(v) ? v : null;
  }
  l2.texture_grain = typeof raw.l2.texture_grain === "boolean" ? raw.l2.texture_grain : null;
  return { axes, l2, confidence: c };
}

// ---------- 통계 ----------
const mean = (xs: number[]): number => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] ?? 0) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
};
const stdev = (xs: number[]): number => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};
function ranks(xs: number[]): number[] {
  const idx = xs.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const r = new Array<number>(xs.length).fill(0);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1]?.[0] === idx[i]?.[0]) j++;
    for (let k = i; k <= j; k++) r[idx[k]?.[1] ?? 0] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
}
/** Spearman ρ(평균 순위). 표본 < 3 또는 분산 0이면 0(목표 미달로 표시). */
export function spearman(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length < 3) return 0;
  const ra = ranks(a);
  const rb = ranks(b);
  const ma = mean(ra);
  const mb = mean(rb);
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < ra.length; i++) {
    const x = (ra[i] ?? 0) - ma;
    const y = (rb[i] ?? 0) - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}
/** Cohen's κ(두 평가자, 명목). 표본 0이면 0. */
export function cohenKappa(pairs: [string, string][]): number {
  const n = pairs.length;
  if (!n) return 0;
  const po = pairs.filter(([x, y]) => x === y).length / n;
  const cats = new Set(pairs.flat());
  let pe = 0;
  for (const c of cats)
    pe +=
      (pairs.filter(([x]) => x === c).length / n) * (pairs.filter(([, y]) => y === c).length / n);
  return pe >= 1 ? (po >= 1 ? 1 : 0) : (po - pe) / (1 - pe);
}
const r4 = (x: number): number => Math.round(x * 1e4) / 1e4;

// ---------- 대상 ----------
interface Target {
  referenceId: string;
  domain: string;
  texts: string[];
  captureId: string | null;
  screenshot: string | null;
  label: Record<string, number> | null;
  labelL2: Obj | null;
  auto: Record<string, number> | null;
}
async function loadTargets(db: DbPort): Promise<Target[]> {
  const rows = (
    await db.withService((tx) =>
      q(
        tx,
        `select s.id, s.domain, s.url, s.title, s.title_ko, s.flags, l.axes, l.l2, c.id as capture_id,
                c.screenshot_full_path, f.vector
           from reference_sites s
           left join lateral (select axes, l2 from reference_labels
                               where reference_id = s.id and rater_id = 'op' and purpose = 'primary'
                               order by labeled_at desc limit 1) l on true
           left join lateral (select id, screenshot_full_path from reference_captures
                               where reference_id = s.id and status = 'ok' and screenshot_deleted_at is null
                               order by captured_at desc limit 1) c on true
           left join lateral (select vector from reference_l1 where capture_id = c.id
                               order by normalizer_version desc limit 1) f on true
          where s.status = 'active'
          order by s.domain`,
        [],
      ),
    )
  ).rows;
  return rows.map((r) => ({
    referenceId: String(r.id),
    domain: String(r.domain),
    texts: [r.domain, r.url, r.title, r.title_ko].filter(
      (x): x is string => typeof x === "string" && x.length > 0,
    ),
    captureId: r.capture_id ? String(r.capture_id) : null,
    screenshot: r.screenshot_full_path ? String(r.screenshot_full_path) : null,
    label: (r.axes as Record<string, number> | null) ?? null,
    labelL2: (r.l2 as Obj | null) ?? null,
    auto: (r.vector as Record<string, number> | null) ?? null,
  }));
}

/** 이미지 1장(5.6.1): full.webp → 960×1800. live는 캡처 필수. mock은 스크린샷이 없으면 결정적 자리표시 이미지(외부 전송 없음)(ASM-227 ②). */
async function imageOf(
  t: Target,
  live: boolean,
  env: Readonly<Record<string, string | undefined>>,
): Promise<{ mediaType: "image/webp"; base64: string } | null> {
  if (t.screenshot) {
    const st = storageFromEnv(env);
    const buf = st ? await st.get("ref-screenshots", t.screenshot) : null;
    if (buf) {
      const sharp = createRequire(join(ROOT, "apps/worker/package.json"))("sharp") as (
        b: Buffer,
      ) => {
        resize(w: number, h: number, o: Obj): { webp(): { toBuffer(): Promise<Buffer> } };
      };
      const out = await sharp(buf)
        .resize(960, 1800, { fit: "cover", position: "top" })
        .webp()
        .toBuffer();
      return { mediaType: "image/webp", base64: out.toString("base64") };
    }
  }
  if (live) return null;
  const ph = createHash("sha256").update(`mock-placeholder:${t.referenceId}`).digest("base64");
  return { mediaType: "image/webp", base64: ph };
}

// ---------- 호출 ----------
export interface CallRecord {
  referenceId: string;
  runIndex: number;
  attempt: number;
  images: number;
  promptHasText: boolean;
  processor: string;
  schemaValid: boolean;
  stored: boolean;
  costUsd: number;
}
interface Ctx {
  db: DbPort;
  models: Models;
  provider: MockProvider;
  live: boolean;
  enums: Record<string, string[]>;
  budget: number;
  spent: number;
  calls: CallRecord[];
  promptSha: string;
}
class BudgetStop extends Error {}

function price(ctx: Ctx): { in: number; out: number; cin: number; cw: number; img: number } {
  const e = ctx.models.roles.ref_tagger.primary;
  const key = ctx.live ? `${e.processor_id}/${e.model}` : "mock/mock-vision";
  const p = ctx.models.pricing[key];
  return {
    in: p?.input_per_mtok ?? 0,
    out: p?.output_per_mtok ?? 0,
    cin: p?.cached_input_per_mtok ?? 0,
    cw: p?.cache_write_per_mtok ?? 0,
    img: p?.per_image ?? 0,
  };
}
const round5 = (x: number): number => Math.round(x * 1e5 + Number.EPSILON) / 1e5;

async function callOnce(
  ctx: Ctx,
  t: Target,
  input: Obj,
  runIndex: number,
  attempt: number,
): Promise<{ out: VlmOutput | null; rec: CallRecord }> {
  const e = ctx.models.roles.ref_tagger.primary;
  const p = price(ctx);
  const call: MockCall = {
    role: "ref_tagger",
    callKind: attempt === 1 ? "initial" : "repair_schema",
    candidateIndex: null,
    attempt,
    input,
    signal: AbortSignal.timeout(e.timeout_ms),
  };
  // 6.9.4 ③ 추정(입력 × 1.1 + maxOutputTokens 출력 + 이미지)으로 예산 선검사(5.6.3 "초과 예상 시 중단")
  const pv = ctx.provider.preview(call);
  const est = round5(
    ((pv.usage.tokensIn * 1.1 * p.in + e.params.maxOutputTokens * p.out) / 1e6 +
      pv.usage.images * p.img) *
      pv.estimateMultiplier,
  );
  if (ctx.spent + est > ctx.budget)
    throw new BudgetStop(`예상 지출 ${round5(ctx.spent + est)} > ${ctx.budget}`);
  const prompt = ctx.live ? buildLivePrompt(call) : null;
  const sent = prompt
    ? `${prompt.system}\n${prompt.user}`
    : JSON.stringify({ ...input, images: [] });
  const promptHasText = t.texts.some((s) => sent.includes(s));
  const images = Array.isArray(input.images) ? input.images.length : 0;
  const t0 = Date.now();
  const r: MockResult = await ctx.provider.complete(call);
  let out: VlmOutput | null = null;
  let status: string =
    r.kind === "ok"
      ? "ok"
      : r.kind === "refused"
        ? "output_rejected"
        : r.kind === "aborted"
          ? "timeout"
          : r.kind;
  let cost = 0;
  if (r.kind === "ok") {
    const u = r.usage;
    cost = round5(
      ((u.tokensIn * p.in +
        u.cachedTokensIn * p.cin +
        u.cacheWriteTokensIn * p.cw +
        u.tokensOut * p.out) /
        1e6 +
        u.images * p.img) *
        r.priceMultiplier,
    );
    try {
      out = validateVlm(JSON.parse(r.text), ctx.enums);
    } catch {
      out = null;
    }
    if (!out) status = "schema_invalid";
  }
  ctx.spent = round5(ctx.spent + cost);
  await ctx.db.withService((tx) =>
    q(
      tx,
      `insert into llm_calls (role, call_kind, purpose, processor_id, model, prompt_id, prompt_version, prompt_sha256,
         attempt, mode, tokens_in, tokens_out, cached_tokens_in, cache_write_tokens_in, cost_usd, latency_ms,
         first_token_at, status, request_hash)
       values ('ref_tagger', $1, 'ref_tag', $2, $3, 'ref_tagger', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
         case when $14 then now() else null end, $15, $16)`,
      [
        call.callKind,
        ctx.live ? e.processor_id : "mock",
        ctx.live ? e.model : "mock-vision",
        PROMPT_VERSION,
        ctx.promptSha,
        attempt,
        ctx.live ? "live" : "mock",
        r.kind === "ok" ? r.usage.tokensIn : 0,
        r.kind === "ok" ? r.usage.tokensOut : 0,
        r.kind === "ok" ? r.usage.cachedTokensIn : 0,
        r.kind === "ok" ? r.usage.cacheWriteTokensIn : 0,
        cost,
        Date.now() - t0,
        r.kind === "ok",
        status,
        requestHash("ref_tagger", promptVersionId("ref_tagger", PROMPT_VERSION), input),
      ],
    ),
  );
  const rec: CallRecord = {
    referenceId: t.referenceId,
    runIndex,
    attempt,
    images,
    promptHasText,
    processor: ctx.live ? e.processor_id : "mock",
    schemaValid: out !== null,
    stored: false,
    costUsd: cost,
  };
  ctx.calls.push(rec);
  return { out, rec };
}

interface Tagged {
  t: Target;
  runs: { runIndex: number; out: VlmOutput; rec: CallRecord }[];
}
/** 독립 호출 runs회(5.6.3). 검증 실패는 1회 재요청 후 실패 기록(5.6.2). 프롬프트에 텍스트가 섞이면 호출하지 않는다. */
async function tagTarget(ctx: Ctx, t: Target, runs: number, image: Obj): Promise<Tagged> {
  const input: Obj = { taxonomy_l2: ctx.enums, images: [image] };
  const res: Tagged = { t, runs: [] };
  for (let k = 1; k <= runs; k++) {
    let a = await callOnce(ctx, t, input, k, 1);
    if (!a.out) a = await callOnce(ctx, t, input, k, 2);
    if (a.out) res.runs.push({ runIndex: k, out: a.out, rec: a.rec });
  }
  return res;
}

interface Agg {
  vlm: Record<string, number>;
  range: Record<string, number>;
  sd: Record<string, number>;
  l2: Record<string, string | null>;
  unstable: boolean;
}
export function aggregate(outs: VlmOutput[]): Agg | null {
  if (!outs.length) return null;
  const vlm: Record<string, number> = {};
  const range: Record<string, number> = {};
  const sd: Record<string, number> = {};
  let unstable = false;
  for (const a of AXES) {
    const s = outs.map((o) => o.axes[a]?.score ?? 3);
    vlm[a] = (median(s) - 1) / 4;
    range[a] = Math.max(...s) - Math.min(...s);
    sd[a] = stdev(s.map((x) => (x - 1) / 4));
    if ((range[a] ?? 0) >= 2) unstable = true;
  }
  const l2: Record<string, string | null> = {};
  for (const k of Object.keys(L2_TAXONOMY)) {
    const vs = outs.map((o) => o.l2[k]).filter((v): v is string => typeof v === "string");
    const c = new Map<string, number>();
    for (const v of vs) c.set(v, (c.get(v) ?? 0) + 1);
    const top = [...c.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0];
    const majority = top && (outs.length < 3 || top[1] >= 2) ? top[0] : null;
    if (outs.length >= 3 && c.size === outs.length) unstable = true;
    l2[k] = majority;
  }
  return { vlm, range, sd, l2, unstable };
}

async function store(ctx: Ctx, tg: Tagged, nullAttrs: Set<string>): Promise<void> {
  if (!tg.t.captureId || !tg.runs.length) return;
  const e = ctx.models.roles.ref_tagger.primary;
  const pv = promptVersionId("ref_tagger", PROMPT_VERSION);
  await ctx.db.withService(async (tx) => {
    await q(tx, "delete from vlm_tags where capture_id = $1 and prompt_version = $2", [
      tg.t.captureId,
      pv,
    ]);
    for (const r of tg.runs) {
      const l2 = { ...r.out.l2 };
      for (const k of nullAttrs) l2[k] = null;
      await q(
        tx,
        "insert into vlm_tags (capture_id, run_index, model_id, prompt_version, output) values ($1, $2, $3, $4, $5)",
        [
          tg.t.captureId,
          r.runIndex,
          ctx.live ? `${e.processor_id}/${e.model}` : "mock/mock-vision",
          pv,
          JSON.stringify({ ...r.out, l2 }),
        ],
      );
      r.rec.stored = true;
    }
  });
}

const norm = (x: number): number => (x - 1) / 4;
/** 5.6.4 융합 가중: w ∝ 1/MSE(5-fold, 학습 fold로 가중을 정하고 평가 fold에 적용). auto 없는 표본은 vlm만. */
function fuseAxis(
  ys: number[],
  vlm: number[],
  auto: (number | null)[],
): { fused: number[]; wAuto: number; wVlm: number } {
  const mse = (idx: number[], xs: (number | null)[]): number | null => {
    const e = idx.filter((i) => xs[i] !== null).map((i) => ((xs[i] as number) - (ys[i] ?? 0)) ** 2);
    return e.length ? mean(e) : null;
  };
  const weights = (idx: number[]): [number, number] => {
    const ma = mse(idx, auto);
    const mv = mse(idx, vlm) ?? 1;
    if (ma === null) return [0, 1];
    const ia = 1 / Math.max(ma, 1e-6);
    const iv = 1 / Math.max(mv, 1e-6);
    return [ia / (ia + iv), iv / (ia + iv)];
  };
  const n = ys.length;
  const fused = new Array<number>(n).fill(0);
  for (let f = 0; f < FOLDS; f++) {
    const train = [...Array(n).keys()].filter((i) => i % FOLDS !== f);
    const [wa, wv] = weights(train);
    for (let i = f; i < n; i += FOLDS) {
      const a = auto[i];
      fused[i] = a === null || a === undefined ? (vlm[i] ?? 0) : wa * a + wv * (vlm[i] ?? 0);
    }
  }
  const [wAuto, wVlm] = weights([...Array(n).keys()]);
  return { fused, wAuto: r4(wAuto), wVlm: r4(wVlm) };
}

export interface TagReport {
  mode: "mock" | "live";
  runs: number;
  targets: typeof TAG_TARGETS;
  stability: { stdevMean: number; unstableRate: number; n: number };
  axes: {
    axis: string;
    rhoVision: number;
    rhoFusion: number;
    belowTarget: boolean;
    n: number;
    wAuto: number;
    wVlm: number;
  }[];
  l2: { attr: string; taxonomyKey: string; kappa: number; n: number; belowTarget: boolean }[];
  nulledAttrs: string[];
  observed: { n: number; stored: number };
  skipped: { referenceId: string; reason: string }[];
  calls: CallRecord[];
  spendUsd: number;
  budgetUsd: number;
}

export async function runTag(
  argv: string[],
  env: Readonly<Record<string, string | undefined>>,
): Promise<number> {
  const arg = (k: string): string | undefined => {
    const i = argv.indexOf(k);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const runs = Number(arg("--runs") ?? "3");
  const reportPath = arg("--report");
  if (!Number.isInteger(runs) || runs < 1 || runs > 3 || !reportPath) {
    process.stderr.write("ingest tag --runs <1..3> --report <file>\n");
    return 2;
  }
  const mode = env.LLM_MODE ?? "mock";
  if (mode !== "mock" && mode !== "live") {
    process.stderr.write(`ingest tag: LLM_MODE=${mode} 미지원(mock|live)\n`);
    return 2;
  }
  const live = mode === "live";
  const budget = Number(env.REF_TAGGING_BUDGET_USD ?? BUDGET_DEFAULT_USD);
  if (!(budget >= 0 && budget <= 100)) {
    process.stderr.write("ingest tag: REF_TAGGING_BUDGET_USD는 0~100\n");
    return 2;
  }
  const models = loadModels(env.MODELS_CONFIG_PATH ? resolve(env.MODELS_CONFIG_PATH) : undefined);
  // 0단계 컴플라이언스(5.6.1, 08장 D-0809): processors.yaml에 없는 처리자는 mock에서도 호출 0·종료 1
  let procs = loadProcessors(models);
  if (procs.size === 0)
    procs = new Map(
      (
        (parseYaml(readFileSync(join(ROOT, "legal/processors.yaml"), "utf8")) as
          { id: string }[] | null) ?? []
      ).map((x) => [x.id, x]),
    );
  const entry = models.roles.ref_tagger.primary;
  if (!procs.has(entry.processor_id)) {
    process.stdout.write(
      `REJECT(compliance): processors.yaml에 없는 공급자 ref_tagger:${entry.processor_id}\n`,
    );
    return 1;
  }
  if (live) {
    const why = processorProblem(
      procs.get(entry.processor_id),
      new Date().toISOString().slice(0, 10),
    );
    if (why) {
      process.stdout.write(`REJECT(compliance): ref_tagger:${entry.processor_id} ${why}\n`);
      return 1;
    }
  }
  const url = env.DATABASE_URL_DIRECT;
  if (!url) {
    process.stderr.write("ingest tag: DATABASE_URL_DIRECT 필요\n");
    return 2;
  }
  const db = createDbPort(url);
  const ctx: Ctx = {
    db,
    models,
    provider: live ? createLiveProvider({ env, models }) : createMockProvider({ scenario: "ok" }),
    live,
    enums: l2Enums(),
    budget,
    spent: 0,
    calls: [],
    promptSha: loadPrompt("ref_tagger", PROMPT_VERSION).sha256,
  };
  const skipped: TagReport["skipped"] = [];
  let code = 0;
  try {
    const targets = await loadTargets(db);
    const evalSet: Tagged[] = [];
    const obsSet: Tagged[] = [];
    try {
      for (const labeled of [true, false])
        for (const t of targets.filter((x) => (x.label !== null) === labeled)) {
          if (!labeled && !t.captureId) {
            skipped.push({ referenceId: t.referenceId, reason: "no_capture" });
            continue;
          }
          const img = await imageOf(t, live, env);
          if (!img) {
            skipped.push({ referenceId: t.referenceId, reason: "no_screenshot" });
            continue;
          }
          const tg = await tagTarget(ctx, t, runs, img);
          (labeled ? evalSet : obsSet).push(tg);
        }
    } catch (e) {
      if (!(e instanceof BudgetStop)) throw e;
      process.stdout.write(`ingest tag: 예산 중단 — ${e.message}\n`);
      code = 1;
    }

    // 안정성(5.6.3): 레퍼런스×축 표준편차 평균, unstable 비율
    const aggs = [...evalSet, ...obsSet]
      .map((tg) => ({ tg, a: aggregate(tg.runs.map((r) => r.out)) }))
      .filter((x): x is { tg: Tagged; a: Agg } => x.a !== null);
    const sds = aggs.flatMap((x) => AXES.map((k) => x.a.sd[k] ?? 0));
    const stability = {
      stdevMean: r4(mean(sds)),
      unstableRate: r4(aggs.length ? aggs.filter((x) => x.a.unstable).length / aggs.length : 0),
      n: aggs.length,
    };

    // 축 ρ(평가 집합)
    const ev = aggs.filter((x) => x.tg.t.label !== null);
    const axes = AXES.map((k) => {
      const pts = ev.filter((x) => typeof x.tg.t.label?.[k] === "number");
      const ys = pts.map((x) => norm(x.tg.t.label?.[k] ?? 3));
      const vl = pts.map((x) => x.a.vlm[k] ?? 0);
      const au = pts.map((x) =>
        typeof x.tg.t.auto?.[k] === "number" ? (x.tg.t.auto[k] as number) : null,
      );
      const f = fuseAxis(ys, vl, au);
      const rhoVision = r4(spearman(vl, ys));
      const rhoFusion = r4(spearman(f.fused, ys));
      return {
        axis: k,
        rhoVision,
        rhoFusion,
        belowTarget: rhoVision < TAG_TARGETS.rhoVisionMin || rhoFusion < TAG_TARGETS.rhoFusionMin,
        n: pts.length,
        wAuto: f.wAuto,
        wVlm: f.wVlm,
      };
    });

    // L2 κ(운영자 대 비전 다수결, 5.7.3)
    const l2 = Object.entries(L2_TAXONOMY).map(([attr, key]) => {
      const pairs = ev
        .map((x) => [x.tg.t.labelL2?.[key], x.a.l2[attr]] as const)
        .filter(
          (p): p is readonly [string, string] =>
            typeof p[0] === "string" && typeof p[1] === "string",
        )
        .map(([h, v]) => [h, v] as [string, string]);
      const kappa = r4(cohenKappa(pairs));
      return {
        attr,
        taxonomyKey: key,
        kappa,
        n: pairs.length,
        belowTarget: kappa < TAG_TARGETS.kappaMin,
      };
    });
    const nulled = new Set([
      ...l2.filter((x) => x.belowTarget).map((x) => x.attr),
      "texture_grain",
    ]);

    // 저장: 스키마 통과분만. 평가 집합은 원값(평가용 보관, 5.6.4), 관측 집합은 κ 미달 속성 null
    for (const tg of evalSet) await store(ctx, tg, new Set(["texture_grain"]));
    for (const tg of obsSet) await store(ctx, tg, nulled);

    const report: TagReport = {
      mode: live ? "live" : "mock",
      runs,
      targets: TAG_TARGETS,
      stability,
      axes,
      l2,
      nulledAttrs: [...nulled].sort(),
      observed: {
        n: obsSet.length,
        stored: obsSet.filter((x) => x.runs.length && x.t.captureId).length,
      },
      skipped,
      calls: ctx.calls,
      spendUsd: ctx.spent,
      budgetUsd: budget,
    };
    writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(
      `ingest tag(${report.mode}): 평가 ${evalSet.length}·관측 ${obsSet.length}·건너뜀 ${skipped.length}, 호출 ${ctx.calls.length}, ` +
        `지출 $${ctx.spent}/${budget}, 표준편차 평균 ${stability.stdevMean}·unstable ${stability.unstableRate}, ` +
        `목표 미달 축 ${
          axes
            .filter((a) => a.belowTarget)
            .map((a) => a.axis)
            .join(",") || "없음"
        }, ` +
        `null 저장 속성 ${report.nulledAttrs.join(",")}\n`,
    );
    return code;
  } finally {
    await db.close();
  }
}
