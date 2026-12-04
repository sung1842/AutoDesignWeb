// S09 토큰 키트 생성(05g, ASM-159): 선택지(editOptions)의 값마다 deriveTokens를 돌려 tokenSet 최상위 그룹별
// 의존 L2 키를 찾고(한 키씩 바꿔 보는 섭동), 그룹마다 의존 키 값 조합 전부의 그룹 값을 표로 만든다.
// 병합 결과 = deriveTokens(l2)는 edit-kit.test가 허용 조합 전부에서 확인한다.
import {
  deriveTokens,
  presetOfType,
  type DesignData,
  type DesignSpec,
} from "@tastefit/design-spec";
import { EditStateSchema, type EditState } from "@tastefit/api-contract";
import type { Tree } from "../lib/edit-apply";
import { kitKey, type TokenKit } from "../lib/edit-kit";
import { clientPreview, type CompileKit } from "../lib/edit-preview";
import { DESIGN, textColsOf, tokenContrast } from "./edit";
import { ensureFonts } from "./static-assets";
import type { EditOptions } from "./edit-options";

type Obj = Record<string, unknown>;

/** 편집기가 내놓는 L2 키별 값 목록(비활성 제외, 현재 값 포함). */
export function kitValues(o: EditOptions, l2: Record<string, string>): Record<string, string[]> {
  const out: Record<string, string[]> = {
    "type.pairing_id": o.pairings.map((p) => p.id),
    "color.palette_id": o.palettes.map((p) => p.id),
  };
  for (const [k, steps] of Object.entries(o.steps))
    out[k] = steps.filter((s) => !s.disabled).map((s) => s.value);
  for (const [k, vs] of Object.entries(out)) {
    const cur = l2[k];
    if (cur !== undefined && !vs.includes(cur)) vs.unshift(cur);
  }
  return out;
}

function product(keys: string[], values: Record<string, string[]>): Record<string, string>[] {
  let acc: Record<string, string>[] = [{}];
  for (const k of keys) acc = acc.flatMap((a) => (values[k] ?? []).map((v) => ({ ...a, [k]: v })));
  return acc;
}

export function buildTokenKit(
  spec: DesignSpec,
  o: EditOptions,
  data: DesignData = DESIGN(),
): TokenKit {
  const l2: Record<string, string> = Object.fromEntries(
    Object.entries(spec.l2).map(([k, v]) => [k, String(v)]),
  );
  const presetId = presetOfType(spec.type_id, data).id;
  const brand = spec.brand_color?.hex_in ? { hex: spec.brand_color.hex_in } : null;
  const memo = new Map<string, Obj>();
  const tok = (x: Record<string, string>): Obj => {
    const id = JSON.stringify(Object.entries(x).sort());
    let t = memo.get(id);
    if (!t) {
      t = deriveTokens({ presetId, l2: x, brand }, data).tokenSet as Obj;
      memo.set(id, t);
    }
    return t;
  };
  const base = tok(l2);
  const values = kitValues(o, l2);
  const deps = new Map<string, Set<string>>();
  for (const [k, vs] of Object.entries(values))
    for (const v of vs) {
      if (v === l2[k]) continue;
      const t = tok({ ...l2, [k]: v });
      for (const g of Object.keys({ ...base, ...t }))
        if (JSON.stringify(base[g]) !== JSON.stringify(t[g]))
          deps.set(g, (deps.get(g) ?? new Set()).add(k));
    }
  const groups: TokenKit["groups"] = {};
  for (const [g, ks] of deps) {
    const keys = [...ks].sort();
    const table: Obj = {};
    for (const combo of product(keys, values)) {
      const x = { ...l2, ...combo };
      table[kitKey(keys, x)] = tok(x)[g];
    }
    groups[g] = { keys, table };
  }
  const contrast: Record<string, string[]> = {};
  const color = groups.color;
  if (color)
    for (const [key, val] of Object.entries(color.table))
      contrast[key] = tokenContrast({ ...base, color: val });
  return { l2, base, groups, contrast };
}

/** 브라우저 컴파일 키트(05g3, ASM-160): v1 명세·트리·tokens + 렌더 데이터(DataLike 필드만). 서체 서브셋은
 *  v1과 "한 키만 바꾼" 조합 전부를 미리 만든다(섹션 순서·스타일만 바꾸면 글자 집합이 같아 파일명이 같다).
 *  글자가 바뀌는 텍스트 편집·여러 키 조합은 디바운스 서버 확인(previewEdit → ensureFonts)이 채운다. */
export function buildCompileKit(
  spec: DesignSpec,
  v1: { tokens: unknown; layout_tree: unknown },
  kit: TokenKit,
  o: EditOptions,
  webOrigin: string,
  data: DesignData = DESIGN(),
): CompileKit {
  const d = data as unknown as {
    blocks: {
      id: string;
      default_heading_ko?: string | null;
      slots?: { id: string; textRoles?: string[] }[];
    }[];
    textRoles: NonNullable<CompileKit["data"]["textRoles"]>;
    pairingsFull: NonNullable<CompileKit["data"]["pairingsFull"]>;
    fonts: NonNullable<CompileKit["data"]["fonts"]>;
    images: NonNullable<CompileKit["data"]["images"]>;
  };
  const ck: CompileKit = {
    spec: spec as unknown as CompileKit["spec"],
    tree: v1.layout_tree as Tree,
    tokens: v1.tokens as Record<string, unknown>,
    webOrigin,
    fontHashes: [],
    textCols: textColsOf(data),
    data: {
      blocks: d.blocks.map((b) => ({
        id: b.id,
        default_heading_ko: b.default_heading_ko ?? null,
        slots: (b.slots ?? []).map((s) => ({ id: s.id, textRoles: s.textRoles ?? [] })),
      })),
      textRoles: d.textRoles,
      pairingsFull: d.pairingsFull,
      fonts: d.fonts,
      images: d.images.map((m) => ({
        id: m.id,
        path: m.path,
        width: m.width,
        height: m.height,
        focalPoint: m.focalPoint,
        altKo: m.altKo,
      })),
    },
  };
  const es0 = EditStateSchema.parse({});
  const seen = new Set<string>();
  const ensure = (l2: Record<string, string>): void => {
    const p = clientPreview(ck, kit, { ...es0, l2 } as EditState);
    if (!p || seen.has(p.fonts.hash)) return;
    seen.add(p.fonts.hash);
    ensureFonts(p.fonts);
  };
  ensure({});
  for (const [k, vs] of Object.entries(kitValues(o, kit.l2)))
    for (const v of vs) if (v !== kit.l2[k]) ensure({ [k]: v });
  ck.fontHashes = [...seen].sort();
  return ck;
}
