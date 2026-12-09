// M8 E2E TC-F-01(07장 7.4, release:check `font-render` = `pnpm test:e2e -g TC-F-01`): 렌더 후 한글 텍스트 노드마다
// CDP CSS.getPlatformFontsForNode의 실제 폰트가 03장 pairings.json의 지정 서체(서브셋 패밀리)이고 시스템 폴백 0.
// 페어링 20쌍 × 허용 프리셋 전 조합(03장 AC-03-23과 같은 표준 트리·워커 렌더 하네스). ASM-214.
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadDesignData, standardTree } from "../../packages/design-spec/src/index.js";
import { compilePage } from "../../packages/renderer/src/index.js";
import { openHarness } from "../../apps/worker/src/render/harness.js";

const ROOT = join(import.meta.dirname, "../..");
type Obj = Record<string, unknown>;
const items = (rel: string): Obj[] =>
  (JSON.parse(readFileSync(join(ROOT, rel), "utf8")) as { items: Obj[] }).items;

test("TC-F-01 페어링 20 × 허용 프리셋: 한글 텍스트 노드 실제 폰트 = 지정 서체, 시스템 폴백 0", async () => {
  test.setTimeout(900_000);
  const data = loadDesignData(ROOT);
  const pairs = items("data/fonts/pairings.json");
  const reg = new Map(items("data/fonts/registry.json").map((f) => [String(f.id), f]));
  const h = await openHarness();
  const bad: string[] = [];
  let combos = 0;
  try {
    for (const pr of pairs)
      for (const p of data.presets) {
        if (!(p.allowed["type.pairing_id"] ?? []).includes(String(pr.code))) continue;
        const { spec, tree } = standardTree(p.typeId, "saas", data, { pairingId: String(pr.code) });
        const { html } = compilePage(spec, tree, data);
        const want = new Set(
          ["headingFontId", "bodyFontId"].map((k) =>
            String(reg.get(String(pr[k]))?.subsetFamily ?? ""),
          ),
        );
        combos += 1;
        for (const u of await h.platformFontsForHangul(html, 1280))
          if (!want.has(u.family))
            bad.push(`${String(pr.code)}/${p.id} ${u.selector}: ${u.family}`);
      }
  } finally {
    await h.close();
  }
  expect(combos).toBeGreaterThan(1);
  expect(bad).toEqual([]);
});
