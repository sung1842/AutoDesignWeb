import { describe, expect, it } from "vitest";
import ts from "typescript";
import { buildReactFiles, parseHtml, toJsx } from "./react.js";

const HTML =
  '<!doctype html><html lang="ko" data-theme="light" data-type="T2"><head><title>한결</title><style>a{}</style></head>' +
  '<body><a class="tf-skip-link" href="#main">본문으로 건너뛰기</a><header data-block="nav"><nav aria-label="주요 메뉴">한결</nav></header>' +
  '<main id="main"><section id="hero" class="tf-hero" data-block="hero" data-variant="hero.split" aria-labelledby="hero-h">' +
  '<h1 id="hero-h">빵 &amp; 커피 {맛}</h1><img src="/assets/images/placeholder/a.svg" alt="빵" fetchpriority="high" decoding="async">' +
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" data-icon-set="phosphor" data-icon="check"><path d="M4 12l5 5" stroke-width="2" stroke-linecap="round"/></svg></section>' +
  '<section id="contact" data-block="contact" data-variant="contact.form"><form novalidate><label for="m">문의</label>' +
  '<textarea id="m" name="message" rows="4"></textarea><input type="email" autocomplete="email"></form></section>' +
  '<section id="hero2" data-block="hero" data-variant="hero.split"><p>둘째</p></section></main>' +
  "<footer><p>02-000-0000</p></footer></body></html>";

const files = buildReactFiles({
  html: HTML,
  css: '@font-face { src: url("/fonts/a.woff2"); }',
  tokensCss: ":root{}",
  themeCss: '@import "./tokens.css";',
  title: "한결",
  description: "d",
  template: new Map([["package.json", "{}"]]),
});

function syntaxErrors(src: string): string[] {
  const r = ts.transpileModule(src, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
    fileName: "x.tsx",
  });
  return (r.diagnostics ?? []).map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
}

describe("react_zip 생성(4.16.1, ASM-145)", () => {
  it("섹션마다 컴포넌트, 같은 변형 이름은 번호, page에서 import", () => {
    expect([...files.keys()].sort()).toEqual([
      "react/app/globals.css",
      "react/app/layout.tsx",
      "react/app/page.tsx",
      "react/app/theme.css",
      "react/app/tokens.css",
      "react/components/sections/ContactForm.tsx",
      "react/components/sections/HeroSplit.tsx",
      "react/components/sections/HeroSplit2.tsx",
      "react/package.json",
    ]);
    const page = files.get("react/app/page.tsx") ?? "";
    expect(page).toContain('import HeroSplit from "../components/sections/HeroSplit";');
    expect(page).toContain("<HeroSplit /><ContactForm /><HeroSplit2 />");
  });
  it("모든 TSX가 구문 오류 없이 변환된다", () => {
    for (const [k, v] of files) if (k.endsWith(".tsx")) expect(syntaxErrors(v), k).toEqual([]);
  });
  it("속성 이름·숫자·중괄호 이스케이프·textarea·자산 경로", () => {
    const hero = files.get("react/components/sections/HeroSplit.tsx") ?? "";
    expect(hero).toContain('className="tf-hero"');
    expect(hero).toContain('fetchPriority="high"');
    expect(hero).toContain('strokeWidth="2" strokeLinecap="round"');
    expect(hero).toContain('src="/images/placeholder/a.svg"');
    expect(hero).toContain('빵 & 커피 {"{"}맛{"}"}');
    const contact = files.get("react/components/sections/ContactForm.tsx") ?? "";
    expect(contact).toContain('<label htmlFor="m">');
    expect(contact).toContain("rows={4}");
    expect(contact).toContain("<form noValidate>");
    expect(contact).toContain('autoComplete="email"');
    const layout = files.get("react/app/layout.tsx") ?? "";
    expect(layout).toContain('<html lang="ko" data-theme="light" data-type="T2">');
    expect(layout).toContain('generator: "TasteFit (AI-generated design draft)"');
    expect(files.get("react/app/globals.css")).toContain('url("/fonts/a.woff2")');
  });
  it("파서: 주석 무시·void 요소", () => {
    expect(toJsx(parseHtml('<p>a<!-- x --><br>b</p><img src="x" alt="">'))).toBe(
      '<p>a<br />b</p><img src="x" alt="" />',
    );
  });
});
