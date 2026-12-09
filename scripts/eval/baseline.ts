// pnpm eval:baseline --mode mock|live --cases <GS-01,…> [--fixture baseline-external|baseline-no-images] --out <dir>
// 07장 7.8.3 P-2 베이스라인(T-31 자산 동등화, AC-07-26, ASM-177 ④): 잠금 프롬프트(eval/blind/baseline_prompt.md) + 브랜드 블록 +
// 잠금 부록(baseline_assets_appendix.md)으로 gen_layout에 요청 → 응답 HTML의 외부 URL을 결정론적으로 제거 → 로컬 자산만 허용한
// 브라우저 렌더(외부 요청은 차단·집계) → 적합성 imagesLoaded ≥ 1 ∧ systemFontFallback = 0. 미달이면 최대 2회 재요청, 그래도
// 미달이면 제외(제외 수 기록). 산출 = <case>.html(정리본)·report.json {externalRequests, excluded, prompts[], cases[]}.
// mock = fixtures/llm/baseline/<fixture>.html 고정 응답. live는 공급자 어댑터 확정 뒤(BLK-027).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { chromium } from "@playwright/test";

const ROOT = resolve(import.meta.dirname, "../..");
const HOST = "http://baseline.local";
const RETRIES = 2; // 7.8.3 "최대 2회 재요청"
const MIME: Record<string, string> = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

function arg(a: string[], k: string): string | undefined {
  const i = a.indexOf(k);
  return i >= 0 ? a[i + 1] : undefined;
}

/** 외부 URL 제거(결정론적): 외부 link·script 태그 삭제, 외부 src/href 속성 삭제, CSS의 외부 url()·@import 삭제. */
export function stripExternal(html: string): string {
  const ext = /^(?:https?:)?\/\//i;
  return html
    .replace(/<link\b[^>]*\bhref\s*=\s*["'](?:https?:)?\/\/[^"']*["'][^>]*>\s*/gi, "")
    .replace(/<script\b[^>]*\bsrc\s*=\s*["'](?:https?:)?\/\/[^"']*["'][^>]*>\s*<\/script>\s*/gi, "")
    .replace(/@import\s+url\(\s*["']?(?:https?:)?\/\/[^)]*\)\s*;?/gi, "")
    .replace(/url\(\s*["']?(?:https?:)?\/\/[^)]*\)/gi, "none")
    .replace(/\s(?:src|href|srcset|poster)\s*=\s*(["'])(.*?)\1/gi, (m, _q: string, v: string) =>
      ext.test(v.trim()) ? "" : m,
    );
}

function prompt(brand: Record<string, unknown>): string {
  const tpl = readFileSync(join(ROOT, "eval/blind/baseline_prompt.md"), "utf8");
  const appendix = readFileSync(join(ROOT, "eval/blind/baseline_assets_appendix.md"), "utf8");
  return tpl
    .replace("{{BRAND_JSON}}", `\`\`\`json\n${JSON.stringify(brand, null, 2)}\n\`\`\``)
    .replace("{{ASSETS_APPENDIX}}", appendix.trim());
}

function mockResponse(fixture: string, brand: Record<string, unknown>): string {
  const f = join(ROOT, "fixtures/llm/baseline", `${fixture}.html`);
  if (!/^[a-z0-9-]+$/.test(fixture) || !existsSync(f)) throw new Error(`fixture 없음: ${fixture}`);
  const esc = (s: unknown): string =>
    String(s ?? "").replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c,
    );
  return readFileSync(f, "utf8")
    .replaceAll("{{BRAND_NAME}}", esc(brand.name))
    .replaceAll("{{BRAND_DESC}}", esc(brand.description));
}

async function main(): Promise<number> {
  const a = process.argv.slice(2);
  const mode = arg(a, "--mode") ?? "mock";
  const out = arg(a, "--out");
  const cases = (arg(a, "--cases") ?? "").split(",").filter(Boolean);
  const fixture = arg(a, "--fixture") ?? "baseline-external";
  if (!out || !cases.length || (mode !== "mock" && mode !== "live")) {
    process.stderr.write(
      "eval:baseline --mode mock|live --cases <ids> [--fixture <이름>] --out <dir>\n",
    );
    return 2;
  }
  if (mode === "live") {
    process.stderr.write("eval:baseline live: 공급자 어댑터 미구현(BLK-027)\n");
    return 2;
  }
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  let externalRequests = 0;
  let excluded = 0;
  const prompts: string[] = [];
  const results: Record<string, unknown>[] = [];
  try {
    for (const id of cases) {
      const c = JSON.parse(readFileSync(join(ROOT, "data/golden", `${id}.json`), "utf8")) as {
        brand: Record<string, unknown>;
      };
      const p = prompt(c.brand);
      let ok = false;
      let attempts = 0;
      let last: { imagesLoaded: number; systemFontFallback: number } = {
        imagesLoaded: 0,
        systemFontFallback: 0,
      };
      let html = "";
      while (!ok && attempts <= RETRIES) {
        attempts++;
        prompts.push(p);
        html = stripExternal(mockResponse(fixture, c.brand));
        const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
        await page.route("**/*", async (route) => {
          const u = new URL(route.request().url());
          if (`${u.protocol}//${u.host}` !== HOST) {
            externalRequests++;
            return route.abort();
          }
          if (u.pathname === "/")
            return route.fulfill({
              status: 200,
              contentType: "text/html; charset=utf-8",
              body: html,
            });
          if (u.pathname.startsWith("/assets/images/")) {
            const rel = normalize(decodeURIComponent(u.pathname.slice("/assets/images/".length)));
            const f = join(ROOT, "data/images", rel);
            if (!rel.startsWith("..") && existsSync(f))
              return route.fulfill({
                status: 200,
                contentType: MIME[extname(f).toLowerCase()] ?? "application/octet-stream",
                body: readFileSync(f),
              });
          }
          return route.fulfill({ status: 404, body: "" });
        });
        try {
          await page.goto(`${HOST}/`, { waitUntil: "load", timeout: 30_000 });
          await page.evaluate(() => document.fonts.ready);
          last = await page.evaluate(() => ({
            imagesLoaded: [...document.images].filter((i) => i.complete && i.naturalWidth > 0)
              .length,
            // 선언한 웹폰트 중 로드 실패(= 시스템 대체) 개수
            systemFontFallback: [...document.fonts].filter((f) => f.status === "error").length,
          }));
          ok = last.imagesLoaded >= 1 && last.systemFontFallback === 0;
        } catch {
          ok = false;
        } finally {
          await page.close();
        }
      }
      if (ok) writeFileSync(join(out, `${id}.html`), html);
      else excluded++;
      results.push({ id, attempts, ...last, included: ok });
    }
  } finally {
    await browser.close();
  }
  const report = { mode, fixture, externalRequests, excluded, prompts, cases: results };
  writeFileSync(join(out, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(
    `${JSON.stringify({ externalRequests, excluded, cases: results }, null, 2)}\n`,
  );
  return 0;
}

main().then(
  (c) => process.exit(c),
  (e: unknown) => {
    process.stderr.write(`eval:baseline 실패: ${String(e)}\n`);
    process.exit(2);
  },
);
