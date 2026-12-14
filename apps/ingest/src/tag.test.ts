// ingest tag 순수 계산(ASM-227): 스키마 검증·집계·Spearman·Cohen's κ.
import { describe, expect, it } from "vitest";
import { aggregate, cohenKappa, l2Enums, spearman, validateVlm, type VlmOutput } from "./tag.js";

const enums = l2Enums();
const axes = (s: number[]): VlmOutput["axes"] =>
  Object.fromEntries(
    ["expression", "temperature", "shape", "density", "depth"].map((a, i) => [
      a,
      { score: s[i] ?? 3, evidence: "e" },
    ]),
  );
const out = (s: number[], depth: string | null): VlmOutput => ({
  axes: axes(s),
  l2: { depth_id: depth },
  confidence: 0.5,
});

describe("validateVlm(5.6.2)", () => {
  const ok = {
    axes: axes([1, 2, 3, 4, 5]),
    l2: { depth_id: enums.depth_id?.[0], layout_pattern_id: "없는값", texture_grain: true },
    confidence: 0.4,
  };
  it("유효 출력은 통과, 범위 밖 l2 값만 null", () => {
    const v = validateVlm(ok, enums);
    expect(v?.l2.depth_id).toBe(enums.depth_id?.[0]);
    expect(v?.l2.layout_pattern_id).toBeNull();
    expect(v?.l2.texture_grain).toBe(true);
  });
  it("score 범위·정수 위반, evidence 30자 초과, confidence 누락은 무효", () => {
    expect(validateVlm({ ...ok, axes: axes([0, 2, 3, 4, 5]) }, enums)).toBeNull();
    expect(validateVlm({ ...ok, axes: axes([1.5, 2, 3, 4, 5]) }, enums)).toBeNull();
    const long = axes([1, 2, 3, 4, 5]);
    long.depth = { score: 3, evidence: "가".repeat(31) };
    expect(validateVlm({ ...ok, axes: long }, enums)).toBeNull();
    expect(validateVlm({ axes: ok.axes, l2: ok.l2 }, enums)).toBeNull();
  });
});

describe("aggregate(5.6.3)", () => {
  it("중앙값 정규화·range ≥ 2면 unstable·l2 다수결", () => {
    const a = aggregate([
      out([1, 3, 3, 3, 3], "flat"),
      out([3, 3, 3, 3, 3], "flat"),
      out([3, 3, 3, 3, 3], "glass"),
    ]);
    expect(a?.vlm.expression).toBe(0.5);
    expect(a?.unstable).toBe(true);
    expect(a?.l2.depth_id).toBe("flat");
  });
  it("3회 모두 다른 l2는 unstable·null", () => {
    const a = aggregate([
      out([3, 3, 3, 3, 3], "flat"),
      out([3, 3, 3, 3, 3], "glass"),
      out([3, 3, 3, 3, 3], "subtle-shadow"),
    ]);
    expect(a?.unstable).toBe(true);
    expect(a?.l2.depth_id).toBeNull();
  });
});

describe("통계", () => {
  it("Spearman: 단조 증가 1, 감소 −1, 분산 0이면 0", () => {
    expect(spearman([1, 2, 3, 4], [10, 20, 30, 40])).toBeCloseTo(1);
    expect(spearman([1, 2, 3, 4], [4, 3, 2, 1])).toBeCloseTo(-1);
    expect(spearman([1, 1, 1], [1, 2, 3])).toBe(0);
  });
  it("Cohen's κ: 완전 일치 1, 우연 수준 0 근처, 표본 0이면 0", () => {
    expect(
      cohenKappa([
        ["a", "a"],
        ["b", "b"],
      ]),
    ).toBe(1);
    expect(
      cohenKappa([
        ["a", "a"],
        ["a", "b"],
        ["b", "a"],
        ["b", "b"],
      ]),
    ).toBeCloseTo(0);
    expect(cohenKappa([])).toBe(0);
  });
});
