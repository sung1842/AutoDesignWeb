"use client";
// S15 500(01장 1.12.2 INTERNAL): 처리 안 된 예외의 경계. 스택·영문 메시지를 보이지 않고 [다시 시도]만 둔다.
import { KO } from "../copy/ko";

export default function ErrorBoundary({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="svc-wrap" data-screen="S15" data-error-code="INTERNAL">
      <h1>{KO["error.INTERNAL"]}</h1>
      <p>
        <button type="button" className="svc-btn svc-btn--primary" onClick={() => reset()}>
          {KO["s15.retry"]}
        </button>{" "}
        <a className="svc-btn svc-btn--text" href="/">
          {KO["s15.home"]}
        </a>
      </p>
    </main>
  );
}
