// S15 오류 공통 화면(01장 1.3 S15, 1.12.2): 무슨 일인지 · 데이터 안전 · 다음 행동. 404(NOT_FOUND)·500(INTERNAL) 공용.
import { KO } from "../../copy/ko";
import { SiteFooter } from "./site-footer";

export function ErrorScreen({
  code,
  action,
}: {
  code: "NOT_FOUND" | "INTERNAL";
  /** 다시 시도 버튼(클라이언트 error 경계에서만). 없으면 [처음으로] 링크. */
  action?: React.ReactNode;
}) {
  return (
    <>
      <main className="svc-wrap" data-screen="S15" data-error-code={code}>
        <h1>{KO[`error.${code}`]}</h1>
        <p>
          {action ?? (
            <a className="svc-btn svc-btn--primary" href="/">
              {KO["s15.home"]}
            </a>
          )}
        </p>
      </main>
      <SiteFooter />
    </>
  );
}
