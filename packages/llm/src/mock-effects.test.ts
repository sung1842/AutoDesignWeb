import { describe, expect, it } from "vitest";
import { pickByEffect } from "./mock.js";

// 효과표(fixtures/llm/mock-variant-effects.json, ASM-134) 기반 variant 선택(9.6.2 T-18)
const lc = {
  allowed_variants: {
    value: ["value.numbered", "value.rule-list", "value.bento"],
    feature: ["feature.zigzag", "feature.stack"],
    cta: ["cta.band"],
  },
  hero_variants: ["hero.left-aligned", "hero.type-only", "hero.offset"],
};
const secs = () => [
  { block: "hero", variant: "hero.left-aligned" },
  { block: "value", variant: "value.numbered" },
  { block: "feature", variant: "feature.zigzag" },
  { block: "cta", variant: "cta.band" },
];

describe("Mock pickByEffect(효과표)", () => {
  it("expression 낮춤: 허용 목록 중 ΔA1 최소, 선택지 1개 블록은 그대로", () => {
    const s = secs();
    expect(pickByEffect(s, lc, "expression", -1)).toBeGreaterThan(0);
    expect(s[0]?.variant).toBe("hero.offset"); // ΔA1 −0.0366 < 0
    expect(s[3]?.variant).toBe("cta.band");
  });
  it("expression 높임 → ΔA1 최대, 2회 적용 결과 동일(결정적)", () => {
    const a = secs();
    const b = secs();
    pickByEffect(a, lc, "expression", 1);
    pickByEffect(b, lc, "expression", 1);
    expect(a).toEqual(b);
    expect(a[0]?.variant).toBe("hero.type-only"); // ΔA1 +0.0916
    expect(a[2]?.variant).toBe("feature.stack");
    expect(pickByEffect(a, lc, "expression", 1)).toBe(0);
  });
  it("density 낮춤 → value ΔA4 최소(rule-list −0.0483)", () => {
    const s = secs();
    pickByEffect(s, lc, "density", -1);
    expect(s[1]?.variant).toBe("value.rule-list");
  });
});
