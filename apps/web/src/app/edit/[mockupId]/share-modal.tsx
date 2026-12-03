"use client";
// S11 시안 공유 설정(01장 1.10.1): 처음 켜면 저장 → POST /api/share → PATCH isPublic. 공유 시점 버전 안내·새 링크(DELETE 후 POST).
import { useCallback, useEffect, useRef, useState } from "react";
import { KO, t, type CopyKey } from "../../../copy/ko";
import { shareStateAction } from "./actions";

type State = Awaited<ReturnType<typeof shareStateAction>>;

async function call(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; code: string }> {
  const r = await fetch(path, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const b = (await r.json().catch(() => ({}))) as { error?: { code?: string } };
  return { status: r.status, code: b.error?.code ?? "" };
}

export function ShareModal(p: {
  mockupId: string;
  save: () => Promise<boolean>;
  settled: () => Promise<string>;
  versionId: () => string;
  onClose: () => void;
}) {
  const [st, setSt] = useState<State>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<CopyKey | null>(null);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const dialog = useRef<HTMLDivElement | null>(null);
  const reload = useCallback(async () => setSt(await shareStateAction(p.mockupId)), [p.mockupId]);
  useEffect(() => {
    void reload();
    dialog.current?.focus();
  }, [reload]);

  const fail = (r: { status: number; code: string }): boolean => {
    if (r.status < 300) return false;
    setCode(`${r.status} ${r.code}`);
    setMsg(
      r.code === "VERSION_GATE_NOT_PASSED"
        ? "share.gateNotPassed"
        : r.code === "SHARE_DISABLED"
          ? "share.disabled"
          : "share.error",
    );
    return true;
  };
  /** 링크 만들기(현재 버전 저장 후) → 공개. */
  const create = async (): Promise<void> => {
    // 현재 버전을 저장(pre_share)하고 버전 게이트 판정을 기다린다
    if (!(await p.save()) || (await p.settled()) !== "passed") {
      setMsg("share.gateNotPassed");
      return;
    }
    const c = await fetch("/api/share", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        targetType: "mockup",
        targetId: p.mockupId,
        versionId: p.versionId(),
      }),
    });
    const b = (await c.json().catch(() => ({}))) as { shareId?: string; error?: { code?: string } };
    if (fail({ status: c.status, code: b.error?.code ?? "" }) || !b.shareId) return;
    fail(await call("PATCH", `/api/share/${b.shareId}`, { isPublic: true }));
  };
  const toggle = async (on: boolean) => {
    setBusy(true);
    setMsg(null);
    try {
      if (on && !st) await create();
      else if (st) fail(await call("PATCH", `/api/share/${st.shareId}`, { isPublic: on }));
      await reload();
    } finally {
      setBusy(false);
    }
  };
  const renew = async () => {
    if (!st) return;
    setBusy(true);
    setMsg(null);
    try {
      if (!fail(await call("DELETE", `/api/share/${st.shareId}`))) await create();
      await reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-title"
      className="svc-modal"
      tabIndex={-1}
      ref={dialog}
      data-testid="share-modal"
      onKeyDown={(e) => e.key === "Escape" && p.onClose()}
    >
      <div className="svc-card">
        <h2 id="share-title">{KO["share.title"]}</h2>
        <label className="svc-edit-field">
          <span>
            <input
              type="checkbox"
              role="switch"
              checked={st?.isPublic === true}
              disabled={busy || msg === "share.disabled"}
              onChange={(e) => void toggle(e.target.checked)}
            />{" "}
            {KO["share.toggle"]}
          </span>
        </label>
        {st?.isPublic ? (
          <p>
            <input readOnly value={st.url} aria-label="공유 링크" data-testid="share-url" />{" "}
            <button
              type="button"
              className="svc-btn svc-btn--text"
              onClick={() => {
                void navigator.clipboard?.writeText(st.url).then(() => setCopied(true));
              }}
            >
              {KO["share.copy"]}
            </button>
            {copied ? <span role="status">{KO["share.copied"]}</span> : null}
          </p>
        ) : null}
        {st && st.currentNo > st.versionNo ? (
          <p data-testid="share-old">
            {t("share.oldVersion", { n: st.versionNo })}{" "}
            <button
              type="button"
              className="svc-btn svc-btn--text"
              disabled={busy}
              onClick={() => void renew()}
            >
              {KO["share.renew"]}
            </button>
          </p>
        ) : null}
        {msg ? (
          <p role="alert" data-testid="share-msg" data-code={code}>
            {KO[msg]}
          </p>
        ) : null}
        <button type="button" className="svc-btn svc-btn--text" onClick={p.onClose}>
          {KO["export.close"]}
        </button>
      </div>
    </div>
  );
}
