// S09 편집(01장 1.8): 서버에서 소유 확인·선택지·현재 미리보기를 만든 뒤 클라이언트 편집기에 넘긴다.
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { KO } from "../../../copy/ko";
import { forcedState } from "../../../lib/dev-state";
import { S10_STATES, S11_STATES } from "../../../lib/edit-states";
import { editorFixture, loadEditor, S09_STATES } from "../../../server/editor";
import { ApiError, makeCtx } from "../../../server/http";
import { appDeps } from "../../../server/next";
import { serverEnv } from "../../../server-env";
import { FollowupSheet } from "../../_components/followup-sheet";
import { Editor } from "./editor";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ mockupId: string }>;
  searchParams: Promise<SP>;
}) {
  const { mockupId } = await params;
  const sp = await searchParams;
  const origin = serverEnv().values.WEB_ORIGIN ?? "";
  // 상태 트리거(01장 1.12.1, ASM-208): 모달 쿼리가 없을 때만 S09 상태, 화면은 고정 픽스처
  const state = sp.modal ? null : forcedState(sp, S09_STATES);
  if (state === "loading")
    return (
      <main className="svc-edit" data-screen="S09" data-state={state} aria-busy="true">
        <p role="status">{KO["edit.loading"]}</p>
        <div className="svc-skeleton" style={{ height: 48 }} />
        <div className="svc-edit-body">
          <div className="svc-skeleton" style={{ height: 480, width: 320 }} />
          <div className="svc-skeleton" style={{ height: 480, flex: 1 }} />
        </div>
      </main>
    );
  if (state) return <Editor view={editorFixture(state, origin)} forced={state} />;
  const ex = sp.modal === "export" ? forcedState(sp, S10_STATES) : null;
  if (ex)
    return (
      <Editor
        view={editorFixture(ex === "gate_pending" || ex === "gate_failed" ? ex : null, origin)}
        forcedModal={{ export: ex }}
      />
    );
  const sh = sp.modal === "share" ? forcedState(sp, S11_STATES) : null;
  if (sh) return <Editor view={editorFixture(null, origin)} forcedModal={{ share: sh }} />;
  const jar = await cookies();
  const c = makeCtx(new Request("http://local/", { headers: { cookie: jar.toString() } }));
  try {
    const view = await loadEditor(c, appDeps(), mockupId, origin);
    return (
      <>
        <Editor view={view} />
        <FollowupSheet />
      </>
    );
  } catch (e) {
    if (e instanceof ApiError && e.code === "UNAUTHORIZED")
      redirect(`/login?next=${encodeURIComponent(`/edit/${mockupId}`)}`);
    notFound();
  }
}
