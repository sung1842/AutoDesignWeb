// M8 화면 수용 테스트 브리지: e2e/m8 Playwright 스펙 실행(01장 1.12·1.13, 07장 7.9 브라우저·시각 회귀, 08장 닮은 사이트, 00장 전 여정).
// qa:trace 배정 위치(AC-07-23 ②)가 tests/acceptance/m8/라서 E2E로만 검증하는 AC를 여기서 묶는다(m6/ui.test.ts와 같은 방식, ASM-220).
// 웹 서버·데이터는 playwright.config webServer(e2e/serve.ts). 테스트 1개 = 180s 안(states는 화면별로 나눈다).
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
  grep?: string,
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
      ...(grep ? ["-g", grep] : []),
    ],
    ROOT,
    { PLAYWRIGHT_JSON_OUTPUT_NAME: file, MOCK_LLM_SCENARIO: "ok" },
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
/** 스펙 파일 안 test("…") 리터럴 제목(반복문 안 들여쓴 것 포함, ${} 템플릿 제목은 제외). */
const declared = (spec: string, grep?: string): string[] =>
  [...readFileSync(join(ROOT, spec), "utf8").matchAll(/^\s*test\(\s*(["'`])(.*?)\1/gm)]
    .filter((m) => !(m[2] ?? "").includes("${"))
    .map((m) => (m[2] ?? "").replace(/\\"/g, '"'))
    .filter((t) => !grep || new RegExp(grep).test(t));
/** 고른 테스트가 전부 실행·통과했는가. 직렬 스펙은 "준비:" 테스트를 함께 고른다. */
async function passAll(spec: string, grep?: string): Promise<void> {
  const g = grep ? `준비:|${grep}` : undefined;
  const r = await playwright(spec, g);
  const ran = [...r.results.keys()];
  expect(ran.length, `실행된 테스트 ${grep ?? "*"}\n${r.out.slice(-3000)}`).toBeGreaterThan(0);
  expect(
    declared(spec, g).filter((t) => !ran.includes(t)),
    r.out.slice(-3000),
  ).toEqual([]);
  expect(
    [...r.results].filter(([, ok]) => !ok),
    r.out.slice(-3000),
  ).toEqual([]);
}

describe("M8 화면 E2E(e2e/m8)", () => {
  it("AC-01-03 e2e/m8/routes.spec.ts: S01~S14 route 순회 200·S15 404 문구", async () => {
    await passAll("e2e/m8/routes.spec.ts");
  });
  it("AC-01-03 e2e/m8/routes-static.spec.ts: 앱 route 목록 = S01~S14 표", async () => {
    await passAll("e2e/m8/routes-static.spec.ts");
  });

  const STATES = "e2e/m8/states.spec.ts";
  const SCREENS = [
    "S01",
    "S02",
    "S03",
    "S04",
    "S05",
    "S06",
    "S07",
    "S08",
    "S09",
    "S10",
    "S11",
    "S12",
    "S13",
  ];
  it("AC-01-44 e2e/m8/states.spec.ts: 1.12.1 표에서 S01~S13 상태를 읽는다", async () => {
    await passAll(STATES, "S01~S13 상태를 읽는다");
  });
  for (const s of SCREENS)
    it(`AC-01-44 · AC-07-12 e2e/m8/states.spec.ts ${s}: 모든 상태 렌더·3뷰포트 기준 이미지 일치`, async () => {
      await passAll(STATES, `AC-01-44 ${s} `);
    });

  it("AC-01-45 e2e/m8/errors.spec.ts: S01·S02·S06 오류 목 주입 → 1.12 문구·행동", async () => {
    await passAll("e2e/m8/errors.spec.ts", "AC-01-45 ");
  });
  it("AC-01-45 e2e/m8/errors-edit.spec.ts: S07~S11 오류 목 주입 → 1.12 문구·행동", async () => {
    await passAll("e2e/m8/errors-edit.spec.ts", "AC-01-45 ");
  });
  it("AC-01-46 e2e/m8/svc-lint.spec.ts: SVC-L·AI 티 린터 S01~S14 × 뷰포트 3 error 0", async () => {
    await passAll("e2e/m8/svc-lint.spec.ts");
  });
  it("AC-01-48 e2e/m8/a11y.spec.ts: 키보드만으로 S01→S10 완주·카드 이름·모달 초점 복귀", async () => {
    await passAll("e2e/m8/a11y.spec.ts", "AC-01-48 키보드만");
  });
  it("AC-01-48 e2e/m8/a11y.spec.ts: axe serious/critical 0(S01~S14 기본 상태)", async () => {
    await passAll("e2e/m8/a11y.spec.ts", "AC-01-48 axe ");
  });
  it("AC-07-11 e2e/m8/browsers.spec.ts: 9조합 설정·야간 CI·미지원 브라우저 배너", async () => {
    await passAll("e2e/m8/browsers.spec.ts");
  });
  it("AC-08-45 e2e/m8/similar-sites.spec.ts: 닮은 사이트 이미지 0·고지·nofollow, 공유 카드·OG에 사이트명 0", async () => {
    await passAll("e2e/m8/similar-sites.spec.ts");
  });
  it("AC-00-08 e2e/m8/journey.spec.ts: P0 플래그·익명 진단 → 로그인·생성 → 편집·내보내기 → 공유", async () => {
    await passAll("e2e/m8/journey.spec.ts");
  });
});
