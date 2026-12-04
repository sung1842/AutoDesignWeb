// 06장 6.5 인증·세션 귀속(M5, ASM-103·ASM-104). 매직링크 요청·로그아웃은 서버 함수(S04·헤더 서버 액션이 호출),
// 콜백·/api/me·/api/consents는 handle 라우트.
import { limitMagicLink } from "./limits";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { ConsentReqSchema, MagicLinkReqSchema, type MagicLinkReq } from "@tastefit/api-contract";
import { isAuthError, SESSION_COOKIE, SESSION_TTL_S, type AuthUser } from "@tastefit/auth";
import { flagValue, q, type Tx } from "@tastefit/db";
import type { Deps } from "./api";
import { serverEvent } from "./events";
import { anonCookie, ApiError, ensureAnon, parsed, readCookie, redirect, type Ctx } from "./http";
import { quotaOf } from "./quota";
import { currentSeason } from "./survey";

/**
 * 현재 시행 문서 버전(08장 8.7.4 C: doc_version = 문서 시행일). legal/*.md 확정 전 임시값(ASM-104 ③).
 * 필수 = age_14(C1)·terms(C2). privacy_notice(N1)는 노출 기록.
 */
export const CURRENT_DOC_VERSIONS = {
  terms: "2026-11-16",
  age_14: "2026-11-16",
  privacy_notice: "2026-11-16",
} as const;
const REQUIRED_DOCS = ["age_14", "terms"] as const;

export const sessionCookie = (v: string): string =>
  `${SESSION_COOKIE}=${v}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_S}`;
const clearSession = `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;

/** 6.5.3 next는 동일 오리진 경로만. 아니면 /me. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || /[\\\0\r\n]/.test(next))
    return "/me";
  try {
    const u = new URL(next, "http://x.invalid");
    return u.origin === "http://x.invalid" ? `${u.pathname}${u.search}` : "/me";
  } catch {
    return "/me";
  }
}

// CONSENT_HASH_KEY가 없으면(로컬 테스트) 프로세스별 임시 키. local 밖에서는 env 검증이 막는다(6.13.1).
const FALLBACK_HASH_KEY = randomBytes(32).toString("base64url");
function hashKey(d: Deps): string {
  return d.consentHashKey ?? process.env.CONSENT_HASH_KEY ?? FALLBACK_HASH_KEY;
}
/** 6.5.4 p_email_hash = HMAC-SHA256(lower(trim(email)), CONSENT_HASH_KEY). */
export const emailHash = (email: string, key: string): string =>
  createHmac("sha256", key).update(email.trim().toLowerCase()).digest("hex");
/** 6.5.4 요청 시점 ADMIN_EMAILS(쉼표 구분, 소문자·trim). */
function isAdminEmail(d: Deps, email: string): boolean {
  const list = (d.adminEmails ?? process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.trim().toLowerCase());
}

function authOf(d: Deps) {
  if (!d.auth) throw new ApiError("INTERNAL", "auth driver not configured");
  return d.auth;
}

/** 로그인 사용자(세션 쿠키) 또는 401. */
export async function requireUser(c: Ctx, d: Deps): Promise<AuthUser> {
  const u = c.session ? await authOf(d).getUser(c.session) : null;
  if (!u) throw new ApiError("UNAUTHORIZED", "login required");
  return u;
}

/** consent 인증(6.4.1 표): 로그인 + 현재 버전 terms·age_14. 아니면 401·403 CONSENT_REQUIRED(details.docTypes). */
export async function requireConsent(c: Ctx, d: Deps): Promise<AuthUser> {
  const u = await requireUser(c, d);
  const missing = await d.db.withService((tx) => missingConsents(tx, u.id));
  if (missing.length)
    throw new ApiError("CONSENT_REQUIRED", "consent required", { docTypes: missing });
  return u;
}

/** 현재 버전 terms·age_14 agreed=true가 모두 있는지(8.7.4 C). 없는 doc_type 목록. */
export async function missingConsents(tx: Tx, uid: string): Promise<string[]> {
  const r = await q(
    tx,
    `select distinct doc_type from consents
      where user_id = $1 and agreed and ((doc_type = 'terms' and doc_version = $2) or (doc_type = 'age_14' and doc_version = $3))`,
    [uid, CURRENT_DOC_VERSIONS.terms, CURRENT_DOC_VERSIONS.age_14],
  );
  const have = new Set(r.rows.map((x) => String(x.doc_type)));
  return REQUIRED_DOCS.filter((t) => !have.has(t));
}

/** 6.5.3 attach_anon. 반환 = diagnosis_sessions 갱신 행 수. */
export async function attachAnon(tx: Tx, uid: string, anonId: string): Promise<number> {
  await q(
    tx,
    "insert into identity_links (anon_id, user_id) values ($1, $2) on conflict do nothing",
    [anonId, uid],
  );
  const s = await q(
    tx,
    "update diagnosis_sessions set user_id = $1 where anon_id = $2 and user_id is null",
    [uid, anonId],
  );
  await q(
    tx,
    "update brief_drafts set user_id = $1 where anon_id = $2 and user_id is null and expires_at > now()",
    [uid, anonId],
  );
  await q(
    tx,
    "update share_links set owner_user_id = $1 where owner_anon_id = $2 and owner_user_id is null",
    [uid, anonId],
  );
  return s.rowCount;
}

/** S04 서버 액션: 매직링크 요청. Turnstile local 드라이버 = 형식만(빈 문자열 실패, 6.13.1). */
export async function requestMagicLink(
  d: Deps,
  input: MagicLinkReq,
  o: { ip?: string } = {},
): Promise<void> {
  const b = parsed(MagicLinkReqSchema.safeParse(input));
  if (!b.turnstileToken.trim()) throw new ApiError("TURNSTILE_FAILED", "turnstile");
  // 6.10.1 auth:day:ip(10회/일, ASM-167 ⑥). 서버 액션은 x-forwarded-for 첫 값을 넘긴다
  await limitMagicLink(d, o.ip ?? "0.0.0.0");
  await authOf(d).issueMagicLink(b.email, safeNext(b.next));
}

/** GET /auth/callback?token=&next= → 세션 쿠키 → provision_user → attach_anon → 302. */
export async function callback(c: Ctx, d: Deps): Promise<Response> {
  const next = safeNext(c.url.searchParams.get("next"));
  let ex;
  try {
    ex = await authOf(d).exchange(c.url.searchParams);
  } catch (e) {
    if (isAuthError(e)) return redirect(c, "/login?error=CLIENT_LINK_EXPIRED");
    throw e;
  }
  const { id, email } = ex.user;
  const anon = ensureAnon(c);
  const missing = await d.db.withService(async (tx) => {
    const before = await q(tx, "select 1 from users where id = $1", [id]);
    await q(tx, "select provision_user($1, $2, $3)", [
      id,
      isAdminEmail(d, email),
      emailHash(email, hashKey(d)),
    ]);
    const merged = await attachAnon(tx, id, anon);
    await serverEvent(tx, {
      name: "login_success",
      anonId: anon,
      userId: id,
      tv: await currentSeason(tx),
      props: { provider: "email", is_new_user: before.rowCount === 0, merged_anon: merged > 0 },
    });
    return missingConsents(tx, id);
  });
  c.cookies.push(sessionCookie(ex.session));
  return redirect(
    c,
    missing.length ? `/onboarding/consent?next=${encodeURIComponent(next)}` : next,
  );
}

/** 6.5.4 관리자 후보 = users.role='admin' ∧ 요청 시점 ADMIN_EMAILS(세션 aal 무관). 아니면 null. */
export async function adminCandidate(c: Ctx, d: Deps): Promise<AuthUser | null> {
  const u = c.session ? await authOf(d).getUser(c.session) : null;
  if (!u || !isAdminEmail(d, u.email)) return null;
  const r = await d.db.withService((tx) => q(tx, "select role from users where id = $1", [u.id]));
  return r.rows[0]?.role === "admin" ? u : null;
}
/** 6.5.4·6.11.2 관리자 = 후보 ∧ aal2(매 요청 검사, 캐시 없음). 아니면 존재 은닉 404(일반 NOT_FOUND와 같은 본문). */
export async function requireAdmin(c: Ctx, d: Deps): Promise<AuthUser> {
  const u = await adminCandidate(c, d);
  if (!u || u.aal !== "aal2") throw new ApiError("NOT_FOUND", "no route");
  return u;
}
/** POST /api/auth/mfa/enroll(ASM-166 ①): 후보만, 검증된 요소가 있으면 404. */
export async function mfaEnroll(c: Ctx, d: Deps): Promise<{ secret: string; otpauthUri: string }> {
  const u = await adminCandidate(c, d);
  if (!u || !c.session) throw new ApiError("NOT_FOUND", "no route");
  try {
    return await authOf(d).enrollTotp(c.session, "TasteFit");
  } catch (e) {
    if (isAuthError(e)) throw new ApiError("NOT_FOUND", "no route");
    throw e;
  }
}
/** POST /api/auth/mfa/verify {code} → aal2 세션 쿠키(ASM-166 ②). 틀린 코드는 400. */
export async function mfaVerify(c: Ctx, d: Deps, body: unknown): Promise<void> {
  const u = await adminCandidate(c, d);
  if (!u || !c.session) throw new ApiError("NOT_FOUND", "no route");
  const code =
    typeof (body as { code?: unknown })?.code === "string" ? (body as { code: string }).code : "";
  try {
    const s = await authOf(d).verifyTotp(
      c.session,
      code.trim(),
      (d.now?.() ?? new Date()).getTime(),
    );
    c.cookies.push(sessionCookie(s));
  } catch (e) {
    if (isAuthError(e))
      throw new ApiError("VALIDATION_FAILED", "invalid code", {
        issues: [{ path: "code", code: "mfa" }],
      });
    throw e;
  }
}

/** 헤더 서버 액션: 로그아웃. 세션 폐기 + anon_id 재발급(6.5.2). 응답에 붙일 Set-Cookie 헤더. */
export async function logout(d: Deps, req: Request): Promise<Headers> {
  const s = readCookie(req, SESSION_COOKIE);
  if (s) await authOf(d).signOut(s);
  const h = new Headers();
  h.append("set-cookie", clearSession);
  h.append("set-cookie", anonCookie(randomUUID()));
  return h;
}

const DAY_MS = 86_400_000;
/** 6.4.3 MeView.retest(T-22 ②): 최신 완료 결과 1건, eligible ⇔ completedAt ∈ [now − 14d, now − 6d]. */
export const RETEST_WINDOW_DAYS = { min: 6, max: 14 } as const;
async function retestOf(
  tx: Tx,
  userId: string,
  now: Date,
): Promise<{ resultId: string; completedAt: string; eligible: boolean } | null> {
  const r = (
    await q(
      tx,
      `select r.id, s.completed_at from diagnosis_results r join diagnosis_sessions s on s.id = r.session_id
        where s.user_id = $1 and s.completed_at is not null order by s.completed_at desc limit 1`,
      [userId],
    )
  ).rows[0];
  if (!r) return null;
  const at = new Date(r.completed_at as string | Date);
  // 경과 일수(내림): now−6d … now−14d(같은 날 안의 몇 ms 차이 포함)를 대상, 5일·15일은 밖(AC-06-65 ⑤)
  const days = Math.floor((now.getTime() - at.getTime()) / DAY_MS);
  return {
    resultId: String(r.id),
    completedAt: at.toISOString(),
    eligible: days >= RETEST_WINDOW_DAYS.min && days <= RETEST_WINDOW_DAYS.max,
  };
}
/** 6.4.3 MeView.adoptionFollowup(T-22 ③): adopted_at ≤ now − 7d, 미응답·미닫기 중 가장 오래된 1건. */
export const FOLLOWUP_AFTER_DAYS = 7;
async function adoptionFollowupOf(
  tx: Tx,
  userId: string,
  now: Date,
): Promise<{ mockupId: string; projectId: string; adoptedAt: string; variant: string } | null> {
  const m = (
    await q(
      tx,
      `select id, project_id, adopted_at, variant from mockups
        where owner_id = $1 and adopted_at is not null and adopted_at <= $2
          and followup_answered_at is null and followup_dismissed_at is null
        order by adopted_at, id limit 1`,
      [userId, new Date(now.getTime() - FOLLOWUP_AFTER_DAYS * DAY_MS).toISOString()],
    )
  ).rows[0];
  if (!m) return null;
  return {
    mockupId: String(m.id),
    projectId: String(m.project_id),
    adoptedAt: new Date(m.adopted_at as string | Date).toISOString(),
    variant: String(m.variant),
  };
}

/** GET /api/me(6.4.3 MeView: id·email·role·consentsOk·inviteOk·quota·retest·adoptionFollowup). */
export async function me(c: Ctx, d: Deps): Promise<Record<string, unknown>> {
  const u = await requireUser(c, d);
  return d.db.withService(async (tx) => {
    const r = await q(tx, "select role from users where id = $1", [u.id]);
    if (r.rowCount === 0) throw new ApiError("UNAUTHORIZED", "no user");
    const missing = await missingConsents(tx, u.id);
    const inv =
      (await flagValue(tx, "BETA_INVITE_ONLY", false)) === true
        ? (await q(tx, "select 1 from invite_redemptions where user_id = $1 limit 1", [u.id]))
            .rowCount > 0
        : true;
    const now = d.now?.() ?? new Date();
    const quota = await quotaOf(tx, u.id, now);
    return {
      id: u.id,
      email: u.email,
      role: String(r.rows[0]?.role ?? "user"),
      consentsOk: missing.length === 0,
      inviteOk: inv,
      quota,
      retest: await retestOf(tx, u.id, now),
      adoptionFollowup: await adoptionFollowupOf(tx, u.id, now),
    };
  });
}

/** POST /api/consents: C1·C2 필수(현재 버전, agreed=true). 아니면 400. */
export async function saveConsents(c: Ctx, d: Deps, body: unknown): Promise<void> {
  const u = await requireUser(c, d);
  const b = parsed(ConsentReqSchema.safeParse(body));
  const cur = CURRENT_DOC_VERSIONS as Record<string, string>;
  const missing = REQUIRED_DOCS.filter(
    (t) => !b.items.some((i) => i.docType === t && i.agreed && i.docVersion === cur[t]),
  );
  if (missing.length)
    throw new ApiError("VALIDATION_FAILED", "required consent missing", {
      issues: missing.map((t) => ({ path: `items.${t}`, code: "required_consent" })),
    });
  await d.db.withService(async (tx) => {
    for (const i of b.items)
      await q(
        tx,
        `insert into consents (user_id, doc_type, doc_version, agreed, shown_at, agreed_at)
         values ($1, $2, $3, $4, now(), case when $4 then now() end)`,
        [u.id, i.docType, i.docVersion, i.agreed],
      );
  });
}
