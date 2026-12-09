"use client";
// S01 시작·이어하기(01장 1.4.9): POST /api/surveys → /d/[id]. 미완료 세션이 있으면 이어하기 배너.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { KO, t } from "../copy/ko";
import { serverText, toErr, type ErrBody, type ServerErr } from "../lib/gen-errors";
import { track } from "../lib/track";

interface Current {
  id: string;
  answered: number;
}
const PURPOSES: [string | null, string][] = [
  ["saas", KO["landing.purpose.saas"]],
  ["portfolio", KO["landing.purpose.portfolio"]],
  ["local_business", KO["landing.purpose.local"]],
  [null, KO["landing.purpose.unknown"]],
];

/** fixture*: 01장 1.12.1 상태 트리거 화면용 고정 값(ASM-208). */
export function StartButton({
  fixtureResume,
  fixturePurpose,
}: { fixtureResume?: number; fixturePurpose?: string } = {}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const landing = useRef<Promise<void> | null>(null);
  const [current, setCurrent] = useState<Current | null>(
    fixtureResume ? { id: "fixture", answered: fixtureResume } : null,
  );
  const [purpose, setPurpose] = useState<string | null>(fixturePurpose ?? null);
  /** 시작 거부(1.12: RATE_LIMITED 토스트·SURVEY_ITEMS_INSUFFICIENT 등 INTERNAL 문구 + [다시 시도]). */
  const [err, setErr] = useState<ServerErr | null>(null);
  useEffect(() => {
    // 첫 방문: landing_view 응답이 anon_id 쿠키를 심은 뒤에 세션을 만든다(동시 발급 경합 방지)
    landing.current = track("landing_view", { path: window.location.pathname });
    if (fixtureResume) return;
    void fetch("/api/surveys/current").then(async (r) => {
      if (r.ok) setCurrent((await r.json()) as Current);
    });
  }, [fixtureResume]);
  async function start(restart: boolean) {
    setBusy(true);
    setErr(null);
    await landing.current;
    const r = await fetch("/api/surveys", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        entry: "landing",
        ...(purpose ? { purposeHint: purpose } : {}),
        ...(restart ? { restart: true } : {}),
      }),
    });
    setBusy(false);
    if (r.ok) return router.push(`/d/${((await r.json()) as { id: string }).id}`);
    const j = (await r.json().catch(() => ({}))) as { error?: ErrBody };
    setErr(toErr(j.error));
  }
  return (
    <div>
      {current && current.answered > 0 ? (
        <div role="status" className="svc-section">
          <p>{t("landing.resume", { n: current.answered })}</p>
          <button
            className="svc-btn svc-btn--primary"
            onClick={() => void start(false)}
            disabled={busy}
          >
            {KO["landing.resume.yes"]}
          </button>{" "}
          <button className="svc-btn" onClick={() => void start(true)} disabled={busy}>
            {KO["landing.resume.restart"]}
          </button>
        </div>
      ) : null}
      <fieldset style={{ border: 0, padding: 0 }}>
        <legend className="svc-muted">{KO["landing.purpose.q"]}</legend>
        {PURPOSES.map(([v, label]) => (
          <button
            key={label}
            className="svc-btn"
            aria-pressed={purpose === v}
            onClick={() => setPurpose(v)}
            style={{ margin: "4px 8px 4px 0" }}
          >
            {label}
          </button>
        ))}
      </fieldset>
      <p>
        <button
          className="svc-btn svc-btn--primary"
          onClick={() => void start(true)}
          disabled={busy}
        >
          {KO["landing.cta"]}
        </button>
      </p>
      {err ? (
        <p role="alert" data-testid="start-error" data-code={err.code}>
          {serverText(err)}
          {err.code !== "RATE_LIMITED" ? (
            <>
              {" "}
              <button
                type="button"
                className="svc-btn svc-btn--text"
                onClick={() => void start(true)}
                disabled={busy}
              >
                {KO["s15.retry"]}
              </button>
            </>
          ) : null}
        </p>
      ) : null}
      <p className="svc-muted">
        {KO["landing.consent"]} <a href="/privacy">개인정보처리방침</a>
      </p>
    </div>
  );
}
