// S09 편집 트리 적용(01장 1.8.6, 04장 4.15.1): EditState의 섹션·텍스트·이미지를 v1 트리에 적용한다.
// 서버 저장 게이트(applyEdit)와 브라우저 미리보기가 같은 함수를 쓴다(R-17). fs·임계값 의존 없음(클라이언트 번들 안전, 05g·ASM-159).
import type { EditState } from "@tastefit/api-contract";

export type SaveGateId = "G-01" | "G-02" | "G-09" | "G-10" | "G-12" | "G-13";
export interface Violation {
  gateId: SaveGateId;
  slotId?: string;
  value?: string;
  reason?: string;
}

export type Slot = Record<string, unknown>;
export interface Section {
  id: string;
  block: string;
  variant: string;
  hidden?: boolean;
  slots: Record<string, Slot>;
}
export interface Tree {
  nav?: { variant: string; slots: Record<string, Slot> };
  sections: Section[];
  footer?: { variant: string; slots: Record<string, Slot> };
  [k: string]: unknown;
}

/** 텍스트 잎 참조(값 읽기·쓰기). `sub`는 목록 항목의 둘째 줄(copy.sub). */
export interface TextRef {
  text: string;
  set(v: string): void;
}
/**
 * 슬롯 값의 표시 텍스트(copy.text·link.label.text, 목록 `{list:[…]}`·배열은 인덱스로 고른다).
 * sub = 목록 항목 copy.sub(경로 끝 `.sub`, ASM-148).
 */
export function textNodeOf(slot: unknown, index: number | null, sub = false): TextRef | null {
  const list = Array.isArray(slot)
    ? slot
    : Array.isArray((slot as { list?: unknown } | null)?.list)
      ? (slot as { list: unknown[] }).list
      : null;
  const v = list ? list[index ?? 0] : slot;
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const copy = (o.copy ?? (o.link as Record<string, unknown> | undefined)?.label) as
    { text?: unknown; copy?: { text?: unknown } } | undefined;
  const leaf = (copy && "copy" in copy ? copy.copy : copy) as Record<string, unknown> | undefined;
  const key = sub ? "sub" : "text";
  if (!leaf || typeof leaf[key] !== "string") return null;
  return {
    text: leaf[key] as string,
    set: (x: string) => {
      leaf[key] = x;
    },
  };
}

/** EditState → v1 트리 사본에 적용. 경로가 트리에 없으면 G-01 위반. */
export function applyTree(
  v1: Tree,
  es: EditState,
): { tree: Tree; violations: Violation[]; edited: string[] } {
  const tree = JSON.parse(JSON.stringify(v1)) as Tree;
  const violations: Violation[] = [];
  const edited: string[] = [];
  const byId = new Map(tree.sections.map((s) => [s.id, s]));
  const fixed = new Set(["hero"]);
  if (es.sections.order) {
    const ids = tree.sections.map((s) => s.id);
    const same =
      es.sections.order.length === ids.length && es.sections.order.every((x) => byId.has(x));
    if (!same || es.sections.order[0] !== ids[0])
      violations.push({ gateId: "G-01", reason: "section_order" });
    else tree.sections = es.sections.order.map((x) => byId.get(x) as Section);
  }
  for (const id of es.sections.hidden ?? []) {
    const s = byId.get(id);
    if (!s || fixed.has(s.block)) violations.push({ gateId: "G-01", slotId: id, reason: "hide" });
    else s.hidden = true;
  }
  for (const [id, variant] of Object.entries(es.sections.variants ?? {})) {
    const s = byId.get(id);
    if (!s) violations.push({ gateId: "G-01", slotId: id, reason: "variant" });
    else s.variant = variant;
  }
  const slotOf = (path: string): { node: TextRef | null; holder: Slot | null } => {
    const parts = path.split(".");
    const sub = parts.length === 5 && parts[4] === "sub";
    if (sub) parts.pop();
    const [, sec = "", slot = "", idx] = parts;
    const owner =
      sec === "nav" ? tree.nav : sec === "footer" ? tree.footer : (byId.get(sec) ?? null);
    const raw = owner?.slots?.[slot];
    return {
      node: textNodeOf(raw, idx === undefined ? null : Number(idx), sub),
      holder: (raw ?? null) as Slot | null,
    };
  };
  for (const [path, text] of Object.entries(es.texts)) {
    const { node } = slotOf(path);
    if (!node) violations.push({ gateId: "G-01", slotId: path, reason: "slot" });
    else {
      const t = text.normalize("NFC");
      node.set(t);
      edited.push(t);
    }
  }
  for (const [path, assetId] of Object.entries(es.images)) {
    const { holder } = slotOf(path);
    const img = (holder as { image?: { asset_id?: string } } | null)?.image;
    if (!img) violations.push({ gateId: "G-01", slotId: path, reason: "image" });
    else img.asset_id = assetId;
  }
  return { tree, violations, edited };
}

/** 슬롯 텍스트 전부(G-10 위치별·G-13 전체). */
export function textsOf(x: unknown, out: string[] = []): string[] {
  if (Array.isArray(x)) for (const v of x) textsOf(v, out);
  else if (x && typeof x === "object")
    for (const [k, v] of Object.entries(x as Record<string, unknown>))
      if (k === "text" && typeof v === "string") out.push(v);
      else textsOf(v, out);
  return out;
}
