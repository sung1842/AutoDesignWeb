"use client";
// TOTP 코드 입력(POST /api/auth/mfa/verify → aal2 쿠키) + 처음 등록(POST /api/auth/mfa/enroll, 등록된 요소가 있으면 404).
import { useState } from "react";
import { ADM } from "../../../copy/admin";

const post = (path: string, body: unknown): Promise<Response> =>
  fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

export function MfaForm() {
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [secret, setSecret] = useState<{ secret: string; otpauthUri: string } | null>(null);
  return (
    <>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await post("/api/auth/mfa/verify", { code });
          if (r.ok) window.location.assign("/admin");
          else setMsg(ADM["mfa.invalid"]);
        }}
      >
        <label htmlFor="mfa-code">{ADM["mfa.code"]}</label>
        <input
          id="mfa-code"
          className="svc-input"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          required
        />
        <button type="submit" className="svc-btn svc-btn--primary">
          {ADM["mfa.submit"]}
        </button>
      </form>
      {msg ? <p role="alert">{msg}</p> : null}
      <button
        type="button"
        className="svc-btn svc-btn--text"
        onClick={async () => {
          const r = await post("/api/auth/mfa/enroll", {});
          if (r.ok) setSecret((await r.json()) as { secret: string; otpauthUri: string });
          else setMsg(ADM["mfa.already"]);
        }}
      >
        {ADM["mfa.enroll"]}
      </button>
      {secret ? (
        <div role="status">
          <p>{ADM["mfa.enrolled"]}</p>
          <code data-testid="mfa-secret">{secret.secret}</code>
          <p>
            <code>{secret.otpauthUri}</code>
          </p>
        </div>
      ) : null}
    </>
  );
}
