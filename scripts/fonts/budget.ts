// pnpm fonts:budget — 07장 7.11.2 `font-budget`(G3), 03장 3.7 예산(D-27): 8유형 × 3용도 표준 트리의 첫 화면(1280·375)
// 폰트 전송 합 ≤ generation.firstViewFontKbMax. 시안 전체 폰트 합(≤ 450KB, 03장 표)은 thresholds 키가 없어 기록만 한다(ASM-213).
// 측정은 AC-03-24와 같은 워커 렌더 하네스(page 서브셋). 종료 코드 0 = 예산 안, 1 = 초과.
import { join } from "node:path";
import { thresholdNumber } from "../../packages/config/src/index.js";
import { compilePage } from "../../packages/renderer/src/index.js";
import { loadDesignData, standardTree } from "../../packages/design-spec/src/index.js";
import { openHarness } from "../../apps/worker/src/render/harness.js";

const ROOT = join(import.meta.dirname, "../..");
const TYPES = ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8"] as const;
const PURPOSES = ["saas", "local_business", "portfolio"] as const;
const maxKb = thresholdNumber("generation.firstViewFontKbMax");
const data = loadDesignData(ROOT);
const h = await openHarness();
const rows: { id: string; first1280: number; first375: number; files: number }[] = [];
try {
  for (const t of TYPES)
    for (const p of PURPOSES) {
      const { spec, tree } = standardTree(t, p, data);
      const { html, fonts } = compilePage(spec, tree, data);
      const kb = async (vw: number) =>
        Math.round(((await h.firstViewFontBytes(html, vw)) / 1024) * 10) / 10;
      rows.push({
        id: `${t}·${p}`,
        first1280: await kb(1280),
        first375: await kb(375),
        files: fonts.faces.length,
      });
    }
} finally {
  await h.close();
}
const worst = Math.max(...rows.map((r) => Math.max(r.first1280, r.first375)));
for (const r of rows)
  process.stdout.write(
    `${r.id}\t첫 화면 1280 ${r.first1280}KB\t375 ${r.first375}KB\t@font-face ${r.files}\n`,
  );
const ok = worst <= maxKb;
process.stdout.write(
  `fonts:budget ${ok ? "pass" : "fail"} — 첫 화면 최댓값 ${worst}KB / 상한 ${maxKb}KB(${rows.length}조합)\n`,
);
process.exit(ok ? 0 : 1);
