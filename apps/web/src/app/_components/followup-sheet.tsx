"use client";
// 채택 후속 시트(01장 1.11, T-22 ③): S12·S09 진입 시 GET /api/me.adoptionFollowup이 있으면 방문당 1회.
// 방문 플래그 = sessionStorage(같은 방문에서 S12 → S09로 가도 다시 띄우지 않음, AC-01-59 ④).
import { useEffect, useState } from "react";
import { KO, t, type CopyKey } from "../../copy/ko";

const VISIT_FLAG = "tf_followup_shown";
const ANSWERS: [string, CopyKey][] = [
  ["deployed", "followup.deployed"],
  ["handed_off", "followup.handedOff"],
  ["reference_only", "followup.referenceOnly"],
  ["unused", "followup.unused"],
];

/** fixture: 01장 1.12.1 상태 트리거 화면(adoption_sheet)용 고정 대상(ASM-208). */
export function FollowupSheet({ fixture }: { fixture?: { mockupId: string; brand: string } } = {}) {
  const [target, setTarget] = useState<{ mockupId: string; brand: string } | null>(fixture ?? null);
  const [toast, setToast] = useState(false);
  useEffect(() => {
    if (fixture) return;
    try {
      if (window.sessionStorage.getItem(VISIT_FLAG)) return;
    } catch {
      // 저장소 불가: 그래도 서버 상태(응답·닫기)로 중복은 막힌다
    }
    void (async () => {
      const r = await fetch("/api/me");
      if (!r.ok) return;
      const me = (await r.json()) as {
        adoptionFollowup: { mockupId: string; projectId: string } | null;
      };
      const f = me.adoptionFollowup;
      if (!f) return;
      const p = await fetch(`/api/projects/${f.projectId}`);
      const brand = p.ok
        ? String(((await p.json()) as { project: { title: string } }).project.title)
        : "";
      try {
        window.sessionStorage.setItem(VISIT_FLAG, "1");
      } catch {
        // 무시
      }
      setTarget({ mockupId: f.mockupId, brand });
    })();
  }, [fixture]);
  const answer = async (a: string) => {
    if (!target) return;
    const r = await fetch(`/api/mockups/${target.mockupId}/adoption-followup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ answer: a }),
    });
    setTarget(null);
    if (r.status === 204 && a !== "dismissed") setToast(true);
  };
  if (!target)
    return toast ? (
      <p role="status" className="svc-toast" data-testid="followup-thanks">
        {KO["followup.thanks"]}
      </p>
    ) : null;
  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby="followup-q"
      className="svc-sheet"
      data-testid="followup-sheet"
    >
      <h2 id="followup-q">{t("followup.q", { brand: target.brand })}</h2>
      <div className="svc-edit-cards">
        {ANSWERS.map(([a, k]) => (
          <button key={a} type="button" className="svc-btn" onClick={() => void answer(a)}>
            {KO[k]}
          </button>
        ))}
        <button
          type="button"
          className="svc-btn svc-btn--text"
          onClick={() => void answer("dismissed")}
        >
          {KO["followup.dismiss"]}
        </button>
      </div>
    </section>
  );
}
