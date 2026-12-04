// styleguide.html(04장 4.16.1 T-32·S-35, E-14): 그 버전 tokens·l2만으로 만든다(LLM 미사용, 외부 참조 0, style 속성 0).
// 색 역할 칩 + HEX/OKLCH, 시안 전경/배경 쌍 대비값(G-02 계산값, 소수 1자리 내림), 타입 스케일, spacing·radius·depth,
// 시그니처 1개 + 규칙 1줄, 유형·변형·시즌. 팔레트 HEX·페어링 ID·radius 계열은 같은 버전 tokens.json과 일치해야 한다(E-14).
// 사용 컴포넌트 variant×state 샘플은 렌더러 갤러리 문서(renderUsedComponents)를 sandbox iframe srcdoc으로 싣는다(M6-02d2, ASM-162).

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

const HEX = /^#[0-9a-fA-F]{6}$/;
/** 토큰 색 값 → HEX(문자열 또는 {hex}). */
export function colorHex(v: unknown): string | null {
  if (typeof v === "string" && HEX.test(v)) return v.toUpperCase();
  if (isObj(v) && typeof v.hex === "string" && HEX.test(v.hex)) return v.hex.toUpperCase();
  return null;
}
function colorOklch(v: unknown): string {
  if (!isObj(v)) return "";
  const o = v.oklch ?? v.components;
  if (Array.isArray(o)) return `oklch(${o.join(" ")})`;
  if (typeof o === "string") return o;
  return "";
}
const show = (v: unknown): string => {
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (isObj(v) && "value" in v && "unit" in v) return `${String(v.value)}${String(v.unit)}`;
  return JSON.stringify(v);
};

export interface ContrastPair {
  fg: string;
  bg: string;
  /** G-02 계산값(WCAG 2.x, 소수 둘째 자리 내림). 표기는 소수 1자리 내림. */
  ratio: number;
}
export interface StyleguideInput {
  brand: string;
  typeId: string;
  variant: string;
  presetId: string;
  taxonomyVersion: string;
  versionNo: number;
  tokens: Node;
  guide: {
    pairingId: string;
    pairingName: string;
    paletteId: string;
    /** 팔레트 역할 bg·surface·fg·primary·accent의 HEX(이 버전 tokens 기준). */
    paletteHex: string[];
    radiusFamily: string;
  };
  pairs: ContrastPair[];
  signature: { id: string; name: string; rule: string } | null;
  /** 앵커 프리셋 값(참고 행, "유형 기본값"). */
  typeDefault?: { pairingId: string; paletteId: string; radiusFamily: string } | null;
  /** 시안에 쓰인 컴포넌트 variant×state 샘플 문서(렌더러 갤러리, 그 버전 토큰). 없으면 절 생략. */
  components?: { html: string; cases: string[] } | null;
}

export function styleguideHtml(inp: StyleguideInput): string {
  const ls = leaves(inp.tokens);
  const colors = ls.flatMap((l) => {
    const hex = l.type === "color" ? colorHex(l.value) : null;
    return hex ? [{ path: l.path, hex, oklch: colorOklch(l.value) }] : [];
  });
  const chipCss = colors.map((c, i) => `.c${i}{background:${c.hex}}`).join("");
  const row = (cells: string[]) => `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
  const table = (id: string, title: string, head: string[], rows: string[]) =>
    rows.length === 0
      ? ""
      : `<section id="${id}"><h2>${title}</h2><table><thead><tr>${head
          .map((h) => `<th scope="col">${h}</th>`)
          .join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></section>`;
  const pick = (prefix: string) => ls.filter((l) => l.path.startsWith(prefix));
  const g = inp.guide;
  const one = (r: number) => (Math.floor(r * 10) / 10).toFixed(1);
  return [
    "<!doctype html>",
    '<html lang="ko"><head><!-- Generated with TasteFit (AI). See AI_NOTICE.md --><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${esc(inp.brand || "시안")} 스타일 가이드</title>`,
    `<style>body{font-family:system-ui,sans-serif;margin:2rem;color:#111;background:#fff;line-height:1.5}table{border-collapse:collapse;margin-bottom:1.5rem}td,th{border:1px solid #767676;padding:.25rem .5rem;text-align:left}.chip{display:inline-block;width:2rem;height:1rem;border:1px solid #767676}${chipCss}</style>`,
    "</head><body><main>",
    `<h1>${esc(inp.brand || "시안")} 스타일 가이드</h1>`,
    `<p id="meta" data-type="${esc(inp.typeId)}" data-variant="${esc(inp.variant)}" data-season="${esc(
      inp.taxonomyVersion,
    )}">유형 ${esc(inp.typeId)} · 변형 ${esc(inp.variant)} · 프리셋 ${esc(inp.presetId)} · 시즌 ${esc(
      inp.taxonomyVersion,
    )} · 버전 v${inp.versionNo}</p>`,
    table(
      "guide",
      "디자인 가이드",
      ["항목", "이 버전", "유형 기본값"],
      [
        row([
          "서체 페어링",
          `<span data-pairing-id="${esc(g.pairingId)}">${esc(g.pairingName || g.pairingId)} (${esc(g.pairingId)})</span>`,
          esc(inp.typeDefault?.pairingId ?? "—"),
        ]),
        row([
          "팔레트",
          `<span data-palette-id="${esc(g.paletteId)}" data-palette-hex="${esc(g.paletteHex.join(","))}">${esc(
            g.paletteId,
          )} · ${esc(g.paletteHex.join(" "))}</span>`,
          esc(inp.typeDefault?.paletteId ?? "—"),
        ]),
        row([
          "모서리 계열",
          `<span data-radius-family="${esc(g.radiusFamily)}">${esc(g.radiusFamily)}</span>`,
          esc(inp.typeDefault?.radiusFamily ?? "—"),
        ]),
      ],
    ),
    table(
      "colors",
      "색 역할",
      ["칩", "토큰", "HEX", "OKLCH"],
      colors.map((c, i) =>
        row([
          `<span class="chip c${i}" role="img" aria-label="${esc(c.hex)}"></span>`,
          esc(c.path),
          esc(c.hex),
          esc(c.oklch),
        ]),
      ),
    ),
    table(
      "contrast",
      "전경/배경 대비",
      ["전경", "배경", "대비"],
      inp.pairs.map((p) =>
        row([esc(p.fg), esc(p.bg), `<span data-contrast="${p.ratio}">${one(p.ratio)}:1</span>`]),
      ),
    ),
    table(
      "type",
      "타입 스케일",
      ["토큰", "값"],
      pick("type.").map((l) => row([esc(l.path), esc(show(l.value))])),
    ),
    table(
      "space",
      "간격",
      ["토큰", "값"],
      pick("space.").map((l) => row([esc(l.path), esc(show(l.value))])),
    ),
    table(
      "radius",
      "모서리",
      ["토큰", "값"],
      pick("radius.").map((l) => row([esc(l.path), esc(show(l.value))])),
    ),
    table(
      "depth",
      "깊이(그림자)",
      ["토큰", "값"],
      pick("shadow.").map((l) => row([esc(l.path), esc(show(l.value))])),
    ),
    inp.components
      ? `<section id="components"><h2>사용 컴포넌트</h2><ul>${inp.components.cases
          .map((c) => `<li data-case="${esc(c)}">${esc(c)}</li>`)
          .join(
            "",
          )}</ul><iframe title="사용 컴포넌트 variant×state 샘플" sandbox="" width="1024" height="900" srcdoc="${esc(
          inp.components.html,
        )}"></iframe></section>`
      : "",
    inp.signature
      ? `<section id="signature"><h2>시그니처</h2><p data-signature="${esc(inp.signature.id)}">${esc(
          inp.signature.name,
        )} (${esc(inp.signature.id)}) — ${esc(inp.signature.rule)}</p></section>`
      : "",
    "</main></body></html>",
    "",
  ].join("\n");
}
