// live 어댑터 단위 테스트(AD-038): 가짜 fetch로 요청 형식·응답 매핑만 본다(외부 네트워크 없음).
import { describe, expect, it } from "vitest";
import { createLiveProvider, extractJsonText } from "./live.js";
import type { MockCall } from "./mock.js";

type Seen = { url: string; headers: Record<string, string>; body: Record<string, unknown> };
function fakeFetch(
  reply: (url: string) => { status: number; json: unknown; headers?: Record<string, string> },
): { f: typeof fetch; seen: Seen[] } {
  const seen: Seen[] = [];
  const f = ((url: string, init: RequestInit) => {
    seen.push({
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(String(init.body)) as Record<string, unknown>,
    });
    const r = reply(url);
    return Promise.resolve(
      new Response(JSON.stringify(r.json), { status: r.status, headers: r.headers ?? {} }),
    );
  }) as unknown as typeof fetch;
  return { f, seen };
}
const env = {
  APP_ENV: "local",
  LLM_PRIMARY_API_KEY: "k-primary",
  LLM_SECONDARY_API_KEY: "k-second",
};
const copyCall = (o: Partial<MockCall> = {}): MockCall => ({
  role: "gen_copy",
  callKind: "initial",
  candidateIndex: null,
  attempt: 1,
  input: {
    brand: { name: "온결", description: "빵집" },
    purpose: "local_business",
    maxCharsJob: 20,
  },
  signal: new AbortController().signal,
  ...o,
});

describe("live provider", () => {
  it("Anthropic: 키 헤더·thinking 끔·temperature 없음, 텍스트·usage 매핑", async () => {
    const { f, seen } = fakeFetch(() => ({
      status: 200,
      json: {
        stop_reason: "end_turn",
        content: [{ type: "text", text: '```json\n{"a":1}\n```' }],
        usage: {
          input_tokens: 10,
          output_tokens: 5,
          cache_read_input_tokens: 3,
          cache_creation_input_tokens: 2,
        },
      },
    }));
    const p = createLiveProvider({ env, fetch: f });
    const r = await p.complete(copyCall());
    expect(r).toMatchObject({ kind: "ok", text: '{"a":1}' });
    if (r.kind === "ok")
      expect(r.usage).toMatchObject({
        tokensIn: 10,
        tokensOut: 5,
        cachedTokensIn: 3,
        cacheWriteTokensIn: 2,
      });
    expect(seen[0]?.url).toContain("api.anthropic.com");
    expect(seen[0]?.headers["x-api-key"]).toBe("k-primary");
    expect(seen[0]?.body.temperature).toBeUndefined();
    expect(seen[0]?.body.thinking).toEqual({ type: "between_tools" });
    expect(p.pricingKey("gen_copy", false)).toBe("llm-primary/claude-sonnet-5-5");
  });
  it("폴백 호출은 Gemini, 429·529는 rate_limited, 거부는 refused", async () => {
    const { f, seen } = fakeFetch((u) =>
      u.includes("googleapis")
        ? { status: 429, json: {}, headers: { "retry-after": "3" } }
        : { status: 200, json: { stop_reason: "refusal", content: [] } },
    );
    const p = createLiveProvider({ env, fetch: f });
    expect(await p.complete(copyCall({ isFallback: true }))).toEqual({
      kind: "rate_limited",
      retryAfterMs: 3000,
    });
    expect(seen[0]?.headers["x-goog-api-key"]).toBe("k-second");
    expect(await p.complete(copyCall())).toEqual({ kind: "refused" });
  });
  it("judge_vision은 이미지 없으면 호출하지 않는다", async () => {
    const { f, seen } = fakeFetch(() => ({ status: 200, json: {} }));
    const p = createLiveProvider({ env, fetch: f });
    const r = await p.complete(copyCall({ role: "judge_vision", input: { candidates: [] } }));
    expect(r.kind).toBe("provider_error");
    expect(seen).toHaveLength(0);
  });
  it("로컬 밖에서는 미승인 처리자면 생성 거부", () => {
    expect(() => createLiveProvider({ env: { ...env, APP_ENV: "prod" } })).toThrow(
      /Unapproved|미승인|approved/i,
    );
  });
  it("extractJsonText", () => {
    expect(extractJsonText('설명 {"x":[1]} 끝')).toBe('{"x":[1]}');
  });
});
