// M7 수용 테스트: 기동 검사·API 계약 대조·오류 코드 카탈로그(09장 9.4.9 ⑦⑩⑪, 06장 6.4.2·6.4.3·6.13.2 AC-06-32).
// ⑩(NODE_ENV=production ∧ mock 거부)의 원천 테스트는 M5 security.test AC-09-13이고, 여기서는 ⑦·RETENTION_NOW·⑪을 본다.
// 계약: ASSUMPTIONS ASM-172(verify:api-parity 위치·출력, 오류 문구 키 error.<CODE>).
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { ROUTES, LOCAL_ONLY_ROUTES } from "../../../packages/api-contract/src/routes.js";
import { ERROR_STATUS } from "../../../packages/api-contract/src/errors.js";
import { KO } from "../../../apps/web/src/copy/ko.js";
import { ROOT, run } from "../_support/sh.js";

const SPEC = readFileSync(join(ROOT, "docs/spec/FINAL/06_architecture.md"), "utf8").split("\n");
const APP = join(ROOT, "apps/web/src/app");
const section = (start: string, end: string) => {
  const a = SPEC.findIndex((l) => l.startsWith(start));
  const b = SPEC.findIndex((l, i) => i > a && l.startsWith(end));
  return SPEC.slice(a, b);
};

/** 6.4.3 표 첫 칸의 모든 `METHOD[/METHOD] /path`(쿼리·말줄임 제거) + 요청 칸. 관리자 표의 GET/PATCH 형식 포함. */
function specEndpoints(): { key: string; reqCell: string }[] {
  const out: { key: string; reqCell: string }[] = [];
  for (const l of section("### 6.4.3", "### 6.4.4")) {
    if (!l.startsWith("| `")) continue;
    const cells = l.split(" | ");
    const first = cells[0] ?? "";
    for (const m of first.matchAll(
      /`((?:GET|POST|PATCH|PUT|DELETE)(?:\/(?:GET|POST|PATCH|PUT|DELETE))*) (\/[^`?\s…]+)[^`]*`/g,
    )) {
      for (const method of (m[1] ?? "").split("/"))
        out.push({
          key: `${method} ${(m[2] ?? "").replace(/…$/, "")}`,
          reqCell: (cells[2] ?? "").trim(),
        });
    }
  }
  return out;
}
/** app/ 아래 route.ts × 내보내는 메서드. */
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
const norm = (k: string) => k.replace(/:[A-Za-z]+/g, ":p");

describe("09장 9.4.9 ⑪ API 계약 대조", () => {
  it("06장 6.4.3 엔드포인트 전부(관리자 표 포함)가 api-contract ROUTES에 있고 응답 스키마를 갖는다(미구현 0)", () => {
    const keys = new Set(Object.keys(ROUTES).map(norm));
    const missing: string[] = [];
    const noRes: string[] = [];
    const noReq: string[] = [];
    for (const e of specEndpoints()) {
      const k = norm(e.key);
      if (!keys.has(k)) {
        missing.push(e.key);
        continue;
      }
      const rc = Object.entries(ROUTES).find(([x]) => norm(x) === k)?.[1];
      if (!rc?.res) noRes.push(e.key);
      if (
        !e.key.startsWith("GET") &&
        !e.key.startsWith("DELETE") &&
        e.reqCell !== "—" &&
        e.reqCell !== "" &&
        !rc?.req
      )
        noReq.push(e.key);
    }
    expect(missing).toEqual([]);
    expect(noRes).toEqual([]);
    expect(noReq).toEqual([]);
  });

  it("06장 엔드포인트마다 라우트 파일이 그 메서드를 내보낸다(누락 0)", () => {
    const built = new Set([...builtRoutes()].map(norm));
    const missing = specEndpoints()
      .map((e) => e.key)
      .filter((k) => !built.has(norm(k)));
    expect(missing).toEqual([]);
  });

  it("pnpm verify:api-parity 종료 코드 0, '누락 0' 출력", async () => {
    const r = await run("pnpm", ["-s", "verify:api-parity"], ROOT);
    expect(r.code, r.out.slice(-1500)).toBe(0);
    expect(r.out).toMatch(/누락 0/);
  }, 120_000);
});

describe("09장 9.4.9 ⑪ 오류 코드 카탈로그(06장 6.4.2)", () => {
  const catalog = section("### 6.4.2", "### 6.4.3").flatMap((l) => {
    const m = /^\| `([A-Z_]+)` \| (\d{3}) \|/.exec(l);
    return m ? [{ code: m[1] ?? "", status: Number(m[2]) }] : [];
  });
  it("카탈로그 전 항목이 ERROR_STATUS enum에 같은 HTTP 상태로 있다", () => {
    expect(catalog.length).toBeGreaterThan(30);
    const enumMap = ERROR_STATUS as Record<string, number>;
    expect(catalog.filter((c) => enumMap[c.code] !== c.status).map((c) => c.code)).toEqual([]);
    expect(Object.keys(enumMap).filter((k) => !catalog.some((c) => c.code === k))).toEqual([]);
  });
  it("카탈로그 전 항목이 copy/ko.ts에 error.<CODE> 문구로 있다(빈 문자열 0)", () => {
    const ko = KO as Record<string, string>;
    const missing = catalog.filter(
      (c) => !(typeof ko[`error.${c.code}`] === "string" && ko[`error.${c.code}`]!.trim()),
    );
    expect(missing.map((c) => c.code)).toEqual([]);
  });
});

describe("기동 검사(09장 9.4.9 ⑦, 06장 AC-06-32)", () => {
  const boot = (app: "web" | "worker", env: Record<string, string>) =>
    run("pnpm", ["-s", "--filter", `./apps/${app}`, "run", "start:check-env"], ROOT, env);
  const base = {
    APP_ENV: "local",
    STACK_PROFILE: "native",
    LLM_PRIMARY_API_KEY: "",
    LLM_SECONDARY_API_KEY: "",
  };
  it("⑦ LLM_MODE=live이고 공급자 키가 없으면 web·worker 종료 코드 1 + 변수명 출력", async () => {
    for (const app of ["web", "worker"] as const) {
      const r = await boot(app, { ...base, LLM_MODE: "live" });
      expect(r.code, `${app} ${r.out}`).toBe(1);
      expect(r.out, app).toContain("LLM_PRIMARY_API_KEY");
      expect(r.out, app).toContain("LLM_SECONDARY_API_KEY");
    }
  }, 120_000);
  it("AC-06-32 APP_ENV=prod에서 RETENTION_NOW가 있으면 worker 기동 거부(RETENTION_NOW 출력)", async () => {
    const r = await boot("worker", {
      ...base,
      APP_ENV: "prod",
      LLM_MODE: "live",
      RETENTION_NOW: "+31d",
    });
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("RETENTION_NOW");
  }, 120_000);
});
