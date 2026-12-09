"use client";
// 1.10.3 신고 모달(S03 공개 보기): 사유 6종·설명 ≤1,000자·회신 이메일 → POST /api/share/:shareId/report.
// Turnstile: local은 토큰 "local-ok", 사이트 키가 있으면 위젯 토큰(위젯 연결은 needs_ci, ASM-181 ④). 403이면 report.turnstileFailed.
import { useRef, useState } from "react";
import { KO } from "../../copy/ko";
import { REPORT_REASONS } from "./report-reasons";

export function ReportDialog({ shareId }: { shareId: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const token = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ? "" : "local-ok";
  return (
    <>
      <button
        type="button"
        className="svc-btn svc-btn--text"
        onClick={() => ref.current?.showModal()}
      >
        {KO["share.p.report"]}
      </button>
      <dialog ref={ref} aria-labelledby="report-title" className="svc-dialog">
        <h2 id="report-title">{KO["report.title"]}</h2>
        {done ? (
          <p role="status" data-testid="report-done">
            {KO["report.done"]}
          </p>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              const details = String(fd.get("details") ?? "").trim();
              const email = String(fd.get("email") ?? "").trim();
              const r = await fetch(`/api/share/${encodeURIComponent(shareId)}/report`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  reason: String(fd.get("reason") ?? ""),
                  ...(details ? { details } : {}),
                  ...(email ? { email } : {}),
                  turnstileToken: token,
                }),
              });
              if (r.ok) setDone(true);
              else if (r.status === 403) setMsg(KO["report.turnstileFailed"]);
              else setMsg(KO["report.failed"]);
            }}
          >
            <fieldset>
              <legend>{KO["report.reason"]}</legend>
              {REPORT_REASONS.map((k, i) => (
                <label key={k} className="svc-radio">
                  <input type="radio" name="reason" value={k} required defaultChecked={i === 0} />{" "}
                  {KO[`report.reason.${k}`]}
                </label>
              ))}
            </fieldset>
            <label htmlFor="report-details">{KO["report.details"]}</label>
            <textarea id="report-details" name="details" maxLength={1000} className="svc-input" />
            <label htmlFor="report-email">{KO["report.email"]}</label>
            <input id="report-email" name="email" type="email" className="svc-input" />
            {msg ? <p role="alert">{msg}</p> : null}
            <button type="submit" className="svc-btn svc-btn--primary" disabled={!token}>
              {KO["report.submit"]}
            </button>
          </form>
        )}
        <button
          type="button"
          className="svc-btn svc-btn--text"
          onClick={() => ref.current?.close()}
        >
          {KO["report.close"]}
        </button>
      </dialog>
    </>
  );
}
