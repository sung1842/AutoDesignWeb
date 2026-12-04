// S14 문서 화면 서버 렌더 확인(ASM-174 ③·ASM-181): 페이지 모듈 기본 내보내기를 renderToStaticMarkup → stdout. 종료 0 = 200.
// 클라이언트 훅(next/navigation)을 쓰는 화면은 대상이 아니다(e2e가 본다).
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const PAGES: Record<string, () => Promise<{ default: ComponentType }>> = {
  "/terms": () => import("../src/app/terms/page"),
  "/privacy": () => import("../src/app/privacy/page"),
  "/sources": () => import("../src/app/sources/page"),
  "/licenses": () => import("../src/app/licenses/page"),
};

const path = process.argv[2] ?? "";
const load = PAGES[path];
if (!load) {
  process.stderr.write(
    `render-page: 지원하지 않는 경로 ${path} (지원: ${Object.keys(PAGES).join(", ")})\n`,
  );
  process.exit(1);
}
const mod = await load();
process.stdout.write(renderToStaticMarkup(createElement(mod.default)));
process.stdout.write("\n");
