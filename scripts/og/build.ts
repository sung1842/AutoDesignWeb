// pnpm og:build — 01장 1.5.2.3 OG 이미지: 유형별 사전 생성 8장(1200×630, 개인 축 값 없음) → apps/web/public/og/<typeId>.png.
// 내용 = 워드마크·"나의 디자인 성향 유형"·유형 이름·요약·키워드 3개(02장 유형 텍스트 원천). 레퍼런스 사이트명 0건.
// 렌더 = /opt/pw-browsers chromium(스크립트 전용, web 런타임에는 playwright 없음). 서체 = 시스템 Noto Sans CJK(ASM-188).
import { fileURLToPath } from "node:url";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const ROOT = resolve(import.meta.dirname, "../..");
const OUT = join(ROOT, "apps/web/public/og");
export interface TypeText {
  id: string;
  nameKo: string;
  summaryKo: string;
  keywordsKo: string[];
}
const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
const KO = readFileSync(join(ROOT, "apps/web/src/copy/ko.ts"), "utf8");
const copy = (k: string): string =>
  new RegExp(`"${k.replace(/\./g, "\\.")}":\\s*"([^"]+)"`).exec(KO)?.[1] ?? "";

/** OG 이미지 HTML(유형 텍스트만 입력, 레퍼런스 사이트명이 들어올 자리 없음). 08장 AC-08-45 검사용으로 내보낸다. */
export function html(t: TypeText): string {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>
html,body{margin:0;width:1200px;height:630px}
body{background:#f7f6f3;color:#1a1a18;font-family:"Noto Sans CJK KR","Noto Sans KR",sans-serif;display:flex;flex-direction:column;justify-content:space-between;padding:72px 80px;box-sizing:border-box}
.label{font-size:28px;color:#5e5c57;margin:0}
h1{font-size:76px;line-height:1.15;margin:16px 0 20px;font-weight:700}
.sum{font-size:32px;margin:0;color:#1a1a18}
.kw{display:flex;gap:16px;margin-top:28px}
.kw span{font-size:26px;border:2px solid #8a8780;border-radius:4px;padding:6px 16px}
.mark{font-size:30px;font-weight:700;color:#b83a16}
</style></head><body><div><p class="label">${esc(copy("result.label"))}</p><h1>${esc(t.nameKo)}</h1><p class="sum">${esc(t.summaryKo)}</p>
<div class="kw">${t.keywordsKo
    .slice(0, 3)
    .map((k) => `<span>${esc(k)}</span>`)
    .join("")}</div></div><div class="mark">취향핏</div></body></html>`;
}

async function main(): Promise<number> {
  const types = (
    JSON.parse(readFileSync(join(ROOT, "data/taxonomy/types.json"), "utf8")) as {
      items: TypeText[];
    }
  ).items;
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1200, height: 630 },
      deviceScaleFactor: 1,
    });
    for (const t of types) {
      await page.setContent(html(t), { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      writeFileSync(join(OUT, `${t.id}.png`), await page.screenshot({ type: "png" }));
      process.stdout.write(`og:build ${t.id}.png\n`);
    }
  } finally {
    await browser.close();
  }
  return 0;
}

// 직접 실행할 때만 빌드한다(테스트가 html()을 가져다 쓸 수 있게)
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().then(
    (c) => process.exit(c),
    (e: unknown) => {
      process.stderr.write(`og:build 실패: ${String(e)}\n`);
      process.exit(1);
    },
  );
