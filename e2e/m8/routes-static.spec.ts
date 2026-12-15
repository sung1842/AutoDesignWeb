// M8 E2E: 사용자 화면 route 목록 = 01장 1.3 표(AC-01-03 정적 대조, ASM-202).
import { expect, test } from "@playwright/test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const APP = join(ROOT, "apps/web/src/app");

/** 01장 1.3 화면 표의 route 칸에서 경로 패턴(`/x/[id]`)을 모은다. 모달(?modal=)·S15(상태 공통)는 제외. */
function specRoutes(): Set<string> {
  const md = readFileSync(join(ROOT, "docs/spec/v2/01_ux_screens.md"), "utf8");
  const out = new Set<string>();
  for (const l of md.split("\n")) {
    const m = /^\| (S\d{2}) \| [^|]+ \| ([^|]+) \|/.exec(l);
    if (!m || m[1] === "S15") continue;
    for (const r of (m[2] ?? "").matchAll(/`(\/[^`?\s]*)/g))
      out.add((r[1] ?? "").replace(/\[[^\]]+\]/g, "[]"));
  }
  return out;
}
/** 앱의 사용자 화면 route(page.tsx·HTML route.ts). /admin(06장 관리자 콘솔)·/api·/auth·정적 자원 라우트는 사용자 화면이 아니다. */
function appRoutes(): Set<string> {
  const out = new Set<string>();
  const walk = (d: string, rel: string): void => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) {
        if (/^(api|admin|auth|assets|fonts|render|_)/.test(n) && rel === "") continue;
        walk(p, n.startsWith("(") ? rel : `${rel}/${n}`);
      } else if (n === "page.tsx" || (n === "route.ts" && /^\/p\//.test(rel)))
        out.add((rel || "/").replace(/\[[^\]]+\]/g, "[]"));
    }
  };
  walk(APP, "");
  return out;
}

test("AC-01-03 앱 사용자 화면 route 목록 = S01~S14 표의 route(S15는 상태 공통 화면)", () => {
  const spec = specRoutes();
  const app = appRoutes();
  expect([...app].filter((r) => !spec.has(r)).sort()).toEqual([]);
  expect([...spec].filter((r) => !app.has(r)).sort()).toEqual([]);
});
