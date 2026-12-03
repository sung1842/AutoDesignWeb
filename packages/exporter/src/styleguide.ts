// styleguide.html 1차(04장 4.16.1 T-32·S-35): 그 버전 tokens만으로 색 칩+HEX, 타입 스케일, radius·spacing 표.
// LLM 미사용, 외부 참조 0, 인라인 style 속성 0(칩 색은 <style> 클래스). 대비 쌍·컴포넌트 샘플·formatGuide 연동은 M6-02d.

type Node = Record<string, unknown>;
const isObj = (x: unknown): x is Node => typeof x === "object" && x !== null && !Array.isArray(x);
const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface Leaf {
  path: string;
  type: string;
  value: unknown;
}
export function leaves(n: unknown, path: string[] = [], out: Leaf[] = []): Leaf[] {
  if (!isObj(n)) return out;
  if ("$value" in n) {
    out.push({ path: path.join("."), type: String(n.$type ?? ""), value: n.$value });
    return out;
  }
  for (const k of Object.keys(n)
    .filter((x) => !x.startsWith("$"))
    .sort())
    leaves(n[k], [...path, k], out);
  return out;
}

const HEX = /^#[0-9a-fA-F]{3,8}$/;
const show = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v));

export interface StyleguideMeta {
  brand: string;
  typeId: string;
  variant: string;
  presetId: string;
  taxonomyVersion: string;
  versionNo: number;
}

export function styleguideHtml(tokens: Node, m: StyleguideMeta): string {
  const ls = leaves(tokens);
  const colors = ls.filter(
    (l) => l.type === "color" && typeof l.value === "string" && HEX.test(l.value),
  );
  const css = colors.map((c, i) => `.c${i}{background:${String(c.value)}}`).join("");
  const row = (cells: string[]) => `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
  const table = (title: string, head: string[], rows: string[]) =>
    rows.length === 0
      ? ""
      : `<section><h2>${title}</h2><table><thead><tr>${head
          .map((h) => `<th scope="col">${h}</th>`)
          .join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></section>`;
  const pick = (prefix: string) => ls.filter((l) => l.path.startsWith(prefix));
  return [
    "<!doctype html>",
    '<html lang="ko"><head><!-- Generated with TasteFit (AI). See AI_NOTICE.md --><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${esc(m.brand)} 스타일 가이드</title>`,
    `<style>body{font-family:system-ui,sans-serif;margin:2rem;color:#111;background:#fff}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:.25rem .5rem;text-align:left}.chip{display:inline-block;width:2rem;height:1rem;border:1px solid #888}${css}</style>`,
    "</head><body><main>",
    `<h1>${esc(m.brand)} 스타일 가이드</h1>`,
    `<p>유형 ${esc(m.typeId)} · 변형 ${esc(m.variant)} · 프리셋 ${esc(m.presetId)} · 시즌 ${esc(
      m.taxonomyVersion,
    )} · 버전 v${m.versionNo}</p>`,
    table(
      "색",
      ["칩", "토큰", "HEX"],
      colors.map((c, i) =>
        row([
          `<span class="chip c${i}" role="img" aria-label="${esc(String(c.value))}"></span>`,
          esc(c.path),
          esc(String(c.value)),
        ]),
      ),
    ),
    table(
      "타입 스케일",
      ["토큰", "값"],
      pick("type.").map((l) => row([esc(l.path), esc(show(l.value))])),
    ),
    table(
      "모서리",
      ["토큰", "값"],
      pick("radius.").map((l) => row([esc(l.path), esc(show(l.value))])),
    ),
    table(
      "간격",
      ["토큰", "값"],
      pick("space.").map((l) => row([esc(l.path), esc(show(l.value))])),
    ),
    "</main></body></html>",
    "",
  ].join("\n");
}
