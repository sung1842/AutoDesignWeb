"use client";
// 페이크 도어 버튼(00장 9.6): 노출 시 paywall_view(client), 클릭 시 서버 액션 → paywall_interest(server).
import { useEffect, useState } from "react";
import { t } from "../../copy/ko";
import { track } from "../../lib/track";
import { registerInterest } from "./actions";

export function Interest() {
  const [state, setState] = useState<"idle" | "busy" | "done" | "login">("idle");
  useEffect(() => {
    void track("paywall_view", { placement: "pricing" });
  }, []);
  if (state === "done" || state === "login")
    return (
      <p role="status">
        {t("pricing.done")}
        {state === "login" ? ` ${t("pricing.login")}` : ""}
      </p>
    );
  return (
    <button
      type="button"
      className="svc-btn svc-btn--primary"
      disabled={state === "busy"}
      onClick={() => {
        setState("busy");
        void registerInterest().then((r) => setState(r.loggedIn ? "done" : "login"));
      }}
    >
      {t("pricing.cta")}
    </button>
  );
}
