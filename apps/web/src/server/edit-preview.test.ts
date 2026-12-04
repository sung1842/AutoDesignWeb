import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { EditStateSchema, type EditState } from "@tastefit/api-contract";
import { loadDesignData, standardTree, type DesignSpec } from "@tastefit/design-spec";
import { clientPreview } from "../lib/edit-preview";
import { buildCompileKit, buildTokenKit } from "./edit-kit";
import { editOptions, previewEdit } from "./edit-options";

const ROOT = join(import.meta.dirname, "../../../..");
const data = loadDesignData(ROOT);
const WEB = "http://localhost:3000";
const empty = EditStateSchema.parse({});
const CASES: [string, "saas" | "portfolio" | "local_business"][] = [
  ["T1", "saas"],
  ["T4", "portfolio"],
  ["T7", "local_business"],
];

describe("S09 브라우저 미리보기(05g3, ASM-160): clientPreview html = 서버 previewEdit html", () => {
  for (const [typeId, purpose] of CASES)
    it(`${typeId}·${purpose}: 스타일·팔레트·서체·섹션 순서·숨김·텍스트·이미지 조작`, () => {
      const { spec, tree } = standardTree(typeId, purpose, data);
      const s = spec as DesignSpec;
      const o = editOptions(s, tree, data);
      const v1 = { tokens: s.tokens, layout_tree: tree };
      const kit = buildTokenKit(s, o, data);
      const ck = buildCompileKit(s, v1, kit, o, WEB, data);
      const states: EditState[] = [empty];
      for (const [k, steps] of Object.entries(o.steps)) {
        const alt = steps.find(
          (x) => !x.disabled && x.value !== o.original[k as keyof typeof o.original],
        );
        if (alt) states.push({ ...empty, l2: { [k]: alt.value } });
      }
      const pal = o.palettes[1];
      if (pal) states.push({ ...empty, l2: { "color.palette_id": pal.id } });
      const pair = o.pairings[1];
      if (pair) states.push({ ...empty, l2: { "type.pairing_id": pair.id } });
      const ids = o.sections.map((x) => x.id);
      if (ids.length >= 3) {
        const order = [...ids];
        [order[1], order[2]] = [order[2] as string, order[1] as string];
        states.push({ ...empty, sections: { order } });
      }
      const hid = o.sections.find((x) => x.hideable);
      if (hid) states.push({ ...empty, sections: { hidden: [hid.id] } });
      const txt = o.texts[0];
      if (txt) states.push({ ...empty, texts: { [txt.path]: "새 머리말 테스트" } });
      const img = o.images.find((x) => x.candidates.some((c) => c !== x.current));
      if (img)
        states.push({
          ...empty,
          images: { [img.path]: img.candidates.find((c) => c !== img.current) as string },
        });
      expect(states.length).toBeGreaterThanOrEqual(6);
      for (const es of states) {
        const want = previewEdit(s, v1, es, { name: "" }, WEB, data);
        const got = clientPreview(ck, kit, es);
        expect(got, JSON.stringify(es)).not.toBeNull();
        expect(got?.html === want.html, JSON.stringify(es)).toBe(true);
        expect(got?.contrast, JSON.stringify(es)).toEqual(want.contrast);
      }
      // 키트는 직렬화 가능(RSC props) — JSON 왕복 뒤에도 같은 결과
      const ck2 = JSON.parse(JSON.stringify(ck)) as typeof ck;
      expect(clientPreview(ck2, kit, states[1] ?? empty)?.html).toBe(
        clientPreview(ck, kit, states[1] ?? empty)?.html,
      );
    });
});

describe("S09 컴파일 키트 서체 준비(05g3)", () => {
  it("v1·한 키 변경 조합의 서체 계획 해시가 fontHashes에 있고, 텍스트 편집은 밖일 수 있다", () => {
    const { spec, tree } = standardTree("T1", "saas", data);
    const s = spec as DesignSpec;
    const o = editOptions(s, tree, data);
    const kit = buildTokenKit(s, o, data);
    const ck = buildCompileKit(s, { tokens: s.tokens, layout_tree: tree }, kit, o, WEB, data);
    const h0 = clientPreview(ck, kit, empty)?.fonts.hash ?? "";
    expect(ck.fontHashes).toContain(h0);
    const pair = o.pairings[1];
    if (pair) {
      const h = clientPreview(ck, kit, { ...empty, l2: { "type.pairing_id": pair.id } })?.fonts
        .hash;
      expect(ck.fontHashes).toContain(h);
    }
    const txt = o.texts[0];
    if (txt) {
      const h = clientPreview(ck, kit, { ...empty, texts: { [txt.path]: "뷁뛟" } })?.fonts.hash;
      expect(ck.fontHashes).not.toContain(h);
    }
  });
});

describe("S09 헤드라인 줄 예산(T-30, ASM-164): role_overrides 하향·복원·경고, 브라우저 = 서버", () => {
  for (const [typeId, purpose] of CASES)
    it(`${typeId}·${purpose}: 짧은 제목 = v1 단계, 긴 제목 = 1단 하향, 아주 긴 제목 = 경고`, () => {
      const { spec, tree } = standardTree(typeId, purpose, data);
      const s = spec as DesignSpec;
      const o = editOptions(s, tree, data);
      const v1 = { tokens: s.tokens, layout_tree: tree };
      const kit = buildTokenKit(s, o, data);
      const ck = buildCompileKit(s, v1, kit, o, WEB, data);
      const t = tree as unknown as {
        sections: { id: string; block: string; role_overrides?: Record<string, string> }[];
      };
      const hero = t.sections.find((x) => x.block === "hero");
      if (!hero) return;
      const path = `slots.${hero.id}.headline`;
      const at = (text: string) => {
        const es: EditState = { ...empty, texts: { [path]: text } };
        const want = previewEdit(s, v1, es, { name: "" }, WEB, data);
        const got = clientPreview(ck, kit, es);
        expect(got?.html === want.html, text).toBe(true);
        expect(got?.headlineWarn, text).toEqual(want.headlineWarn);
        const step = /<h1[^>]*data-step="([^"]+)"/.exec(want.html)?.[1] ?? null;
        return { step, warn: want.headlineWarn };
      };
      const short = at("짧은 제목");
      expect(short.step).toBe(hero.role_overrides?.headline ?? null);
      expect(short.warn).toEqual([]);
      const long = at("가".repeat(24));
      const lower = long.step;
      // 24자: 기본 단계 예산을 넘으면 1단 하향(t-display→t-1, t-1→t-2), 넘지 않으면 v1 값 유지
      expect([hero.role_overrides?.headline ?? null, "t-1", "t-2"]).toContain(lower);
      const huge = at("가나다라마바사 ".repeat(20).trim());
      expect(huge.warn.length).toBe(1);
      expect(huge.warn[0]?.lines ?? 0).toBeGreaterThan(2);
    });
});
