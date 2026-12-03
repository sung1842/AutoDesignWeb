import { describe, expect, it } from "vitest";
import { EditStateSchema } from "@tastefit/api-contract";
import {
  canRedo,
  canUndo,
  initModel,
  pushOp,
  redo,
  stateKey,
  toEditState,
  undo,
  valueOf,
  type EditModel,
  type EditOrig,
  type OpInput,
} from "./editor-state";

const orig: EditOrig = {
  l2: {
    "shape.radius_family": "soft",
    "space.density": "regular",
    "depth.shadow_level": "1",
    "type.scale_ratio": "1.25",
    "type.pairing_id": "FP01",
    "color.palette_id": "PAL-T1-0",
  },
  order: ["hero", "value", "feature", "cta"],
  variants: { value: "value.grid", feature: "feature.zigzag" },
  texts: { "slots.hero.headline": "원래 제목", "slots.value.items.0.sub": "원래 본문" },
  images: { "slots.hero.media": "img-1" },
};
const empty = stateKey(toEditState(initModel(orig)));
let n = 0;
const push = (m: EditModel, i: OpInput): EditModel =>
  pushOp(m, i, `op${(n += 1)}`, "2026-12-03T00:00:00.000Z");

/** 결정적 의사난수(mulberry32). */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
function randomOp(r: () => number): OpInput {
  const k = Math.floor(r() * 7);
  if (k === 0)
    return {
      kind: "step",
      path: "shape.radius_family",
      after: pick(r, ["sharp", "soft", "round"]),
    };
  if (k === 1) return { kind: "step", path: "depth.shadow_level", after: pick(r, ["0", "1", "2"]) };
  if (k === 2)
    return {
      kind: "candidate",
      path: "color.palette_id",
      after: pick(r, ["PAL-T1-0", "PAL-T1-2"]),
    };
  if (k === 3)
    return {
      kind: "section_order",
      path: "sections.order",
      after: pick(r, [orig.order, ["hero", "feature", "value", "cta"]]),
    };
  if (k === 4) return { kind: "section_hide", path: "sections[value].hidden", after: r() < 0.5 };
  if (k === 5)
    return { kind: "text", path: "slots.hero.headline", after: `제목 ${Math.floor(r() * 5)}` };
  return {
    kind: "candidate",
    path: "slots.hero.media",
    after: pick(r, ["img-1", "img-2", "img-3"]),
  };
}

describe("S09 편집 상태 모델(01장 1.8.6, AC-01-37)", () => {
  it("스텝·후보·섹션·텍스트·이미지 op → EditState(v1과 같은 값 제외, 스키마 통과, 연속 수치 0)", () => {
    let m = initModel(orig);
    m = push(m, { kind: "step", path: "shape.radius_family", after: "round" });
    m = push(m, { kind: "step", path: "depth.shadow_level", after: "2" });
    m = push(m, { kind: "section_hide", path: "sections[value].hidden", after: true });
    m = push(m, { kind: "candidate", path: "sections[feature].variant", after: "feature.stack" });
    m = push(m, { kind: "text", path: "slots.value.items.0.sub", after: "새 본문" });
    m = push(m, { kind: "candidate", path: "slots.hero.media", after: "img-2" });
    m = push(m, { kind: "step", path: "type.scale_ratio", after: "1.25" }); // 같은 값 → op 없음
    expect(m.ops).toHaveLength(6);
    const es = EditStateSchema.parse(toEditState(m));
    expect(es.l2).toEqual({ "shape.radius_family": "round", "depth.shadow_level": 2 });
    expect(es.sections).toEqual({ hidden: ["value"], variants: { feature: "feature.stack" } });
    expect(es.texts).toEqual({ "slots.value.items.0.sub": "새 본문" });
    expect(es.images).toEqual({ "slots.hero.media": "img-2" });
    expect(es.ops[0]?.before).toBe("soft");
  });

  it("AC-01-37 무작위 50 op → undo 50회 = 원본 상태 해시, redo 전부 → 같은 상태", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const r = rng(seed);
      let m = initModel(orig);
      while (m.ops.length < 50) m = push(m, randomOp(r));
      const after = stateKey(toEditState(m));
      for (let i = 0; i < 50; i += 1) m = undo(m);
      expect(canUndo(m)).toBe(false);
      expect(stateKey(toEditState(m))).toBe(empty);
      while (canRedo(m)) m = redo(m);
      expect(stateKey(toEditState(m))).toBe(after);
    }
  });

  it("50 초과분은 base로 접혀 undo는 최근 50까지만", () => {
    let m = initModel(orig);
    for (let i = 0; i < 60; i += 1)
      m = push(m, { kind: "text", path: "slots.hero.headline", after: `제목 ${i}` });
    expect(m.ops).toHaveLength(50);
    for (let i = 0; i < 50; i += 1) m = undo(m);
    expect(valueOf(m, "T:slots.hero.headline")).toBe("제목 9");
  });

  it("새 op는 redo를 비우고, auto_fix는 원인 op와 함께 취소", () => {
    let m = initModel(orig);
    m = push(m, { kind: "candidate", path: "color.palette_id", after: "PAL-T1-2" });
    const cause = m.ops[0]?.opId ?? "";
    m = pushOp(
      m,
      { kind: "auto_fix", path: "color.palette_id", after: "PAL-T1-3", causedBy: cause },
      "fix1",
      "2026-12-03T00:00:00.000Z",
    );
    m = undo(m);
    expect(m.ops).toHaveLength(0);
    m = redo(m);
    expect(m.ops).toHaveLength(2);
    m = undo(m);
    m = push(m, { kind: "step", path: "space.density", after: "airy" });
    expect(canRedo(m)).toBe(false);
  });

  it("처음 상태로(reset)는 undo 가능, 저장값에서 복원한 히스토리로도 원본까지 undo(TC-N-06)", () => {
    let m = initModel(orig);
    m = push(m, { kind: "step", path: "shape.radius_family", after: "sharp" });
    m = push(m, { kind: "text", path: "slots.hero.headline", after: "바꾼 제목" });
    const edited = stateKey(toEditState(m));
    m = push(m, { kind: "reset", path: "*", after: "" });
    expect(stateKey(toEditState(m))).toBe(empty);
    m = undo(m);
    expect(stateKey(toEditState(m))).toBe(edited);
    // 새로고침: 저장된 EditState에서 모델 복원
    const r = initModel(orig, toEditState(m));
    expect(stateKey(toEditState(r))).toBe(edited);
    let u = r;
    while (canUndo(u)) u = undo(u);
    expect(stateKey(toEditState(u))).toBe(empty);
  });
});
