"use client";
// S10 내보내기 모달(01장 1.9): 저장 → 버전 게이트 확인 → 예시 문구 경고 → 형식 1~3 → 고지 → 형식마다 POST·폴링·다운로드.
import { useEffect, useRef, useState } from "react";
import { KO, t, type CopyKey } from "../../../copy/ko";
import type { S10State } from "../../../lib/edit-states";
import type { SaveStatus } from "./use-save";

const FORMATS = [
  { id: "html_zip", key: "export.f.html" },
  { id: "react_zip", key: "export.f.react" },
  { id: "dtcg_json", key: "export.f.dtcg" },
] as const;
type Fmt = (typeof FORMATS)[number]["id"];
type Row = { state: "running" | "done" | "failed"; code?: string; retryAfterS?: number };
/** 실패 코드 → 1.12 문구(원문 코드 비노출). */
function failText(r: Row): string {
  if (r.code === "RATE_LIMITED")
    return t("error.RATE_LIMITED", { retryAfterS: r.retryAfterS ?? 60 });
  if (r.code === "VERSION_GATE_NOT_PASSED") return KO["error.VERSION_GATE_NOT_PASSED"];
  if (r.code === "EXPORT_ERROR" || r.code === "EXPORT_LICENSE_MISSING") return KO["export.error"];
  const k = `error.${r.code ?? "INTERNAL"}`;
  return k in KO ? KO[k as CopyKey] : KO["export.error"];
}
const POLL_MS = 2_000;
const FORCED_ROWS: Partial<Record<S10State, Partial<Record<Fmt, Row>>>> = {
  building: { html_zip: { state: "running" } },
  export_failed: { html_zip: { state: "failed", code: "EXPORT_ERROR" } },
  rate_limited: { html_zip: { state: "failed", code: "RATE_LIMITED" } },
  done: { html_zip: { state: "done" } },
};
const POLL_MAX = 90;

export function ExportModal(p: {
  versionId: string;
  status: SaveStatus;
  dirty: boolean;
  examples: number;
  save: () => Promise<boolean>;
  onClose: () => void;
  onFix: () => void;
  onShowProblems: () => void;
  forced?: S10State | undefined;
}) {
  const f0 = p.forced;
  const [picked, setPicked] = useState<Set<Fmt>>(new Set(["html_zip"]));
  const [rows, setRows] = useState<Partial<Record<Fmt, Row>>>((f0 && FORCED_ROWS[f0]) ?? {});
  const [exampleOk, setExampleOk] = useState(false);
  const [toast, setToast] = useState(f0 === "done");
  const examples = f0 === "placeholder_warning" ? 2 : p.examples;
  const dialog = useRef<HTMLDivElement | null>(null);
  const { save, dirty } = p;
  // 1. 미저장 op가 있으면 먼저 저장(pre_export)
  useEffect(() => {
    if (dirty) void save();
  }, [dirty, save]);
  useEffect(() => dialog.current?.focus(), []);

  const busy = Object.values(rows).some((r) => r?.state === "running");
  const gate: CopyKey | null =
    p.dirty || p.status === "saving" || p.status === "pending"
      ? "export.checking"
      : p.status === "failed"
        ? "export.failedGate"
        : null;
  const canDownload =
    !p.dirty && p.status === "passed" && picked.size > 0 && !busy && (examples === 0 || exampleOk);
  const failed = Object.values(rows).find((r) => r?.state === "failed");

  const run = async (format: Fmt) => {
    setRows((r) => ({ ...r, [format]: { state: "running" } }));
    const res = await fetch(`/api/mockup-versions/${p.versionId}/exports`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": `k_${crypto.randomUUID().replace(/-/g, "")}`,
      },
      body: JSON.stringify({ format }),
    });
    const b = (await res.json().catch(() => ({}))) as {
      exportId?: string;
      error?: { code?: string; retryAfterS?: number };
    };
    if (res.status !== 202 || !b.exportId) {
      const row: Row = { state: "failed", code: b.error?.code ?? "EXPORT_ERROR" };
      if (b.error?.retryAfterS !== undefined) row.retryAfterS = b.error.retryAfterS;
      setRows((r) => ({ ...r, [format]: row }));
      return;
    }
    for (let i = 0; i < POLL_MAX; i += 1) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      const g = await fetch(`/api/exports/${b.exportId}`);
      const e = (await g.json().catch(() => ({}))) as {
        status?: string;
        downloadUrl?: string;
        errorCode?: string;
      };
      if (e.status === "succeeded" && e.downloadUrl) {
        const a = document.createElement("a");
        a.href = e.downloadUrl;
        a.download = "";
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setRows((r) => ({ ...r, [format]: { state: "done" } }));
        setToast(true);
        return;
      }
      if (e.status === "failed") {
        setRows((r) => ({
          ...r,
          [format]: { state: "failed", code: e.errorCode ?? "EXPORT_ERROR" },
        }));
        return;
      }
    }
    setRows((r) => ({ ...r, [format]: { state: "failed", code: "EXPORT_ERROR" } }));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-title"
      className="svc-modal"
      tabIndex={-1}
      ref={dialog}
      data-testid="export-modal"
      data-screen="S10"
      data-state={f0}
      onKeyDown={(e) => e.key === "Escape" && !busy && p.onClose()}
    >
      <div className="svc-card">
        <h2 id="export-title">{KO["edit.export"]}</h2>
        {gate ? (
          <p role="status" data-testid="export-gate">
            {KO[gate]}
            {gate === "export.failedGate" ? (
              <>
                {" "}
                <button type="button" className="svc-btn svc-btn--text" onClick={p.onShowProblems}>
                  {KO["export.backToEdit"]}
                </button>
              </>
            ) : null}
          </p>
        ) : null}
        {examples > 0 && !exampleOk ? (
          <p role="status" data-testid="export-examples">
            {t("export.examples", { n: examples })}{" "}
            <button type="button" className="svc-btn svc-btn--text" onClick={p.onFix}>
              {KO["export.fix"]}
            </button>
            <button
              type="button"
              className="svc-btn svc-btn--text"
              onClick={() => setExampleOk(true)}
            >
              {KO["export.proceed"]}
            </button>
          </p>
        ) : null}
        <fieldset>
          <legend>{KO["export.formats"]}</legend>
          {FORMATS.map((f) => (
            <label key={f.id} className="svc-edit-field">
              <span>
                <input
                  type="checkbox"
                  name="format"
                  value={f.id}
                  checked={picked.has(f.id)}
                  onChange={(e) =>
                    setPicked((s) => {
                      const n = new Set(s);
                      if (e.target.checked) n.add(f.id);
                      else n.delete(f.id);
                      return n;
                    })
                  }
                />{" "}
                {KO[f.key]}
              </span>
              {rows[f.id] ? (
                <span
                  className="svc-muted"
                  data-testid={`export-row-${f.id}`}
                  data-state={rows[f.id]?.state}
                >
                  {KO[`export.row.${rows[f.id]?.state ?? "running"}` as CopyKey]}
                </span>
              ) : null}
            </label>
          ))}
        </fieldset>
        <p className="svc-muted" data-testid="export-notice">
          {KO["export.notice"]}
        </p>
        {failed ? (
          <p role="alert" data-testid="export-error">
            {failText(failed)}
            {failed.code === "VERSION_GATE_NOT_PASSED" ? (
              <>
                {" "}
                <button type="button" className="svc-btn svc-btn--text" onClick={p.onShowProblems}>
                  {KO["export.backToEdit"]}
                </button>
              </>
            ) : failed.code !== "RATE_LIMITED" ? (
              <>
                {" "}
                <a href="/support" className="svc-btn svc-btn--text">
                  {KO["brief.support"]}
                </a>
              </>
            ) : null}
          </p>
        ) : null}
        <button
          type="button"
          className="svc-btn svc-btn--primary"
          disabled={!canDownload}
          aria-disabled={!canDownload}
          data-testid="export-download"
          onClick={() => {
            for (const f of FORMATS) if (picked.has(f.id)) void run(f.id);
          }}
        >
          {KO["export.download"]}
        </button>{" "}
        <button type="button" className="svc-btn svc-btn--text" onClick={p.onClose} disabled={busy}>
          {KO["export.close"]}
        </button>
        {toast ? (
          <p role="status" data-testid="export-toast">
            {KO["export.done"]}
          </p>
        ) : null}
      </div>
    </div>
  );
}
