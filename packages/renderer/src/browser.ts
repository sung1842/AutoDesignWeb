// 04장 4.9.1 isomorphic 컴파일러의 브라우저 진입점(01장 1.8.5 편집 미리보기, 05g3·ASM-160).
// node API를 쓰지 않는 모듈만 가져온다(블록 템플릿 등록 + compilePageImpl). m2.ts는 node 전용 기능을 더한다.
import "./blocks/index.js";
import { compilePageImpl, type DataLike, type PTree, type SpecLike } from "./compile.js";
import type { FontPlan } from "./fonts.js";

export type { DataLike, PTree, SpecLike } from "./compile.js";
export type { FontPlan } from "./fonts.js";

/** 6.11.4 (b) 편집 미리보기 srcdoc CSP(ASM-059). */
export function editCsp(webOrigin: string): string {
  return `default-src 'none'; style-src 'unsafe-inline'; img-src ${webOrigin} data:; font-src ${webOrigin}; base-uri 'none'; form-action 'none'`;
}

/** 편집 미리보기 문서: 컴파일 후 <head> 첫 요소로 CSP meta(서버 previewEdit와 같은 바이트). */
export function compileEditPreview(
  spec: SpecLike,
  tree: PTree,
  data: DataLike,
  webOrigin: string,
): { html: string; fonts: FontPlan } {
  const { html, fonts } = compilePageImpl(spec, tree, data);
  const meta = `<meta http-equiv="Content-Security-Policy" content="${editCsp(webOrigin)}">`;
  return { html: html.replace("<head>", `<head>${meta}`), fonts };
}
