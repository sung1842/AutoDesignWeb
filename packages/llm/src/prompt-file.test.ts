// 6.9.3 프롬프트 프런트매터·템플릿·prompts.lock(ASM-125).
import { describe, expect, it } from "vitest";
import {
  computePromptsLock,
  diffPromptsLock,
  escapeData,
  loadPrompt,
  parsePromptFile,
  readPromptsLock,
  renderPrompt,
} from "./prompt-file.js";

const fm = (vars: string, body: string, id = "judge_vision", v = 1) =>
  `---\nid: ${id}\nversion: ${v}\nrole: ${id}\noutput_schema: X\nvariables: [${vars}]\nchangelog: t\napproved_report: null\n---\n${body}`;

describe("prompt-file", () => {
  it("저장소의 4개 프롬프트가 프런트매터 검증을 통과하고 prompts.lock과 일치", () => {
    for (const r of ["gen_layout", "gen_copy", "judge_vision", "ref_tagger"] as const)
      expect(loadPrompt(r, 1).meta.version).toBe(1);
    const lock = readPromptsLock();
    expect(lock).not.toBeNull();
    expect(diffPromptsLock(lock ?? { files: {} }, computePromptsLock())).toEqual([]);
  });
  it("파일명·id·version 불일치, 변수 선언 ≠ 본문은 오류", () => {
    expect(() => parsePromptFile("judge_vision@v2.md", fm("", "x"))).toThrow(/불일치/);
    expect(() => parsePromptFile("judge_vision@v1.md", fm("", "{{a}}"))).toThrow(/variables/);
    expect(() => parsePromptFile("judge_vision@v1.md", "본문만")).toThrow(/프런트매터/);
    expect(() => parsePromptFile("bad.md", fm("", "x"))).toThrow(/파일명/);
  });
  it("{{var}} 치환만, 미정의·미사용 변수 오류, 데이터 이스케이프", () => {
    const p = parsePromptFile("judge_vision@v1.md", fm("a, b", "A={{a}} B={{ b }} A={{a}}"));
    expect(renderPrompt(p, { a: "1", b: "2" })).toBe("A=1 B=2 A=1");
    expect(() => renderPrompt(p, { a: "1" })).toThrow(/미정의 변수 \[b\]/);
    expect(() => renderPrompt(p, { a: "1", b: "2", c: "3" })).toThrow(/미사용 변수 \[c\]/);
    expect(escapeData({ s: "<a>&" })).toBe('{"s":"\\u003ca\\u003e\\u0026"}');
  });
  it("잠금 비교: 변경·삭제·미잠금", () => {
    const lock = { files: { "a@v1.md": "1", "b@v1.md": "2" } };
    const now = { files: { "a@v1.md": "9", "c@v1.md": "3" } };
    expect(diffPromptsLock(lock, now)).toEqual([
      { file: "a@v1.md", kind: "changed" },
      { file: "b@v1.md", kind: "missing_file" },
      { file: "c@v1.md", kind: "unlocked" },
    ]);
  });
});
