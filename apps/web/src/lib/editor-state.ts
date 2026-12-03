// S09 편집 상태 모델(01장 1.8.6, 04장 4.15.3): op 기록·undo/redo 최근 50·처음 상태로. 순수 함수, 브라우저·서버 공용.
// 상태는 "경로 → 값" 평면 맵으로 들고, v1(선택 시점) 값과 같은 항목은 EditState에서 뺀다(undo 50회 → 원본 해시 동일, AC-01-37).
// 새로고침 복원: 저장된 EditState 값에서 ops를 before로 거꾸로 풀어 base를 얻는다. reset 이전 op는 되돌릴 수 없다(ASM-149).
import { EDIT_L2_KEYS, EDIT_OPS_MAX, type EditOp, type EditState } from "@tastefit/api-contract";

export type OpValue = EditOp["after"];
type Flat = Record<string, OpValue>;

/** v1 값(선택 시점). 편집 선택지(editOptions)에서 만든다. */
export interface EditOrig {
  l2: Record<string, string>;
  order: string[];
  variants: Record<string, string>;
  texts: Record<string, string>;
  images: Record<string, string>;
}
export interface EditModel {
  orig: EditOrig;
  base: Flat;
  ops: EditOp[];
  redo: EditOp[][];
}
export type OpInput = Pick<EditOp, "kind" | "path" | "after"> & { causedBy?: string };

const ORDER = "sections.order";
const HIDDEN = /^sections\[([a-z][a-z0-9-]*)\]\.hidden$/;
const VARIANT = /^sections\[([a-z][a-z0-9-]*)\]\.variant$/;
/** 평면 키: 텍스트 `T:<slot path>`, 이미지 `I:<slot path>`, 그 밖은 op.path 그대로. */
export function keyOf(op: Pick<EditOp, "kind" | "path">): string {
  if (op.kind === "text") return `T:${op.path}`;
  if (op.path.startsWith("slots.")) return `I:${op.path}`;
  return op.path;
}

function origOf(o: EditOrig, key: string): OpValue {
  if (key === ORDER) return o.order;
  if (key.startsWith("T:")) return o.texts[key.slice(2)] ?? "";
  if (key.startsWith("I:")) return o.images[key.slice(2)] ?? "";
  const h = HIDDEN.exec(key);
  if (h) return false;
  const v = VARIANT.exec(key);
  if (v) return o.variants[v[1] ?? ""] ?? "";
  return o.l2[key] ?? "";
}
const same = (a: OpValue, b: OpValue): boolean => JSON.stringify(a) === JSON.stringify(b);

/** 현재 값(평면 → 없으면 v1). */
export function valueOf(m: EditModel, key: string): OpValue {
  const f = fold(m);
  return key in f ? (f[key] as OpValue) : origOf(m.orig, key);
}

function applyOp(f: Flat, op: EditOp, dir: "after" | "before"): Flat {
  if (op.kind === "reset") return dir === "after" ? {} : f;
  return { ...f, [keyOf(op)]: op[dir] };
}
function fold(m: EditModel): Flat {
  return m.ops.reduce((f, op) => applyOp(f, op, "after"), m.base);
}

/** 저장 EditState → 평면 맵. */
function flatOf(es: EditState): Flat {
  const f: Flat = {};
  for (const [k, v] of Object.entries(es.l2)) if (v !== undefined) f[k] = String(v);
  if (es.sections.order) f[ORDER] = es.sections.order;
  for (const id of es.sections.hidden ?? []) f[`sections[${id}].hidden`] = true;
  for (const [id, v] of Object.entries(es.sections.variants ?? {}))
    f[`sections[${id}].variant`] = v;
  for (const [p, t] of Object.entries(es.texts)) f[`T:${p}`] = t;
  for (const [p, a] of Object.entries(es.images)) f[`I:${p}`] = a;
  return f;
}

/** 저장 버전(있으면)에서 모델을 만든다. */
export function initModel(orig: EditOrig, saved?: EditState | null): EditModel {
  if (!saved) return { orig, base: {}, ops: [], redo: [] };
  const lastReset = saved.ops.map((o) => o.kind).lastIndexOf("reset");
  if (lastReset >= 0)
    // reset 뒤 op만 히스토리로(그 전 상태는 저장값에서 되살릴 수 없다, ASM-149)
    return { orig, base: {}, ops: saved.ops.slice(lastReset + 1), redo: [] };
  let base = flatOf(saved);
  for (const op of [...saved.ops].reverse()) base = applyOp(base, op, "before");
  return { orig, base: prune(orig, base), ops: [...saved.ops], redo: [] };
}

function prune(orig: EditOrig, f: Flat): Flat {
  const out: Flat = {};
  for (const [k, v] of Object.entries(f)) if (!same(v, origOf(orig, k))) out[k] = v;
  return out;
}

/** op 추가(before는 현재 값). 값이 안 바뀌면 그대로. 50 초과분은 base로 접는다. */
export function pushOp(m: EditModel, input: OpInput, opId: string, ts: string): EditModel {
  const key = keyOf(input);
  const before = input.kind === "reset" ? "" : valueOf(m, key);
  if (input.kind !== "reset" && same(before, input.after)) return m;
  if (input.kind === "reset" && Object.keys(prune(m.orig, fold(m))).length === 0) return m;
  const op: EditOp = {
    opId,
    kind: input.kind,
    path: input.path,
    before,
    after: input.after,
    ts,
    ...(input.causedBy ? { causedBy: input.causedBy } : {}),
  };
  let base = m.base;
  let ops = [...m.ops, op];
  while (ops.length > EDIT_OPS_MAX) {
    const first = ops[0] as EditOp;
    base = applyOp(base, first, "after");
    ops = ops.slice(1);
  }
  return { ...m, base, ops, redo: [] };
}

/** 마지막 op 묶음(auto_fix는 원인 op와 함께, 1.8.6). */
function lastGroup(ops: EditOp[]): number {
  let i = ops.length - 1;
  const cause = ops[i]?.kind === "auto_fix" ? ops[i]?.causedBy : undefined;
  if (cause) while (i > 0 && ops[i - 1]?.opId !== cause) i -= 1;
  if (cause && i > 0) i -= 1;
  return Math.max(0, i);
}
export const canUndo = (m: EditModel): boolean => m.ops.length > 0;
export const canRedo = (m: EditModel): boolean => m.redo.length > 0;
export function undo(m: EditModel): EditModel {
  if (!canUndo(m)) return m;
  const at = lastGroup(m.ops);
  return { ...m, ops: m.ops.slice(0, at), redo: [...m.redo, m.ops.slice(at)] };
}
export function redo(m: EditModel): EditModel {
  const g = m.redo[m.redo.length - 1];
  if (!g) return m;
  return { ...m, ops: [...m.ops, ...g], redo: m.redo.slice(0, -1) };
}

/** 모델 → 저장 EditState(v1과 같은 값 제외, ops 최근 50). */
export function toEditState(m: EditModel): EditState {
  const f = prune(m.orig, fold(m));
  const es: EditState = { l2: {}, sections: {}, texts: {}, images: {}, ops: m.ops };
  const hidden: string[] = [];
  const variants: Record<string, string> = {};
  for (const [k, v] of Object.entries(f)) {
    const h = HIDDEN.exec(k);
    const va = VARIANT.exec(k);
    if (k === ORDER) es.sections.order = v as string[];
    else if (h) {
      if (v === true) hidden.push(h[1] ?? "");
    } else if (va) variants[va[1] ?? ""] = String(v);
    else if (k.startsWith("T:")) es.texts[k.slice(2)] = String(v);
    else if (k.startsWith("I:")) es.images[k.slice(2)] = String(v);
    else if ((EDIT_L2_KEYS as string[]).includes(k))
      (es.l2 as Record<string, string | number>)[k] =
        k === "depth.shadow_level" ? Number(v) : String(v);
  }
  if (hidden.length) es.sections.hidden = hidden.sort();
  if (Object.keys(variants).length) es.sections.variants = variants;
  return es;
}

/** 상태 해시 입력(값만, ops 제외·키 정렬). AC-01-37 비교용. */
export function stateKey(es: EditState): string {
  const sort = (x: unknown): unknown =>
    Array.isArray(x)
      ? x.map(sort)
      : x && typeof x === "object"
        ? Object.fromEntries(
            Object.entries(x as Record<string, unknown>)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, v]) => [k, sort(v)]),
          )
        : x;
  return JSON.stringify(sort({ ...es, ops: undefined }));
}
