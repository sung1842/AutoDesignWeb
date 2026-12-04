import { afterEach, describe, expect, it } from "vitest";
import { createLogger, redact, scrubText, setLogSink } from "./log.js";

afterEach(() => setLogSink(null));

describe("구조화 로그(6.12.1)", () => {
  it("JSON 1줄·공통 필드, 리댁션 키 값은 [redacted]", () => {
    const lines: string[] = [];
    setLogSink((l) => lines.push(l));
    createLogger("web").info("hello", { requestId: "r1", brand: { name: "x" }, email: "a@b.co" });
    expect(lines).toHaveLength(1);
    const o = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
    for (const k of ["ts", "level", "service", "env", "version", "requestId"])
      expect(o).toHaveProperty(k);
    expect(o.brand).toBe("[redacted]");
    expect(o.email).toBe("[redacted]");
  });
  it("문자열 안 이메일·전화·IPv4 치환", () => {
    const s = scrubText("메일 a.b@ex.co, 전화 010-1234-5678, ip 203.0.113.9");
    expect(s).not.toMatch(/@|010-1234|203\.0\.113/);
    expect(redact({ note: "02-123-4567" })).toEqual({ note: "[phone]" });
  });
});
