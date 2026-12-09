// 01장 1.13.4 서비스 UI 린터(SVC-L, ASM-203). 렌더 후 computed style·DOM 검사는 svcLintInPage(브라우저 안에서 실행,
// 직렬화되므로 바깥 변수를 쓰지 않는다), 빌드·소스 검사(L10 아이콘 출처·L11 shadcn 기본 HSL)는 svcLintStatic.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export interface SvcFinding {
  id: string;
  severity: "error" | "warn";
  where: string;
  detail: string;
}

/** 브라우저 안에서 실행. 시안 iframe 내부는 다른 문서라 보지 않는다. */
export function svcLintInPage(): SvcFinding[] {
  const out: SvcFinding[] = [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const area = vw * vh;
  const tag = (el: Element): string => {
    const c = typeof el.className === "string" ? el.className.split(/\s+/)[0] : "";
    return `${el.tagName.toLowerCase()}${c ? `.${c}` : ""}`;
  };
  const rgb = (v: string): [number, number, number, number] | null => {
    const m = /rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?\)/.exec(v);
    return m
      ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])]
      : null;
  };
  const hsl = (r: number, g: number, b: number): { h: number; s: number } => {
    const [R, G, B] = [r / 255, g / 255, b / 255];
    const max = Math.max(R, G, B);
    const min = Math.min(R, G, B);
    const l = (max + min) / 2;
    const d = max - min;
    if (d === 0) return { h: 0, s: 0 };
    const s = d / (1 - Math.abs(2 * l - 1));
    let h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
    return { h, s };
  };
  const visible = (el: Element, cs: CSSStyleDeclaration): DOMRect | null => {
    if (cs.display === "none" || cs.visibility === "hidden") return null;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? r : null;
  };
  const all = [...document.body.querySelectorAll("*")];
  let blueArea = 0;
  let accentArea = 0;
  const accent = getComputedStyle(document.documentElement)
    .getPropertyValue("--svc-accent")
    .trim()
    .toLowerCase();
  const accentRgb = (() => {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(accent);
    return m
      ? `rgb(${parseInt(m[1] ?? "0", 16)}, ${parseInt(m[2] ?? "0", 16)}, ${parseInt(m[3] ?? "0", 16)})`
      : "";
  })();
  for (const el of all) {
    if (el.closest("iframe")) continue;
    const cs = getComputedStyle(el);
    const r = visible(el, cs);
    if (!r) continue;
    const w = tag(el);
    if (/(linear|radial|conic)-gradient\(/.test(cs.backgroundImage))
      out.push({
        id: "SVC-L01",
        severity: "error",
        where: w,
        detail: cs.backgroundImage.slice(0, 80),
      });
    const clip = cs.backgroundClip || cs.getPropertyValue("-webkit-background-clip");
    if (clip === "text")
      out.push({ id: "SVC-L02", severity: "error", where: w, detail: "background-clip: text" });
    const bg = rgb(cs.backgroundColor);
    if (bg && bg[3] > 0) {
      const { h, s } = hsl(bg[0], bg[1], bg[2]);
      const vis =
        Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0)) *
        Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
      if (s > 0.4 && h >= 220 && h <= 300) blueArea += vis;
      if (accentRgb && cs.backgroundColor === accentRgb) accentArea += vis;
    }
    const hasText = [...el.childNodes].some(
      (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "",
    );
    if (hasText) {
      const first = (cs.fontFamily.split(",")[0] ?? "").replace(/["']/g, "").trim().toLowerCase();
      if (["inter", "geist", "system-ui", "roboto"].includes(first))
        out.push({
          id: "SVC-L04",
          severity: "error",
          where: w,
          detail: cs.fontFamily.slice(0, 60),
        });
      const t = [...el.childNodes]
        .map((n) => (n.nodeType === Node.TEXT_NODE ? (n.textContent ?? "") : ""))
        .join("");
      if (/\p{Extended_Pictographic}/u.test(t) || /✨/.test(t) || /^\s*New\s*$/.test(t))
        out.push({ id: "SVC-L08", severity: "error", where: w, detail: t.trim().slice(0, 40) });
    }
    const rad = Math.max(
      parseFloat(cs.borderTopLeftRadius) || 0,
      parseFloat(cs.borderTopRightRadius) || 0,
      parseFloat(cs.borderBottomLeftRadius) || 0,
      parseFloat(cs.borderBottomRightRadius) || 0,
    );
    const circle = Math.abs(r.width - r.height) <= 1 && rad >= Math.min(r.width, r.height) / 2 - 1;
    if (rad > 8 && !circle)
      out.push({ id: "SVC-L05", severity: "error", where: w, detail: `border-radius ${rad}px` });
    if (cs.boxShadow !== "none" && (cs.position === "static" || cs.position === "relative"))
      out.push({ id: "SVC-L06", severity: "error", where: w, detail: cs.boxShadow.slice(0, 60) });
    if (cs.backdropFilter && cs.backdropFilter !== "none")
      out.push({
        id: "SVC-L09",
        severity: "error",
        where: w,
        detail: `backdrop-filter ${cs.backdropFilter}`,
      });
    if (
      /blur\(/.test(cs.filter) &&
      /%/.test(cs.borderTopLeftRadius) &&
      parseFloat(cs.borderTopLeftRadius) >= 40
    )
      out.push({ id: "SVC-L09", severity: "error", where: w, detail: "장식 blob" });
    // L07: 같은 크기 카드 ≥ 3개가 한 행에 아이콘+제목+설명 구조로 반복
    const kids = [...el.children].filter((k) => {
      const kr = k.getBoundingClientRect();
      return kr.width > 0 && kr.height > 0;
    });
    if (kids.length >= 3) {
      const rs = kids.map((k) => k.getBoundingClientRect());
      const r0 = rs[0];
      const row = rs.filter(
        (x) =>
          r0 &&
          Math.abs(x.top - r0.top) <= 1 &&
          Math.abs(x.width - r0.width) <= 1 &&
          Math.abs(x.height - r0.height) <= 1,
      );
      const shaped = kids.filter(
        (k) => k.querySelector("svg") && k.querySelector("h2,h3,h4,h5") && k.querySelector("p"),
      );
      if (row.length >= 3 && shaped.length >= 3)
        out.push({
          id: "SVC-L07",
          severity: "error",
          where: w,
          detail: `${shaped.length}개 반복 카드`,
        });
    }
  }
  if (blueArea / area > 0.01)
    out.push({
      id: "SVC-L03",
      severity: "error",
      where: "page",
      detail: `파랑~보라 면적 ${(blueArea / area).toFixed(3)}`,
    });
  if (accentArea / area > 0.05)
    out.push({
      id: "SVC-L12",
      severity: "warn",
      where: "page",
      detail: `accent 면적 ${(accentArea / area).toFixed(3)}`,
    });
  return out;
}

const SHADCN_HSL = ["240 5.9% 10%", "240 10% 3.9%", "240 4.8% 95.9%", "0 0% 98%"];
/** L10 아이콘 출처(Phosphor 외 아이콘 패키지 import 0)·L11 빌드 CSS shadcn 기본 HSL 0. */
export function svcLintStatic(root: string): SvcFinding[] {
  const out: SvcFinding[] = [];
  const walk = (d: string, f: (p: string) => void): void => {
    if (!existsSync(d)) return;
    for (const n of readdirSync(d)) {
      if (["node_modules", ".next", "dist"].includes(n)) continue;
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p, f);
      else f(p);
    }
  };
  walk(join(root, "apps/web/src"), (p) => {
    if (!/\.(tsx?|css)$/.test(p)) return;
    const t = readFileSync(p, "utf8");
    for (const m of t.matchAll(
      /from\s+["']([^"']*(?:icon|lucide|heroicons|feather|tabler)[^"']*)["']/gi,
    ))
      if (!/^@phosphor-icons\//.test(m[1] ?? ""))
        out.push({ id: "SVC-L10", severity: "error", where: p, detail: m[1] ?? "" });
  });
  walk(join(root, "apps/web/.next/static/css"), (p) => {
    const t = readFileSync(p, "utf8");
    for (const v of SHADCN_HSL)
      if (t.includes(v)) out.push({ id: "SVC-L11", severity: "error", where: p, detail: v });
  });
  return out;
}
