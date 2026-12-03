// S09 편집(01장 1.8): 서버에서 소유 확인·선택지·현재 미리보기를 만든 뒤 클라이언트 편집기에 넘긴다.
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { loadEditor } from "../../../server/editor";
import { ApiError, makeCtx } from "../../../server/http";
import { appDeps } from "../../../server/next";
import { serverEnv } from "../../../server-env";
import { FollowupSheet } from "../../_components/followup-sheet";
import { Editor } from "./editor";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ mockupId: string }> }) {
  const { mockupId } = await params;
  const jar = await cookies();
  const c = makeCtx(new Request("http://local/", { headers: { cookie: jar.toString() } }));
  try {
    const view = await loadEditor(c, appDeps(), mockupId, serverEnv().values.WEB_ORIGIN ?? "");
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
