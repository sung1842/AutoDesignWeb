// M7 수용 테스트: 출시 준비 정적·도구 검사(01장 AC-01-49·60 ①, 06장 AC-06-33·34·58, 08장 AC-08-34a·34b·37·47).
// 계약: ASSUMPTIONS ASM-176(copy:lint·errors:map·db:migrate-check·env:check-browsers·compliance:flows 명령과 인자).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { createDbPort, type DbPort } from "../../../packages/db/src/index.js";
import { ROOT, run } from "../_support/sh.js";

const DB_URL = "postgres://tastefit_app:tastefit_app@127.0.0.1:54322/tastefit_m7rel";
const ENV = { DATABASE_URL_DIRECT: DB_URL, DATABASE_URL_POOLED: DB_URL, STACK_PROFILE: "native" };
let db: DbPort;
const tmp = () => mkdtempSync(join(tmpdir(), "tf-m7rel-"));
const walk = (d: string, out: string[] = []): string[] => {
  for (const n of readdirSync(d)) {
    if (n === "node_modules" || n === ".next" || n === "dist") continue;
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};

beforeAll(async () => {
  const up = await run("pnpm", ["-s", "db:native", "up"], ROOT);
  expect(up.code, up.out).toBe(0);
  const r = await run("pnpm", ["-s", "db:reset"], ROOT, ENV);
  expect(r.code, r.out).toBe(0);
  db = createDbPort(DB_URL);
}, 180_000);
afterAll(async () => {
  await db?.close();
});

describe("카피·오류 문구(01장)", () => {
  it("AC-01-49 금칙어 CI(MC-3·4·8)가 copy/ko.ts·렌더된 S01~S15에서 0건, 버튼 라벨 > 12자 0건, 금칙어를 넣은 파일은 실패", async () => {
    const r = await run("pnpm", ["-s", "copy:lint"], ROOT);
    expect(r.code, r.out.slice(-1500)).toBe(0);
    expect(r.out).toMatch(/S01/);
    expect(r.out).toMatch(/S15/);
    const d = tmp();
    const f = join(d, "bad.ts");
    // MC-3 과장어 + MC-8 노출 금지어("토큰")
    writeFileSync(
      f,
      'export const KO = { "x.title": "완벽한 시안을 단 몇 초 만에", "x.hint": "토큰을 바꿔요" };\n',
    );
    const bad = await run("pnpm", ["-s", "copy:lint", "--file", f], ROOT);
    expect(bad.code).toBe(1);
    expect(bad.out).toMatch(/MC-3/);
    expect(bad.out).toMatch(/MC-8/);
  });

  it("AC-01-60 ① 정적 대조: 사용자 경로에서 날 수 있는 6.4.2 코드가 1.12.2 행 또는 기본 규칙으로 100% 대응", async () => {
    const r = await run("pnpm", ["-s", "errors:map"], ROOT);
    expect(r.code, r.out.slice(-1500)).toBe(0);
    expect(r.out).toMatch(/대응 100%/);
  });
});

describe("마이그레이션·브라우저(06장 AC-06-33·34)", () => {
  it("AC-06-33 직전 기준(spec-lock 태그 이후 첫 스키마) 위에 신규 마이그레이션 적용 → 롤백 → 재적용 성공", async () => {
    const r = await run("pnpm", ["-s", "db:migrate-check", "--base", "m4-done"], ROOT, ENV);
    expect(r.code, r.out.slice(-1500)).toBe(0);
    expect(r.out).toMatch(/apply ok/);
    expect(r.out).toMatch(/rollback ok/);
    expect(r.out).toMatch(/reapply ok/);
  });

  it("AC-06-34 check-browsers: package.json @playwright/test 정확 버전 ↔ 설치 Chromium 리비전 일치면 0, 불일치 주입이면 1", async () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
      devDependencies?: Record<string, string>;
    };
    expect(pkg.devDependencies?.["@playwright/test"]).toMatch(/^\d+\.\d+\.\d+$/);
    const ok = await run("pnpm", ["-s", "env:check-browsers"], ROOT);
    expect(ok.code, ok.out).toBe(0);
    const bad = await run("pnpm", ["-s", "env:check-browsers", "--expect-version", "0.0.1"], ROOT);
    expect(bad.code, bad.out).toBe(1);
  });
});

describe("처리 흐름·위탁 대조(06장 AC-06-58)", () => {
  it("AC-06-58 저장소 data-flows.yaml·processors.yaml은 통과, 행 1칸 삭제한 flows·llm-judge 뺀 processors는 FAIL", async () => {
    const ok = await run("pnpm", ["-s", "compliance:flows"], ROOT);
    expect(ok.code, ok.out.slice(-1000)).toBe(0);
    const d = tmp();
    const flows = readFileSync(join(ROOT, "legal/data-flows.yaml"), "utf8").split("\n");
    const i = flows.findIndex((l) => /^\s+\w+:\s*\S/.test(l));
    const cut = join(d, "flows.yaml");
    writeFileSync(cut, flows.filter((_, k) => k !== i).join("\n"));
    expect((await run("pnpm", ["-s", "compliance:flows", "--flows", cut], ROOT)).code).toBe(1);
    const proc = readFileSync(join(ROOT, "legal/processors.yaml"), "utf8");
    expect(proc).toContain("llm-judge");
    const blocks = proc.split(/\n(?=\s*- id:)/);
    const noJudge = join(d, "processors.yaml");
    writeFileSync(noJudge, blocks.filter((b) => !/id:\s*llm-judge\b/.test(b)).join("\n"));
    expect(
      (await run("pnpm", ["-s", "compliance:flows", "--processors", noJudge], ROOT)).code,
    ).toBe(1);
  });
});

describe("라우트·번들·푸터(08장)", () => {
  it("AC-08-34a 라우트 목록에 테스트 전용 로그인·세션 발급 라우트 0건", () => {
    const app = join(ROOT, "apps/web/src/app");
    const routes = walk(app)
      .filter((f) => /\/(route|page)\.tsx?$/.test(f))
      .map((f) => `/${relative(app, f)}`);
    expect(
      routes.filter((r) => /(test|e2e|dev-?login|impersonat|session\/issue|__)/i.test(r)),
    ).toEqual([]);
    for (const f of walk(join(ROOT, "apps/web/src")).filter((x) => /\.tsx?$/.test(x)))
      expect(readFileSync(f, "utf8"), f).not.toMatch(
        /TEST_AUTH_BYPASS|issueTestSession|\/api\/test\//,
      );
  });

  it("AC-08-34b brief_drafts 생성 후 24시간 지난 시계로 retention → 해당 행 0건", async () => {
    const { openPipe, Jar } = await import("../_support/pipe.js");
    const P = await openPipe("tastefit_m7rel34b");
    try {
      const jar = new Jar();
      let v = (await P.call(jar, "POST", "/api/surveys", { entry: "landing" })).body as {
        id: string;
        resultId: string | null;
        question: { seq: number; itemKey: string; items: string[] } | null;
      };
      while (v.question)
        v = (
          await P.call(jar, "POST", `/api/surveys/${v.id}/responses`, {
            seq: v.question.seq,
            itemKey: v.question.itemKey,
            shownItemIds: v.question.items,
            answer: "option",
            chosenItemId: v.question.items[0],
            latencyMs: 1500,
            clientTs: new Date().toISOString(),
          })
        ).body as typeof v;
      const d = await P.call(jar, "POST", "/api/brief-drafts", {
        resultId: v.resultId,
        purpose: "saas",
        brand: {
          name: "보관 테스트",
          description: "24시간 뒤 사라지는 임시본",
          primaryAction: "signup",
        },
        useSampleContent: false,
      });
      expect(d.status, JSON.stringify(d.body)).toBe(201);
      const R = (await import("../../../apps/worker/src/jobs/retention.js")) as unknown as {
        runRetention: (d: unknown, o: { now: Date }) => Promise<unknown>;
      };
      await R.runRetention(P.db, { now: new Date(Date.now() + 24 * 3_600_000 + 60_000) });
      expect(
        await P.rows("select id from brief_drafts where id = $1", [d.body.briefDraftId]),
      ).toEqual([]);
    } finally {
      await P.close();
    }
  });

  it("AC-08-37 클라이언트 코드·next 설정·응답 헤더 설정에 제3자 분석·광고 도메인 0건", () => {
    const TRACKERS =
      /(google-analytics\.com|googletagmanager\.com|doubleclick\.net|facebook\.net|connect\.facebook|hotjar\.com|mixpanel\.com|segment\.(io|com)|amplitude\.com|clarity\.ms|adservice\.google|criteo|taboola|outbrain)/i;
    const files = [
      ...walk(join(ROOT, "apps/web/src")),
      join(ROOT, "apps/web/next.config.mjs"),
    ].filter((f) => /\.(tsx?|mjs|css)$/.test(f));
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(TRACKERS);
  });

  it("AC-08-47 푸터가 있는 화면(S01·S03·S13·S14)의 푸터에 /terms·/privacy·/sources·/licenses 4개 링크", async () => {
    // 서버 렌더 가능한 S14 문서 화면은 HTML 푸터를 직접 본다(render-page, ASM-181)
    for (const p of ["/terms", "/privacy", "/sources", "/licenses"]) {
      const r = await run(
        "pnpm",
        ["-s", "--filter", "./apps/web", "exec", "tsx", "scripts/render-page.ts", p],
        ROOT,
      );
      expect(r.code, `${p} ${r.out.slice(-400)}`).toBe(0);
      const footer = (/<footer[\s\S]*?<\/footer>/.exec(r.out) ?? [""])[0];
      for (const href of ["/terms", "/privacy", "/sources", "/licenses"])
        expect(footer, `${p} ${href}`).toContain(`href="${href}"`);
      // 개인정보처리방침 링크는 굵게(8.11.1)
      expect(footer, p).toMatch(
        /<(strong|b)[^>]*>[^<]*개인정보처리방침|font-weight:\s*(700|bold)[^>]*>개인정보처리방침/,
      );
    }
    // 클라이언트 훅을 쓰는 S01·S14 /support는 공용 SiteFooter를 렌더한다(정적 확인, 실제 화면은 e2e/m7/footer.spec)
    for (const f of ["apps/web/src/app/page.tsx", "apps/web/src/app/support/page.tsx"]) {
      expect(readFileSync(join(ROOT, f), "utf8"), f).toMatch(/<SiteFooter\b/);
    }
    // S03 공개 보기·S13 공유 페이지는 공용 레이아웃 Footer를 쓴다(정적 확인)
    for (const f of [
      "apps/web/src/app/r/[shareId]/page.tsx",
      "apps/web/src/app/p/[shareId]/route.ts",
    ]) {
      const src = readFileSync(join(ROOT, f), "utf8");
      expect(src, f).toMatch(/Footer|\/licenses/);
    }
  });
});
