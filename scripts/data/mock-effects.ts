// 09장 9.6.2 효과표 `fixtures/llm/mock-variant-effects.json`(T-18, 제품 결정 아님, ASM-134).
// 각 (block, variant)를 문맥 트리에서 1회 렌더하고 B18 정규화기(extractL1)로 Δ(A1 expression, A4 density)를 잰다.
// 문맥 = fixtures/layouts(이름 순)의 원시 트리 중 그 block이 처음 나오는 섹션. 그 섹션의 variant만 바꾼다(Mock 수리 규칙과 같은 조작).
// Δ = L1(바꾼 트리) − L1(원래 트리). 생성기 어디에도 없는 block(예: pricing)은 문맥이 없어 빠진다.
// 사용: pnpm typecheck && pnpm mock:effects [--check]
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadDesignData } from "../../packages/design-spec/src/index.js";
import { compilePage, fixturePage } from "../../packages/renderer/src/index.js";

type Obj = Record<string, unknown>;
interface HarnessLike {
  extractL1(html: string, vw: number): Promise<number[]>;
  close(): Promise<void>;
}
export interface EffectItem {
  block: string;
  variant: string;
  context: { fixture: string; section: number };
  dA1: number;
  dA4: number;
}

export const EFFECTS_PATH = "fixtures/llm/mock-variant-effects.json";
const VW = 1280;
const A1 = 0; // AXES[0] expression
const A4 = 3; // AXES[3] density
const r4 = (x: number): number => Math.round(x * 1e4) / 1e4 + 0; // -0 → 0

export async function buildEffects(root: string): Promise<Obj> {
  const dist = join(root, "apps/worker/dist/render/harness.js");
  if (!existsSync(dist)) throw new Error("mock:effects: worker dist 없음 → `pnpm typecheck` 먼저");
  const { openHarness } = (await import(dist)) as { openHarness: () => Promise<HarnessLike> };
  const { EXTRACTOR_VERSION } = await import("../../packages/extractor/src/index.js");
  const data = loadDesignData(root);
  const blocks = (
    JSON.parse(readFileSync(join(root, "data/taxonomy/blocks.json"), "utf8")) as {
      items: { id: string; variants: { id: string }[] }[];
    }
  ).items;
  const dir = join(root, "fixtures/layouts");
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort();
  // block → 첫 문맥
  const ctx = new Map<string, { fixture: string; section: number; fx: Obj }>();
  for (const f of files) {
    const fx = JSON.parse(readFileSync(join(dir, f), "utf8")) as Obj;
    const secs = (fx.raw as { sections: { block: string }[] }).sections;
    secs.forEach((s, i) => {
      if (!ctx.has(s.block)) ctx.set(s.block, { fixture: f, section: i, fx });
    });
  }
  const render = (fx: Obj): string => {
    const p = fixturePage(fx, data);
    return compilePage(p.spec, p.tree, data).html;
  };
  const items: EffectItem[] = [];
  const skipped: { block: string; variant?: string; reason: string }[] = [];
  const h = await openHarness();
  try {
    for (const b of blocks) {
      if (b.id === "nav" || b.id === "footer") continue; // Mock 수리는 sections[]만 바꾼다
      const c = ctx.get(b.id);
      if (!c) {
        skipped.push({ block: b.id, reason: "no_context" });
        continue;
      }
      const base = await h.extractL1(render(c.fx), VW);
      for (const v of b.variants.map((x) => x.id)) {
        const fx = structuredClone(c.fx);
        const sec = (fx.raw as { sections: Obj[] }).sections[c.section];
        if (sec) sec.variant = v;
        let l1: number[];
        try {
          l1 = await h.extractL1(render(fx), VW);
        } catch (e) {
          skipped.push({ block: b.id, variant: v, reason: String(e).slice(0, 120) });
          continue;
        }
        items.push({
          block: b.id,
          variant: v,
          context: { fixture: c.fixture, section: c.section },
          dA1: r4((l1[A1] ?? 0) - (base[A1] ?? 0)),
          dA4: r4((l1[A4] ?? 0) - (base[A4] ?? 0)),
        });
      }
    }
  } finally {
    await h.close();
  }
  return {
    schemaVersion: "1",
    provenance: "temp",
    generatedBy: "pnpm mock:effects",
    extractorVersion: EXTRACTOR_VERSION,
    viewport: VW,
    axes: { A1: "expression", A4: "density" },
    items,
    skipped,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = process.cwd();
  const out = JSON.stringify(await buildEffects(root), null, 2) + "\n";
  const path = join(root, EFFECTS_PATH);
  if (process.argv.includes("--check")) {
    const same = existsSync(path) && readFileSync(path, "utf8") === out;
    process.stdout.write(`mock:effects --check: ${same ? "동일" : "다름"}\n`);
    process.exit(same ? 0 : 1);
  }
  writeFileSync(path, out);
  const n = (JSON.parse(out) as { items: unknown[] }).items.length;
  process.stdout.write(`mock:effects: ${n}개 → ${EFFECTS_PATH}\n`);
}
