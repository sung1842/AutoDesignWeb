// LLM 요청 페이로드 훅(ASM-174 ①): 모든 모드에서 실제로 보낼(마스킹 후) 요청을 받는다. 기본은 없음(worker가 llm-payloads 저장에 쓴다).
export type PayloadSink = (payload: { role: string; callKind?: string; input: unknown }) => void;
// src·dist 모듈 인스턴스가 섞여도 같은 싱크를 쓰도록 전역 심볼에 둔다
const KEY = Symbol.for("tastefit.payloadSink");
const g = globalThis as unknown as Record<symbol, PayloadSink | null | undefined>;
export function setPayloadSink(fn: PayloadSink | null): void {
  g[KEY] = fn;
}
export function emitPayload(p: { role: string; callKind?: string; input: unknown }): void {
  g[KEY]?.(p);
}
