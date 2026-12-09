"use client";
// S06 브리프(01장 1.5.5): 검증·정규화는 서버와 같은 validateBrand(@tastefit/api-contract). 익명이면 임시본 저장 후 로그인 게이트,
// 로그인 상태면 프로젝트 → 생성(Idempotency-Key = 제출 1회당 UUID) → /g/[jobId].
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ACTIONS_BY_PURPOSE,
  BRAND_LIMITS,
  validateBrand,
  type BrandIssue,
  type Purpose,
} from "@tastefit/api-contract";
import { KO, t, type CopyKey } from "../../copy/ko";
import { SAMPLE_BRIEFS, type S06State } from "../../lib/brief-states";

const PURPOSE_LABEL: Record<Purpose, CopyKey> = {
  saas: "landing.purpose.saas",
  portfolio: "landing.purpose.portfolio",
  local_business: "landing.purpose.local",
};
const FIELD: Record<string, CopyKey> = {
  name: "brief.name",
  description: "brief.description",
  primaryAction: "brief.action",
  audience: "brief.audience",
  keyPoints: "brief.keyPoints",
  brandColor: "brief.color",
};
interface Form {
  purpose: Purpose | null;
  name: string;
  description: string;
  primaryAction: string;
  audience: string;
  keyPoints: string;
  brandColor: string;
}
const EMPTY: Form = {
  purpose: null,
  name: "",
  description: "",
  primaryAction: "",
  audience: "",
  keyPoints: "",
  brandColor: "",
};
const toRaw = (f: Form) => ({
  name: f.name,
  description: f.description,
  primaryAction: f.primaryAction as never,
  ...(f.audience.trim() ? { audience: f.audience } : {}),
  ...(f.keyPoints.trim() ? { keyPoints: f.keyPoints.split("\n").filter((x) => x.trim()) } : {}),
  ...(f.brandColor.trim() ? { brandColor: f.brandColor } : {}),
});
function message(i: BrandIssue): string {
  const key = i.path.replace(/^brand\./, "").split(".")[0] ?? "";
  const lim = (BRAND_LIMITS as Record<string, unknown>)[key === "keyPoints" ? "keyPoint" : key] as
    readonly [number, number] | undefined;
  switch (i.code) {
    case "required":
      return t("brief.err.required", { field: KO[FIELD[key] ?? "brief.name"] });
    case "too_short":
      return t("brief.err.short", { min: lim?.[0] ?? 0 });
    case "too_long":
      return t("brief.err.long", { max: lim?.[1] ?? 0 });
    case "url":
      return KO["brief.err.url"];
    case "color":
      return KO["brief.err.color"];
    default:
      return i.code;
  }
}

/** 서버 거부 코드 → 1.12 문구(원문 코드는 보이지 않는다). */
type ServerErr = {
  code: string;
  reason?: string | undefined;
  retryAfterS?: number | undefined;
  jobId?: string | undefined;
};
type ErrBody = {
  code: string;
  retryAfterS?: number;
  details?: { reason?: string; jobId?: string };
};
const toErr = (e: ErrBody | undefined): ServerErr => ({
  code: e?.code ?? "INTERNAL",
  reason: e?.details?.reason,
  retryAfterS: e?.retryAfterS,
  jobId: e?.details?.jobId,
});
/** 1.12 표 행동 버튼(링크). */
function serverAction(e: ServerErr): { href: string; key: CopyKey } | null {
  switch (e.code) {
    case "BLOCKED_BRAND":
      return { href: "/support", key: "brief.support" };
    case "JOB_IN_PROGRESS":
      return e.jobId ? { href: `/g/${e.jobId}`, key: "brief.jobProgress" } : null;
    case "PROJECT_LIMIT":
      return { href: "/me", key: "brief.cleanup" };
    case "QUOTA_DAY":
    case "QUOTA_MONTH":
      return { href: "/me", key: e.reason === "cost_cap" ? "brief.myRecords" : "brief.toMe" };
    default:
      return null;
  }
}
function serverText(e: ServerErr, left?: number): string {
  if (e.code === "QUOTA_DAY" && e.reason === "cost_cap") return KO["brief.quotaCostCap"];
  if (e.code === "BLOCKED_BRAND") {
    const k = `brief.blocked.${e.reason ?? ""}`;
    return k in KO ? KO[k as CopyKey] : KO["brief.blocked"];
  }
  if (e.code === "RATE_LIMITED")
    return t("error.RATE_LIMITED", { retryAfterS: left ?? e.retryAfterS ?? 60 });
  const k = `error.${e.code}`;
  return k in KO ? KO[k as CopyKey] : KO["error.INTERNAL"];
}
function maskedText(m: Record<string, unknown>): string | null {
  const list = Object.entries(m)
    .filter(([, n]) => Number(n) > 0)
    .map(([k, n]) => {
      const key = `brief.pii.${k}`;
      return `${key in KO ? KO[key as CopyKey] : k} ${String(n)}건`;
    });
  return list.length ? t("brief.masked", { list: list.join(", ") }) : null;
}
type Me = {
  quota?: { dayLimit: number; dayUsed: number; monthLimit: number; monthUsed: number };
} | null;

/** 01장 1.12.1 S06 상태 → 고정 폼·안내(ASM-208). */
function fixture(st: S06State): {
  f: Form;
  issues: BrandIssue[];
  server: ServerErr | null;
  masked: string | null;
  attest: boolean | null;
  me: Me;
  note: CopyKey | null;
  sample: string | null;
} {
  const sample: Form = { ...SAMPLE_BRIEFS.saas, purpose: "saas" };
  const f: Form = {
    purpose: "saas",
    name: "한결",
    description: "작은 팀을 위한 일정 관리 도구를 만들어요",
    primaryAction: "signup",
    audience: "",
    keyPoints: "",
    brandColor: "",
  };
  const quota = { dayLimit: 3, dayUsed: 1, monthLimit: 15, monthUsed: 4 };
  const base = {
    f,
    issues: [],
    server: null,
    masked: null,
    attest: null,
    me: { quota },
    note: null,
    sample: null,
  };
  const err = (code: string, reason?: string) => ({ ...base, server: { code, reason } });
  switch (st) {
    case "field_errors": {
      const bad: Form = { ...f, name: "", description: "www.example.com 짧음", brandColor: "#12" };
      const v = validateBrand("saas", toRaw(bad));
      return { ...base, f: bad, issues: v.ok ? [] : v.issues };
    }
    case "pii_masked":
      return { ...base, masked: maskedText({ phone: 1 }) };
    case "blocked_brand_high_risk":
      return err("BLOCKED_BRAND", "high_risk");
    case "blocked_brand_phishing":
      return err("BLOCKED_BRAND", "phishing_term");
    case "attestation_required":
      return { ...base, attest: false, server: { code: "BRAND_ATTESTATION_REQUIRED" } };
    case "invite_required":
      return err("INVITE_REQUIRED");
    case "quota_day":
      return { ...err("QUOTA_DAY"), me: { quota: { ...quota, dayUsed: 3 } } };
    case "quota_month":
      return { ...err("QUOTA_MONTH"), me: { quota: { ...quota, dayUsed: 0, monthUsed: 15 } } };
    case "job_in_progress":
      return err("JOB_IN_PROGRESS");
    case "project_limit":
      return err("PROJECT_LIMIT");
    case "rate_limited":
      return err("RATE_LIMITED");
    case "gen_paused":
      return err("GEN_DISABLED");
    case "draft_restored":
      return { ...base, note: "brief.restored" };
    case "autosubmit":
      return { ...base, note: "brief.autosubmitting" };
    case "sample_filled":
      return { ...base, f: sample, note: "brief.sampleFilled", sample: JSON.stringify(sample) };
  }
}

export function Brief(p: {
  resultId: string;
  draftId: string | null;
  autosubmit: boolean;
  forced?: S06State | undefined;
}) {
  const router = useRouter();
  const fx = p.forced ? fixture(p.forced) : null;
  const [f, setF] = useState<Form>(fx?.f ?? EMPTY);
  const [issues, setIssues] = useState<BrandIssue[]>(fx?.issues ?? []);
  const [server, setServer] = useState<ServerErr | null>(fx?.server ?? null);
  const [masked, setMasked] = useState<string | null>(fx?.masked ?? null);
  const [attest, setAttest] = useState<boolean | null>(fx?.attest ?? null);
  const [me, setMe] = useState<Me | undefined>(fx ? fx.me : undefined);
  const [note, setNote] = useState<CopyKey | null>(fx?.note ?? null);
  /** "예시로 채우기" 직후 폼(수정 없이 제출하면 useSampleContent, 1.5.5.4). */
  const [sample, setSample] = useState<string | null>(fx?.sample ?? null);
  const auto = useRef(false);
  const project = useRef<{ id: string; key: string } | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [invite, setInvite] = useState("");
  const [inviteErr, setInviteErr] = useState(false);
  const storeKey = `tf_brief_${p.resultId}`;
  const fixed = p.forced !== undefined;

  useEffect(() => {
    if (fixed) return; // 상태 트리거 화면은 고정 픽스처(네트워크·저장소 0)
    void fetch("/api/me").then(async (r) => setMe(r.ok ? ((await r.json()) as never) : null));
    const restore = async () => {
      if (p.draftId) {
        const r = await fetch(`/api/brief-drafts/${p.draftId}`);
        if (r.ok) {
          const d = (await r.json()) as { purpose: Purpose; brand: Record<string, unknown> };
          const b = d.brand;
          setF({
            purpose: d.purpose,
            name: String(b.name ?? ""),
            description: String(b.description ?? ""),
            primaryAction: String(b.primaryAction ?? ""),
            audience: String(b.audience ?? ""),
            keyPoints: Array.isArray(b.keyPoints) ? (b.keyPoints as string[]).join("\n") : "",
            brandColor: String(b.brandColor ?? ""),
          });
          return;
        }
        if (r.status === 410) setNote("error.DRAFT_EXPIRED");
      }
      try {
        const v = localStorage.getItem(storeKey);
        if (v) setF({ ...EMPTY, ...(JSON.parse(v) as Partial<Form>) });
      } catch {
        // localStorage 사용 불가(사생활 모드 등)면 빈 폼
      }
    };
    void restore();
  }, [p.draftId, storeKey, fixed]);
  useEffect(() => {
    if (fixed) return;
    const id = setTimeout(() => {
      try {
        localStorage.setItem(storeKey, JSON.stringify(f));
      } catch {
        // 저장 실패는 무시(1.5.5.5 ①은 편의 기능)
      }
    }, 500);
    return () => clearTimeout(id);
  }, [f, storeKey, fixed]);

  const submit = async (attested = false) => {
    setServer(null);
    if (!f.purpose) {
      setIssues([{ path: "purpose", code: "required" }]);
      return;
    }
    const v = validateBrand(f.purpose, toRaw(f));
    if (!v.ok) {
      setIssues(v.issues);
      return;
    }
    setIssues([]);
    const body = {
      resultId: p.resultId,
      purpose: f.purpose,
      brand: toRaw(f),
      useSampleContent: sample !== null && sample === JSON.stringify(f),
    };
    if (!me) {
      const r = await fetch("/api/brief-drafts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = (await r.json().catch(() => ({}))) as {
        briefDraftId?: string;
        error?: { code: string; retryAfterS?: number };
      };
      if (!r.ok || !j.briefDraftId) return fail(toErr(j.error));
      const back = `/brief?result=${encodeURIComponent(p.resultId)}&draft=${j.briefDraftId}&autosubmit=1`;
      router.push(`/login?next=${encodeURIComponent(back)}`);
      return;
    }
    // 프로젝트는 만들어졌는데 생성 요청이 거부되면 같은 프로젝트로 재시도(중복 프로젝트 금지, 1.5.5.5 ④)
    // (입력을 고친 뒤면 새 프로젝트)
    const key = JSON.stringify(f);
    const projectId =
      project.current?.key === key ? project.current.id : await createProject(attested);
    if (!projectId) return;
    project.current = { id: projectId, key };
    const gr = await fetch(`/api/projects/${projectId}/generations`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": `g_${crypto.randomUUID()}`,
      },
      body: JSON.stringify({ kind: "initial" }),
    });
    const gj = (await gr.json().catch(() => ({}))) as { jobId?: string; error?: ErrBody };
    if (gr.status === 202 && gj.jobId) {
      try {
        localStorage.removeItem(storeKey);
      } catch {
        // 무시
      }
      router.push(`/g/${gj.jobId}`);
    } else fail(toErr(gj.error));
  };
  const createProject = async (attested: boolean): Promise<string | null> => {
    if (!f.purpose) return null;
    const body = {
      resultId: p.resultId,
      purpose: f.purpose,
      brand: toRaw(f),
      useSampleContent: sample !== null && sample === JSON.stringify(f),
    };
    const pr = await fetch("/api/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...body,
        ...(p.draftId ? { briefDraftId: p.draftId } : {}),
        ...(attested ? { brandAttested: true } : {}),
      }),
    });
    const pj = (await pr.json().catch(() => ({}))) as {
      projectId?: string;
      maskedFields?: Record<string, number>;
      error?: ErrBody & { details?: { issues?: BrandIssue[] } };
    };
    if (pr.status === 403 && pj.error?.code === "CONSENT_REQUIRED") {
      router.push(
        `/onboarding/consent?next=${encodeURIComponent(location.pathname + location.search)}`,
      );
      return null;
    }
    if (pj.error?.code === "BRAND_ATTESTATION_REQUIRED") {
      setAttest(false);
      fail(toErr(pj.error));
      return null;
    }
    if (pj.error?.details?.issues) {
      setIssues(pj.error.details.issues);
      return null;
    }
    if (!pr.ok || !pj.projectId) {
      fail(toErr(pj.error));
      return null;
    }
    setMasked(maskedText(pj.maskedFields ?? {}));
    return pj.projectId;
  };
  /** 거부 표시. RATE_LIMITED는 카운트다운 동안 제출 버튼 비활성(1.12). */
  const fail = (e: ServerErr) => {
    setServer(e);
    if (e.code === "RATE_LIMITED") setCooldown(e.retryAfterS ?? 60);
  };
  useEffect(() => {
    if (fixed || cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown, fixed]);
  const redeem = async () => {
    setInviteErr(false);
    const r = await fetch("/api/invites/redeem", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: invite.trim() }),
    });
    if (!r.ok) return setInviteErr(true);
    setServer(null);
    void submit(attest === true);
  };
  // 로그인·동의 후 복귀: 복원 + 검증 통과 시 자동 제출 1회(AC-01-02, 추가 클릭 0)
  useEffect(() => {
    if (fixed || !p.autosubmit || auto.current || !me || !f.purpose) return;
    auto.current = true;
    void submit();
  });

  const err = (k: string) =>
    issues.filter(
      (i) =>
        i.path === `brand.${k}` ||
        i.path.startsWith(`brand.${k}.`) ||
        (k === "purpose" && i.path === "purpose"),
    );
  const field = (k: keyof Form, label: CopyKey, max: number, multiline = false) => {
    const e = err(k);
    const id = `f-${k}`;
    const Tag = multiline ? "textarea" : "input";
    return (
      <p>
        <label htmlFor={id}>{KO[label]}</label>{" "}
        <Tag
          id={id}
          name={k}
          value={f[k] ?? ""}
          aria-invalid={e.length > 0}
          aria-describedby={e.length ? `${id}-err` : undefined}
          onChange={(ev) => setF({ ...f, [k]: ev.target.value })}
        />{" "}
        <span className="svc-muted">
          {Array.from(f[k] ?? "").length}/{max}
        </span>
        {e.length ? (
          <span id={`${id}-err`} role="alert">
            {message(e[0] as BrandIssue)}
          </span>
        ) : null}
      </p>
    );
  };
  const actions = f.purpose ? Object.entries(ACTIONS_BY_PURPOSE[f.purpose]) : [];
  return (
    <main className="svc-wrap" data-screen="S06" data-state={p.forced}>
      <p role="note">{KO["brief.pii"]}</p>
      {note ? <p role="status">{KO[note]}</p> : null}
      <fieldset>
        <legend>{KO["brief.purpose.q"]} *</legend>
        {(Object.keys(PURPOSE_LABEL) as Purpose[]).map((pp) => (
          <button
            key={pp}
            type="button"
            className="svc-btn"
            aria-pressed={f.purpose === pp}
            onClick={() => setF({ ...f, purpose: pp, primaryAction: "" })}
          >
            {KO[PURPOSE_LABEL[pp]]}
          </button>
        ))}
        {err("purpose").length ? <span role="alert">{KO["brief.err.purpose"]}</span> : null}{" "}
        <button
          type="button"
          className="svc-btn svc-btn--text"
          data-testid="brief-sample"
          onClick={() => {
            const pp = f.purpose ?? "saas";
            const nf: Form = { ...SAMPLE_BRIEFS[pp], purpose: pp };
            setF(nf);
            setIssues([]);
            setSample(JSON.stringify(nf));
            setNote("brief.sampleFilled");
          }}
        >
          {KO["brief.sample"]}
        </button>
      </fieldset>
      {field("name", "brief.name", BRAND_LIMITS.name[1])}
      {field("description", "brief.description", BRAND_LIMITS.description[1])}
      <fieldset>
        <legend>{KO["brief.action"]} *</legend>
        {actions.map(([id, label]) => (
          <label key={id}>
            <input
              type="radio"
              name="primaryAction"
              value={id}
              checked={f.primaryAction === id}
              onChange={() => setF({ ...f, primaryAction: id })}
            />{" "}
            {label}{" "}
          </label>
        ))}
      </fieldset>
      <details>
        <summary>{KO["brief.more"]}</summary>
        {field("audience", "brief.audience", BRAND_LIMITS.audience[1])}
        {field("keyPoints", "brief.keyPoints", BRAND_LIMITS.keyPoint[1], true)}
        {field("brandColor", "brief.color", 7)}
      </details>
      {me?.quota ? (
        <p className="svc-muted">
          {t("brief.remaining", {
            d: me.quota.dayLimit - me.quota.dayUsed,
            m: me.quota.monthLimit - me.quota.monthUsed,
          })}
        </p>
      ) : null}
      <p data-testid="ai-notice">{KO["brief.aiNotice"]}</p>
      {issues.length ? <p role="alert">{t("brief.errors", { n: issues.length })}</p> : null}
      {attest !== null ? (
        <p>
          <label>
            <input type="checkbox" checked={attest} onChange={(e) => setAttest(e.target.checked)} />{" "}
            {KO["brief.attest"]}
          </label>
        </p>
      ) : null}
      <p className="svc-bottombar">
        <button
          className="svc-btn svc-btn--primary"
          type="button"
          disabled={me === undefined || attest === false || cooldown > 0}
          onClick={() => void submit(attest === true)}
        >
          {KO["brief.cta"]}
        </button>
      </p>
      {masked ? <p role="status">{masked}</p> : null}
      {server ? (
        <div role="alert" data-code={server.code} className="svc-card" data-testid="brief-error">
          <p>{serverText(server, cooldown > 0 ? cooldown : undefined)}</p>
          {(() => {
            const a = serverAction(server);
            return a ? (
              <a href={a.href} className="svc-btn svc-btn--text">
                {KO[a.key]}
              </a>
            ) : null;
          })()}
          {server.code === "INVITE_REQUIRED" ? (
            <p>
              <label htmlFor="f-invite">{KO["brief.invite.label"]}</label>{" "}
              <input
                id="f-invite"
                name="invite"
                value={invite}
                aria-invalid={inviteErr}
                aria-describedby={inviteErr ? "f-invite-err" : undefined}
                onChange={(e) => setInvite(e.target.value)}
              />{" "}
              <button
                type="button"
                className="svc-btn"
                disabled={!invite.trim()}
                onClick={() => void redeem()}
              >
                {KO["brief.invite.submit"]}
              </button>
              {inviteErr ? <span id="f-invite-err">{KO["brief.invite.notFound"]}</span> : null}
            </p>
          ) : null}
        </div>
      ) : null}
    </main>
  );
}
