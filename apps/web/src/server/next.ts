// Next 라우트 파일 공용: env에서 Deps를 한 번 만들고 handle에 위임(ASM-095 ①).
import { authFromEnv } from "@tastefit/auth";
import { createDbPort, webConnectionString } from "@tastefit/db";
import { storageFromEnv } from "@tastefit/storage";
import { serverEnv } from "../server-env";
import { handle, rateLimitsFor, type Deps } from "./api";
import { findRepoRoot } from "@tastefit/config";
import { previewHost } from "./preview-host";
import { serveAsset } from "./static-assets";

/** APP_ENV=local의 RETENTION_NOW(`+25h`·`+31d`·ISO) → 시계(ASM-108 ①). */
function relNow(raw: string): Date {
  const m = /^\+(\d+)([hd])$/.exec(raw.trim());
  if (m) return new Date(Date.now() + Number(m[1]) * (m[2] === "h" ? 3_600_000 : 86_400_000));
  return new Date(Date.parse(raw));
}
let D: Deps | null = null;
function deps(): Deps {
  if (D) return D;
  const v = serverEnv().values;
  const fs = v.APP_ENV === "local" && v.STORAGE_DRIVER === "fs";
  const db = createDbPort(webConnectionString(v));
  // AUTH_DRIVER·STORAGE_DRIVER: supabase(실서비스, AD-039) | local·fs(native 프로파일, 6.13.1)
  const auth = authFromEnv(v, db);
  const rn = v.APP_ENV === "local" ? process.env.RETENTION_NOW : undefined;
  D = {
    db,
    ...(rn ? { now: () => relNow(rn) } : {}),
    ...(auth ? { auth } : {}),
    webOrigin: v.WEB_ORIGIN ?? "",
    rateLimits: rateLimitsFor(v.APP_ENV),
    preview:
      v.PREVIEW_ORIGIN && v.PREVIEW_SIGNING_SECRET
        ? { origin: v.PREVIEW_ORIGIN, secret: v.PREVIEW_SIGNING_SECRET }
        : null,
    storage: storageFromEnv(v),
    ...(fs && v.LOCAL_JWT_SECRET ? { storageSecret: v.LOCAL_JWT_SECRET } : {}),
  };
  return D;
}
export const route = (req: Request): Promise<Response> => handle(req, deps());
/** 서버 액션용 Deps(requestMagicLink·logout). */
export const appDeps = (): Deps => deps();
/** preview 호스트 라우트(6.11.4). */
export const previewRoute = (req: Request): Promise<Response> => {
  const v = serverEnv().values;
  return previewHost(req, {
    db: deps().db,
    env: {
      WEB_ORIGIN: v.WEB_ORIGIN ?? "",
      PREVIEW_ORIGIN: v.PREVIEW_ORIGIN ?? "",
      PREVIEW_SIGNING_SECRET: v.PREVIEW_SIGNING_SECRET ?? "",
      APP_ENV: v.APP_ENV ?? "local",
    },
  });
};
/** /assets/images/*·/fonts/* 라우트(6.11.4, ASM-133). 경로 밖·없음 = 404. */
export const assetRoute = async (req: Request): Promise<Response> =>
  serveAsset(req, { root: findRepoRoot() }) ??
  new Response("", { status: 404, headers: { "cache-control": "no-store" } });
