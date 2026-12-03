"use client";
// S12 재검사 배너(01장 1.11, T-22 ②): retest.eligible이고 localStorage tf_retest_dismissed_{resultId}가 없을 때만.
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { KO } from "../../copy/ko";

export function RetestBanner({ resultId }: { resultId: string }) {
  const key = `tf_retest_dismissed_${resultId}`;
  const [show, setShow] = useState(false);
  const router = useRouter();
  useEffect(() => {
    try {
      setShow(!window.localStorage.getItem(key));
    } catch {
      setShow(true);
    }
  }, [key]);
  if (!show) return null;
  return (
    <p role="status" className="svc-edit-banner" data-testid="retest-banner">
      {KO["me.retestBanner"]}{" "}
      <button
        type="button"
        className="svc-btn svc-btn--primary"
        onClick={async () => {
          const r = await fetch("/api/surveys", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ entry: "retest", restart: true }),
          });
          if (r.ok) router.push(`/d/${((await r.json()) as { id: string }).id}`);
        }}
      >
        {KO["me.retest"]}
      </button>{" "}
      <button
        type="button"
        className="svc-btn svc-btn--text"
        onClick={() => {
          try {
            window.localStorage.setItem(key, "1");
          } catch {
            // 저장소 불가: 이번 화면에서만 숨김
          }
          setShow(false);
        }}
      >
        {KO["me.dismiss"]}
      </button>
    </p>
  );
}
