"use client";
// 01장 1.7 S08 시안 피드백: "이 시안 어때요?" + [좋아요][별로예요](아이콘·이모지 없음). 별로예요면 사유 칩 → POST /api/mockups/:id/feedback.
// 서버가 mockup_feedback 이벤트를 남긴다(06장 6.4.3, ASM-190 ③). 로그인 전(익명)에는 401 → 조용히 숨김.
import { useState } from "react";
import { KO } from "../../../copy/ko";

const REASONS = ["ai_feel", "not_my_taste", "broken_layout", "bad_copy", "other"] as const;
type Reason = (typeof REASONS)[number];

async function send(mockupId: string, rating: "up" | "down", reason?: Reason): Promise<boolean> {
  const r = await fetch(`/api/mockups/${encodeURIComponent(mockupId)}/feedback`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(reason ? { rating, reason } : { rating }),
  });
  return r.ok;
}

export function Feedback({ mockupId }: { mockupId: string }) {
  const [state, setState] = useState<"idle" | "down" | "done" | "hidden">("idle");
  if (state === "hidden") return null;
  if (state === "done")
    return (
      <p role="status" className="svc-muted" data-testid="feedback-done">
        {KO["feedback.thanks"]}
      </p>
    );
  return (
    <div className="svc-feedback" data-testid="feedback">
      <span className="svc-muted">{KO["feedback.q"]}</span>{" "}
      <button
        type="button"
        className="svc-btn svc-btn--text"
        onClick={async () => setState((await send(mockupId, "up")) ? "done" : "hidden")}
      >
        {KO["feedback.up"]}
      </button>
      <button
        type="button"
        className="svc-btn svc-btn--text"
        aria-expanded={state === "down"}
        onClick={() => setState("down")}
      >
        {KO["feedback.down"]}
      </button>
      {state === "down" ? (
        <span role="group" aria-label={KO["feedback.reason"]}>
          {REASONS.map((r) => (
            <button
              key={r}
              type="button"
              className="svc-badge"
              onClick={async () => setState((await send(mockupId, "down", r)) ? "done" : "hidden")}
            >
              {KO[`feedback.reason.${r}`]}
            </button>
          ))}
        </span>
      ) : null}
    </div>
  );
}
