// S09 토큰 키트 생성(05g, ASM-159): 선택지(editOptions)의 값마다 deriveTokens를 돌려 tokenSet 최상위 그룹별
// 의존 L2 키를 찾고(한 키씩 바꿔 보는 섭동), 그룹마다 의존 키 값 조합 전부의 그룹 값을 표로 만든다.
// 병합 결과 = deriveTokens(l2)는 edit-kit.test가 허용 조합 전부에서 확인한다.
import {
  deriveTokens,
  presetOfType,
  type DesignData,
  type DesignSpec,
} from "@tastefit/design-spec";
import { kitKey, type TokenKit } from "../lib/edit-kit";
import { DESIGN, tokenContrast } from "./edit";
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
