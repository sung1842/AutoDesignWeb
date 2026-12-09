// S09 편집기 선택지(04장 4.15.1)와 미리보기 컴파일(4.15.2 조작 직후 검사). M6-05a, ASM-148.
// 선택지는 v1(선택 시점) 명세·트리에서 계산해 고정한다. 미리보기는 저장 게이트와 같은 applyEdit을 쓴다(R-17 일치).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EDIT_L2_KEYS, type EditL2Key, type EditState } from "@tastefit/api-contract";
import { thresholdNumber } from "@tastefit/config";
import {
  deckAlternatives,
  deriveTokens,
  editChoices,
  inFeasible,
  presetOfType,
  snapObjective,
  type Deck,
  type DesignData,
  type DesignSpec,
} from "@tastefit/design-spec";
import { compilePage, editCsp } from "@tastefit/renderer";
import { harmonyScore, loadHarmony } from "@tastefit/scoring";
import { colorName } from "@tastefit/taxonomy";
import {
  DESIGN,
  applyEdit,
  textNodeOf,
  tokenContrast,
  type HeadlineWarn,
  type Tree,
  type Violation,
} from "./edit";
import { ensureFonts } from "./static-assets";

export interface StepOption {
  value: string;
  disabled: boolean;
}
export interface PairingCard {
  id: string;
  nameKo: string;
  headingFamily: string;
  bodyFamily: string;
}
export interface PaletteCard {
  id: string;
  chips: { hex: string; name: string; brand: boolean }[];
}
export interface SectionRow {
  id: string;
  block: string;
  nameKo: string;
  variant: string;
  fixed: boolean;
  hideable: boolean;
  hideReason: string | null;
  variants: string[];
}
export interface TextSlot {
  path: string;
  sectionId: string;
  sectionNameKo: string;
  slotLabel: string;
  maxLength: number;
  value: string;
  example: boolean;
  /** "다른 문구" 덱 대안(단일 문구 슬롯의 같은 덱 키 다른 옵션, 1.8.4). */
  alternatives: string[];
}
export interface ImageSlot {
  path: string;
  sectionNameKo: string;
  current: string;
  candidates: string[];
}
export interface EditOptions {
  original: Record<EditL2Key, string>;
  steps: Record<
    "shape.radius_family" | "space.density" | "depth.shadow_level" | "type.scale_ratio",
    StepOption[]
  >;
  pairings: PairingCard[];
  palettes: PaletteCard[];
  sections: SectionRow[];
  texts: TextSlot[];
  images: ImageSlot[];
  brandColor: boolean;
}

/** 01장 1.8.3 스텝 순서(값 → 표시 순서 고정). */
const STEP_ORDER = {
  "shape.radius_family": ["sharp", "soft", "round", "pill"],
  "space.density": ["compact", "regular", "airy"],
  "depth.shadow_level": ["0", "1", "2"],
  "type.scale_ratio": ["1.2", "1.25", "1.333"],
} as const;
type StepKey = keyof typeof STEP_ORDER;
const MAX_PAIRINGS = 4;
const MAX_PALETTES = 3;
const MAX_VARIANTS = 3;
const MAX_IMAGES = 6;
const DEFAULT_MAX_LEN = 400;
const EXAMPLE = /\[예시\]/;

type Obj = Record<string, unknown>;
let PAIR_NAMES: Map<string, string> | null = null;
function pairNames(data: DesignData): Map<string, string> {
  if (PAIR_NAMES) return PAIR_NAMES;
  const raw = JSON.parse(readFileSync(join(data.root, "data/fonts/pairings.json"), "utf8")) as {
    items: { code: string; nameKo?: string }[];
  };
  PAIR_NAMES = new Map(raw.items.map((p) => [p.code, p.nameKo ?? p.code]));
  return PAIR_NAMES;
}
const familyOf = (data: DesignData, fontId: string): string =>
  data.fonts.find((f) => f.id === fontId)?.family ?? fontId;
const blockOf = (data: DesignData, id: string): Obj | undefined =>
  data.blocks.find((b) => b.id === id);

function tokensFor(spec: DesignSpec, l2: DesignSpec["l2"], data: DesignData): Obj {
  return deriveTokens(
    {
      presetId: presetOfType(spec.type_id, data).id,
      l2,
      brand: spec.brand_color?.hex_in ? { hex: spec.brand_color.hex_in } : null,
    },
    data,
  ).tokenSet as Obj;
}
const ctxOf = (spec: DesignSpec) => ({
  typeId: spec.type_id,
  purpose: spec.purpose,
  signatureId: spec.signature?.id,
});
/** 후보 사전 통과(4.15.1): 허용 범위·상충 0·토큰 대비 AA. */
function passes(spec: DesignSpec, l2: DesignSpec["l2"], data: DesignData): boolean {
  if (!inFeasible(l2, ctxOf(spec), data)) return false;
  return tokenContrast(tokensFor(spec, l2, data)).length === 0;
}

function hexOf(tokens: Obj, role: string): string {
  const c = (tokens.color as Obj | undefined)?.[role] as { $value?: { hex?: string } } | undefined;
  return c?.$value?.hex ?? "";
}

/** 04장 4.15.1 선택지 계산. v1 = 선택 시점 명세(l2)·트리. */
/** 단일 문구 슬롯의 deck_ref(copy 또는 link.label). */
function refOf(raw: unknown): string {
  const o = (raw ?? {}) as {
    copy?: { deck_ref?: unknown };
    link?: { label?: { deck_ref?: unknown } };
  };
  const r = o.copy?.deck_ref ?? o.link?.label?.deck_ref;
  return typeof r === "string" ? r : "";
}

export function editOptions(
  spec: DesignSpec,
  v1Tree: unknown,
  data: DesignData = DESIGN(),
  deck: Deck | null = null,
): EditOptions {
  const l2 = spec.l2;
  const original = Object.fromEntries(EDIT_L2_KEYS.map((k) => [k, String(l2[k] ?? "")])) as Record<
    EditL2Key,
    string
  >;
  const choices = editChoices({ type_id: spec.type_id, purpose: spec.purpose, l2 }, data);
  const steps = {} as EditOptions["steps"];
  for (const key of Object.keys(STEP_ORDER) as StepKey[]) {
    const allowed = new Map(choices.filter((c) => c.key === key).map((c) => [c.value, c]));
    steps[key] = STEP_ORDER[key].map((v) => {
      const c = allowed.get(v);
      // 4.15.1 입체감 3은 예약값(목록에 없음). 허용 밖·상충은 비활성
      return { value: v, disabled: !c || c.disabled };
    });
  }
  // 서체 조합: 유형 허용 페어링 중 J 증가량 오름차순 ≤ 4
  const t = spec.target_vector;
  const sigma = spec.calibration_trace.sigma;
  const j0 = snapObjective(l2, t, sigma, ctxOf(spec), data);
  const pairCands = choices
    .filter((c) => c.key === "type.pairing_id" && !c.current && !c.disabled)
    .map((c) => ({ id: c.value, l2: { ...l2, "type.pairing_id": c.value } }))
    .filter((c) => passes(spec, c.l2, data))
    .map((c) => ({ id: c.id, dj: snapObjective(c.l2, t, sigma, ctxOf(spec), data) - j0 }))
    .sort((a, b) => a.dj - b.dj || a.id.localeCompare(b.id))
    .slice(0, MAX_PAIRINGS);
  const names = pairNames(data);
  const pairCard = (id: string): PairingCard => {
    const p = data.pairingsFull.find((x) => x.code === id);
    return {
      id,
      nameKo: names.get(id) ?? id,
      headingFamily: p ? familyOf(data, p.headingFontId) : "",
      bodyFamily: p ? familyOf(data, p.bodyFontId) : "",
    };
  };
  const pairings = [pairCard(original["type.pairing_id"]), ...pairCands.map((c) => pairCard(c.id))];
  // 색 조합: 같은 유형 PAL-T{n}-{0..3} 중 현재 제외 ≤ 3
  const preset = presetOfType(spec.type_id, data);
  const brand = Boolean(spec.brand_color?.hex_in);
  const palCard = (id: string): PaletteCard => {
    const tk = tokensFor(spec, { ...l2, "color.palette_id": id }, data);
    return {
      id,
      chips: ["primary", "accent", "bg", "surface", "fg"]
        .map((r) => ({ hex: hexOf(tk, r), name: "", brand: brand && r === "primary" }))
        .filter((c) => c.hex)
        .map((c) => ({ ...c, name: colorName(c.hex) })),
    };
  };
  const palIds = preset.palettes
    .filter((p) => p !== original["color.palette_id"])
    .filter((p) => passes(spec, { ...l2, "color.palette_id": p }, data))
    .slice(0, MAX_PALETTES);
  const palettes = [palCard(original["color.palette_id"]), ...palIds.map(palCard)];

  const tree = v1Tree as Tree;
  const lc = spec.layout_constraints;
  const required = new Set(lc.required_blocks);
  const fixedBlocks = new Set(["hero"]);
  const visible = tree.sections.filter((s) => !s.hidden).length;
  const sections: SectionRow[] = tree.sections.map((s) => {
    const fixed = fixedBlocks.has(s.block);
    const reason = fixed
      ? "첫 섹션은 숨길 수 없어요"
      : required.has(s.block)
        ? "이 용도에 꼭 필요한 섹션이에요"
        : visible <= lc.section_count.min
          ? "섹션 수가 너무 적어져요"
          : null;
    return {
      id: s.id,
      block: s.block,
      nameKo: String(blockOf(data, s.block)?.nameKo ?? s.block),
      variant: s.variant,
      fixed,
      hideable: reason === null,
      hideReason: reason,
      variants: (lc.allowed_variants[s.block] ?? [])
        .filter((v) => v !== s.variant)
        .slice(0, MAX_VARIANTS),
    };
  });

  // 텍스트·이미지 슬롯(트리 순서)
  const texts: TextSlot[] = [];
  const images: ImageSlot[] = [];
  const used = new Set<string>();
  const owners: { id: string; block: string; slots: Record<string, unknown> }[] = [
    ...tree.sections.map((s) => ({ id: s.id, block: s.block, slots: s.slots })),
    ...(tree.footer ? [{ id: "footer", block: "footer", slots: tree.footer.slots }] : []),
  ];
  const imgSlots: { path: string; nameKo: string; img: { asset_id: string; tag?: string } }[] = [];
  for (const o of owners) {
    const blk = blockOf(data, o.block);
    const nameKo = String(blk?.nameKo ?? o.block);
    const defs = (blk?.slots as Obj[] | undefined) ?? [];
    for (const [slot, raw] of Object.entries(o.slots ?? {})) {
      const def = defs.find((d) => d.id === slot);
      // maxLength: 숫자 = 단일 슬롯, 객체 = 목록 항목 {첫 줄, 둘째 줄}(blocks.json 순서)
      const mlv = def?.maxLength;
      const mls =
        typeof mlv === "number"
          ? [mlv, mlv]
          : mlv && typeof mlv === "object"
            ? Object.values(mlv as Record<string, number>)
            : [];
      const label = String(def?.id ?? slot);
      const push = (idx: number | null, sub: boolean) => {
        const node = textNodeOf(raw, idx, sub);
        if (!node) return;
        const path = `slots.${o.id}.${slot}${idx === null ? "" : `.${idx}`}${sub ? ".sub" : ""}`;
        texts.push({
          path,
          sectionId: o.id,
          sectionNameKo: nameKo,
          slotLabel: `${label}${idx === null ? "" : ` ${idx + 1}`}${sub ? " 본문" : ""}`,
          maxLength: Math.min(mls[sub ? 1 : 0] ?? DEFAULT_MAX_LEN, DEFAULT_MAX_LEN),
          value: node.text,
          example: EXAMPLE.test(node.text),
          alternatives: idx === null && !sub && deck ? deckAlternatives(refOf(raw), deck) : [],
        });
      };
      const list = Array.isArray(raw) ? raw : ((raw as { list?: unknown[] } | null)?.list ?? null);
      if (Array.isArray(list))
        list.forEach((_, i) => {
          push(i, false);
          push(i, true);
        });
      else push(null, false);
      const img = (raw as { image?: { asset_id?: string; tag?: string } } | null)?.image;
      if (img?.asset_id) {
        used.add(img.asset_id);
        imgSlots.push({
          path: `slots.${o.id}.${slot}`,
          nameKo,
          img: img as { asset_id: string; tag?: string },
        });
      }
    }
  }
  for (const s of imgSlots) {
    // 같은 ImageTag(트리 슬롯 tag, 없으면 현재 이미지의 첫 태그)
    const cur = data.images.find((m) => m.id === s.img.asset_id);
    const tag =
      s.img.tag ?? cur?.tags.find((x) => !x.startsWith("orient.") && !x.startsWith("tone."));
    images.push({
      path: s.path,
      sectionNameKo: s.nameKo,
      current: s.img.asset_id,
      candidates: tag
        ? data.images
            .filter((m) => m.tags.includes(tag) && !used.has(m.id))
            .map((m) => m.id)
            .sort()
            .slice(0, MAX_IMAGES)
        : [],
    });
  }
  return { original, steps, pairings, palettes, sections, texts, images, brandColor: brand };
}

let H_NAMES: Map<string, string> | null = null;
/** 조화 항목 이름(harmony.json name, 배너 {규칙 이름}). */
export function harmonyName(id: string): string {
  H_NAMES ??= new Map(
    loadHarmony().items.map((i) => [String(i.id), String((i as { name?: unknown }).name ?? i.id)]),
  );
  return H_NAMES.get(id) ?? id;
}

export interface EditPreview {
  html: string;
  /** 토큰 대비 AA 위반 쌍(있으면 조작 거부, 01장 1.8.5). */
  contrast: string[];
  harmony: number;
  harmonyFloor: number;
  /** 조화 점수 최저 항목(배너 {규칙 이름}). */
  harmonyWorst: string | null;
  /** 저장 게이트 위반(대비 제외). 저장 시 422가 될 항목. */
  violations: Violation[];
  /** 하향 뒤에도 넘치는 헤드라인(T-30 경고). */
  headlineWarn: HeadlineWarn[];
}

/** 조작 직후 미리보기(4.15.2): applyEdit → 컴파일(CSP meta) → 조화 점수. LLM 호출 0. */
export function previewEdit(
  spec: DesignSpec,
  v1: { tokens: unknown; layout_tree: unknown },
  es: EditState,
  brand: { name?: string },
  webOrigin: string,
  data: DesignData = DESIGN(),
): EditPreview {
  const a = applyEdit(spec, v1, es, brand);
  const full = { ...spec, l2: a.l2, tokens: a.tokens };
  const { html, fonts } = compilePage(full, a.tree, data);
  ensureFonts(fonts);
  const meta = `<meta http-equiv="Content-Security-Policy" content="${editCsp(webOrigin)}">`;
  const hs = harmonyScore(full, a.tree);
  const worst = hs.items
    .filter((i) => i.points < i.max)
    .sort((x, y) => x.points - x.max - (y.points - y.max))[0];
  return {
    html: html.replace("<head>", `<head>${meta}`),
    contrast: a.violations.filter((v) => v.gateId === "G-02").map((v) => String(v.value)),
    harmony: hs.score,
    harmonyFloor: thresholdNumber("generation.harmonyFloor"),
    harmonyWorst: worst ? harmonyName(worst.id) : null,
    violations: a.violations.filter((v) => v.gateId !== "G-02"),
    headlineWarn: a.headlineWarn,
  };
}
