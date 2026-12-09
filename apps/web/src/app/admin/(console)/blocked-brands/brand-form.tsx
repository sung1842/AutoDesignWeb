"use client";
// ADM-10 추가 양식: 별칭·도메인은 쉼표 구분 → 배열(POST /api/admin/blocked-brands).
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ADM } from "../../../../copy/admin";

const CATEGORIES = [
  "bank",
  "card",
  "securities",
  "insurance",
  "payment",
  "crypto",
  "telecom",
  "portal",
  "commerce",
  "delivery",
  "logistics",
  "government",
  "public",
];
const list = (v: FormDataEntryValue | null): string[] =>
  String(v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

export function BrandForm() {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form
      className="adm-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        const r = await fetch("/api/admin/blocked-brands", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: String(fd.get("name") ?? "").trim(),
            category: String(fd.get("category") ?? "public"),
            aliases: list(fd.get("aliases")),
            domains: list(fd.get("domains")),
          }),
        });
        if (r.ok) {
          setMsg(ADM["action.done"]);
          form.reset();
          router.refresh();
        } else {
          const j = (await r.json().catch(() => null)) as { error?: { code?: string } } | null;
          setMsg(`${ADM["action.failed"]}: ${j?.error?.code ?? r.status}`);
        }
      }}
    >
      <label>
        {ADM["blockedBrands.name"]}
        <input className="svc-input" name="name" required />
      </label>
      <label>
        {ADM["blockedBrands.category"]}
        <select className="svc-input" name="category" defaultValue="public">
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      <label>
        {ADM["blockedBrands.aliases"]}
        <input className="svc-input" name="aliases" />
      </label>
      <label>
        {ADM["blockedBrands.domains"]}
        <input className="svc-input" name="domains" />
      </label>
      <button type="submit" className="svc-btn">
        {ADM["blockedBrands.add"]}
      </button>
      {msg ? <span role="status">{msg}</span> : null}
    </form>
  );
}
