// 06장 6.10.1 레이트리밋 표의 M7 추가 행(ASM-167). 생성 계정(gen:min:u)·공유 조회(view:min:ip)는 각 핸들러가 항상 센다.
// Deps.rateLimits=true일 때만 적용(운영 조립은 APP_ENV≠local이면 true). 사용자·익명 키는 인증·익명 확인 직후, 소유·본문 검증 전에 센다.
import { createHmac } from "node:crypto";
import { q, type Tx } from "@tastefit/db";
import { ApiError, ensureAnon, type Ctx } from "./http";
import type { Deps } from "./api";
import { requireUser } from "./auth";

/** 운영 조립의 레이트리밋 켜짐 여부: local 스택(dev·e2e, 단일 IP)만 끈다. */
export const rateLimitsFor = (appEnv: string | undefined): boolean => appEnv !== "local";

/** 클라이언트 IP(x-forwarded-for 첫 값) → HMAC(IP_HMAC_KEY). 원문은 저장하지 않는다(08장). */
export function ipHmacOf(ip: string): string {
  return createHmac("sha256", process.env.IP_HMAC_KEY ?? "")
    .update(ip)
    .digest("hex");
}
export function clientIp(req: Request): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "0.0.0.0"
  );
}
export const ipHmac = (c: Ctx): string => ipHmacOf(clientIp(c.req));

/** 고정 창 카운터에 n을 더하고, 한도를 넘으면 429 RATE_LIMITED(retryAfterS 1..windowS). */
export async function hit(
  tx: Tx,
  key: string,
  windowS: number,
  limit: number,
  now: Date,
  n = 1,
): Promise<void> {
  const start = Math.floor(now.getTime() / (windowS * 1000)) * windowS * 1000;
  const r = await q(
    tx,
    `insert into rate_limits (key, window_start, count) values ($1, $2, $3)
     on conflict (key, window_start) do update set count = rate_limits.count + excluded.count returning count`,
    [key, new Date(start).toISOString(), n],
  );
  if (Number(r.rows[0]?.count) > limit) {
    const retry = Math.min(
      windowS,
      Math.max(1, Math.ceil((start + windowS * 1000 - now.getTime()) / 1000)),
    );
    throw new ApiError("RATE_LIMITED", "rate limited", { retryAfterS: retry });
  }
}

const MIN = 60;
const HOUR = 3600;
const DAY = 86_400;
type Key = { key: string; windowS: number; limit: number; n?: number };
type Rule = [string, RegExp, (c: Ctx, d: Deps, m: RegExpExecArray) => Promise<Key[]>];

const uid = async (c: Ctx, d: Deps): Promise<string> => (await requireUser(c, d)).id;
/** 세 익명 창구가 함께 쓰는 키(rep:hour:a·rep:day:ip). */
const rep = async (c: Ctx): Promise<Key[]> => [
  { key: `rep:hour:a:${ensureAnon(c)}`, windowS: HOUR, limit: 5 },
  { key: `rep:day:ip:${ipHmac(c)}`, windowS: DAY, limit: 10 },
];
/** 이벤트 수(배치 크기). 본문이 깨졌으면 1로 센다(검증은 핸들러). */
async function eventCount(c: Ctx): Promise<number> {
  try {
    const b = (await c.req.clone().json()) as { events?: unknown };
    return Array.isArray(b.events) && b.events.length > 0 ? b.events.length : 1;
  } catch {
    return 1;
  }
}

const RULES: Rule[] = [
  [
    "POST",
    /^\/api\/projects\/[^/]+\/generations$/,
    async (c) => [{ key: `gen:min:ip:${ipHmac(c)}`, windowS: MIN, limit: 5 }],
  ],
  [
    "POST",
    /^\/api\/surveys$/,
    async (c) => [{ key: `survey:day:ip:${ipHmac(c)}`, windowS: DAY, limit: 20 }],
  ],
  [
    "POST",
    /^\/api\/surveys\/([^/]+)\/responses$/,
    async (_c, _d, m) => [{ key: `resp:min:s:${m[1] ?? ""}`, windowS: MIN, limit: 120 }],
  ],
  [
    "POST",
    /^\/api\/brief-drafts$/,
    async (c) => [{ key: `draft:hour:a:${ensureAnon(c)}`, windowS: HOUR, limit: 10 }],
  ],
  [
    "GET",
    /^\/api\/me\/export$/,
    async (c, d) => [{ key: `meexp:day:u:${await uid(c, d)}`, windowS: DAY, limit: 3 }],
  ],
  [
    "POST",
    /^\/api\/projects$/,
    async (c, d) => [{ key: `proj:day:u:${await uid(c, d)}`, windowS: DAY, limit: 30 }],
  ],
  [
    "POST",
    /^\/api\/mockups\/[^/]+\/versions$/,
    async (c, d) => [{ key: `ver:min:u:${await uid(c, d)}`, windowS: MIN, limit: 30 }],
  ],
  [
    "POST",
    /^\/api\/mockup-versions\/[^/]+\/exports$/,
    async (c, d) => [{ key: `exp:hour:u:${await uid(c, d)}`, windowS: HOUR, limit: 30 }],
  ],
  ["POST", /^\/api\/share$/, (c, d) => shareKey(c, d)],
  ["PATCH", /^\/api\/share\/[^/]+$/, (c, d) => shareKey(c, d)],
  ["POST", /^\/api\/share\/[^/]+\/report$/, (c) => rep(c)],
  ["POST", /^\/api\/support$/, (c) => rep(c)],
  ["POST", /^\/api\/rights-requests$/, (c) => rep(c)],
  [
    "POST",
    /^\/api\/events$/,
    async (c) => [
      { key: `evt:min:a:${ensureAnon(c)}`, windowS: MIN, limit: 120, n: await eventCount(c) },
    ],
  ],
];

/** 공유 생성·전환: 로그인이면 계정 키, 아니면 익명 키. */
async function shareKey(c: Ctx, d: Deps): Promise<Key[]> {
  const u = c.session ? await requireUser(c, d).catch(() => null) : null;
  return [
    u
      ? { key: `share:day:u:${u.id}`, windowS: DAY, limit: 30 }
      : { key: `share:day:a:${ensureAnon(c)}`, windowS: DAY, limit: 30 },
  ];
}

/** handle()이 라우트 실행 전에 부른다. 해당 행이 없으면 아무것도 하지 않는다. */
export async function applyRateLimits(c: Ctx, d: Deps): Promise<void> {
  if (!d.rateLimits) return;
  const now = d.now?.() ?? new Date();
  for (const [method, re, keys] of RULES) {
    const m = re.exec(c.url.pathname);
    if (!m || method !== c.req.method) continue;
    const ks = await keys(c, d, m);
    await d.db.withService(async (tx) => {
      for (const k of ks) await hit(tx, k.key, k.windowS, k.limit, now, k.n ?? 1);
    });
    return;
  }
}

/** 매직링크·가입(auth:day:ip, 10회/일). 서버 액션이라 IP를 인자로 받는다. */
export async function limitMagicLink(d: Deps, ip: string): Promise<void> {
  if (!d.rateLimits) return;
  const now = d.now?.() ?? new Date();
  await d.db.withService((tx) => hit(tx, `auth:day:ip:${ipHmacOf(ip)}`, DAY, 10, now));
}
