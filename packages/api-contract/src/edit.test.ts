import { describe, expect, it } from "vitest";
import { EditStateSchema, VersionSaveReqSchema } from "./edit.js";

describe("EditState(01장 1.8.6, ASM-138)", () => {
  it("빈 상태 = v1 그대로, 기본값 채움", () => {
    expect(EditStateSchema.parse({})).toEqual({
      l2: {},
      sections: {},
      texts: {},
      images: {},
      ops: [],
    });
  });
  it("4.15.1 선택지 밖 값·연속 수치는 거부(AC-04-31)", () => {
    expect(EditStateSchema.safeParse({ l2: { "shape.radius_family": "round" } }).success).toBe(
      true,
    );
    expect(EditStateSchema.safeParse({ l2: { "shape.radius_family": "huge" } }).success).toBe(
      false,
    );
    expect(EditStateSchema.safeParse({ l2: { "depth.shadow_level": 1.5 } }).success).toBe(false);
    expect(EditStateSchema.safeParse({ l2: { "depth.shadow_level": 3 } }).success).toBe(false);
    expect(EditStateSchema.safeParse({ l2: { "type.scale_ratio": 1.3 } }).success).toBe(false);
    expect(EditStateSchema.safeParse({ l2: { "space.gap": "x" } }).success).toBe(false);
  });
  it("텍스트 슬롯 경로·op 수 상한 50", () => {
    expect(
      EditStateSchema.safeParse({ texts: { "slots.hero.primaryCta": "예약하기" } }).success,
    ).toBe(true);
    expect(EditStateSchema.safeParse({ texts: { "hero.headline": "x" } }).success).toBe(false);
    const op = (i: number) => ({
      opId: `o${i}`,
      kind: "step",
      path: "space.density",
      before: "regular",
      after: "airy",
      ts: "2026-12-03T00:00:00.000Z",
    });
    const ops = (n: number) => Array.from({ length: n }, (_, i) => op(i));
    expect(EditStateSchema.safeParse({ ops: ops(50) }).success).toBe(true);
    expect(EditStateSchema.safeParse({ ops: ops(51) }).success).toBe(false);
  });
  it("버전 저장 요청 trigger 4종", () => {
    const base = { baseVersionId: "00000000-0000-4000-8000-000000000000", editState: {} };
    expect(VersionSaveReqSchema.safeParse({ ...base, trigger: "pre_share" }).success).toBe(true);
    expect(VersionSaveReqSchema.safeParse({ ...base, trigger: "select" }).success).toBe(false);
  });
});
