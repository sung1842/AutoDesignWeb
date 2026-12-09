// S01 랜딩(01장 1.5.1, AC-00-03): 카피는 copy/ko.ts.
import { KO } from "../copy/ko";
import { StartButton } from "./start-button";
import { SiteFooter } from "./_components/site-footer";
import { headers } from "next/headers";
import { isSupportedBrowser } from "../lib/browser-support";
import { forcedState } from "../lib/dev-state";

const S01_STATES = [
  "unsupported_browser",
  "resume_banner",
  "gen_paused_banner",
  "purpose_hint_selected",
] as const;

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const state = forcedState(await searchParams, S01_STATES);
  const supported =
    state !== "unsupported_browser" && isSupportedBrowser((await headers()).get("user-agent"));
  return (
    <>
      {supported ? null : (
        <div className="svc-banner" role="status" data-testid="unsupported-browser">
          {KO["landing.unsupported"]}
        </div>
      )}
      {state === "gen_paused_banner" ? (
        <div className="svc-banner" role="status" data-testid="gen-paused">
          {KO["landing.genPaused"]}
        </div>
      ) : null}
      <main className="svc-wrap" data-screen="S01" data-state={state ?? "default"}>
        <p className="svc-muted">취향핏</p>
        <h1 className="svc-display" style={{ fontSize: 40 }}>
          {KO["landing.headline"]}
        </h1>
        <p>{KO["landing.sub"]}</p>
        <p className="svc-muted">{KO["landing.meta"]}</p>
        <StartButton
          {...(state === "resume_banner" ? { fixtureResume: 5 } : {})}
          {...(state === "purpose_hint_selected" ? { fixturePurpose: "portfolio" } : {})}
        />
        <ol className="svc-section">
          <li>{KO["landing.step1"]}</li>
          <li>{KO["landing.step2"]}</li>
          <li>{KO["landing.step3"]}</li>
        </ol>
        <p className="svc-muted">{KO["landing.scope"]}</p>
        <p className="svc-muted">{KO["landing.aiNotice"]}</p>
      </main>
      <SiteFooter />
    </>
  );
}
