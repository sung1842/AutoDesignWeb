import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { loadDesignData, standardTree } from "@tastefit/design-spec";
import type { DesignSpec } from "@tastefit/design-spec";
import { editOptions, previewEdit } from "./edit-options.js";

const ROOT = join(import.meta.dirname, "../../../..");
const data = loadDesignData(ROOT);
const WEB = "http://127.0.0.1:3000";
const empty = { l2: {}, sections: {}, texts: {}, images: {}, ops: [] };

describe("S09 편집 선택지(04장 4.15.1, ASM-148)", () => {
  for (const [typeId, purpose] of [
    ["T1", "saas"],
    ["T3", "portfolio"],
    ["T6", "local_business"],
  ] as const) {
    it(`${typeId}·${purpose}: 후보 상한·현재 첫 카드·스텝 4/3/3/3·숨김 불가 이유`, () => {
      const { spec, tree } = standardTree(typeId, purpose, data);
      const o = editOptions(spec as DesignSpec, tree, data);
      expect(o.pairings[0]?.id).toBe(o.original["type.pairing_id"]);
      expect(o.pairings.length).toBeLessThanOrEqual(5);
      expect(o.palettes[0]?.id).toBe(o.original["color.palette_id"]);
      expect(o.palettes.length).toBeLessThanOrEqual(4);
      expect(o.palettes[0]?.chips.length).toBeGreaterThanOrEqual(3);
      expect(o.steps["shape.radius_family"]).toHaveLength(4);
      expect(o.steps["space.density"]).toHaveLength(3);
      expect(o.steps["depth.shadow_level"]).toHaveLength(3);
      // 현재 값은 항상 활성
      const cur = o.steps["shape.radius_family"].find(
        (s) => s.value === o.original["shape.radius_family"],
      );
      expect(cur?.disabled).toBe(false);
      const hero = o.sections.find((s) => s.block === "hero");
      expect(hero?.hideable).toBe(false);
      for (const s of o.sections) expect(s.variants.length).toBeLessThanOrEqual(3);
      expect(o.texts.length).toBeGreaterThan(0);
      for (const i of o.images) expect(i.candidates.length).toBeLessThanOrEqual(6);
    });
  }

  it("미리보기: CSP meta가 head 첫 요소, 스크립트 0, 후보 조작 결과 대비 위반 0", () => {
    const { spec, tree } = standardTree("T1", "saas", data);
    const s = spec as DesignSpec;
    const o = editOptions(s, tree, data);
    const v1 = { tokens: s.tokens, layout_tree: tree };
    const p0 = previewEdit(s, v1, empty, { name: "" }, WEB, data);
    expect(p0.html).toMatch(
      /^<!doctype html>[\s\S]*<head><meta http-equiv="Content-Security-Policy"/i,
    );
    expect(p0.html).not.toMatch(/<script/i);
    for (const pal of o.palettes.slice(1)) {
      const p = previewEdit(
        s,
        v1,
        { ...empty, l2: { "color.palette_id": pal.id } },
        { name: "" },
        WEB,
        data,
      );
      expect(p.contrast).toEqual([]);
    }
  });

  it("미리보기 서버 계산 p95 ≤ perf.editStyleP95Ms의 절반(스타일 조작 20회)", () => {
    const { spec, tree } = standardTree("T1", "saas", data);
    const s = spec as DesignSpec;
    const v1 = { tokens: s.tokens, layout_tree: tree };
    const lat: number[] = [];
    for (let i = 0; i < 20; i += 1) {
      const t0 = performance.now();
      previewEdit(
        s,
        v1,
        { ...empty, l2: { "depth.shadow_level": i % 3 } },
        { name: "" },
        WEB,
        data,
      );
      lat.push(performance.now() - t0);
    }
    lat.sort((a, b) => a - b);
    expect(lat[Math.ceil(lat.length * 0.95) - 1]).toBeLessThan(100);
  });

  it("목록 항목 둘째 줄(.sub) 편집이 미리보기에 반영되고 선택지에 경로가 있다", () => {
    const { spec, tree } = standardTree("T1", "saas", data);
    const s = spec as DesignSpec;
    const o = editOptions(s, tree, data);
    const sub = o.texts.find((t) => /\.\d+\.sub$/.test(t.path));
    expect(sub).toBeDefined();
    const p = previewEdit(
      s,
      { tokens: s.tokens, layout_tree: tree },
      { ...empty, texts: { [sub?.path ?? ""]: "편집한 둘째 줄 문장" } },
      { name: "" },
      WEB,
      data,
    );
    expect(p.html).toContain("편집한 둘째 줄 문장");
    expect(p.violations.filter((v) => v.gateId === "G-01")).toEqual([]);
  });
});

describe("S09 다른 문구(1.8.4 덱 대안)", () => {
  it("단일 문구 슬롯은 같은 덱 키의 다른 옵션을, 목록 항목·덱 없음은 빈 목록", () => {
    const { spec, tree } = standardTree("T1", "saas", data);
    const s = spec as DesignSpec;
    const plain = editOptions(s, tree, data);
    expect(plain.texts.every((x) => x.alternatives.length === 0)).toBe(true);
    const hero = (
      tree as unknown as { sections: { block: string; slots: Record<string, unknown> }[] }
    ).sections.find((x) => x.block === "hero");
    const ref = (hero?.slots.headline as { copy: { deck_ref: string } }).copy.deck_ref;
    const key = /^deck:([a-z_.]+)#/.exec(ref)?.[1] ?? "";
    const deck = { [key]: ["첫째 문구", "둘째 문구", "셋째 문구"] };
    const o = editOptions(s, tree, data, deck);
    const slot = o.texts.find((x) => x.path.endsWith(".headline"));
    const idx = Number(/#(\d)$/.exec(ref)?.[1] ?? 0);
    expect(slot?.alternatives).toEqual((deck[key] ?? []).filter((_, j) => j !== idx));
    expect(
      o.texts
        .filter((x) => /\.\d+(\.sub)?$/.test(x.path))
        .every((x) => x.alternatives.length === 0),
    ).toBe(true);
  });
});
