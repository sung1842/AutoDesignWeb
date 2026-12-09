// API 진입점(ASM-095 ①): Next 라우트 파일은 handle(req, deps)에 위임만 한다. 표준 Fetch Request/Response.
import {
  createRightsRequest,
  createShare,
  deleteShare,
  getShare,
  reportShare,
  toggleShare,
} from "./share";
import {
  AnchorOverrideReqSchema,
  RatingReqSchema,
  StartSurveyReqSchema,
  SubmitAnswerReqSchema,
  UndoReqSchema,
} from "@tastefit/api-contract";
import type { AuthPort } from "@tastefit/auth";
import type { MailPort } from "@tastefit/mail";
import type { DbPort } from "@tastefit/db";
import { PUBLIC_BUCKETS, verifyFsSignature, type StoragePort } from "@tastefit/storage";
import { callback, me, mfaEnroll, mfaVerify, saveConsents } from "./auth";
import { createBriefDraft, getBriefDraft } from "./brief";
import { cancelGeneration, createGeneration, getGeneration } from "./generations";
import { redeemInvite } from "./invites";
import { createExport, getExport } from "./exports";
import {
  adoptionFollowup,
  getMockup,
  mockupFeedback,
  restoreVersion,
  saveVersion,
  selectMockup,
} from "./mockups";
import { createProject, deleteProject, getProject, listProjects } from "./projects";
import { clientEvents } from "./events";
import { applyRateLimits, rateLimitsFor } from "./limits";
import { adminDispatch } from "./admin";
import { deleteMe, exportMe } from "./me";
import { createSupport, myResults, verifyRightsRequest } from "./support";
import { createLogger } from "@tastefit/config";

const LOG = createLogger("web");
import {
  ApiError,
  checkCsrf,
  ensureAnon,
  errorResponse,
  json,
  makeCtx,
  noContent,
  accepted,
  parsed,
  readJson,
  type Ctx,
} from "./http";
import {
  activeItems,
  anchorOverride,
  currentSeason,
  currentSurvey,
  deleteSurvey,
  rate,
  resultView,
  startSurvey,
  submitAnswer,
  surveyItemsView,
  undo,
} from "./survey";

export interface Deps {
  db: DbPort;
  webOrigin: string;
  /** fs 드라이버 저장소(06장 6.13.1). APP_ENV=local·STORAGE_DRIVER=fs일 때만 /api/_storage가 응답한다. */
  storage?: StoragePort | null;
  /** AuthPort(6.13.1). 인증 라우트(M5)에서만 필요. */
  auth?: AuthPort;
  /** 요청 시점 ADMIN_EMAILS(6.5.4). 없으면 env. */
  adminEmails?: string;
  /** CONSENT_HASH_KEY. 없으면 env. */
  consentHashKey?: string;
  /** 시계(테스트·APP_ENV=local의 RETENTION_NOW, ASM-108 ①). 없으면 현재 시각. */
  now?: () => Date;
  /** 미리보기 서명 URL(PREVIEW_ORIGIN·PREVIEW_SIGNING_SECRET, 6.11.4). 없으면 MockupCard.previewUrl = ""(ASM-129). */
  preview?: { origin: string; secret: string } | null;
  /** fs 드라이버 서명 URL 검증 키(LOCAL_JWT_SECRET, 6.13.1). 없으면 비공개 버킷 서명 URL은 404. */
  storageSecret?: string;
  /** 6.10.1 M7 추가 행 적용 여부(ASM-167). 운영 조립 = rateLimitsFor(APP_ENV). */
  rateLimits?: boolean;
  /** MailPort(6.13.1). 없으면 local 드라이버(dev_mail_outbox). */
  mail?: MailPort;
  /** 운영 알림(6.12.4·AC-00-21, ASM-170 ④). 없으면 ALERT_WEBHOOK_URL로 보내거나 생략. */
  notify?: (e: {
    rule: string;
    severity: string;
    message: string;
    [k: string]: unknown;
  }) => Promise<void>;
}
export { rateLimitsFor };
/** 6.7 공개 정적 데이터 캐시(1년 immutable). */
const PUBLIC_CACHE = "public, max-age=31536000, immutable";

type Route = (c: Ctx, d: Deps, m: RegExpExecArray) => Promise<Response>;
const R: [string, RegExp, Route][] = [
  ["GET", /^\/auth\/callback$/, (c, d) => callback(c, d)],
  ["POST", /^\/api\/auth\/mfa\/enroll$/, async (c, d) => json(c, 200, await mfaEnroll(c, d))],
  [
    "POST",
    /^\/api\/auth\/mfa\/verify$/,
    async (c, d) => {
      await mfaVerify(c, d, await readJson(c));
      return noContent(c);
    },
  ],
  [
    "POST",
    /^\/api\/brief-drafts$/,
    async (c, d) => json(c, 201, await createBriefDraft(c, d, await readJson(c))),
  ],
  [
    "GET",
    /^\/api\/brief-drafts\/([^/]+)$/,
    async (c, d, m) => json(c, 200, await getBriefDraft(c, d, m[1] ?? "")),
  ],
  [
    "POST",
    /^\/api\/projects$/,
    async (c, d) => json(c, 201, await createProject(c, d, await readJson(c))),
  ],
  ["GET", /^\/api\/projects$/, async (c, d) => json(c, 200, await listProjects(c, d))],
  [
    "GET",
    /^\/api\/projects\/([^/]+)$/,
    async (c, d, m) => json(c, 200, await getProject(c, d, m[1] ?? "")),
  ],
  [
    "DELETE",
    /^\/api\/projects\/([^/]+)$/,
    async (c, d, m) => {
      await deleteProject(c, d, m[1] ?? "");
      return noContent(c);
    },
  ],
  [
    "POST",
    /^\/api\/projects\/([^/]+)\/generations$/,
    (c, d, m) => createGeneration(c, d, m[1] ?? ""),
  ],
  ["GET", /^\/api\/generations\/([^/]+)$/, (c, d, m) => getGeneration(c, d, m[1] ?? "")],
  [
    "POST",
    /^\/api\/generations\/([^/]+)\/cancel$/,
    (c, d, m) => cancelGeneration(c, d, m[1] ?? ""),
  ],
  [
    "POST",
    /^\/api\/invites\/redeem$/,
    async (c, d) => {
      await redeemInvite(c, d, await readJson(c));
      return noContent(c);
    },
  ],
  [
    "POST",
    /^\/api\/mockups\/([^/]+)\/select$/,
    async (c, d, m) => {
      const r = await selectMockup(c, d, m[1] ?? "");
      return json(c, r.status, r.body);
    },
  ],
  [
    "GET",
    /^\/api\/mockups\/([^/]+)$/,
    async (c, d, m) => json(c, 200, await getMockup(c, d, m[1] ?? "")),
  ],
  [
    "POST",
    /^\/api\/mockups\/([^/]+)\/versions$/,
    async (c, d, m) => json(c, 201, await saveVersion(c, d, m[1] ?? "")),
  ],
  [
    "POST",
    /^\/api\/mockups\/([^/]+)\/adoption-followup$/,
    async (c, d, m) => {
      await adoptionFollowup(c, d, m[1] ?? "", await readJson(c));
      return noContent(c);
    },
  ],
  [
    "POST",
    /^\/api\/mockups\/([^/]+)\/feedback$/,
    async (c, d, m) => {
      await mockupFeedback(c, d, m[1] ?? "", await readJson(c));
      return noContent(c);
    },
  ],
  [
    "POST",
    /^\/api\/mockups\/([^/]+)\/restore$/,
    async (c, d, m) => json(c, 201, await restoreVersion(c, d, m[1] ?? "")),
  ],
  [
    "POST",
    /^\/api\/mockup-versions\/([^/]+)\/exports$/,
    async (c, d, m) => {
      const r = await createExport(c, d, m[1] ?? "");
      return json(c, r.status, r.body);
    },
  ],
  [
    "GET",
    /^\/api\/exports\/([^/]+)$/,
    async (c, d, m) => json(c, 200, await getExport(c, d, m[1] ?? "")),
  ],
  ["GET", /^\/api\/me$/, async (c, d) => json(c, 200, await me(c, d))],
  ["GET", /^\/api\/me\/export$/, (c, d) => exportMe(c, d)],
  [
    "DELETE",
    /^\/api\/me$/,
    async (c, d) => {
      await deleteMe(c, d, await readJson(c).catch(() => ({})));
      return accepted(c);
    },
  ],
  [
    "POST",
    /^\/api\/share$/,
    async (c, d) => {
      const r = await createShare(c, d, await readJson(c));
      return json(c, r.status, r.body);
    },
  ],
  [
    "PATCH",
    /^\/api\/share\/([^/]+)$/,
    async (c, d, m) => json(c, 200, await toggleShare(c, d, m[1] ?? "", await readJson(c))),
  ],
  [
    "DELETE",
    /^\/api\/share\/([^/]+)$/,
    async (c, d, m) => {
      await deleteShare(c, d, m[1] ?? "");
      return noContent(c);
    },
  ],
  [
    "GET",
    /^\/api\/share\/([^/]+)$/,
    async (c, d, m) => json(c, 200, await getShare(c, d, m[1] ?? "")),
  ],
  [
    "POST",
    /^\/api\/share\/([A-Za-z0-9_-]+)\/report$/,
    async (c, d, m) => {
      await reportShare(c, d, m[1] ?? "", await readJson(c));
      return accepted(c);
    },
  ],
  [
    "POST",
    /^\/api\/support$/,
    async (c, d) => json(c, 201, await createSupport(c, d, await readJson(c))),
  ],
  [
    "GET",
    /^\/api\/rights-requests\/([^/]+)\/verify$/,
    (c, d, m) => verifyRightsRequest(c, d, m[1] ?? ""),
  ],
  [
    "GET",
    /^\/api\/surveys$/,
    async (c, d) => {
      if (c.url.searchParams.get("mine") !== "1") throw new ApiError("NOT_FOUND", "no route");
      return json(c, 200, await myResults(c, d));
    },
  ],
  [
    "POST",
    /^\/api\/rights-requests$/,
    async (c, d) => json(c, 201, await createRightsRequest(c, d, await readJson(c))),
  ],
  [
    "POST",
    /^\/api\/consents$/,
    async (c, d) => {
      await saveConsents(c, d, await readJson(c));
      return noContent(c);
    },
  ],
  [
    "GET",
    /^\/api\/_storage\/public\/([A-Za-z0-9._-]+)\/(.+)$/,
    async (c, d, m) => {
      const [bucket = "", path = ""] = [m[1], m[2]];
      if (!d.storage || !PUBLIC_BUCKETS.has(bucket)) throw new ApiError("NOT_FOUND", "no object");
      const b = await d.storage.get(bucket, decodeURIComponent(path)).catch(() => null);
      if (!b) throw new ApiError("NOT_FOUND", "no object");
      return new Response(new Uint8Array(b), {
        status: 200,
        headers: {
          "content-type": path.endsWith(".webp") ? "image/webp" : "application/octet-stream",
          "cache-control": PUBLIC_CACHE,
        },
      });
    },
  ],
  [
    // fs 드라이버 서명 URL(내보내기 zip 등 비공개 버킷, 5분 서명, 6.13.1·ASM-151). 첨부로 내려준다
    "GET",
    /^\/api\/_storage\/([A-Za-z0-9._-]+)\/(.+)$/,
    async (c, d, m) => {
      const [bucket = "", path = ""] = [m[1], decodeURIComponent(m[2] ?? "")];
      const exp = Number(c.url.searchParams.get("exp"));
      const sig = c.url.searchParams.get("sig") ?? "";
      const nowS = Math.floor((d.now?.() ?? new Date()).getTime() / 1000);
      if (
        !d.storage ||
        !d.storageSecret ||
        !verifyFsSignature(d.storageSecret, bucket, path, exp, sig, nowS)
      )
        throw new ApiError("NOT_FOUND", "no object");
      const b = await d.storage.get(bucket, path).catch(() => null);
      if (!b) throw new ApiError("NOT_FOUND", "no object");
      const name = path.split("/").pop() ?? "download";
      return new Response(new Uint8Array(b), {
        status: 200,
        headers: {
          "content-type": name.endsWith(".zip")
            ? "application/zip"
            : name.endsWith(".json")
              ? "application/json"
              : "application/octet-stream",
          "content-disposition": `attachment; filename="${name.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      });
    },
  ],
  [
    "GET",
    /^\/api\/survey-items$/,
    async (c, d) => {
      const v = await d.db.withService(async (tx) => {
        const tv = c.url.searchParams.get("taxonomyVersion") ?? (await currentSeason(tx));
        const rows = await activeItems(tx, tv);
        if (rows.length === 0) throw new ApiError("NOT_FOUND", "no items");
        return surveyItemsView(rows, tv, d.webOrigin);
      });
      return json(c, 200, v, { cache: PUBLIC_CACHE });
    },
  ],
  [
    "POST",
    /^\/api\/surveys$/,
    async (c, d) => {
      const b = parsed(StartSurveyReqSchema.safeParse(await readJson(c)));
      const anon = ensureAnon(c);
      const r = await d.db.withService((tx) => startSurvey(tx, anon, b));
      return json(c, r.status, r.view);
    },
  ],
  [
    "GET",
    /^\/api\/surveys\/current$/,
    async (c, d) => json(c, 200, await d.db.withService((tx) => currentSurvey(tx, c.anonId))),
  ],
  [
    "POST",
    /^\/api\/surveys\/([^/]+)\/responses$/,
    async (c, d, m) => {
      const b = parsed(SubmitAnswerReqSchema.safeParse(await readJson(c)));
      return json(
        c,
        200,
        await d.db.withService((tx) => submitAnswer(tx, m[1] ?? "", c.anonId, b)),
      );
    },
  ],
  [
    "POST",
    /^\/api\/surveys\/([^/]+)\/undo$/,
    async (c, d, m) => {
      const b = parsed(UndoReqSchema.safeParse(await readJson(c)));
      return json(
        c,
        200,
        await d.db.withService((tx) => undo(tx, m[1] ?? "", c.anonId, b.fromSeq)),
      );
    },
  ],
  [
    "GET",
    /^\/api\/surveys\/([^/]+)\/result$/,
    async (c, d, m) =>
      json(c, 200, await d.db.withService((tx) => resultView(tx, m[1] ?? "", c.anonId))),
  ],
  [
    "POST",
    /^\/api\/surveys\/([^/]+)\/rating$/,
    async (c, d, m) => {
      const b = parsed(RatingReqSchema.safeParse(await readJson(c)));
      return json(c, 200, await d.db.withService((tx) => rate(tx, m[1] ?? "", c.anonId, b.score)));
    },
  ],
  [
    "PATCH",
    /^\/api\/surveys\/([^/]+)\/anchor-override$/,
    async (c, d, m) => {
      const b = parsed(AnchorOverrideReqSchema.safeParse(await readJson(c)));
      return json(
        c,
        200,
        await d.db.withService((tx) => anchorOverride(tx, m[1] ?? "", c.anonId, b.typeId)),
      );
    },
  ],
  [
    "DELETE",
    /^\/api\/surveys\/([^/]+)$/,
    async (c, d, m) => {
      await d.db.withService((tx) => deleteSurvey(tx, m[1] ?? "", c.anonId));
      return noContent(c);
    },
  ],
  [
    "POST",
    /^\/api\/events$/,
    async (c, d) => {
      const body = await readJson(c);
      const anon = ensureAnon(c);
      await d.db.withService(async (tx) => clientEvents(tx, anon, await currentSeason(tx), body));
      return noContent(c);
    },
  ],
];

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const c = makeCtx(req);
  const res = await dispatch(c, req, deps);
  // 6.12.1: 요청마다 1줄. 4xx는 warn(404·429는 info), 5xx는 error
  const s = res.status;
  const cls = String(s).charAt(0);
  LOG.log(
    cls === "5" ? "error" : cls === "4" && s !== 404 && s !== 429 ? "warn" : "info",
    "request",
    {
      requestId: c.requestId,
      method: req.method,
      route: c.url.pathname,
      status: s,
      durationMs: Math.round(performance.now() - c.t0),
    },
  );
  return res;
}

async function dispatch(c: Ctx, req: Request, deps: Deps): Promise<Response> {
  try {
    checkCsrf(c, deps.webOrigin);
    const admin = await adminDispatch(c, deps);
    if (admin) return admin;
    for (const [method, re, fn] of R) {
      const m = re.exec(c.url.pathname);
      if (m && method === req.method) {
        await applyRateLimits(c, deps);
        return await fn(c, deps, m);
      }
    }
    throw new ApiError("NOT_FOUND", "no route");
  } catch (e) {
    return errorResponse(c, e);
  }
}
