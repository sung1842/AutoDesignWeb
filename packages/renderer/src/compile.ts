// 04장 4.9 결정론적 컴파일러: DesignSpec + 확정 LayoutTree(PageSchema) → 정적 HTML 문자열.
// 순수·isomorphic(4.9.1): node API·DOM·날짜·난수 미사용(CM-14). 텍스트는 전부 이스케이프(CM-05).
// 블록 템플릿(CM-01)은 blocks/에 variant별로 등록하고, 없으면 일반 템플릿(generic)으로 그린다.
import { expectedSizeImpl, HEADLINE_SPEC } from "@tastefit/design-spec/headline";
import { rootCss } from "@tastefit/design-spec/tokens-css";
import { stylesCss } from "./css/sources.js";
import { textRoleCss, type TextRole } from "./css/text-roles.js";
import {
  fontFaceCss,
  fontPlan,
  preloadLinks,
  type FontEntryLike,
  type FontPlan,
  type PairingLike,
} from "./fonts.js";
import { attrs, el, esc, join, raw, safeAnchor, type Html } from "./html.js";
import { focalCss, mediaHtml, type ImageLike, type MediaCtx, type MediaOpts } from "./media.js";
import {
  grainHtml,
  marqueeHtml,
  outlineHtml,
  scriptAttr,
  sigApplies,
  signatureRoleCss,
  type SignatureLike,
} from "./signature.js";

/** 3.1.8 페이지 선택 카드 그림자 단계(3은 떠 있는 레이어 예약). */
const CARD_SHADOW_LEVELS = new Set(["0", "1", "2"]);

/** 08장 8.x AI 고지(CM-16). */
export const GENERATOR_META = "TasteFit (AI-generated design draft)";
export const GENERATOR_COMMENT = "<!-- Generated with TasteFit (AI). See AI_NOTICE.md -->";
export const SKIP_LINK_KO = "본문으로 건너뛰기";

// --- 확정 트리 구조 타입(@tastefit/layout-schema PageSchema와 같은 모양, 런타임 의존 없음) ---
export interface PText {
  text: string;
  sub?: string;
  placeholder: boolean;
  deck_ref: string;
}
export type PSlot =
  | { copy: PText }
  | { list: { copy: PText }[] }
  | {
      image: {
        tag: string;
        ratio: string;
        asset_id: string;
        alt: string;
        focal: [number, number];
      };
    }
  | { link: { label: PText; target: string } };
export interface PSection {
  id: string;
  block: string;
  variant: string;
  bg: "bg" | "surface" | "inverse" | "image";
  pad: -1 | 0 | 1;
  slots: Record<string, PSlot | undefined>;
  role_overrides?: Record<string, string | undefined>;
}
export interface PTree {
  schemaVersion: "1";
  spec_id: string;
  pattern_id: string;
  nav: { variant: string; items: { label: string; target: string }[] };
  sections: PSection[];
  footer: { variant: string; slots: Record<string, PSlot | undefined> };
}
export interface SpecLike {
  spec_id: string;
  variant: string;
  type_id: string;
  purpose: string;
  theme: "light" | "dark";
  l2: Record<string, unknown>;
  tokens: Record<string, unknown>;
  /** 04장 4.14 시그니처(정확히 1개). 없으면 시그니처 층이 꺼진다(검사용 페이지). */
  signature?: SignatureLike;
}

/** 블록 템플릿 문맥(CM-01 ctx). */
export interface BlockCtx {
  spec: SpecLike;
  section: PSection;
  headingId: string;
  /** 미디어 해석(이미지 팩·media.mode). */
  media: MediaCtx;
  /** 섹션 제목 요소(h1/h2). variant 템플릿은 이것을 직접 배치한다(일반 템플릿은 컴파일러가 앞에 둔다). */
  heading: Html;
  /** 슬롯 요소 id(CM-04 data-slot-id): `<섹션>.<슬롯>[.<항목>]`. */
  slotId: (slot: string, i?: number) => string;
  /** 슬롯 텍스트 역할(blocks.json slots[].textRoles, 3.1.5a). 없으면 빈 배열. */
  roles: (slot: string) => string[];
}
export type BlockTemplate = (s: PSection, ctx: BlockCtx) => Html;

const TEMPLATES = new Map<string, BlockTemplate>();
/** variant 템플릿 등록(블록 모듈이 부른다). 키 = variant id(`hero.split`). */
export function registerTemplate(variantId: string, t: BlockTemplate): void {
  TEMPLATES.set(variantId, t);
}

// --- 슬롯 렌더 도우미 ---
const isCopy = (s: PSlot | undefined): s is { copy: PText } => !!s && "copy" in s;
const isList = (s: PSlot | undefined): s is { list: { copy: PText }[] } => !!s && "list" in s;
const isLink = (s: PSlot | undefined): s is { link: { label: PText; target: string } } =>
  !!s && "link" in s;
const isImage = (s: PSlot | undefined): s is Extract<PSlot, { image: unknown }> =>
  !!s && "image" in s;

/** 텍스트 요소. 모든 텍스트 노드는 data-role(3.1.5a)을 가진 요소 안에 있어야 한다(AC-03-42). */
export function textEl(tag: string, cls: string, slotId: string, t: PText, role: string): Html {
  return el(
    tag,
    {
      class: cls,
      "data-role": role,
      "data-slot-id": slotId,
      "data-placeholder": t.placeholder ? "true" : null,
      "data-script": scriptAttr(role, t.text),
    },
    t.text,
  );
}
/** 링크. 버튼(button.label)이면 라벨을 span[data-role][data-size]로 감싼다(3.5.1 C01, AC-03-46 ②). */
export function linkEl(
  cls: string,
  slotId: string,
  l: { label: PText; target: string },
  role = "button.label",
  size: "sm" | "md" | "lg" = "md",
): Html {
  const isButton = role === "button.label";
  return el(
    "a",
    {
      class: cls,
      href: safeAnchor(l.target),
      "data-role": isButton ? null : role,
      "data-slot-id": slotId,
      "data-placeholder": l.label.placeholder ? "true" : null,
    },
    isButton ? el("span", { "data-role": role, "data-size": size }, l.label.text) : l.label.text,
  );
}
/** 미디어 슬롯(C12, 3.10): 이미지 팩 <img> 또는 색면 구성(media.ts, ASM-052). */
export function mediaEl(
  ctx: { media?: MediaCtx },
  slotId: string,
  img: Extract<PSlot, { image: unknown }>["image"],
  o: MediaOpts = {},
): Html {
  return mediaHtml(ctx.media, slotId, img, o);
}

/** 일반 템플릿: 슬롯 종류별로 순서대로 그린다(블록별 템플릿이 없을 때). */
export function genericBlock(s: PSection, ctx: BlockCtx): Html {
  const parts: Html[] = [];
  for (const [k, v] of Object.entries(s.slots)) {
    const rs = ctx.roles(k);
    if (isCopy(v))
      parts.push(textEl("p", `tf-${s.block}__${k}`, ctx.slotId(k), v.copy, rs[0] ?? "body"));
    else if (isLink(v))
      parts.push(
        linkEl(
          `tf-button tf-button--${k === "secondaryCta" ? "secondary" : "primary"}`,
          ctx.slotId(k),
          v.link,
          rs[0] ?? "button.label",
        ),
      );
    else if (isList(v))
      parts.push(
        el(
          "ul",
          { class: `tf-${s.block}__${k}` },
          ...v.list.map((it, i) =>
            el(
              "li",
              { class: `tf-${s.block}__item` },
              textEl(
                "h3",
                `tf-${s.block}__item-title`,
                ctx.slotId(k, i),
                it.copy,
                rs[0] ?? "item.title",
              ),
              ...(it.copy.sub !== undefined
                ? [
                    el(
                      "p",
                      {
                        class: `tf-${s.block}__item-body`,
                        "data-role": rs[1] ?? "body",
                        "data-slot-id": `${ctx.slotId(k, i)}.sub`,
                      },
                      it.copy.sub,
                    ),
                  ]
                : []),
            ),
          ),
        ),
      );
    else if (isImage(v)) parts.push(mediaEl(ctx, ctx.slotId(k), v.image));
  }
  return join(parts);
}

function sectionHtml(
  spec: SpecLike,
  s: PSection,
  data: DataLike,
  media: MediaCtx,
  outlineText = "",
): Html {
  const heading = headingFor(data, s.block);
  const headingId = `${s.id}-h`;
  const ctx: BlockCtx = {
    spec,
    section: s,
    headingId,
    slotId: (slot, i) => (i === undefined ? `${s.id}.${slot}` : `${s.id}.${slot}.${i}`),
    roles: (slot) => slotRoles(data, s.block, slot),
    heading: raw(""),
    media,
  };
  const custom = TEMPLATES.get(s.variant);
  const isHero = s.block === "hero";
  const head: Html[] = [];
  if (isHero) {
    const hl = s.slots.headline;
    if (isCopy(hl))
      head.push(
        el(
          "h1",
          {
            id: headingId,
            class: "tf-hero__headline",
            "data-role": "hero.headline",
            "data-step": s.role_overrides?.headline ?? null,
            "data-slot-id": ctx.slotId("headline"),
            "data-placeholder": hl.copy.placeholder ? "true" : null,
          },
          hl.copy.text,
        ),
      );
  } else {
    const hl = s.slots.headline ?? s.slots.title;
    const text = isCopy(hl) ? hl.copy.text : (heading ?? s.block);
    head.push(
      el(
        "h2",
        {
          id: headingId,
          class:
            heading || isCopy(hl) ? "tf-section__title" : "tf-section__title tf-visually-hidden",
          "data-role": s.block === "cta" && isCopy(hl) ? "cta.headline" : "section.title",
          "data-step": s.role_overrides?.[s.slots.headline ? "headline" : "title"] ?? null,
          "data-slot-id": isCopy(hl) ? ctx.slotId(s.slots.headline ? "headline" : "title") : null,
        },
        text,
      ),
    );
  }
  const rest: PSection = {
    ...s,
    slots: Object.fromEntries(
      Object.entries(s.slots).filter(([k]) =>
        isHero ? k !== "headline" : !(k === "headline" || (k === "title" && !s.slots.headline)),
      ),
    ),
  };
  return el(
    "section",
    {
      id: s.id,
      class: `tf-section tf-${s.block} tf-${s.variant.replace(".", "--")}`,
      "data-block": s.block,
      "data-variant": s.variant,
      "data-section-id": s.id,
      "data-bg": s.bg,
      "data-pad": s.pad,
      "data-sig": sigApplies(spec.signature, s.block) ? "on" : null,
      "aria-labelledby": headingId,
    },
    ...(spec.signature?.id === "SIG-11" && sigApplies(spec.signature, s.block) && outlineText
      ? [outlineHtml(outlineText)]
      : []),
    custom
      ? el("div", { class: "tf-container" }, custom(rest, { ...ctx, heading: join(head) }))
      : el("div", { class: "tf-container" }, ...head, genericBlock(rest, ctx)),
  );
}

/** 03장 C08: sticky는 프리셋 T2·T7만(ASM-048). */
export const STICKY_NAV_TYPES: ReadonlySet<string> = new Set(["T2", "T7"]);

/**
 * 04장 4.10.2 `nav.wordmark` 넘침(T-30, ASM-226): 토큰 계산(렌더 측정 없음, 클라이언트·서버 동일).
 * nav 한 줄 예산 = 3.8.1 headlineBudget 계수, 글자 영역 = 1280 콘텐츠 4/12 − 거터, 375 텍스트 폭 3/4(메뉴 버튼 자리).
 * t-lead 예산 안 → 그대로, 넘치면 t-body, 그래도 넘치면 줄바꿈 허용(375 2줄, nav 높이 auto).
 */
export function navWordmarkFit(
  name: string,
  tokens: Record<string, unknown>,
  containerPx: number,
): { step: "t-body" | null; wrap: boolean } {
  const n = [...name.replace(/\s+/g, "")].length;
  const width = (vw: number): number =>
    vw >= HEADLINE_SPEC.desktopVw
      ? Math.floor((Math.min(containerPx, HEADLINE_SPEC.contentMax) * 4) / 12 - HEADLINE_SPEC.gutter)
      : Math.floor((HEADLINE_SPEC.mobileText * 3) / 4);
  const fits = (step: string): boolean =>
    [HEADLINE_SPEC.desktopVw, 375].every((vw) => {
      const per = Math.floor(width(vw) / (expectedSizeImpl(tokens, step, vw) * HEADLINE_SPEC.glyphW));
      return n <= Math.floor(per * HEADLINE_SPEC.keepAll);
    });
  if (fits("t-lead")) return { step: null, wrap: false };
  return { step: "t-body", wrap: !fits("t-body") };
}

function navHtml(
  tree: PTree,
  brand: string,
  typeId: string,
  sig?: SignatureLike,
  fit: { step: string | null; wrap: boolean } = { step: null, wrap: false },
): Html {
  const links = tree.nav.items.map((it) =>
    el(
      "a",
      {
        class: "tf-navbar__link",
        "data-role": "nav.link",
        "data-script": scriptAttr("nav.link", it.label),
        href: safeAnchor(it.target),
      },
      it.label,
    ),
  );
  const drawerLinks = tree.nav.items.map((it) =>
    el(
      "a",
      {
        class: "tf-drawer__link",
        "data-role": "nav.link",
        "data-script": scriptAttr("nav.link", it.label),
        href: safeAnchor(it.target),
      },
      it.label,
    ),
  );
  const v = tree.nav.variant.split(".")[1] ?? "split";
  return el(
    "header",
    {
      class: `tf-navbar tf-navbar--${v}${STICKY_NAV_TYPES.has(typeId) ? " tf-navbar--sticky" : ""}`,
      "data-block": "nav",
      "data-variant": tree.nav.variant,
      "data-sig": sigApplies(sig, "nav") ? "on" : null,
    },
    el(
      "nav",
      { class: "tf-container tf-navbar__inner", "aria-label": "주요 메뉴" },
      el(
        "a",
        {
          class: "tf-wordmark",
          "data-role": "nav.wordmark",
          "data-step": fit.step,
          "data-wrap": fit.wrap ? "on" : null,
          href: "#main",
        },
        brand,
      ),
      el("div", { class: "tf-navbar__links" }, ...links),
      el(
        "details",
        { class: "tf-drawer" },
        el(
          "summary",
          { "aria-label": "메뉴 열기" },
          el("span", { "data-role": "button.label", "data-size": "md" }, "메뉴"),
        ),
        el("div", { class: "tf-drawer__panel" }, ...drawerLinks),
      ),
    ),
  );
}

/** 03장 C10·C18: minimal(한 줄 묶음) / columns(브랜드·링크·사업자 정보 칸) / big-type(워드마크 display, 맨 아래). ASM-048. */
function footerHtml(tree: PTree, sig?: SignatureLike, outlineText = ""): Html {
  const f = tree.footer;
  const v = f.variant.split(".")[1] ?? "minimal";
  const s = f.slots;
  const word = isCopy(s.wordmark)
    ? [
        textEl(
          "p",
          `tf-wordmark tf-wordmark--${v === "big-type" ? "big-type" : "footer"}`,
          "footer.wordmark",
          s.wordmark.copy,
          "footer.wordmark",
        ),
      ]
    : [];
  const tagline = isCopy(s.tagline)
    ? [textEl("p", "tf-footer__tagline", "footer.tagline", s.tagline.copy, "body")]
    : [];
  const links = isList(s.links)
    ? [
        el(
          "ul",
          { class: "tf-footer__links" },
          ...s.links.list.map((it, i) =>
            el(
              "li",
              {},
              textEl("span", "tf-footer__link", `footer.links.${i}`, it.copy, "footer.link"),
            ),
          ),
        ),
      ]
    : [];
  const biz = isCopy(s.businessInfo)
    ? [textEl("p", "tf-footer__biz", "footer.businessInfo", s.businessInfo.copy, "footer.legal")]
    : [];
  const col = (...p: Html[]): Html[] =>
    p.length ? [el("div", { class: "tf-footer__col" }, ...p)] : [];
  const parts: Html[] =
    v === "columns"
      ? [...col(...word, ...tagline), ...col(...links), ...col(...biz)]
      : v === "big-type"
        ? [...col(...tagline, ...links), ...col(...biz), ...word]
        : [...word, ...tagline, ...links, ...biz];
  return el(
    "footer",
    {
      class: `tf-footer tf-footer--${v}`,
      "data-block": "footer",
      "data-variant": f.variant,
      "data-sig": sigApplies(sig, "footer") ? "on" : null,
    },
    ...(sig?.id === "SIG-11" && sigApplies(sig, "footer") && outlineText
      ? [outlineHtml(outlineText)]
      : []),
    el("div", { class: "tf-container tf-footer__inner" }, ...parts),
  );
}

/** 블록 기본 제목(blocks.json default_heading_ko). data에서 읽는다. */
export type DataLike =
  | {
      blocks?: {
        id: string;
        default_heading_ko?: string | null;
        slots?: { id: string; textRoles?: string[] }[];
      }[];
      textRoles?: TextRole[];
      pairingsFull?: PairingLike[];
      fonts?: FontEntryLike[];
      images?: ImageLike[];
    }
  | undefined;
function headingFor(data: DataLike, block: string): string | null {
  return data?.blocks?.find((b) => b.id === block)?.default_heading_ko ?? null;
}
function slotRoles(data: DataLike, block: string, slot: string): string[] {
  return (
    data?.blocks?.find((b) => b.id === block)?.slots?.find((x) => x.id === slot)?.textRoles ?? []
  );
}
/** 3.1.3 inverseButtonMode(TokenSet $extensions, ASM-055). 없으면 invert(기본). */
function inverseMode(tokens: Record<string, unknown>): string {
  const ext = (tokens.$extensions as Record<string, { inverseButtonMode?: string }> | undefined)?.[
    "app.tastefit"
  ];
  return ext?.inverseButtonMode === "primary" ? "primary" : "invert";
}
/** 3.1.3 accentTextSafe(TokenSet $extensions). 없으면 unsafe(텍스트에 accent를 쓰지 않음). */
function accentText(tokens: Record<string, unknown>): "safe" | "unsafe" {
  const ext = (tokens.$extensions as Record<string, { accentTextSafe?: boolean }> | undefined)?.[
    "app.tastefit"
  ];
  return ext?.accentTextSafe === true ? "safe" : "unsafe";
}
/** 토큰 세트 font.weight.<k> 값. */
function weightOf(tokens: Record<string, unknown>, k: string, fb: number): number {
  const w = (
    (tokens.font as Record<string, unknown> | undefined)?.weight as
      Record<string, { $value?: unknown }> | undefined
  )?.[k]?.$value;
  return typeof w === "number" ? w : fb;
}
/** 본문 HTML의 보이는 글자(태그 제거·기본 엔티티 복원). */
function pageText(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#61;/g, "=")
    .replace(/&amp;/g, "&");
}

/** 토큰 세트에서 타입 단계의 데스크톱 px(3.1.5a nav.link 규칙용). */
function stepPx(tokens: Record<string, unknown>, key: string): number | undefined {
  const t = (tokens.type as Record<string, unknown> | undefined)?.[key] as
    { $value?: { fontSize?: { value?: number } } } | undefined;
  return t?.$value?.fontSize?.value;
}

/** CM-01~16 문서 조립. 같은 입력 → 같은 바이트(CM-14). */
export function compilePageImpl(
  spec: SpecLike,
  tree: PTree,
  data?: DataLike,
): { html: string; fonts: FontPlan } {
  const wm = tree.footer.slots.wordmark;
  const brand = isCopy(wm) ? wm.copy.text : "";
  const roleCss = data?.textRoles
    ? textRoleCss(data.textRoles, { smallPx: stepPx(spec.tokens, "small") })
    : undefined;
  const imgIdx = new Map((data?.images ?? []).map((m) => [m.id, m]));
  const media: MediaCtx = {
    mode: String(spec.l2["media.mode"] ?? "photo-led"),
    seed: spec.spec_id,
    find: (id) => imgIdx.get(id),
  };
  const sig = spec.signature;
  const sections = tree.sections.map((s) => sectionHtml(spec, s, data, media, brand));
  if (sig?.id === "SIG-06") {
    // 마키 띠: CTA 위 또는 hero 하단(1개, apply_to 첫 블록)
    const hero = tree.sections.find((s) => s.block === "hero")?.slots.headline;
    const text = brand || (isCopy(hero) ? hero.copy.text : "");
    const at = tree.sections.findIndex((s) => sig.apply_to.includes(s.block));
    if (text && at >= 0) {
      const after = tree.sections[at]?.block === "hero";
      sections.splice(after ? at + 1 : at, 0, marqueeHtml(text));
    }
  }
  const body = join([
    el("a", { class: "tf-skip-link", "data-role": "nav.link", href: "#main" }, SKIP_LINK_KO),
    ...(sig?.id === "SIG-07" && sig.apply_to.includes("page") ? [grainHtml()] : []),
    navHtml(
      tree,
      brand,
      spec.type_id,
      sig,
      navWordmarkFit(
        brand,
        spec.tokens as Record<string, unknown>,
        (spec.tokens as { layout?: { container?: { $value?: { value?: number } } } }).layout
          ?.container?.$value?.value ?? HEADLINE_SPEC.contentMax,
      ),
    ),
    el("main", { id: "main" }, ...sections),
    footerHtml(tree, sig, brand),
  ]);
  return documentHtml(spec, body, brand, data, roleCss);
}

/** 문서 조립(폰트 계획·토큰·층 CSS·head). 갤러리 등 검사용 페이지도 같은 머리를 쓴다(ASM-061). */
export function documentHtml(
  spec: SpecLike,
  body: Html,
  brand: string,
  data: DataLike,
  roleCss?: string,
  extraCss = "",
): { html: string; fonts: FontPlan } {
  const role =
    roleCss ??
    (data?.textRoles
      ? textRoleCss(data.textRoles, { smallPx: stepPx(spec.tokens, "small") })
      : undefined);
  const depth = typeof spec.l2["depth.style"] === "string" ? spec.l2["depth.style"] : null;
  // 3.1.8(S-33): 카드 그림자 단계 = depth.shadow_level(0~2, 3은 떠 있는 레이어 예약). ASM-070
  const sl = String(spec.l2["depth.shadow_level"] ?? "");
  const shadowLevel = CARD_SHADOW_LEVELS.has(sl) ? sl : null;
  // 폰트 계획(3.7.5 페이지 서브셋, CM-09). 글자 집합 = 본문 텍스트 + 제목(brand)
  const plan = fontPlan({
    pairingId: String(spec.l2["type.pairing_id"] ?? ""),
    headingWeight: weightOf(spec.tokens, "heading", 700),
    emphasisWeight: weightOf(spec.tokens, "emphasis", 700),
    pairings: data?.pairingsFull ?? [],
    fonts: data?.fonts ?? [],
    text: pageText(body.__html) + brand,
  });
  const css =
    fontFaceCss(plan) +
    "\n" +
    rootCss(spec.tokens, `TasteFit tokens-1 · ${spec.spec_id}`) +
    stylesCss(role) +
    focalCss() +
    (spec.signature?.id === "SIG-09" && data?.textRoles
      ? signatureRoleCss(data.textRoles, { smallPx: stepPx(spec.tokens, "small") })
      : "") +
    extraCss;
  const head = raw(
    `${GENERATOR_COMMENT}<meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width, initial-scale=1">` +
      `<meta name="generator" content="${esc(GENERATOR_META)}">` +
      `<title>${esc(brand)}</title>${preloadLinks(plan)}<style>${css}</style>`,
  );
  const html = `<!doctype html><html${attrs({
    lang: "ko",
    "data-theme": spec.theme,
    "data-depth": depth,
    "data-shadow-level": shadowLevel,
    "data-inverse-button": inverseMode(spec.tokens),
    "data-accent-text": accentText(spec.tokens),
    "data-type": spec.type_id,
    "data-spec-id": spec.spec_id,
    "data-signature": spec.signature?.id ?? null,
    "data-signature-intensity": spec.signature?.intensity ?? null,
  })}><head>${head.__html}</head><body>${body.__html}</body></html>`;
  return { html, fonts: plan };
}
