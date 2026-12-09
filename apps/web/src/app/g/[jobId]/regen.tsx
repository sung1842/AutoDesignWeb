"use client";
// S07 실패·S08 다시 만들기(01장 1.7.1 기타·1.7.2 fallback·1.12 잡 오류 표): POST /api/projects/:id/generations {kind:'regenerate'}
// (Idempotency-Key = 누름 1회당 UUID). 확인이 필요한 경우(생성 횟수 사용) 시트 "생성 횟수 1회가 사용돼요(오늘 남은 {d}회)".
// 거부는 S06과 같은 1.12 문구·행동(lib/gen-errors, ASM-211).
import { useState } from "react";
import { KO, t } from "../../../copy/ko";
import {
  serverAction,
  serverText,
  toErr,
  type ErrBody,
  type ServerErr,
} from "../../../lib/gen-errors";

export function Regen(p: {
  projectId: string | null;
  label: "gen.retry" | "gen.regenSame";
  confirm: boolean;
}) {
  const [sheet, setSheet] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [e, setE] = useState<ServerErr | null>(null);
  if (!p.projectId) return null;
  const go = async () => {
    setSheet(null);
    setBusy(true);
    setE(null);
    try {
      const r = await fetch(`/api/projects/${p.projectId}/generations`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": `g_${crypto.randomUUID()}`,
        },
        body: JSON.stringify({ kind: "regenerate" }),
      });
      const j = (await r.json().catch(() => ({}))) as { jobId?: string; error?: ErrBody };
      if (r.status === 202 && j.jobId) {
        window.location.assign(`/g/${j.jobId}`);
        return;
      }
      setE(toErr(j.error));
    } finally {
      setBusy(false);
    }
  };
  const open = async () => {
    if (!p.confirm) return void go();
    const me = (await (await fetch("/api/me")).json().catch(() => ({}))) as {
      quota?: { dayLimit: number; dayUsed: number };
    };
    const d = me.quota ? Math.max(0, me.quota.dayLimit - me.quota.dayUsed) : 0;
    setSheet(t("gen.regenConfirm", { d }));
  };
  const act = e ? serverAction(e) : null;
  return (
    <>
      <button
        type="button"
        className="svc-btn"
        data-testid="regen"
        disabled={busy}
        onClick={() => void open()}
      >
        {KO[p.label]}
      </button>
      {sheet ? (
        <section
          role="dialog"
          aria-label={KO[p.label]}
          className="svc-card"
          data-testid="regen-sheet"
        >
          <p>{sheet}</p>
          <button type="button" className="svc-btn svc-btn--primary" onClick={() => void go()}>
            {KO["gen.regenGo"]}
          </button>{" "}
          <button type="button" className="svc-btn svc-btn--text" onClick={() => setSheet(null)}>
            {KO["export.close"]}
          </button>
        </section>
      ) : null}
      {e ? (
        <div role="alert" className="svc-card" data-testid="regen-error" data-code={e.code}>
          <p>{serverText(e)}</p>
          {act ? (
            <a href={act.href} className="svc-btn svc-btn--text">
              {KO[act.key]}
            </a>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
