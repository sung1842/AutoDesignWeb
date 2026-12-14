// 실제 공급자(live) 어댑터(AD-038, BLK-027): Anthropic Messages API(주) · Google Gemini generateContent(폴백·judge).
// MockProvider와 같은 계약(complete·preview)을 지켜 워커(callLlm: 재시도·폴백·예산·기록)가 모드와 무관하게 동작한다.
// 프롬프트는 packages/llm/prompts/<role>@v1.md(SYSTEM) + 4.7.2 블록(assemblePrompt) + 출력 계약 블록으로 조립한다.
// 키: LLM_PRIMARY_API_KEY(Anthropic)·LLM_SECONDARY_API_KEY(Gemini). 키가 비어 있으면 헤더를 붙이지 않는다
// (네트워크 시크릿을 프록시가 붙이는 환경). 처리자 승인(assertLiveReady)은 로컬 밖(APP_ENV≠local)에서 강제한다.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { findRepoRoot } from "@tastefit/config";
import { CopyDeckSchema, layoutTreeRawJsonSchema, type DeckPurpose } from "@tastefit/layout-schema";
import { PATTERNS, fillSectionMin } from "@tastefit/design-spec";
import { LlmError, type LlmRole } from "./gateway.js";
import { assertLiveReady, loadModels, type ModelEntry, type Models } from "./models.js";
import { assemblePrompt } from "./prompt.js";
import { loadPrompt, renderPrompt } from "./prompt-file.js";
import { emitPayload } from "./payload-sink.js";
import { createMockProvider, type MockCall, type MockProvider, type MockResult } from "./mock.js";
import { parseScenario } from "./scenario.js";

type Obj = { [k: string]: unknown };
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const str = (x: unknown): string => (typeof x === "string" ? x : "");

export type Vendor = "anthropic" | "gemini";
/** processor_id → 공급자(AD-038). */
export const VENDOR_OF: Readonly<Record<string, Vendor>> = {
  "llm-primary": "anthropic",
  "llm-secondary": "gemini",
  "llm-judge": "gemini",
};
const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const geminiUrl = (model: string): string =>
  `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
/** Retry-After 헤더가 없을 때 쓰는 대기(ms). */
const DEFAULT_RETRY_AFTER_MS = 2000;

export interface LiveImage {
  mediaType: "image/png" | "image/jpeg" | "image/webp";
  base64: string;
}
export interface LivePrompt {
  system: string;
  user: string;
  images: LiveImage[];
}

export interface LiveProvider extends MockProvider {
  readonly mode: "live";
  /** models.yaml pricing 키(processor_id/model). */
  pricingKey(role: LlmRole, isFallback: boolean): string;
  entryOf(role: LlmRole, isFallback: boolean): ModelEntry;
}

// ---------- 프롬프트 조립 ----------

function blocksJson(): Obj[] {
  return (
    JSON.parse(readFileSync(join(findRepoRoot(), "data/taxonomy/blocks.json"), "utf8")) as {
      items: Obj[];
    }
  ).items;
}
function clicheList(): string[] {
  try {
    return (
      JSON.parse(readFileSync(join(findRepoRoot(), "data/linter/cliche_ko.json"), "utf8")) as {
        items: { text: string }[];
      }
    ).items.map((i) => i.text);
  } catch {
    return [];
  }
}
const asPurpose = (p: string): DeckPurpose =>
  p === "portfolio" || p === "local_business" ? p : "saas";

/** CopyDeck 키 → 옵션 개수(덱이 있으면 실제 길이, 없으면 스키마 최소 개수). */
export function copyKeys(purpose: DeckPurpose, deck?: Obj): Record<string, number> {
  if (deck)
    return Object.fromEntries(
      Object.entries(deck)
        .filter(([, v]) => Array.isArray(v))
        .map(([k, v]) => [k, (v as unknown[]).length]),
    );
  const js = z.toJSONSchema(CopyDeckSchema(purpose), { unrepresentable: "any" }) as {
    properties?: Record<string, { minItems?: number; anyOf?: { minItems?: number }[] }>;
  };
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(js.properties ?? {})) {
    const n = v.minItems ?? v.anyOf?.find((a) => a.minItems !== undefined)?.minItems ?? 1;
    if (n > 0) out[k] = n;
  }
  return out;
}

function catalogFor(spec: Obj): Obj[] {
  const lc = isObj(spec.layout_constraints) ? spec.layout_constraints : {};
  const allowed = isObj(lc.allowed_variants)
    ? (lc.allowed_variants as Record<string, string[]>)
    : {};
  const hero = Array.isArray(lc.hero_variants) ? (lc.hero_variants as string[]) : [];
  return blocksJson()
    .filter((b) => b.id !== "nav")
    .map((b) => {
      const id = str(b.id);
      const defs = Array.isArray(b.variants) ? (b.variants as Obj[]) : [];
      // *.bento는 항목 4개 이상·내용 유형 3종 혼합(AIL-12)을 레이아웃 단계에서 보장할 수 없어 제외한다
      const ids = (id === "hero" ? hero : (allowed[id] ?? defs.map((v) => str(v.id)))).filter(
        (v) => !v.endsWith(".bento"),
      );
      return {
        block: id,
        // 변형별 허용 배경(allowed_bg)·설명: 이 밖의 bg 조합은 G-01 위반
        variants: ids.map((vid) => {
          const d = defs.find((v) => v.id === vid);
          return { id: vid, allowed_bg: d?.allowed_bg ?? null, note: d?.metaKo ?? null };
        }),
        slots: (Array.isArray(b.slots) ? (b.slots as Obj[]) : []).map((s) => ({
          id: s.id,
          kind: s.kind,
          required: s.required,
          deckKeys: s.deckKeys,
        })),
      };
    })
    .filter((b) => b.variants.length > 0);
}

function patternOf(purpose: DeckPurpose, id: string, lc: Obj, keys: Record<string, number>): Obj {
  const p = (PATTERNS[purpose] ?? []).find((x) => x.id === id);
  if (!p) return { id };
  const heroes = Array.isArray(lc.hero_variants) ? (lc.hero_variants as string[]) : [];
  const want = `hero.${p.hero}`;
  // 덱에 목록이 없는 블록(stats·proof)은 빼고, section_count.min까지 선택 블록으로 채운다(mock과 같은 규칙, 4.6.2)
  const LIST_KEY: Record<string, string> = { stats: "stats.items", proof: "proof.items" };
  const usable = (b: string): boolean => !LIST_KEY[b] || (keys[LIST_KEY[b] ?? ""] ?? 0) > 0;
  const order = fillSectionMin(
    ["hero", ...p.order.filter(usable)],
    lc as unknown as Parameters<typeof fillSectionMin>[1],
  ).filter(usable);
  const sc = isObj(lc.section_count) ? lc.section_count : {};
  return {
    id,
    section_order: order,
    hero_variant: heroes.includes(want) ? want : (heroes[0] ?? want),
    section_count: sc,
    rule: "section_order의 블록·순서와 hero_variant를 그대로 쓴다. 섹션 수는 section_count 범위(footer 제외). rhythm(같은 bg 연속 상한·inverse 섹션 수 범위·가운데 정렬 비율)을 지킨다.",
  };
}

const CONTACT_KEYS = {
  "contact.address": 1,
  "contact.hours": 1,
  "contact.phone": 1,
  "contact.email": 1,
} as const;
const OUTPUT_RULE = "응답은 JSON 객체 하나만 출력한다. 코드 펜스·설명·주석을 붙이지 않는다.";

function layoutPrompt(c: MockCall): LivePrompt {
  const i = isObj(c.input) ? c.input : {};
  const spec = isObj(i.spec) ? i.spec : {};
  const purpose = asPurpose(str(i.purpose));
  const a = assemblePrompt("gen_layout", { brand: i.brand, spec, purpose });
  const lc = isObj(spec.layout_constraints) ? spec.layout_constraints : {};
  const slots = Array.isArray(lc.pattern_slots) ? (lc.pattern_slots as string[]) : [];
  const required = {
    schemaVersion: "1",
    spec_id: str(spec.spec_id),
    pattern_id: slots[(c.candidateIndex ?? 0) % 2] ?? slots[0] ?? "",
  };
  const deck = isObj(i.deck) ? i.deck : undefined;
  const blocks: [string, string][] = [
    ["REQUIRED_FIELDS", JSON.stringify(required)],
    // 패턴 정의(4.8): 후보마다 pattern_slots가 달라 이 순서를 따르면 잡 안의 구성 다양성(hero 종류·섹션 순서)이 확보된다
    [
      "PATTERN",
      JSON.stringify(patternOf(purpose, required.pattern_id, lc, copyKeys(purpose, deck))),
    ],
    ["CATALOG", JSON.stringify(catalogFor(spec))],
    [
      "COPY_KEYS",
      // contact.*는 컴파일러가 예시값을 채운다(4.6.2): 연락처 슬롯은 deck:contact.<항목>#0로 참조
      JSON.stringify({ ...copyKeys(purpose, deck), ...CONTACT_KEYS }),
    ],
    [
      "FORBIDDEN",
      JSON.stringify([
        "스키마 밖 필드(색·크기·간격·폰트·CSS·HTML·class)",
        "CATALOG 밖 block·variant",
        "COPY_KEYS 범위 밖 참조(deck:<key>#<n>, n < 개수)",
        "같은 섹션 id 반복",
        "같은 덱 참조(deck:<key>#<n>)를 두 섹션 이상에서 다시 쓰기(LT-09)",
        "섹션 bg를 그 variant의 allowed_bg 밖 값으로 두기",
        "슬롯에 CATALOG의 그 슬롯 deckKeys 밖 키를 참조하기(예: stats 블록에 value.items)",
        "COPY_KEYS에 없는 목록 키가 필요한 블록(예: stats.items가 없으면 stats 블록) 쓰기",
      ]),
    ],
  ];
  if (Array.isArray(i.violations) && i.violations.length)
    blocks.push(["VIOLATIONS", JSON.stringify(i.violations)]);
  if (Array.isArray(i.axis_gaps) && i.axis_gaps.length)
    blocks.push(["AXIS_GAPS", JSON.stringify(i.axis_gaps)]);
  if (Array.isArray(i.keep)) blocks.push(["KEEP", JSON.stringify(i.keep)]);
  const task =
    c.callKind === "initial"
      ? "TASK: REQUIRED_FIELDS 값을 그대로 쓰고, pattern_id에 맞는 섹션 구성을 OUTPUT_SCHEMA JSON으로 만든다. 섹션 id는 영문 소문자·숫자·하이픈. hero 섹션이 첫 번째다."
      : "TASK: VIOLATIONS(있으면)를 고치고 AXIS_GAPS 방향으로 variant를 조정한 새 구성을 OUTPUT_SCHEMA JSON으로 다시 만든다. REQUIRED_FIELDS 값은 그대로.";
  return {
    // 고정 부분(SYSTEM + OUTPUT_SCHEMA)은 system에 두어 프롬프트 캐시를 탄다
    system: `${a.messages[0]?.content ?? ""}\n\n${OUTPUT_RULE}\n\n[OUTPUT_SCHEMA]\n${JSON.stringify(layoutTreeRawJsonSchema())}`,
    user: [a.messages[1]?.content ?? "", ...blocks.map(([n, v]) => `[${n}]\n${v}`), task].join(
      "\n\n",
    ),
    images: [],
  };
}

/** 스키마의 문자열 길이 범위 → 목표 글자 수(하한 쪽으로 짧게 쓰는 경향 보정: 범위의 35~75% 지점). */
export function lengthTargets(schema: unknown, path = ""): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (n: unknown, p: string): void => {
    if (!isObj(n)) return;
    if (n.type === "string" && typeof n.minLength === "number" && typeof n.maxLength === "number") {
      const lo = n.minLength;
      const span = n.maxLength - lo;
      out[p] =
        span >= 20
          ? `${Math.ceil(lo + span * 0.35)}~${Math.floor(lo + span * 0.75)}자`
          : `${lo}~${n.maxLength}자`;
      return;
    }
    if (isObj(n.properties))
      for (const [k, v] of Object.entries(n.properties)) walk(v, p ? `${p}.${k}` : k);
    if (n.items) walk(n.items, `${p}[]`);
    if (Array.isArray(n.anyOf)) for (const v of n.anyOf) walk(v, p);
  };
  walk(schema, path);
  return out;
}

/** 직전 카피 출력의 스키마 오류(repair_schema 프롬프트용). */
function copyIssues(purpose: DeckPurpose, text: string): { path: string; message: string }[] {
  try {
    const r = CopyDeckSchema(purpose).safeParse(JSON.parse(text));
    return r.success
      ? []
      : r.error.issues.slice(0, 30).map((x) => ({ path: x.path.join("."), message: x.message }));
  } catch {
    return [{ path: "", message: "JSON 파싱 실패" }];
  }
}

function copyPrompt(c: MockCall, previous?: string): LivePrompt {
  const i = isObj(c.input) ? c.input : {};
  const purpose = asPurpose(str(i.purpose));
  const a = assemblePrompt("gen_copy", { brand: i.brand, spec: i.spec ?? {}, purpose });
  const schema = z.toJSONSchema(CopyDeckSchema(purpose), { unrepresentable: "any" });
  const blocks: [string, string][] = [
    ["OUTPUT_SCHEMA", JSON.stringify(schema)],
    ["COPY_KEYS", JSON.stringify(copyKeys(purpose))],
    ["FORBIDDEN", JSON.stringify(clicheList().slice(0, 80))],
    [
      "LIMITS",
      JSON.stringify({
        "hero.headline 중 1개 이상 최대 글자 수": Number(i.maxCharsJob) || 24,
        "글자 수": "공백 포함 문자 수. 스키마의 길이 범위를 반드시 지킨다",
      }),
    ],
    ["TARGET_LENGTHS", JSON.stringify(lengthTargets(schema))],
  ];
  if (isObj(i.deck)) blocks.push(["CURRENT_DECK", JSON.stringify(i.deck)]);
  if (c.callKind === "repair_schema" && previous) {
    blocks.push(["PREVIOUS_OUTPUT", previous]);
    blocks.push(["SCHEMA_ERRORS", JSON.stringify(copyIssues(purpose, previous))]);
  }
  if (Array.isArray(i.violations)) blocks.push(["VIOLATIONS", JSON.stringify(i.violations)]);
  const task =
    c.callKind === "repair_quality"
      ? "TASK: CURRENT_DECK에서 VIOLATIONS가 가리키는 키의 옵션만 고친 전체 덱을 OUTPUT_SCHEMA JSON으로 출력한다."
      : c.callKind === "repair_schema"
        ? "TASK: PREVIOUS_OUTPUT이 SCHEMA_ERRORS 때문에 검증에 실패했다. 오류 항목을 TARGET_LENGTHS에 맞게 고치고 나머지는 유지해 OUTPUT_SCHEMA JSON 전체를 다시 출력한다."
        : "TASK: BRAND_DATA로 한국어 카피 덱을 OUTPUT_SCHEMA JSON으로 출력한다.";
  const counting =
    "모든 문자열은 OUTPUT_SCHEMA의 minLength~maxLength(공백·문장부호 포함 글자 수)를 반드시 지킨다. 길이는 TARGET_LENGTHS의 목표 범위로 쓴다(짧게 쓰는 실수가 잦다: 긴 본문은 2~3문장). 배열 개수(minItems~maxItems)도 지킨다.";
  return {
    system: `${a.messages[0]?.content ?? ""}\n\n${OUTPUT_RULE}`,
    user: [
      a.messages[1]?.content ?? "",
      ...blocks.map(([n, v]) => `[${n}]\n${v}`),
      counting,
      task,
    ].join("\n\n"),
    images: [],
  };
}

function imagesOf(i: Obj): LiveImage[] {
  return (Array.isArray(i.images) ? i.images : []).filter(
    (x): x is LiveImage =>
      isObj(x) && typeof x.base64 === "string" && typeof x.mediaType === "string",
  );
}

function judgePrompt(c: MockCall): LivePrompt {
  const i = isObj(c.input) ? c.input : {};
  const file = loadPrompt("judge_vision", 1);
  return {
    system: renderPrompt(file, {
      purpose: str(i.purpose),
      type_keywords: JSON.stringify(i.type_keywords ?? []),
      ai_tells: JSON.stringify(i.ai_tells ?? []),
    }),
    user: "첫 번째 이미지가 A, 두 번째 이미지가 B다. 지정된 JSON만 출력한다.",
    images: imagesOf(i),
  };
}

function tagPrompt(c: MockCall): LivePrompt {
  const i = isObj(c.input) ? c.input : {};
  const file = loadPrompt("ref_tagger", 1);
  return {
    system: renderPrompt(file, { taxonomy_l2: JSON.stringify(i.taxonomy_l2 ?? {}) }),
    user: "이미지의 시각 특성을 태깅한 JSON만 출력한다.",
    images: imagesOf(i),
  };
}

/** 역할별 프롬프트(라이브 전송본). 테스트·스모크에서 내용을 확인할 수 있게 공개한다. */
export function buildLivePrompt(c: MockCall, previousCopy?: string): LivePrompt {
  switch (c.role) {
    case "gen_layout":
      return layoutPrompt(c);
    case "gen_copy":
      return copyPrompt(c, previousCopy);
    case "judge_vision":
      return judgePrompt(c);
    default:
      return tagPrompt(c);
  }
}

/** 응답 텍스트에서 JSON 본문만 꺼낸다(코드 펜스·앞뒤 설명 제거). */
export function extractJsonText(t: string): string {
  const fence = /```(?:json)?\s*([\s\S]*?)```/.exec(t);
  const body = (fence?.[1] ?? t).trim();
  const a = body.indexOf("{");
  const b = body.lastIndexOf("}");
  return a >= 0 && b > a ? body.slice(a, b + 1) : body;
}

/** 디버그 덤프(LLM_LIVE_DUMP=<디렉터리>, 로컬 전용). */
function dump(dir: string, name: string, v: unknown): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}-${Date.now()}.json`), JSON.stringify(v, null, 1));
}

// ---------- HTTP ----------

type FetchLike = typeof fetch;
/** 429 Too Many Requests · 529 Overloaded(Anthropic). */
const RATE_LIMITED = new Set([429, 529]);
interface CallOut {
  ok: boolean;
  status: number;
  retryAfterMs: number;
  json: Obj | null;
}
async function post(
  f: FetchLike,
  url: string,
  headers: Record<string, string>,
  body: Obj,
  signal: AbortSignal,
): Promise<CallOut> {
  const r = await f(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal,
  });
  const ra = Number(r.headers.get("retry-after"));
  let json: Obj | null = null;
  try {
    const j: unknown = await r.json();
    json = isObj(j) ? j : null;
  } catch {
    json = null;
  }
  return {
    ok: r.ok,
    status: r.status,
    retryAfterMs: Number.isFinite(ra) && ra > 0 ? ra * 1000 : DEFAULT_RETRY_AFTER_MS,
    json,
  };
}

function anthropicBody(e: ModelEntry, p: LivePrompt): Obj {
  const content: Obj[] = [
    ...p.images.map((im) => ({
      type: "image",
      source: { type: "base64", media_type: im.mediaType, data: im.base64 },
    })),
    { type: "text", text: p.user },
  ];
  return {
    model: e.model,
    max_tokens: e.params.maxOutputTokens,
    // 사고 블록 없이 바로 JSON(출력 토큰 예산 = 본문, 4.7.1 maxOutputTokens)
    thinking: { type: "between_tools" },
    // Claude 5.x는 temperature 파라미터를 받지 않는다(400 invalid_request_error) → 공급자 기본값
    // 고정 SYSTEM은 캐시(6.9.4 cacheState)
    system: [{ type: "text", text: p.system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content }],
  };
}
function geminiBody(e: ModelEntry, p: LivePrompt): Obj {
  return {
    systemInstruction: { parts: [{ text: p.system }] },
    contents: [
      {
        role: "user",
        parts: [
          ...p.images.map((im) => ({ inlineData: { mimeType: im.mediaType, data: im.base64 } })),
          { text: p.user },
        ],
      },
    ],
    generationConfig: {
      temperature: e.params.temperature,
      maxOutputTokens: e.params.maxOutputTokens,
      responseMimeType: "application/json",
    },
  };
}

const num = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) ? x : 0);

function toResult(vendor: Vendor, o: CallOut, latencyMs: number, images: number): MockResult {
  if (RATE_LIMITED.has(o.status)) return { kind: "rate_limited", retryAfterMs: o.retryAfterMs };
  if (!o.ok || !o.json) return { kind: "provider_error", httpStatus: o.status };
  const j = o.json;
  if (vendor === "anthropic") {
    if (j.stop_reason === "refusal") return { kind: "refused" };
    const text = (Array.isArray(j.content) ? (j.content as Obj[]) : [])
      .filter((b) => b.type === "text")
      .map((b) => str(b.text))
      .join("");
    const u = isObj(j.usage) ? j.usage : {};
    return {
      kind: "ok",
      text: extractJsonText(text),
      usage: {
        tokensIn: num(u.input_tokens),
        cachedTokensIn: num(u.cache_read_input_tokens),
        cacheWriteTokensIn: num(u.cache_creation_input_tokens),
        tokensOut: num(u.output_tokens),
        images,
      },
      latencyMs,
      priceMultiplier: 1,
      estimateMultiplier: 1,
    };
  }
  const cand = (Array.isArray(j.candidates) ? (j.candidates as Obj[]) : [])[0];
  if (!cand) {
    const fb = isObj(j.promptFeedback) ? j.promptFeedback : {};
    return fb.blockReason ? { kind: "refused" } : { kind: "provider_error", httpStatus: o.status };
  }
  if (cand.finishReason === "SAFETY" || cand.finishReason === "PROHIBITED_CONTENT")
    return { kind: "refused" };
  const parts =
    isObj(cand.content) && Array.isArray(cand.content.parts) ? (cand.content.parts as Obj[]) : [];
  const u = isObj(j.usageMetadata) ? j.usageMetadata : {};
  const cached = num(u.cachedContentTokenCount);
  return {
    kind: "ok",
    text: extractJsonText(parts.map((p) => str(p.text)).join("")),
    usage: {
      tokensIn: Math.max(0, num(u.promptTokenCount) - cached),
      cachedTokensIn: cached,
      cacheWriteTokensIn: 0,
      tokensOut: num(u.candidatesTokenCount) + num(u.thoughtsTokenCount),
      images,
    },
    latencyMs,
    priceMultiplier: 1,
    estimateMultiplier: 1,
  };
}

export interface LiveOptions {
  env: Readonly<Record<string, string | undefined>>;
  models?: Models;
  fetch?: FetchLike;
}

export function createLiveProvider(o: LiveOptions): LiveProvider {
  const models = o.models ?? loadModels();
  const env = o.env;
  // 처리자 승인(08장 8.8.1): 로컬(합성 데이터) 밖에서는 승인된 처리자만
  if ((env.APP_ENV ?? "local") !== "local") assertLiveReady(models);
  const f = o.fetch ?? globalThis.fetch;
  // 호출 전 추정(6.9.4 ③)은 mock과 같은 블록 크기 표를 쓴다(단가는 실제 모델 pricing)
  const estimator = createMockProvider({ scenario: "ok", latencyMs: 0 });
  const entryOf = (role: LlmRole, isFallback: boolean): ModelEntry => {
    const r = models.roles[role];
    return isFallback ? (r.fallbacks[0] ?? r.primary) : r.primary;
  };
  let lastCopy: string | undefined;
  const keyFor = (v: Vendor): string =>
    (v === "anthropic" ? env.LLM_PRIMARY_API_KEY : env.LLM_SECONDARY_API_KEY) ?? "";
  return {
    mode: "live",
    scenario: parseScenario("ok"),
    entryOf,
    pricingKey: (role, isFallback) => {
      const e = entryOf(role, isFallback);
      return `${e.processor_id}/${e.model}`;
    },
    preview: (c) => estimator.preview(c),
    async complete(c) {
      emitPayload({ role: c.role, callKind: c.callKind, input: c.input });
      const e = entryOf(c.role, c.isFallback === true);
      const vendor = VENDOR_OF[e.processor_id];
      if (!vendor) throw new LlmError("E_MODELS_INVALID", `공급자 매핑 없음 ${e.processor_id}`);
      const p = buildLivePrompt(c, lastCopy);
      if ((c.role === "judge_vision" || c.role === "ref_tagger") && p.images.length === 0)
        return { kind: "provider_error", httpStatus: 0 };
      const key = keyFor(vendor);
      const t0 = Date.now();
      try {
        const out =
          vendor === "anthropic"
            ? await post(
                f,
                ANTHROPIC_URL,
                {
                  "anthropic-version": ANTHROPIC_VERSION,
                  ...(key ? { "x-api-key": key } : {}),
                },
                anthropicBody(e, p),
                c.signal,
              )
            : await post(
                f,
                geminiUrl(e.model),
                key ? { "x-goog-api-key": key } : {},
                geminiBody(e, p),
                c.signal,
              );
        const res = toResult(vendor, out, Date.now() - t0, p.images.length);
        // 잡 단위 공급자: 직전 카피 출력을 repair_schema 프롬프트에 넘긴다
        if (c.role === "gen_copy" && res.kind === "ok") lastCopy = res.text;
        if (env.LLM_LIVE_DUMP && res.kind === "ok")
          dump(
            env.LLM_LIVE_DUMP,
            `${c.role}-${c.callKind}-${String(c.candidateIndex)}-${c.attempt}`,
            { prompt: p, text: res.text },
          );
        if (res.kind !== "ok" && env.LLM_LIVE_DEBUG === "1")
          process.stderr.write(
            `[live] ${c.role} ${e.model} ${out.status} ${JSON.stringify(out.json).slice(0, 400)}\n`,
          );
        return res;
      } catch (err) {
        if (c.signal.aborted) return { kind: "aborted" };
        if (env.LLM_LIVE_DEBUG === "1")
          process.stderr.write(`[live] ${c.role} ${e.model} ${String(err)}\n`);
        return { kind: "provider_error", httpStatus: 0 };
      }
    },
  };
}
