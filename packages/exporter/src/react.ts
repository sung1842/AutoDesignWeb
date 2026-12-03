// 내보내기 ② React(Next.js App Router) + Tailwind v4(04장 4.16.1). LLM 호출 0.
// 블록 TSX 판(packages/blocks/<block>/<variant>.tsx, 사람 작성)이 아직 없어 temp: 컴파일러 HTML을 JSX로 옮기고
// <section data-block data-variant>마다 components/sections/<Block><Variant>.tsx로 나눈다(ASM-145).
// 같은 입력 → 같은 바이트. 외부 URL 0(링크 슬롯 a[href] 제외).

interface El {
  tag: string;
  attrs: [string, string | null][];
  children: Node[];
}
type Node = El | string;

const VOID = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr",
]);
const ATTR: Readonly<Record<string, string>> = {
  class: "className",
  for: "htmlFor",
  autocomplete: "autoComplete",
  fetchpriority: "fetchPriority",
  novalidate: "noValidate",
  tabindex: "tabIndex",
  srcset: "srcSet",
  crossorigin: "crossOrigin",
  readonly: "readOnly",
  maxlength: "maxLength",
  minlength: "minLength",
  colspan: "colSpan",
  rowspan: "rowSpan",
  datetime: "dateTime",
  enterkeyhint: "enterKeyHint",
  inputmode: "inputMode",
  "xlink:href": "xlinkHref",
  "xml:lang": "xmlLang",
};
const NUMERIC = new Set([
  "rows",
  "cols",
  "tabIndex",
  "maxLength",
  "minLength",
  "colSpan",
  "rowSpan",
]);

function decode(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");
}

function parseAttrs(s: string): [string, string | null][] {
  const out: [string, string | null][] = [];
  for (const m of s.matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    const name = m[1] ?? "";
    const v = m[2] ?? m[3] ?? m[4];
    out.push([name, v === undefined ? null : decode(v)]);
  }
  return out;
}

/** 컴파일러가 내는 정형 HTML 조각 파서(주석·script 없음 전제, 있으면 버린다). */
export function parseHtml(html: string): Node[] {
  const root: El = { tag: "#root", attrs: [], children: [] };
  const stack: El[] = [root];
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)([^>]*?)(\/?)>|([^<]+)/g;
  for (const m of html.matchAll(re)) {
    const top = stack[stack.length - 1] as El;
    if (m[0].startsWith("<!--")) continue;
    if (m[5] !== undefined) {
      top.children.push(decode(m[5]));
      continue;
    }
    const tag = (m[2] ?? "").toLowerCase() === "svg" ? "svg" : (m[2] ?? "");
    if (m[1] === "/") {
      for (let i = stack.length - 1; i > 0; i--)
        if ((stack[i] as El).tag.toLowerCase() === tag.toLowerCase()) {
          stack.length = i;
          break;
        }
      continue;
    }
    const el: El = { tag, attrs: parseAttrs(m[3] ?? ""), children: [] };
    top.children.push(el);
    if (!VOID.has(tag.toLowerCase()) && m[4] !== "/") stack.push(el);
  }
  return root.children;
}

const camel = (n: string) => n.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
function jsxName(n: string): string {
  const l = n.toLowerCase();
  if (ATTR[l]) return ATTR[l];
  if (l.startsWith("data-") || l.startsWith("aria-")) return l;
  if (n.includes("-")) return camel(n);
  return n;
}
const jsxStr = (s: string) => JSON.stringify(s);
const jsxText = (s: string) => s.replace(/[{}<>]/g, (c) => `{${jsxStr(c)}}`);

export function toJsx(nodes: readonly Node[], indent = ""): string {
  let out = "";
  for (const n of nodes) {
    if (typeof n === "string") {
      if (n.trim() === "" && !n.includes(" ")) continue;
      out += jsxText(n);
      continue;
    }
    const attrs: string[] = [];
    let defaultValue: string | null = null;
    for (const [k, v] of n.attrs) {
      const name = jsxName(k);
      if (name === "style") continue; // 컴파일러는 style 속성을 내지 않는다(CM-03)
      if (v === null) attrs.push(name);
      else if (NUMERIC.has(name) && /^\d+$/.test(v)) attrs.push(`${name}={${v}}`);
      else attrs.push(`${name}=${jsxStr(v)}`);
    }
    if (n.tag === "textarea") {
      defaultValue = n.children.filter((c): c is string => typeof c === "string").join("");
      if (defaultValue) attrs.push(`defaultValue=${jsxStr(defaultValue)}`);
    }
    const open = `<${n.tag}${attrs.length ? ` ${attrs.join(" ")}` : ""}`;
    if (VOID.has(n.tag.toLowerCase()) || n.tag === "textarea" || n.children.length === 0)
      out += `${open} />`;
    else out += `${open}>${toJsx(n.children, indent)}</${n.tag}>`;
  }
  return out;
}

const pascal = (s: string) =>
  s
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => (w[0] ?? "").toUpperCase() + w.slice(1))
    .join("");
const attr = (el: El, k: string) => el.attrs.find(([n]) => n === k)?.[1] ?? null;

export interface ReactBuildInput {
  /** 컴파일러 문서 HTML(서빙 절대 경로 그대로). */
  html: string;
  /** compiled <style> 본문(서빙 절대 경로 그대로). */
  css: string;
  /** design-spec exportTokens의 tokens.css·theme.css. */
  tokensCss: string;
  themeCss: string;
  title: string;
  description: string;
  /** 템플릿 고정 파일(packages/exporter/templates/react-tailwind/*) 이름 → 내용. */
  template: ReadonlyMap<string, string>;
}

const toPublic = (s: string) =>
  s.replace(/(["'(])\/assets\/images\//g, "$1/images/").replace(/(["'(])\/fonts\//g, "$1/fonts/");

/** react/ 아래 파일(경로는 zip 루트 기준). 자산 바이너리는 호출자가 react/public/{fonts,images}에 넣는다. */
export function buildReactFiles(inp: ReactBuildInput): Map<string, string> {
  const files = new Map<string, string>();
  for (const [k, v] of inp.template) files.set(`react/${k}`, v);
  const htmlTag = /<html([^>]*)>/.exec(inp.html)?.[1] ?? "";
  const bodyStart = inp.html.indexOf("<body");
  const bodyHtml = toPublic(
    inp.html.slice(inp.html.indexOf(">", bodyStart) + 1, inp.html.lastIndexOf("</body>")),
  );
  const nodes = parseHtml(bodyHtml);

  const comps: { name: string; file: string }[] = [];
  const used = new Map<string, number>();
  const walk = (ns: Node[]): string =>
    ns
      .map((n) => {
        if (typeof n !== "string" && n.tag === "section" && attr(n, "data-block")) {
          const v = attr(n, "data-variant") ?? attr(n, "data-block") ?? "section";
          const base = pascal(v.includes(".") ? v : `${attr(n, "data-block")}.${v}`);
          const k = (used.get(base) ?? 0) + 1;
          used.set(base, k);
          const name = k === 1 ? base : `${base}${k}`;
          comps.push({ name, file: `components/sections/${name}.tsx` });
          files.set(
            `react/components/sections/${name}.tsx`,
            `export default function ${name}() {\n  return (\n    ${toJsx([n])}\n  );\n}\n`,
          );
          return `<${name} />`;
        }
        if (typeof n !== "string" && n.children.some((c) => typeof c !== "string")) {
          const { children, ...rest } = n;
          return toJsx([{ ...rest, children: [] }]).replace(
            / \/>$/,
            `>${walk(children)}</${n.tag}>`,
          );
        }
        return toJsx([n]);
      })
      .join("");
  const pageBody = walk(nodes);
  const imports = comps
    .map((c) => `import ${c.name} from "../${c.file.replace(/\.tsx$/, "")}";`)
    .join("\n");
  files.set(
    "react/app/page.tsx",
    `${imports}\n\nexport default function Page() {\n  return (\n    <>\n      ${pageBody}\n    </>\n  );\n}\n`,
  );

  const htmlAttrs = parseAttrs(htmlTag)
    .filter(([k]) => k !== "lang")
    .map(([k, v]) => (v === null ? jsxName(k) : `${jsxName(k)}=${jsxStr(v)}`))
    .join(" ");
  files.set(
    "react/app/layout.tsx",
    [
      "// Generated with TasteFit (AI). See AI_NOTICE.md",
      'import type { Metadata } from "next";',
      'import "./globals.css";',
      "",
      "export const metadata: Metadata = {",
      `  title: ${jsxStr(inp.title)},`,
      `  description: ${jsxStr(inp.description)},`,
      '  generator: "TasteFit (AI-generated design draft)",',
      "};",
      "",
      "export default function RootLayout({ children }: { children: React.ReactNode }) {",
      "  return (",
      `    <html lang="ko"${htmlAttrs ? ` ${htmlAttrs}` : ""}>`,
      "      <body>{children}</body>",
      "    </html>",
      "  );",
      "}",
      "",
    ].join("\n"),
  );
  files.set("react/app/tokens.css", inp.tokensCss);
  files.set("react/app/theme.css", inp.themeCss);
  files.set(
    "react/app/globals.css",
    `@import "tailwindcss";\n@import "./theme.css";\n\n${toPublic(inp.css).trim()}\n`,
  );
  return files;
}
