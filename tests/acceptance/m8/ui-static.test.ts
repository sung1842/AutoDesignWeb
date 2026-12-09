// M8 수용 테스트: 서비스 UI 정적 검사(01장 AC-01-45 문구 키·옛 코드 0, AC-01-47 --svc-* 토큰·대비).
// 원천: 01장 1.13.2 토큰 표, 06장 6.4.2 오류 카탈로그와 "잡 오류 코드" 목록. 계약: ASSUMPTIONS ASM-201.
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../_support/sh.js";

const read = (p: string): string => readFileSync(join(ROOT, p), "utf8");
function section(md: string, start: string, end: string): string {
  const a = md.indexOf(`\n${start}`);
  const b = md.indexOf(`\n${end}`, a + 1);
  return md.slice(a, b < 0 ? undefined : b);
}

// ---- 대비 계산(WCAG 2.x 상대 휘도) ----
const lin = (c: number): number => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const lum = (hex: string): number => {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return 0.2126 * lin(r ?? 0) + 0.7152 * lin(g ?? 0) + 0.0722 * lin(b ?? 0);
};
const contrast = (a: string, b: string): number => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return ((x ?? 0) + 0.05) / ((y ?? 0) + 0.05);
};

const TABLE = section(read("docs/spec/v2/01_ux_screens.md"), "### 1.13.2", "### 1.13.3");
/** 표의 토큰 행: [토큰, 값 칸, 용도 칸]. */
const ROWS = TABLE.split("\n")
  .filter((l) => l.startsWith("|"))
  .map((l) => l.split("|").map((c) => c.trim()))
  .flatMap((c) =>
    [...(c[2] ?? "").matchAll(/`(--svc-[a-z-]+)`/g)].map(
      (m) => [m[1] ?? "", c[3] ?? "", c[4] ?? ""] as const,
    ),
  );
const CSS = read("apps/web/src/app/globals.css");
/** globals.css :root의 --svc-* 값(첫 정의). */
const cssVar = (name: string): string | undefined =>
  new RegExp(`${name}:\\s*([^;]+);`).exec(CSS)?.[1]?.trim();

describe("--svc-* 토큰(01장 1.13.2)", () => {
  it("AC-01-47 1.13.2 표의 --svc-* 토큰이 globals.css에 전부 정의되고 색 값이 표와 같다", () => {
    expect(ROWS.length).toBeGreaterThan(0);
    const missing = ROWS.map(([t]) => t).filter((t) => cssVar(t) === undefined);
    expect(missing).toEqual([]);
    for (const [t, v] of ROWS) {
      const hex = /`(#[0-9A-Fa-f]{6})`/.exec(v)?.[1];
      if (hex) expect(cssVar(t)?.toLowerCase(), t).toBe(hex.toLowerCase());
    }
  });

  it("AC-01-47 표에 적힌 텍스트·배경 대비(예: bg 16.13:1)가 globals.css 값으로 계산해도 표기값 이상", () => {
    const ALIAS: Record<string, string> = {
      bg: "--svc-bg",
      surface: "--svc-surface",
      stage: "--svc-stage",
      "on-accent": "--svc-on-accent",
      "accent 위": "--svc-accent",
      "muted 텍스트": "--svc-fg-muted",
    };
    let checked = 0;
    for (const [t, , use] of ROWS) {
      const own = cssVar(t);
      if (!own?.startsWith("#")) continue;
      for (const m of use.matchAll(
        /(on-accent|accent 위|muted 텍스트|bg|surface|stage) (\d+\.\d+):1/g,
      )) {
        const other = cssVar(ALIAS[m[1] ?? ""] ?? "");
        if (!other?.startsWith("#")) continue;
        expect(contrast(own, other), `${t} vs ${m[1]}`).toBeGreaterThanOrEqual(
          Number(m[2]) - 0.005,
        );
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe("오류 문구 키(01장 1.12.2, 06장 6.4.2)", () => {
  const CAT = section(read("docs/spec/v2/06_architecture.md"), "### 6.4.2", "### 6.4.3");
  const httpCodes = CAT.split("\n")
    .filter((l) => l.startsWith("| `"))
    .flatMap((l) => [...(l.split("|")[1] ?? "").matchAll(/`([A-Z_]+)`/g)].map((m) => m[1] ?? ""));
  const jobLine = CAT.split("\n").find((l) => l.startsWith("**잡 오류 코드**")) ?? "";
  const jobCodes = [...jobLine.matchAll(/`([A-Z][A-Z_]+)`/g)].map((m) => m[1] ?? "");

  it("AC-01-45 6.4.2 카탈로그 전 코드와 잡 오류 코드가 copy/ko.ts에 error.<CODE> 문구 키를 갖는다", () => {
    expect(httpCodes.length).toBeGreaterThan(0);
    expect(jobCodes.length).toBeGreaterThan(0);
    const ko = read("apps/web/src/copy/ko.ts");
    const missing = [...new Set([...httpCodes, ...jobCodes])].filter(
      (c) => !ko.includes(`"error.${c}"`),
    );
    expect(missing).toEqual([]);
  });

  it("AC-01-45 옛 오류 코드 문자열(R-13: 고위험 브랜드·피싱 용어 옛 코드)이 코드베이스에 0건", () => {
    const OLD = ["BRAND_" + "HIGH_RISK", "PHISHING_" + "TERM"];
    const hits: string[] = [];
    const walk = (d: string): void => {
      for (const n of readdirSync(d)) {
        if (["node_modules", "dist", ".next", ".turbo"].includes(n)) continue;
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx|js|mjs|json|css)$/.test(n)) {
          const t = readFileSync(p, "utf8");
          for (const o of OLD) if (new RegExp(`\\b${o}\\b`).test(t)) hits.push(`${p}: ${o}`);
        }
      }
    };
    for (const d of ["apps", "packages"]) walk(join(ROOT, d));
    expect(hits).toEqual([]);
  });
});

describe("서비스 UI 린터 CI(04장 AC-04-29, D-28)", () => {
  it("AC-04-29 lint:service-ui 스크립트가 있고 CI PR 잡이 실행한다(main 기준 error 0은 e2e/m8/svc-lint.spec.ts)", () => {
    const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
    expect(pkg.scripts["lint:service-ui"]).toMatch(/svc-lint/);
    const ci = read(".github/workflows/ci.yml");
    const pr = ci.slice(ci.indexOf("\n  pr:"), ci.indexOf("\n  nightly:"));
    expect(pr).toMatch(/run: pnpm lint:service-ui/);
  });
});
