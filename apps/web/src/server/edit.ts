// 편집 적용 공통 로직(R-17): 저장 게이트(saveVersion)와 편집 미리보기(previewEdit)가 같은 함수로 EditState를 v1에 적용한다.
// mockups.ts에서 옮김(M6-05a, ASM-148). 렌더 없이 판정하는 저장 게이트 규칙은 D-0623.
import type { EditState } from "@tastefit/api-contract";
import {
  applyTree,
  textsOf,
  type HeadlineWarn,
  type Tree,
  type Violation,
} from "../lib/edit-apply";
export * from "../lib/edit-apply";
import { judgeAbuse } from "@tastefit/compliance";
import { findRepoRoot, thresholdNumber } from "@tastefit/config";
import {
  deriveTokens,
  inFeasible,
  loadDesignData,
  presetOfType,
  ratio2,
  type DesignData,
  type DesignSpec,
} from "@tastefit/design-spec";
import { treeLint } from "@tastefit/linter";
import { GATE_FNS } from "@tastefit/scoring";

/** 렌더 없이 판정하는 저장 게이트(D-0623). 실패 ID는 `GATE_FAILED:<id>`(R-13). */
export const DESIGN = (): DesignData => (DESIGN_DATA ??= loadDesignData(findRepoRoot()));
let DESIGN_DATA: DesignData | null = null;

/** 토큰 쌍 대비(4.15.2 저장 시 토큰 대비 검사, 03장 3.1.3 본문 쌍). */
export function tokenContrast(tokens: Record<string, unknown>): string[] {
  const color = (tokens.color ?? {}) as Record<string, { $value?: { hex?: string } }>;
  const hex = (n: string) => color[n]?.$value?.hex ?? "";
  const body = thresholdNumber("generation.contrastBodyMin");
  const pairs: [string, string][] = [
    ["fg", "bg"],
    ["fg", "surface"],
    ["fg-muted", "bg"],
    ["on-primary", "primary"],
    ["fg-inverse", "surface-inverse"],
  ];
  return pairs
    .filter(([a, b]) => hex(a) && hex(b) && ratio2(hex(a), hex(b)) < body)
    .map(([a, b]) => `${a}/${b}`);
}

export interface AppliedEdit {
  l2: DesignSpec["l2"];
  tokens: Record<string, unknown>;
  tree: Tree;
  violations: Violation[];
  headlineWarn: HeadlineWarn[];
}

/** blocks.json variant → text_cols(헤드라인 줄 예산 T-30). */
export function textColsOf(data: DesignData): Record<string, { lg: number; base: number }> {
  const out: Record<string, { lg: number; base: number }> = {};
  for (const b of data.blocks as unknown as {
    variants?: { id: string; text_cols?: { lg: number; base: number } }[];
  }[])
    for (const v of b.variants ?? []) if (v.text_cols) out[v.id] = v.text_cols;
  return out;
}

/** EditState → v1 스냅샷(tokens·layout_tree)에 적용하고 저장 게이트(G-01·02·09·10·12·13)를 판정한다. */
export function applyEdit(
  spec: DesignSpec,
  v1: { tokens: unknown; layout_tree: unknown },
  es: EditState,
  brand: { name?: string },
): AppliedEdit {
  const violations: Violation[] = [];

  // ① L2: 4.15.1 선택지(프리셋 허용·상충·용도 금지) 밖이면 G-12 명세 무결성
  const data = DESIGN();
  const l2: DesignSpec["l2"] = { ...spec.l2 };
  for (const [k, v] of Object.entries(es.l2)) if (v !== undefined) l2[k] = String(v);
  let tokens = v1.tokens as Record<string, unknown>;
  if (Object.keys(es.l2).length) {
    const ok = inFeasible(
      l2,
      { typeId: spec.type_id, purpose: spec.purpose, signatureId: spec.signature?.id },
      data,
    );
    if (!ok) violations.push({ gateId: "G-12", reason: "edit_out_of_range" });
    else {
      const preset = presetOfType(spec.type_id, data);
      tokens = deriveTokens(
        {
          presetId: preset.id,
          l2,
          // 생성 때와 같은 입력(명세의 브랜드 색 기록, 3.13)으로 다시 만든다(G-12 일치)
          brand: spec.brand_color?.hex_in ? { hex: spec.brand_color.hex_in } : null,
        },
        data,
      ).tokenSet;
      for (const pair of tokenContrast(tokens))
        violations.push({ gateId: "G-02", value: pair, reason: "contrast" });
    }
  }
  // ② 트리: 섹션·텍스트·이미지
  const t = applyTree(v1.layout_tree as Tree, es, { tokens, textCols: textColsOf(data) });
  violations.push(...t.violations);
  const g01 = GATE_FNS["G-01"]?.({ spec: { ...spec, l2 }, tree: t.tree });
  if (g01 && !g01.pass) violations.push({ gateId: "G-01", reason: g01.violations.join("; ") });
  const g09 = GATE_FNS["G-09"]?.({ lint: treeLint({ ...spec, l2 }, t.tree) });
  if (g09 && !g09.pass) violations.push({ gateId: "G-09", reason: g09.violations.join("; ") });
  const where = (blk: string): string[] =>
    blk === "footer"
      ? textsOf(t.tree.footer)
      : textsOf(t.tree.sections.filter((s) => s.block === blk));
  // nav 워드마크는 렌더러가 브랜드명으로 그린다(트리에 편집 슬롯 없음) → 정적 판정은 hero·footer 텍스트만 본다
  const g10 = GATE_FNS["G-10"]?.({
    brandName: brand.name ?? "",
    nav: [brand.name ?? ""],
    hero: where("hero"),
    footer: where("footer"),
  });
  if (g10 && !g10.pass) violations.push({ gateId: "G-10", reason: g10.violations.join("; ") });
  // ③ 편집 텍스트 슬롯 남용 판정(08장 8.9.2, S-24)
  for (const a of judgeAbuse(t.edited))
    violations.push({ gateId: "G-13", value: a.term, reason: a.reason });

  return { l2, tokens, tree: t.tree, violations, headlineWarn: t.headlineWarn };
}
