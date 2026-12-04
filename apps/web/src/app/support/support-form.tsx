"use client";
// S14 /support 문의 양식(06장 6.4.3 POST /api/support, T-16). local 프로파일 Turnstile = 형식만(6.13.1).
import { useState } from "react";
import { KO } from "../../copy/ko";

const CATEGORIES = [
  "account",
  "generation",
  "export",
  "privacy",
  "rights",
  "bug",
  "other",
] as const;

export function SupportForm({ turnstileToken }: { turnstileToken: string }) {
  const [state, setState] = useState<{ ticketId?: string; error?: string }>({});
  async function submit(fd: FormData): Promise<void> {
    const res = await fetch("/api/support", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        category: String(fd.get("category") ?? "other"),
        email: String(fd.get("email") ?? ""),
        body: String(fd.get("body") ?? ""),
        turnstileToken,
      }),
    });
    const b = (await res.json().catch(() => ({}))) as {
      ticketId?: string;
      error?: { code?: string };
    };
    setState(res.ok ? { ticketId: b.ticketId ?? "" } : { error: b.error?.code ?? "INTERNAL" });
  }
  if (state.ticketId)
    return (
      <p role="status" data-testid="support-done">
        {KO["support.done"]} {state.ticketId}
      </p>
    );
  return (
    <form action={(fd) => void submit(fd)}>
      <label>
        {KO["support.category"]}
        <select name="category" defaultValue="other">
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      <label>
        {KO["support.email"]}
        <input name="email" type="email" required maxLength={254} />
      </label>
      <label>
        {KO["support.body"]}
        <textarea name="body" required minLength={10} maxLength={2000} />
      </label>
      {state.error ? <p role="alert">{state.error}</p> : null}
      <button type="submit">{KO["support.submit"]}</button>
    </form>
  );
}
