"use client";
// S04 로그인(01장 1.5.3): Google 버튼, 이메일 매직링크(Turnstile 통과 후 활성), 전송 후 60초 재전송 쿨다운.
import { useEffect, useState } from "react";
import { track } from "../../lib/track";
import { KO, t } from "../../copy/ko";
import { sendMagicLink } from "./actions";

/** 1.5.3 재전송 쿨다운(초). */
const COOLDOWN_S = 60;

/** 서버·클라이언트 오류 코드 → 01장 1.12.2 문구(코드 원문을 보이지 않는다). */
function errText(code: string | null): string | null {
  if (!code) return null;
  if (code === "CLIENT_LINK_EXPIRED") return KO["login.expired"];
  if (code === "CLIENT_AUTH_FAILED") return KO["login.authFailed"];
  if (code === "CLIENT_TURNSTILE_FAILED") return KO["login.turnstileFailed"];
  const k = `error.${code}`;
  return k in KO ? KO[k as keyof typeof KO] : KO["error.INTERNAL"];
}
/** 01장 1.12.1 S04 상태 → 표시할 오류 코드(상태 트리거 화면, ASM-208). */
const STATE_ERR: Record<string, string> = {
  link_expired: "CLIENT_LINK_EXPIRED",
  auth_failed: "CLIENT_AUTH_FAILED",
  signup_disabled: "SIGNUP_DISABLED",
  turnstile_failed: "CLIENT_TURNSTILE_FAILED",
};

export function Login(p: {
  next: string;
  error: string | null;
  localTurnstile: boolean;
  state?: string | null;
}) {
  const fixture = p.state === "email_sent" ? "owner@example.com" : "";
  const [email, setEmail] = useState(fixture);
  const [sent, setSent] = useState(p.state === "email_sent");
  const [left, setLeft] = useState(0);
  const [err, setErr] = useState<string | null>(
    errText(p.state ? (STATE_ERR[p.state] ?? null) : p.error),
  );
  const token = p.localTurnstile ? "local-ok" : "";
  useEffect(() => {
    // 01장 1.16 login_prompt_view(진입 시, trigger = next 경로로 판정)
    const n = p.next;
    const trigger = n.startsWith("/brief")
      ? "generate"
      : n.startsWith("/edit")
        ? "save"
        : n.startsWith("/me")
          ? "history"
          : "generate";
    void track("login_prompt_view", { trigger });
  }, [p.next]);
  useEffect(() => {
    if (left <= 0) return;
    const id = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(id);
  }, [left]);
  const send = async () => {
    setErr(null);
    const r = await sendMagicLink(email, p.next, token);
    if (r.ok) {
      setSent(true);
      setLeft(COOLDOWN_S);
    } else setErr(errText(r.code));
  };
  return (
    <main className="svc-wrap" data-screen="S04" data-state={p.state ?? "default"}>
      <h1 className="svc-display">{KO["login.title"]}</h1>
      <p className="svc-muted">{KO["login.sub"]}</p>
      <p>
        <button className="svc-btn" type="button" aria-disabled="true" data-testid="google">
          {KO["login.google"]}
        </button>
      </p>
      <p className="svc-muted">{KO["login.or"]}</p>
      {sent ? (
        <section aria-live="polite">
          <p data-testid="sent">{t("login.sent", { email })}</p>
          <button className="svc-btn" type="button" disabled={left > 0} onClick={() => void send()}>
            {left > 0 ? t("login.resendIn", { s: left }) : KO["login.resend"]}
          </button>{" "}
          <button className="svc-btn svc-btn--text" type="button" onClick={() => setSent(false)}>
            {KO["login.reenter"]}
          </button>
        </section>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label>
            {KO["login.email"]}{" "}
            <input
              type="email"
              name="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>{" "}
          <button className="svc-btn svc-btn--primary" type="submit" disabled={!token || !email}>
            {KO["login.send"]}
          </button>
        </form>
      )}
      {err ? <p role="alert">{err}</p> : null}
    </main>
  );
}
