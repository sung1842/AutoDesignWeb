"use server";
// S09 편집 서버 액션(ASM-148): 조작 직후 미리보기·버전 게이트 상태. 새 /api 라우트를 만들지 않는다(06장 API 표 1:1).
import { cookies } from "next/headers";
import { previewFor, shareState, versionStatus, type GateItem } from "../../../server/editor";
import type { EditPreview } from "../../../server/edit-options";
import { makeCtx } from "../../../server/http";
import { appDeps } from "../../../server/next";
import { serverEnv } from "../../../server-env";

async function ctx() {
  const jar = await cookies();
  return makeCtx(new Request("http://local/edit", { headers: { cookie: jar.toString() } }));
}

export async function previewAction(
  mockupId: string,
  editState: unknown,
): Promise<EditPreview | null> {
  try {
    return await previewFor(
      await ctx(),
      appDeps(),
      mockupId,
      editState,
      serverEnv().values.WEB_ORIGIN ?? "",
    );
  } catch {
    return null;
  }
}

export async function statusAction(
  mockupId: string,
  versionId: string,
): Promise<{ gateStatus: string; gateFailed: GateItem[] } | null> {
  try {
    return await versionStatus(await ctx(), appDeps(), mockupId, versionId);
  } catch {
    return null;
  }
}

export async function shareStateAction(
  mockupId: string,
): Promise<Awaited<ReturnType<typeof shareState>>> {
  try {
    return await shareState(await ctx(), appDeps(), mockupId);
  } catch {
    return null;
  }
}
