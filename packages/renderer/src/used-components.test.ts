import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { loadDesignData, standardTree } from "@tastefit/design-spec";
import { compilePage, renderUsedComponents } from "./index.js";

const data = loadDesignData(join(import.meta.dirname, "../../.."));

describe("styleguide 사용 컴포넌트 샘플(M6-02d2, ASM-162)", () => {
  for (const [t, p] of [
    ["T1", "saas"],
    ["T7", "local_business"],
  ] as const)
    it(`${t}·${p}: 쓰인 버튼 variant만 × 상태 전부, 서체 파일·스크립트·외부 참조 0`, () => {
      const { spec, tree } = standardTree(t, p, data);
      const { html } = compilePage(spec, tree, data);
      const r = renderUsedComponents(spec, data, html);
      expect(r).not.toBeNull();
      const cases = r?.cases ?? [];
      const used = ["primary", "secondary", "ghost"].filter((v) =>
        html.includes(`tf-button--${v}`),
      );
      expect(used.length).toBeGreaterThan(0);
      for (const v of ["primary", "secondary", "ghost"]) {
        const n = cases.filter((c) => c.startsWith(`C01.${v}.`)).length;
        expect(n, v).toBe(used.includes(v) ? 5 : 0);
      }
      expect(cases.every((c) => /^C0[1-7]\./.test(c))).toBe(true);
      const doc = r?.html ?? "";
      // 대체 서체(local())만 허용, 서체 파일(/fonts/·url()) 0
      expect(doc).not.toMatch(/\/fonts\/|url\(|<script/i);
      expect(doc.match(/(src|href)\s*=\s*["']?(https?:)?\/\//gi) ?? []).toEqual([]);
    });
});
