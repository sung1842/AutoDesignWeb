// S09 브라우저 미리보기(01장 1.8.5·04장 4.15.1, 05g3·ASM-160): v1 트리에 EditState를 적용하고(applyTree, 서버와 같은 코드)
// 토큰 키트로 tokenSet을 병합한 뒤 isomorphic 컴파일러로 srcdoc을 만든다. 네트워크 요청 없음(AC-06-42).
// 키트에 없는 조합이면 null → 호출자가 서버 미리보기로 대체한다. 조화 점수·정적 게이트는 서버 확인(디바운스)이 채운다.
import type { EditState } from "@tastefit/api-contract";
import {
  compileEditPreview,
  type DataLike,
  type FontPlan,
  type PTree,
  type SpecLike,
} from "@tastefit/renderer/browser";
import { applyTree, type HeadlineWarn, type Tree } from "./edit-apply";
import { kitTokens, type TokenKit } from "./edit-kit";

export interface CompileKit {
  /** v1 DesignSpec(tokens 제외 필드는 편집 중 l2만 바뀐다). */
  spec: SpecLike;
  /** v1 확정 트리. */
  tree: Tree;
  /** v1 tokenSet(l2 편집이 없으면 그대로 쓴다 — 서버 applyEdit와 같음). */
  tokens: Record<string, unknown>;
  data: NonNullable<DataLike>;
  webOrigin: string;
  /** 서버가 서브셋 파일을 미리 만든 서체 계획 해시. 밖이면 서버 미리보기(ensureFonts)를 거친다. */
  fontHashes: string[];
  /** blocks.json variant → text_cols(헤드라인 줄 예산 T-30). */
  textCols: Record<string, { lg: number; base: number }>;
}

export function clientPreview(
  ck: CompileKit,
  kit: TokenKit,
  es: EditState,
): { html: string; contrast: string[]; fonts: FontPlan; headlineWarn: HeadlineWarn[] } | null {
  const edits = es.l2 as Record<string, string | number | undefined>;
  const hasL2 = Object.values(edits).some((v) => v !== undefined);
  let tokens = ck.tokens;
  let contrast: string[] = [];
  const l2: Record<string, unknown> = { ...ck.spec.l2 };
  if (hasL2) {
    const k = kitTokens(kit, edits);
    if (!k) return null;
    tokens = k.tokens;
    contrast = k.contrast;
    for (const [key, v] of Object.entries(edits)) if (v !== undefined) l2[key] = String(v);
  }
  const t = applyTree(ck.tree, es, { tokens, textCols: ck.textCols });
  const spec = { ...ck.spec, l2, tokens } as SpecLike;
  const { html, fonts } = compileEditPreview(
    spec,
    t.tree as unknown as PTree,
    ck.data,
    ck.webOrigin,
  );
  return { html, contrast, fonts, headlineWarn: t.headlineWarn };
}
