"use client";
// 관리자 변경 작업 양식: 필드 → JSON 본문 → /api/admin/* (PATCH·POST·DELETE). 성공 시 화면 새로고침.
// 감사 로그·검증은 서버(admin.ts)가 한다. 이 컴포넌트는 입력 형식만 맞춘다.
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { ADM } from "../../../copy/admin";

export type Field =
  | {
      name: string;
      label: string;
      kind: "text" | "number" | "date";
      required?: boolean;
      value?: string;
    }
  | { name: string; label: string; kind: "select"; options: string[]; value?: string }
  | { name: string; label: string; kind: "bool"; value?: boolean }
  | { name: string; kind: "const"; value: unknown };

function coerce(f: Field, raw: FormDataEntryValue | null): unknown {
  if (f.kind === "const") return f.value;
  if (f.kind === "bool") return raw === "on";
  const s = typeof raw === "string" ? raw.trim() : "";
  if (f.kind === "number") return s === "" ? undefined : Number(s);
  if (f.kind === "date") return s === "" ? undefined : new Date(s).toISOString();
  return s === "" ? undefined : s;
}

export function AdminAction({
  method,
  path,
  fields,
  submit,
  confirmText,
}: {
  method: "PATCH" | "POST" | "DELETE";
  path: string;
  fields: Field[];
  submit?: string;
  /** 위험 작업: 이 문구를 그대로 입력해야 전송(ADM-06 삭제). */
  confirmText?: string;
}) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const uid = useId();
  return (
    <form
      className="adm-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        if (confirmText && fd.get("__confirm") !== confirmText) return;
        const body: Record<string, unknown> = {};
        for (const f of fields) {
          const v = coerce(f, fd.get(f.name));
          if (v !== undefined) body[f.name] = v;
        }
        setBusy(true);
        const r = await fetch(path, {
          method,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        setBusy(false);
        if (r.ok) {
          setMsg(ADM["action.done"]);
          router.refresh();
        } else {
          const j = (await r.json().catch(() => null)) as { error?: { code?: string } } | null;
          setMsg(`${ADM["action.failed"]}: ${j?.error?.code ?? r.status}`);
        }
      }}
    >
      {fields.map((f) => {
        if (f.kind === "const") return null;
        const id = `${uid}-${f.name}`;
        if (f.kind === "select")
          return (
            <label key={f.name} htmlFor={id}>
              {f.label}
              <select id={id} name={f.name} className="svc-input" defaultValue={f.value}>
                {f.options.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </label>
          );
        if (f.kind === "bool")
          return (
            <label key={f.name} htmlFor={id}>
              {f.label}
              <input id={id} type="checkbox" name={f.name} defaultChecked={f.value} />
            </label>
          );
        return (
          <label key={f.name} htmlFor={id}>
            {f.label}
            <input
              id={id}
              name={f.name}
              className="svc-input"
              type={f.kind === "date" ? "datetime-local" : f.kind}
              step={f.kind === "number" ? "any" : undefined}
              required={f.required}
              defaultValue={f.value}
            />
          </label>
        );
      })}
      {confirmText ? (
        <label htmlFor={`${uid}-confirm`}>
          {`"${confirmText}" 입력`}
          <input id={`${uid}-confirm`} name="__confirm" className="svc-input" required />
        </label>
      ) : null}
      <button type="submit" className="svc-btn" disabled={busy}>
        {submit ?? ADM["action.save"]}
      </button>
      {msg ? <span role="status">{msg}</span> : null}
    </form>
  );
}
