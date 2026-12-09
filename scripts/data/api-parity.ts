// pnpm verify:api-parity — 09장 9.4.9 ⑪(ASM-172 ①): FINAL 06장 6.4.3 엔드포인트(관리자 표 포함) ↔ @tastefit/api-contract ROUTES
// (응답 스키마, 요청 칸이 있는 쓰기 메서드는 요청 스키마) ↔ apps/web/src/app/**/route.ts가 내보내는 메서드. 마지막 줄 `api-parity: 누락 N`.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { LOCAL_ONLY_ROUTES, ROUTES } from "../../packages/api-contract/src/routes.js";

const ROOT = resolve(import.meta.dirname, "../..");
const APP = join(ROOT, "apps/web/src/app");
const SPEC = readFileSync(join(ROOT, "docs/spec/FINAL/06_architecture.md"), "utf8").split("\n");

function section(start: string, end: string): string[] {
  const a = SPEC.findIndex((l) => l.startsWith(start));
  const b = SPEC.findIndex((l, i) => i > a && l.startsWith(end));
  return SPEC.slice(a, b);
}
function specEndpoints(): { key: string; reqCell: string }[] {
  const out: { key: string; reqCell: string }[] = [];
  for (const l of section("### 6.4.3", "### 6.4.4")) {
    if (!l.startsWith("| `")) continue;
    const cells = l.split(" | ");
    for (const m of (cells[0] ?? "").matchAll(
      /`((?:GET|POST|PATCH|PUT|DELETE)(?:\/(?:GET|POST|PATCH|PUT|DELETE))*) (\/[^`?\s…]+)[^`]*`/g,
    ))
      for (const method of (m[1] ?? "").split("/"))
        out.push({
          key: `${method} ${(m[2] ?? "").replace(/…$/, "")}`,
          reqCell: (cells[2] ?? "").trim(),
        });
  }
  return out;
}
function builtRoutes(): Set<string> {
  const out = new Set<string>();
  const walk = (d: string): void => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n === "route.ts") {
        const dir = `/${relative(APP, d)}`.replace("%5F", "_");
        if ((LOCAL_ONLY_ROUTES as readonly string[]).includes(dir)) continue;
        const path = dir.replace(/\[([^\]]+)\]/g, ":$1");
        for (const m of readFileSync(p, "utf8").matchAll(
          /export (?:const|async function) (GET|POST|PATCH|PUT|DELETE)\b/g,
        ))
          out.add(`${m[1]} ${path}`);
      }
    }
  };
  walk(APP);
  return out;
}
const norm = (k: string): string => k.replace(/:[A-Za-z]+/g, ":p");

function main(): number {
  const eps = specEndpoints();
  const routes = Object.entries(ROUTES) as [string, { res?: unknown; req?: unknown }][];
  const keys = new Map(routes.map(([k, v]) => [norm(k), v]));
  const built = new Set([...builtRoutes()].map(norm));
  const problems: string[] = [];
  for (const e of eps) {
    const k = norm(e.key);
    const rc = keys.get(k);
    if (!rc) problems.push(`계약 없음 ${e.key}`);
    else {
      if (!rc.res) problems.push(`응답 스키마 없음 ${e.key}`);
      if (!/^(GET|DELETE)/.test(e.key) && e.reqCell !== "—" && e.reqCell !== "" && !rc.req)
        problems.push(`요청 스키마 없음 ${e.key}`);
    }
    if (!built.has(k)) problems.push(`라우트 파일 없음 ${e.key}`);
  }
  for (const p of problems) process.stdout.write(`${p}\n`);
  process.stdout.write(`api-parity: 엔드포인트 ${eps.length}, 누락 ${problems.length}\n`);
  return problems.length ? 1 : 0;
}

process.exitCode = main();
