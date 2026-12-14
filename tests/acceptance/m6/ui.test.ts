// M6 화면 수용 테스트 브리지: e2e/m6 Playwright 스펙 실행(01장 S08~S13·J1, 06장 AC-06-42, 00장 AC-00-09).
// 웹 서버·데이터는 playwright.config webServer(e2e/serve.ts, ASM-100). 실행기는 m5/ui.test.ts와 같은 방식(ASM-113·ASM-115·ASM-156).
import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, run } from "../_support/sh.js";

interface PwSuite {
  title: string;
  specs?: { title: string; ok: boolean }[];
  suites?: PwSuite[];
}
/** 스펙 파일 1개 실행 → {제목: 통과}. */
async function playwright(
  spec: string,
  o: { grep?: string; scenario?: string } = {},
): Promise<{ code: number; out: string; results: Map<string, boolean> }> {
  const dir = mkdtempSync(join(tmpdir(), "tf-pw-"));
  const file = join(dir, "report.json");
  const r = await run(
    "pnpm",
    [
      "exec",
      "playwright",
      "test",
      spec,
      "--retries=0",
      "--reporter=json",
      ...(o.grep ? ["-g", o.grep] : []),
    ],
    ROOT,
    { PLAYWRIGHT_JSON_OUTPUT_NAME: file, MOCK_LLM_SCENARIO: o.scenario ?? "ok" },
  );
  const results = new Map<string, boolean>();
  try {
    const rep = JSON.parse(readFileSync(file, "utf8")) as { suites: PwSuite[] };
    const walk = (s: PwSuite): void => {
      for (const x of s.specs ?? []) results.set(x.title, x.ok);
      for (const c of s.suites ?? []) walk(c);
    };
    rep.suites.forEach(walk);
  } catch {
    // 보고서가 없으면 아래 단언이 out을 보여 준다
  }
  return { ...r, results };
}
/** 스펙 파일 안 최상위 test("…") 제목(grep으로 고른 것만). */
const declared = (spec: string, grep?: string): string[] =>
  [...readFileSync(join(ROOT, spec), "utf8").matchAll(/^test\(\s*(["'`])(.*?)\1/gm)]
    .map((m) => (m[2] ?? "").replace(/\\"/g, '"'))
    .filter((t) => !grep || new RegExp(grep).test(t));
/** 고른 테스트가 전부 실행·통과했는가. 직렬 스펙은 "준비:" 테스트를 함께 고른다. */
async function passAll(spec: string, o: { grep?: string; scenario?: string } = {}) {
  const grep = o.grep ? `준비:|${o.grep}` : undefined;
  const want = declared(spec, grep);
  expect(want.length, `선택된 테스트 ${o.grep ?? "*"}`).toBeGreaterThan(0);
  const r = await playwright(spec, { ...o, grep });
  expect([...r.results.keys()].sort(), r.out.slice(-3000)).toEqual([...want].sort());
  expect(
    [...r.results].filter(([, ok]) => !ok),
    r.out.slice(-3000),
  ).toEqual([]);
}

describe("M6 화면 E2E(e2e/m6)", () => {
  const EDIT = "e2e/m6/edit.spec.ts";
  it("AC-01-52 · AC-01-36 · AC-01-53 e2e/m6/edit.spec.ts: 오버레이 클릭 포커스·스크립트 0, 반영 p95(각 100회)·처음 상태로 → 원본, 넘침 저장 → 확인에서 문제", async () => {
    await passAll(EDIT, { grep: "AC-01-33·52 |AC-01-36 |AC-01-53 |TC-D-02 |1\\.8\\.6 " });
  });
  it("AC-06-42 e2e/m6/edit.spec.ts: srcdoc 교체 → load p95(스타일·구조 각 20회), 구간 네트워크 요청 0", async () => {
    await passAll(EDIT, { grep: "AC-06-42 " });
  });
  it("AC-01-41 · AC-01-42 · AC-01-56 e2e/m6/export.spec.ts: 게이트 미통과 버전 내려받기 비활성, 첫 내보내기 채택 1회, 200% 확대 1열 편집 → HTML 내려받기", async () => {
    await passAll("e2e/m6/export.spec.ts");
  });
  it("AC-01-43 e2e/m6/share.spec.ts: S11 공유 켜기·S13 공개 보기, 끄면 60초 안 404, 신고 비공개 410", async () => {
    await passAll("e2e/m6/share.spec.ts");
  });
  it("AC-01-59 e2e/m6/me.spec.ts: ① /r 소유자만 재검사 안내 ② 재검사 배너 7일·닫기 유지 ③④⑤ 채택 후속 시트 1회·재진입 0·닫기 이벤트 0", async () => {
    await passAll("e2e/m6/me.spec.ts");
  });
  it("AC-01-54 e2e/m6/compare.spec.ts: 보정 칩(movedAxes ≤ 2)·차이 행(상위 2), v_true 차이 행 0", async () => {
    await passAll("e2e/m6/compare.spec.ts");
  });
  it("AC-01-50 · AC-00-09 e2e/m6/j1.spec.ts: J1 경로 이벤트 순서(핵심 12개 1회 이상)·zod 실패 0", async () => {
    await passAll("e2e/m6/j1.spec.ts");
  });
});
