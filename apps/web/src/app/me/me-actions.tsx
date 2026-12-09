"use client";
// S12 클라이언트 동작(01장 1.11): 프로젝트 ⋯ 메뉴 삭제(확인 후 DELETE /api/projects/:id), 로그아웃, 탈퇴("탈퇴" 입력 → DELETE /api/me).
import { useRouter } from "next/navigation";
import { useState } from "react";
import { KO } from "../../copy/ko";
import { logoutAction } from "../login/actions";

const send = (method: "DELETE", path: string, body?: unknown): Promise<Response> =>
  fetch(path, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

export function ProjectMenu({ projectId, title }: { projectId: string; title: string }) {
  const router = useRouter();
  return (
    <details className="svc-menu">
      <summary aria-label={`${title} ${KO["me.project.menu"]}`}>⋯</summary>
      <button
        type="button"
        className="svc-btn svc-btn--text"
        onClick={async () => {
          if (!window.confirm(KO["me.project.deleteConfirm"])) return;
          const r = await send("DELETE", `/api/projects/${encodeURIComponent(projectId)}`);
          if (r.ok) router.refresh();
          else window.alert(KO["me.withdraw.failed"]);
        }}
      >
        {KO["me.project.delete"]}
      </button>
    </details>
  );
}

export function AccountActions() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState("");
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        className="svc-btn"
        onClick={() => void logoutAction().then(() => router.replace("/"))}
      >
        {KO["me.logout"]}
      </button>{" "}
      <button type="button" className="svc-btn svc-btn--text" onClick={() => setOpen(true)}>
        {KO["me.withdraw"]}
      </button>
      {open ? (
        <form
          data-testid="withdraw-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (word !== KO["me.withdraw.word"]) return;
            const r = await send("DELETE", "/api/me", { confirm: KO["me.withdraw.word"] });
            if (r.ok) window.location.assign("/");
            else setErr(KO["me.withdraw.failed"]);
          }}
        >
          <label htmlFor="withdraw-word">{KO["me.withdraw.prompt"]}</label>
          <input
            id="withdraw-word"
            className="svc-input"
            value={word}
            onChange={(e) => setWord(e.target.value)}
            autoComplete="off"
          />
          <button
            type="submit"
            className="svc-btn svc-btn--primary"
            disabled={word !== KO["me.withdraw.word"]}
          >
            {KO["me.withdraw.submit"]}
          </button>
          {err ? <p role="alert">{err}</p> : null}
        </form>
      ) : null}
    </>
  );
}
