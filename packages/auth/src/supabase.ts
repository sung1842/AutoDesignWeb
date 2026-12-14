// AuthPort supabase 드라이버(06장 6.13.1, T-11 ⑤): GoTrue REST를 서버에서만 부른다.
// - 매직링크: POST /otp(PKCE). code_verifier는 서버 비밀(HKDF(service key))로 암호화해 redirect_to에 싣는다
//   → 콜백 /auth/callback?code&pv&next 에서 POST /token?grant_type=pkce. token_hash 콜백(type=email)도 받는다.
// - 세션 쿠키 = "sb1." + base64url(JSON{at, rt}). getUser는 at 서명(ES256, JWKS)을 검증하고
//   세션 유효성은 DB의 auth.sessions(로그아웃·관리자 강제 로그아웃이 지운다)로 판정한다. at 만료(1h)는 보지 않고
//   iat + SESSION_TTL_S를 상한으로 둔다(쿠키 수명과 같음).
// - 로그아웃·전체 로그아웃 = auth.sessions 행 삭제(refresh token 연쇄 삭제), 계정 삭제 = admin API.
// - TOTP = GoTrue MFA(enroll·challenge·verify). 필요하면 rt로 at를 갱신한 뒤 호출한다.
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPublicKey,
  hkdfSync,
  randomBytes,
  verify as verifySig,
  type JsonWebKey,
  type KeyObject,
} from "node:crypto";
import { q, type Aal, type DbPort } from "@tastefit/db";
import { AuthError, SESSION_TTL_S, type AuthPort, type AuthUser, type Exchanged } from "./index.js";

export interface SupabaseAuthOptions {
  db: DbPort;
  /** SUPABASE_URL */
  url: string;
  /** SUPABASE_ANON_KEY(공개 API 키) */
  anonKey: string;
  /** SUPABASE_SERVICE_ROLE_KEY(admin API·verifier 암호화 키 유도) */
  serviceKey: string;
  webOrigin: string;
  fetch?: typeof fetch;
  now?: () => number;
}

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const b64u = (b: Buffer): string => b.toString("base64url");

/** JWKS 캐시 시간(ms). */
const JWKS_TTL_MS = 600_000;
const COOKIE_PREFIX = "sb1.";

interface Tokens {
  at: string;
  rt: string;
}
export const encodeSession = (t: Tokens): string =>
  `${COOKIE_PREFIX}${b64u(Buffer.from(JSON.stringify(t)))}`;
export function decodeSession(s: string): Tokens | null {
  if (!s.startsWith(COOKIE_PREFIX)) return null;
  try {
    const v: unknown = JSON.parse(
      Buffer.from(s.slice(COOKIE_PREFIX.length), "base64url").toString("utf8"),
    );
    if (isObj(v) && str(v.at) && str(v.rt)) return { at: String(v.at), rt: String(v.rt) };
  } catch {
    return null;
  }
  return null;
}
function jwtParts(t: string): { header: Obj; payload: Obj; signed: string; sig: Buffer } | null {
  const [h, p, s, extra] = t.split(".");
  if (!h || !p || !s || extra !== undefined) return null;
  try {
    const header: unknown = JSON.parse(Buffer.from(h, "base64url").toString("utf8"));
    const payload: unknown = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
    if (!isObj(header) || !isObj(payload)) return null;
    return { header, payload, signed: `${h}.${p}`, sig: Buffer.from(s, "base64url") };
  } catch {
    return null;
  }
}

export function createSupabaseAuth(o: SupabaseAuthOptions): AuthPort {
  const base = `${o.url.replace(/\/$/, "")}/auth/v1`;
  const f = o.fetch ?? globalThis.fetch;
  const now = o.now ?? Date.now;
  const origin = new URL(o.webOrigin).origin;
  const anon = { apikey: o.anonKey, "content-type": "application/json" };
  const admin = {
    apikey: o.serviceKey,
    authorization: `Bearer ${o.serviceKey}`,
    "content-type": "application/json",
  };
  const encKey = Buffer.from(hkdfSync("sha256", o.serviceKey, "tastefit", "pkce-verifier", 32));

  const seal = (plain: string): string => {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", encKey, iv);
    const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
    return b64u(Buffer.concat([iv, c.getAuthTag(), ct]));
  };
  const open = (sealed: string): string | null => {
    try {
      const b = Buffer.from(sealed, "base64url");
      const d = createDecipheriv("aes-256-gcm", encKey, b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
    } catch {
      return null;
    }
  };

  let jwks: { at: number; keys: Map<string, KeyObject> } | null = null;
  const keyFor = async (kid: string): Promise<KeyObject | null> => {
    if (!jwks || now() - jwks.at > JWKS_TTL_MS || !jwks.keys.has(kid)) {
      const r = await f(`${base}/.well-known/jwks.json`, { headers: { apikey: o.anonKey } });
      if (!r.ok) return null;
      const j = (await r.json()) as { keys?: (JsonWebKey & { kid?: string })[] };
      jwks = {
        at: now(),
        keys: new Map(
          (j.keys ?? []).flatMap((k) =>
            k.kid ? [[k.kid, createPublicKey({ key: k, format: "jwk" })] as const] : [],
          ),
        ),
      };
    }
    return jwks.keys.get(kid) ?? null;
  };
  /** 서명이 맞는 access token의 payload(만료는 보지 않음). */
  const verified = async (at: string): Promise<Obj | null> => {
    const p = jwtParts(at);
    if (!p || p.header.alg !== "ES256") return null;
    const key = await keyFor(String(p.header.kid ?? ""));
    if (!key) return null;
    const ok = verifySig(
      "sha256",
      Buffer.from(p.signed),
      { key, dsaEncoding: "ieee-p1363" },
      p.sig,
    );
    return ok ? p.payload : null;
  };

  const tokensFrom = (j: Obj): Tokens => {
    const at = str(j.access_token);
    const rt = str(j.refresh_token);
    if (!at || !rt) throw new AuthError("LINK_INVALID");
    return { at, rt };
  };
  const exchanged = async (t: Tokens): Promise<Exchanged> => {
    const p = await verified(t.at);
    const id = str(p?.sub);
    const email = str(p?.email);
    if (!p || !id || !email) throw new AuthError("LINK_INVALID");
    // GoTrue는 첫 로그인 때 auth.users를 만든다. created_at이 방금이면 새 사용자로 본다(provision_user 판단용)
    const r = await o.db.withService((tx) =>
      q(tx, "select created_at from auth.users where id = $1", [id]),
    );
    const created = r.rows[0]?.created_at;
    const isNewAuthUser =
      created !== undefined && now() - new Date(String(created as string)).getTime() < 120_000;
    return { user: { id, email: email.toLowerCase() }, session: encodeSession(t), isNewAuthUser };
  };
  const refresh = async (t: Tokens): Promise<Tokens> => {
    const r = await f(`${base}/token?grant_type=refresh_token`, {
      method: "POST",
      headers: anon,
      body: JSON.stringify({ refresh_token: t.rt }),
    });
    if (!r.ok) throw new AuthError("SESSION_INVALID");
    return tokensFrom((await r.json()) as Obj);
  };
  /** MFA 호출용: at가 곧 만료면 갱신한다. */
  const fresh = async (session: string): Promise<{ t: Tokens; user: AuthUser }> => {
    const t = decodeSession(session);
    const user = await getUser(session);
    if (!t || !user) throw new AuthError("SESSION_INVALID");
    const p = jwtParts(t.at);
    const exp = Number(p?.payload.exp ?? 0) * 1000;
    return { t: exp - now() < 60_000 ? await refresh(t) : t, user };
  };

  const getUser = async (session: string): Promise<AuthUser | null> => {
    const t = decodeSession(session);
    if (!t) return null;
    const p = await verified(t.at);
    const sub = str(p?.sub);
    const sid = str(p?.session_id);
    const iat = Number(p?.iat ?? 0);
    if (!p || !sub || !sid || (iat + SESSION_TTL_S) * 1000 <= now()) return null;
    const aal: Aal = p.aal === "aal2" ? "aal2" : "aal1";
    const r = await o.db.withService((tx) =>
      q(
        tx,
        `select u.email from auth.sessions s join auth.users u on u.id = s.user_id
          where s.id = $1 and s.user_id = $2 and (s.not_after is null or s.not_after > now())`,
        [sid, sub],
      ),
    );
    const email = str(r.rows[0]?.email);
    return email ? { id: sub, email: email.toLowerCase(), aal } : null;
  };

  return {
    async issueMagicLink(email, next) {
      const verifier = b64u(randomBytes(32));
      const challenge = b64u(createHash("sha256").update(verifier).digest());
      const cb = new URL("/auth/callback", origin);
      cb.searchParams.set("next", next);
      cb.searchParams.set("pv", seal(verifier));
      const r = await f(`${base}/otp?redirect_to=${encodeURIComponent(cb.toString())}`, {
        method: "POST",
        headers: anon,
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          create_user: true,
          code_challenge: challenge,
          code_challenge_method: "s256",
        }),
      });
      if (!r.ok)
        throw new Error(`auth(supabase): otp ${r.status} ${(await r.text()).slice(0, 200)}`);
    },

    async exchange(params) {
      const code = params.get("code");
      if (code) {
        const verifier = open(params.get("pv") ?? "");
        if (!verifier) throw new AuthError("LINK_INVALID");
        const r = await f(`${base}/token?grant_type=pkce`, {
          method: "POST",
          headers: anon,
          body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
        });
        // 만료·재사용 코드는 GoTrue가 4xx(flow_state_expired·not_found)
        if (!r.ok) throw new AuthError(r.status === 404 ? "LINK_INVALID" : "LINK_EXPIRED");
        return exchanged(tokensFrom((await r.json()) as Obj));
      }
      const th = params.get("token_hash");
      if (th) {
        const r = await f(`${base}/verify`, {
          method: "POST",
          headers: anon,
          body: JSON.stringify({ type: params.get("type") ?? "email", token_hash: th }),
        });
        if (!r.ok) throw new AuthError("LINK_EXPIRED");
        return exchanged(tokensFrom((await r.json()) as Obj));
      }
      throw new AuthError("LINK_INVALID");
    },

    getUser,

    async signOut(session) {
      const t = decodeSession(session);
      const p = t ? await verified(t.at) : null;
      const sid = str(p?.session_id);
      if (!sid) return;
      await o.db.withService((tx) => q(tx, "delete from auth.sessions where id = $1", [sid]));
    },

    async adminSignOutAll(uid) {
      await o.db.withService((tx) => q(tx, "delete from auth.sessions where user_id = $1", [uid]));
    },

    async adminDeleteUser(uid) {
      const r = await f(`${base}/admin/users/${encodeURIComponent(uid)}`, {
        method: "DELETE",
        headers: admin,
      });
      if (!r.ok && r.status !== 404)
        throw new Error(
          `auth(supabase): delete user ${r.status} ${(await r.text()).slice(0, 200)}`,
        );
    },

    async enrollTotp(session, issuer) {
      const { t, user } = await fresh(session);
      const h = { ...anon, authorization: `Bearer ${t.at}` };
      const fr = await f(`${base}/factors`, { headers: h });
      const factors = fr.ok ? ((await fr.json()) as { id: string; status: string }[]) : [];
      if (factors.some((x) => x.status === "verified")) throw new AuthError("MFA_EXISTS");
      // 미검증 요소는 지우고 새로 만든다(local 드라이버와 같은 계약)
      for (const x of factors) await f(`${base}/factors/${x.id}`, { method: "DELETE", headers: h });
      const r = await f(`${base}/factors`, {
        method: "POST",
        headers: h,
        body: JSON.stringify({
          factor_type: "totp",
          issuer,
          friendly_name: `${issuer}:${user.email}`,
        }),
      });
      if (!r.ok) throw new AuthError("SESSION_INVALID");
      const j = (await r.json()) as { totp?: { secret?: string; uri?: string } };
      return { secret: j.totp?.secret ?? "", otpauthUri: j.totp?.uri ?? "" };
    },

    async verifyTotp(session, code) {
      const { t } = await fresh(session);
      const h = { ...anon, authorization: `Bearer ${t.at}` };
      const fr = await f(`${base}/factors`, { headers: h });
      const factors = fr.ok ? ((await fr.json()) as { id: string; status: string }[]) : [];
      const factor = factors.find((x) => x.status === "verified") ?? factors[0];
      if (!factor) throw new AuthError("MFA_INVALID");
      const c = await f(`${base}/factors/${factor.id}/challenge`, {
        method: "POST",
        headers: h,
        body: "{}",
      });
      if (!c.ok) throw new AuthError("MFA_INVALID");
      const ch = (await c.json()) as { id?: string };
      const v = await f(`${base}/factors/${factor.id}/verify`, {
        method: "POST",
        headers: h,
        body: JSON.stringify({ challenge_id: ch.id, code }),
      });
      if (!v.ok) throw new AuthError("MFA_INVALID");
      return encodeSession(tokensFrom((await v.json()) as Obj));
    },
  };
}
