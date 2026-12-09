// 01장 1.5.2.3 결과 카드 이미지 1080×1350 PNG: 유형 이름·키워드 3개·5축 막대·워드마크(레퍼런스 사이트명 0건).
// 06장에 카드 이미지 API가 없어 브라우저 캔버스로 그린다(ASM-188). 열린 축(state=open)은 막대 대신 "아직 확실하지 않아요".
import { AXIS_POLES, KO } from "../../../../copy/ko";

export interface CardInput {
  typeName: string;
  keywords: string[];
  axes: { key: string; mu: number; state: string }[];
}
export const CARD = { w: 1080, h: 1350 } as const;
const C = { bg: "#f7f6f3", fg: "#1a1a18", muted: "#5e5c57", line: "#c8c8c8", accent: "#b83a16" };
const FONT = '"Pretendard Variable", "Noto Sans CJK KR", "Noto Sans KR", system-ui, sans-serif';

/** 긴 유형 이름은 폭에 맞춰 줄바꿈(최대 2줄). */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const ch of Array.from(text)) {
    if (ctx.measureText(line + ch).width > maxW && line) {
      out.push(line);
      line = ch;
    } else line += ch;
  }
  if (line) out.push(line);
  return out.slice(0, 2);
}

export function drawResultCard(canvas: HTMLCanvasElement, v: CardInput): void {
  canvas.width = CARD.w;
  canvas.height = CARD.h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const X = 96;
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, CARD.w, CARD.h);
  ctx.textBaseline = "top";
  ctx.fillStyle = C.muted;
  ctx.font = `400 40px ${FONT}`;
  ctx.fillText(KO["result.label"], X, 120);
  ctx.fillStyle = C.fg;
  ctx.font = `700 96px ${FONT}`;
  let y = 190;
  for (const l of wrap(ctx, v.typeName, CARD.w - 2 * X)) {
    ctx.fillText(l, X, y);
    y += 116;
  }
  ctx.font = `400 40px ${FONT}`;
  ctx.fillStyle = C.fg;
  ctx.fillText(v.keywords.slice(0, 3).join(" · "), X, y + 20);
  y += 140;
  const barW = CARD.w - 2 * X;
  for (const a of v.axes) {
    const [name, lo, hi] = AXIS_POLES[a.key] ?? ["", "", ""];
    ctx.fillStyle = C.fg;
    ctx.font = `700 36px ${FONT}`;
    ctx.fillText(name, X, y);
    ctx.font = `400 30px ${FONT}`;
    ctx.fillStyle = C.muted;
    ctx.fillText(lo, X, y + 52);
    const hw = ctx.measureText(hi).width;
    ctx.fillText(hi, X + barW - hw, y + 52);
    const by = y + 100;
    ctx.fillStyle = C.line;
    ctx.fillRect(X, by, barW, 8);
    if (a.state === "open") {
      ctx.fillStyle = C.muted;
      ctx.fillText(KO["result.axis.open"], X, by + 24);
    } else {
      const m = Math.min(1, Math.max(0, a.mu));
      ctx.fillStyle = C.accent;
      ctx.beginPath();
      ctx.arc(X + m * barW, by + 4, 18, 0, Math.PI * 2);
      ctx.fill();
    }
    y += 140;
  }
  ctx.fillStyle = C.accent;
  ctx.font = `700 44px ${FONT}`;
  ctx.fillText("취향핏", X, CARD.h - 80);
}
