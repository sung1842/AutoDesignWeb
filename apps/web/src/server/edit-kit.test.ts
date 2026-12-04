import { describe, expect, it } from "vitest";
import { join } from "node:path";
import {
  deriveTokens,
  inFeasible,
  loadDesignData,
  presetOfType,
  standardTree,
} from "@tastefit/design-spec";
import type { DesignSpec } from "@tastefit/design-spec";
import { kitTokens } from "../lib/edit-kit";
import { tokenContrast } from "./edit";
import { editOptions } from "./edit-options";
import { buildTokenKit, kitValues } from "./edit-kit";

const ROOT = join(import.meta.dirname, "../../../..");
const data = loadDesignData(ROOT);
const PURPOSES = ["saas", "portfolio", "local_business"] as const;
const TYPES = [...new Set(data.presets.map((p) => p.typeId))].sort();

describe("S09 토큰 키트(05g, ASM-159): 병합 = deriveTokens", () => {
  for (const [i, t] of TYPES.entries()) {
    const purpose = PURPOSES[i % PURPOSES.length] ?? "saas";
    it(`${t}·${purpose}: 허용 조합 전부에서 키트 병합 tokenSet·대비 위반 = 서버 계산`, () => {
      const { spec, tree } = standardTree(t, purpose, data);
      const s = spec as DesignSpec;
      const o = editOptions(s, tree, data);
      const kit = buildTokenKit(s, o, data);
      const l2 = Object.fromEntries(Object.entries(s.l2).map(([k, v]) => [k, String(v)]));
      const values = kitValues(o, l2);
      let combos: Record<string, string>[] = [{}];
      for (const [k, vs] of Object.entries(values))
        combos = combos.flatMap((c) => vs.map((v) => ({ ...c, [k]: v })));
      const ctx = { typeId: s.type_id, purpose: s.purpose, signatureId: s.signature?.id };
      const presetId = presetOfType(s.type_id, data).id;
      const brand = s.brand_color?.hex_in ? { hex: s.brand_color.hex_in } : null;
      let checked = 0;
      for (const c of combos) {
        const x = { ...l2, ...c };
        if (!inFeasible(x, ctx, data)) continue;
        const want = deriveTokens({ presetId, l2: x, brand }, data).tokenSet as Record<
          string,
          unknown
        >;
        const got = kitTokens(kit, c);
        expect(got, JSON.stringify(c)).not.toBeNull();
        expect(JSON.stringify(got?.tokens), JSON.stringify(c)).toBe(JSON.stringify(want));
        expect(got?.contrast, JSON.stringify(c)).toEqual(tokenContrast(want));
        checked += 1;
      }
      expect(checked).toBeGreaterThan(0);
    });
  }
});
