"use client";
// 1.5.2.3 "결과 공유하기" 시트: [링크 복사] / [공유…](Web Share API 지원 시만). 이벤트 result_share{channel}.
// 링크는 결과 화면 진입 시 자동 발급(POST /api/share {targetType:'result'}, 기본 공개·멱등, 1.5.2 머리말, ASM-185).
// [이미지 저장](1080×1350 서버 PNG)은 결과 카드 이미지 생성기와 함께 별도 단위.
import { useEffect, useRef, useState } from "react";
import { KO } from "../../../../copy/ko";
import { track } from "../../../../lib/track";

export function ShareSheet({ resultId }: { resultId: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
    const issue = async (): Promise<Response> =>
      fetch("/api/share", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ targetType: "result", targetId: resultId }),
      });
    void (async () => {
      // 실패하면 1회 재시도(1.5.2)
      let r = await issue();
      if (!r.ok) r = await issue();
      if (r.ok) setUrl(((await r.json()) as { url: string }).url);
    })();
  }, [resultId]);
  if (!url) return null;
  return (
    <>
      <button
        type="button"
        className="svc-btn svc-btn--text"
        data-testid="result-share"
        onClick={() => ref.current?.showModal()}
      >
        {KO["result.share"]}
      </button>
      <dialog ref={ref} className="svc-dialog" aria-label={KO["result.share"]}>
        <input readOnly value={url} className="svc-input" aria-label={KO["result.share"]} />
        <p>
          <button
            type="button"
            className="svc-btn"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                setCopied(true);
              } catch {
                setCopied(false);
              }
              void track("result_share", { result_id: resultId, channel: "link_copy" });
            }}
          >
            {KO["result.share.copy"]}
          </button>{" "}
          {canShare ? (
            <button
              type="button"
              className="svc-btn"
              onClick={() => {
                void navigator.share({ url }).catch(() => undefined);
                void track("result_share", { result_id: resultId, channel: "web_share" });
              }}
            >
              {KO["result.share.native"]}
            </button>
          ) : null}
        </p>
        {copied ? <p role="status">{KO["share.copied"]}</p> : null}
        <button
          type="button"
          className="svc-btn svc-btn--text"
          onClick={() => ref.current?.close()}
        >
          {KO["result.share.close"]}
        </button>
      </dialog>
    </>
  );
}
