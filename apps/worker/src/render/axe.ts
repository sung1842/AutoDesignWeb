// G-08 접근성 자동 검사 실행기(04장 4.10 G-08, R-28): 하네스 페이지에 axe-core를 주입해 위반 목록을 돌려준다.
// 판정(serious·critical 0건)은 게이트 함수가 한다. 2026-12-14 소유자 승인으로 axe-core 허용(BLK-008 해소).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Harness } from "./harness.js";

export type AxeViolation = { id: string; impact: string; nodes?: string[] };
export type AxeRunner = (html: string, vw: number) => Promise<AxeViolation[]>;

let SOURCE: string | null = null;
function axeSource(): string {
  SOURCE ??= readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
  return SOURCE;
}

/** 하네스 페이지에서 axe.run(document) 위반(id·impact). axe는 타이머를 쓰므로 JS 켠 컨텍스트로 연다. */
export function harnessAxe(h: Harness): AxeRunner {
  return async (html, vw) => {
    const v = await run(h, html, vw);
    // 진단용(TF_AXE_DEBUG=1): serious·critical 위반 노드 요약을 stderr로
    if (process.env.TF_AXE_DEBUG === "1")
      for (const x of v.filter((y) => y.impact === "serious" || y.impact === "critical"))
        process.stderr.write(`[axe] ${vw} ${x.id} ${JSON.stringify(x.nodes ?? [])}\n`);
    return v.map(({ id, impact }) => ({ id, impact }));
  };
}
function run(h: Harness, html: string, vw: number): Promise<AxeViolation[]> {
  return h.withPage(
    html,
    vw,
    async (page) => {
      await page.evaluate((src: string) => {
        (0, eval)(src);
      }, axeSource());
      return page.evaluate(async () => {
        const w = window as unknown as {
          axe: {
            run: (
              ctx: Document,
              o: { resultTypes: string[] },
            ) => Promise<{
              violations: {
                id: string;
                impact: string | null;
                nodes: { target: string[]; failureSummary?: string }[];
              }[];
            }>;
          };
        };
        const r = await w.axe.run(document, { resultTypes: ["violations"] });
        return r.violations.map((v) => ({
          id: v.id,
          impact: v.impact ?? "",
          nodes: v.nodes
            .slice(0, 3)
            .map((n) => `${n.target.join(" ")} :: ${(n.failureSummary ?? "").slice(0, 160)}`),
        }));
      });
    },
    { javaScript: true },
  );
}
