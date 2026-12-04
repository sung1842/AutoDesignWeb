// LLM 요청 페이로드 훅(ASM-174 ①): 모든 모드에서 실제로 보낼(마스킹 후) 요청을 받는다. 기본은 없음(worker가 llm-payloads 저장에 쓴다).
export type PayloadSink = (payload: { role: string; callKind?: string; input: unknown }) => void;
let sink: PayloadSink | null = null;
export function setPayloadSink(fn: PayloadSink | null): void {
  sink = fn;
}
export function emitPayload(p: { role: string; callKind?: string; input: unknown }): void {
  sink?.(p);
}
