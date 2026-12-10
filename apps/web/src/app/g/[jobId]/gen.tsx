"use client";
// S07(01장 1.6): GenerationView 폴링(pollAfterMs, ETag), 단계 4단(서버 progressPct만), 경과 시간, 취소 시트.
// S08(1.7): 노출 시안 카드(변형 라벨·설명·AI 생성 배지·기본 구성 배지), 부분 성공·폴백·템플릿 문구 안내,
//   큰 미리보기 = 선택 변형 previewUrl iframe(sandbox="", 다른 등록 도메인, 1280·375 축소 표시, ASM-129).
import { Feedback } from "./feedback";
import { Regen } from "./regen";
import { useEffect, useRef, useState } from "react";
import type { GenerationView, Purpose } from "@tastefit/api-contract";
import { AXIS_POLES, KO, t, type CopyKey } from "../../../copy/ko";
import { track } from "../../../lib/track";
import type { VariantPlain } from "../../../server/generations";

const VARIANTS = ["v_true", "v_fit", "v_bal"] as const;
const STEPS: { phases: string[]; key: CopyKey }[] = [
  { phases: ["compiling"], key: "gen.phase.compiling" },
  { phases: ["generating"], key: "gen.phase.generating" },
  { phases: ["rendering", "scoring", "repairing", "fallback"], key: "gen.phase.rendering" },
  { phases: ["selecting"], key: "gen.phase.selecting" },
];
const ORDER = [
  "queued",
  "compiling",
  "generating",
  "rendering",
  "scoring",
  "repairing",
  "fallback",
  "selecting",
  "done",
];
const TERMINAL = new Set(["succeeded", "partial", "fallback", "failed", "canceled"]);
/** 1.6.4 시간 경과 규칙(R-25). */
const SLOW_S = 90;
const mmss = (s: number): string =>
  `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** 1.15.3 variant.v_fit.desc의 {용도 라벨} = S06 용도 칩과 같은 문구. */
const PURPOSE_LABEL: Record<Purpose, CopyKey> = {
  saas: "landing.purpose.saas",
  portfolio: "landing.purpose.portfolio",
  local_business: "landing.purpose.local",
};

/** 1.7.3 [이 시안 다듬기]: select(v1, 재호출 200) → /edit/[mockupId]. */
async function selectAndEdit(mockupId: string): Promise<void> {
  const r = await fetch(`/api/mockups/${mockupId}/select`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  if (r.status === 200 || r.status === 201) window.location.assign(`/edit/${mockupId}`);
}

/** 받침에 따라 을/를. */
const obj = (w: string): string => {
  const c = w.charCodeAt(w.length - 1);
  const jong = c >= 0xac00 && c <= 0xd7a3 ? (c - 0xac00) % 28 : 0;
  return `${w}${jong ? "을" : "를"}`;
};
type Card = GenerationView["mockups"][number];
/** 1.7.1 보정 칩(movedAxes ≤ 2, calib.*). */
function calibChips(m: Card, purposeLabel: string, typeName: string): string[] {
  return m.movedAxes.slice(0, 2).map((x) => {
    const [name, lo, hi] = AXIS_POLES[x.axis] ?? [x.axis, "", ""];
    const vars = {
      purpose: purposeLabel,
      type: typeName,
      axisObj: obj(name),
      dir: `${x.direction === "up" ? hi : lo} 쪽`,
    };
    return t(`calib.${x.reason}` as CopyKey, vars);
  });
}
/** 1.7.1 "취향 그대로와 다른 점"(diffFromTrue 상위 2, l2.plain.*). */
function diffWords(m: Card, values: Record<string, string>): string[] {
  return m.diffFromTrue.slice(0, 2).map((k) => {
    const v = values[k] ?? "";
    const key =
      k === "depth"
        ? `l2.plain.depth.${v.split("|")[1] ?? ""}`
        : k === "shape.radius_family" || k === "space.density"
          ? `l2.plain.${k}.${v}`
          : `l2.plain.${k}`;
    return key in KO ? KO[key as CopyKey] : KO["l2.plain.signature"];
  });
}

/** 01장 1.6.4 대기 60초 초과 안내. */
const QUEUED_LONG_S = 60;

export function Gen({
  jobId,
  purpose,
  plain = {},
  projectId = null,
  fixture,
}: {
  jobId: string;
  purpose: Purpose | null;
  plain?: Record<string, VariantPlain>;
  /** 다시 만들기 대상 프로젝트(소유 잡일 때만). */
  projectId?: string | null;
  /** 01장 1.12.1 상태 트리거 화면(ASM-208): 고정 뷰·시각, 폴링 없음. */
  fixture?: { state: string; view: GenerationView | null; err: number | null; nowMs: number };
}) {
  const [v, setV] = useState<GenerationView | null>(fixture?.view ?? null);
  const [err, setErr] = useState<number | null>(fixture?.err ?? null);
  const [now, setNow] = useState(fixture?.nowMs ?? Date.now());
  const [sheet, setSheet] = useState<string | null>(null);
  const [sel, setSel] = useState<(typeof VARIANTS)[number] | null>(null);
  const [vp, setVp] = useState<1280 | 375>(1280);
  const etag = useRef<string | null>(null);
  useEffect(() => {
    if (fixture) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const r = await fetch(`/api/generations/${jobId}`, {
        headers: etag.current ? { "if-none-match": etag.current } : {},
      });
      let next: GenerationView | null = null;
      if (r.status === 200) {
        etag.current = r.headers.get("etag");
        next = (await r.json()) as GenerationView;
        setV(next);
      } else if (r.status !== 304) setErr(r.status);
      if (!stop && r.status !== 404 && r.status !== 401) {
        const after = next ? next.pollAfterMs : 1000;
        if (after !== null) timer = setTimeout(() => void poll(), after);
      }
    };
    void poll();
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
      clearInterval(tick);
    };
  }, [jobId, fixture]);
  // 01장 1.16 mockup_view: 변형 미리보기 최초 표시(변형별 1회)
  const viewed = useRef(new Set<string>());
  const shownCard =
    v?.mockups.find((m) => m.variant === sel && m.previewUrl) ??
    v?.mockups.find((m) => m.previewUrl);
  useEffect(() => {
    if (!shownCard || viewed.current.has(shownCard.mockupId)) return;
    viewed.current.add(shownCard.mockupId);
    void track("mockup_view", {
      job_id: jobId,
      mockup_id: shownCard.mockupId,
      variant: shownCard.variant,
    });
  }, [shownCard, jobId]);
  const st = fixture?.state ?? "default";
  if (err === 404 || err === 401)
    return (
      <main className="svc-wrap" data-screen="S07" data-state={st}>
        <h1>{KO["error.NOT_FOUND"]}</h1>
        <p>
          <a className="svc-btn svc-btn--primary" href="/me">
            {KO["me.title"]}
          </a>
        </p>
      </main>
    );
  if (!v)
    return err ? (
      <main className="svc-wrap" data-screen="S08" data-state={st}>
        <p role="alert">{KO["gen.loadFailed"]}</p>
        <p>
          <a className="svc-btn" href={`/g/${jobId}`}>
            {KO["s15.retry"]}
          </a>
        </p>
      </main>
    ) : (
      <main className="svc-wrap" aria-busy="true" data-state={st} />
    );
  const done = TERMINAL.has(v.status);
  const at = ORDER.indexOf(v.phase);
  const elapsed = (now - Date.parse(v.queuedAt)) / 1000;
  const started = v.startedAt ? (now - Date.parse(v.startedAt)) / 1000 : 0;
  const real = v.mockups.filter((m) => !m.isFallback).length;
  const shown =
    v.mockups.find((m) => m.variant === sel && m.previewUrl) ?? v.mockups.find((m) => m.previewUrl);
  // 축소 표시: 미리보기 영역 폭(최대 840px)에 맞춰 transform: scale(1.7.1)
  const boxW = vp === 1280 ? 840 : 375;
  const scale = boxW / vp;
  const cancel = async () => {
    const me = (await (await fetch("/api/me")).json()) as {
      quota?: { refundableCancelsLeft: number };
    };
    const msg =
      real > 0
        ? KO["gen.cancel.used"]
        : (me.quota?.refundableCancelsLeft ?? 0) > 0
          ? KO["gen.cancel.refund"]
          : KO["gen.cancel.noRefund"];
    setSheet(msg);
  };
  const confirmCancel = async () => {
    setSheet(null);
    await fetch(`/api/generations/${jobId}/cancel`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
  };
  return (
    <main className="svc-wrap" data-screen={done ? "S08" : "S07"} data-state={st}>
      <header className="svc-header">
        <h1 className="svc-display">
          {!done
            ? KO["gen.title"]
            : v.status === "failed"
              ? KO["gen.failedTitle"]
              : v.status === "canceled"
                ? KO["gen.canceledTitle"]
                : KO["gen.phase.done"]}
        </h1>
        {!done ? <span data-testid="elapsed">{mmss(elapsed)}</span> : null}
        {!done ? (
          <button className="svc-btn svc-btn--text" type="button" onClick={() => void cancel()}>
            {KO["gen.cancel"]}
          </button>
        ) : null}
      </header>
      {!done ? (
        <section aria-live="polite" data-testid="steps">
          {v.status === "queued" || v.phase === "queued" ? (
            // 1.6.2: 대기(queued)도 한 단계 행이다 → 재접속 시 현재 단계로 표시(AC-01-31, ASM-218)
            <p aria-current="step">
              {KO["gen.phase.queued"]}{" "}
              {v.queuePosition !== null
                ? v.queuePosition <= 1
                  ? KO["gen.queue.next"]
                  : t("gen.queue.ahead", { n: v.queuePosition - 1 })
                : null}
              {elapsed > QUEUED_LONG_S ? (
                <span className="svc-muted" data-testid="queued-long">
                  {" "}
                  {KO["gen.queue.long"]}
                </span>
              ) : null}
            </p>
          ) : (
            <ol>
              {STEPS.map((s) => {
                const idx = Math.max(...s.phases.map((x) => ORDER.indexOf(x)));
                const cur = s.phases.includes(v.phase);
                const label =
                  cur && v.phase === "repairing"
                    ? KO["gen.phase.repairing"]
                    : cur && v.phase === "fallback"
                      ? KO["gen.phase.fallback"]
                      : KO[s.key];
                return (
                  <li
                    key={s.key}
                    aria-current={cur ? "step" : undefined}
                    className={!cur && idx > at ? "svc-muted" : undefined}
                  >
                    {idx < at && !cur ? "✓ " : ""}
                    {cur ? <strong>{label}</strong> : label}
                  </li>
                );
              })}
            </ol>
          )}
          <div
            className="svc-progress"
            role="progressbar"
            aria-valuenow={v.progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <span style={{ width: `${v.progressPct}%` }} />
          </div>
          {started >= SLOW_S ? <p className="svc-muted">{KO["gen.slow"]}</p> : null}
        </section>
      ) : null}
      {sheet ? (
        <section role="dialog" aria-modal="true" className="svc-card">
          <p>{sheet}</p>
          <button
            className="svc-btn svc-btn--primary"
            type="button"
            onClick={() => void confirmCancel()}
          >
            {KO["gen.cancel"]}
          </button>{" "}
          <button className="svc-btn svc-btn--text" type="button" onClick={() => setSheet(null)}>
            ✕
          </button>
        </section>
      ) : null}
      {done && v.status === "failed" ? (
        <section role="alert" data-testid="failed">
          <p>
            {v.errorCode && `error.${v.errorCode}` in KO
              ? KO[`error.${v.errorCode}` as CopyKey]
              : KO["gen.failed"]}
          </p>
          <Regen projectId={projectId} label="gen.retry" confirm={false} />
        </section>
      ) : null}
      {done && v.status === "fallback" ? (
        <section role="note">
          <p>{KO["drafts.fallback"]}</p>
          <Regen projectId={projectId} label="gen.retry" confirm={false} />
        </section>
      ) : null}
      {done && (v.status === "succeeded" || v.status === "partial") ? (
        <p>
          <Regen projectId={projectId} label="gen.regenSame" confirm />
        </p>
      ) : null}
      {done && v.status !== "fallback" && real > 0 && real < 3 ? (
        <p role="note">{KO["drafts.partial"]}</p>
      ) : null}
      {done && v.copySource === "template" ? <p role="note">{KO["drafts.templateCopy"]}</p> : null}
      {shown ? (
        <section data-testid="preview" aria-label={KO["preview.title"]}>
          <div role="group">
            <button
              className="svc-btn svc-btn--text"
              type="button"
              aria-pressed={vp === 1280}
              onClick={() => setVp(1280)}
            >
              {KO["preview.desktop"]}
            </button>
            <button
              className="svc-btn svc-btn--text"
              type="button"
              aria-pressed={vp === 375}
              onClick={() => setVp(375)}
            >
              {KO["preview.mobile"]}
            </button>
            <a
              className="svc-btn svc-btn--text"
              href={shown.previewUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              {KO["preview.fullscreen"]}
            </a>
          </div>
          <div style={{ width: boxW, height: 800 * scale, overflow: "hidden" }}>
            <iframe
              key={`${shown.mockupId}-${vp}`}
              src={shown.previewUrl}
              sandbox=""
              referrerPolicy="no-referrer"
              title={KO["preview.title"]}
              width={vp}
              height={800}
              style={{ border: 0, transform: `scale(${scale})`, transformOrigin: "0 0" }}
            />
          </div>
        </section>
      ) : null}
      <section className="svc-grid" data-testid="cards">
        {VARIANTS.map((variant) => {
          const m = v.mockups.find((x) => x.variant === variant);
          return (
            <article
              key={variant}
              className="svc-card"
              data-variant={variant}
              data-ready={m ? "true" : "false"}
            >
              <h2>{KO[`variant.${variant}.label`]}</h2>
              <p className="svc-muted">
                {t(`variant.${variant}.desc`, {
                  purpose: purpose ? KO[PURPOSE_LABEL[purpose]] : "",
                })}
              </p>
              {m ? (
                <>
                  <span className="svc-badge" aria-label="AI로 생성된 시안">
                    {KO["drafts.aiBadge"]}
                  </span>
                  {m.isFallback ? (
                    <span className="svc-badge">{KO["drafts.fallbackBadge"]}</span>
                  ) : null}
                  {m.useSampleContent ? (
                    <span className="svc-badge">{KO["drafts.sample"]}</span>
                  ) : null}
                  {calibChips(
                    m,
                    purpose ? KO[PURPOSE_LABEL[purpose]] : "",
                    plain[variant]?.typeNameKo ?? "",
                  ).map((c) => (
                    <span key={c} className="svc-badge" data-testid="calib-chip">
                      {c}
                    </span>
                  ))}
                  {variant !== "v_true" && m.diffFromTrue.length > 0 ? (
                    <p className="svc-muted" data-testid="diff-row">
                      {KO["drafts.diffTitle"]}:{" "}
                      {diffWords(m, plain[variant]?.values ?? {}).join(" · ")}
                    </p>
                  ) : null}
                  {m.photoSubstituted ? (
                    <p className="svc-muted">{KO["drafts.photoSubstituted"]}</p>
                  ) : null}
                  {m.screenshotUrl ? (
                    <img src={m.screenshotUrl} alt={KO[`variant.${variant}.label`]} />
                  ) : null}
                  <button
                    className="svc-btn svc-btn--primary"
                    type="button"
                    data-testid={`edit-${variant}`}
                    onClick={() => void selectAndEdit(m.mockupId)}
                  >
                    {KO["drafts.edit"]}
                  </button>
                  {m.previewUrl ? (
                    <button
                      className="svc-btn svc-btn--text"
                      type="button"
                      aria-pressed={shown?.mockupId === m.mockupId}
                      onClick={() => setSel(variant)}
                    >
                      {KO["preview.show"]}
                    </button>
                  ) : null}
                  <Feedback mockupId={m.mockupId} />
                </>
              ) : (
                <div className="svc-stage" aria-hidden="true" />
              )}
            </article>
          );
        })}
      </section>
    </main>
  );
}
