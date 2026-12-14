// Supabase Auth 연동 점검(AuthPort supabase 드라이버): 실제 GoTrue로 토큰 흐름을 확인한다.
// 이 환경은 Supabase Postgres에 직접 접속할 수 없어 auth.users·auth.sessions 조회는 로컬 native DB(shim)에 같은 행을 넣어 대신한다.
// 순서: admin generate_link(메일 발송 없음) → exchange(token_hash) → getUser → otp(PKCE) 요청 → signOut → adminDeleteUser.
// 사용: pnpm supabase:auth-check
import { randomBytes } from "node:crypto";
import { findRepoRoot, withDotenv } from "../../packages/config/src/index.js";
import { createDbPort, q } from "../../packages/db/src/index.js";
import { createSupabaseAuth, decodeSession } from "../../packages/auth/src/index.js";

const env = withDotenv(findRepoRoot());
const url = env.SUPABASE_URL ?? "";
const anonKey = env.SUPABASE_ANON_KEY ?? "";
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const db = createDbPort(env.DATABASE_URL_DIRECT ?? "");
const auth = createSupabaseAuth({
  db,
  url,
  anonKey,
  serviceKey,
  webOrigin: env.WEB_ORIGIN ?? "http://localhost:3000",
});
const out: string[] = [];
const ok = (k: string, v: boolean): boolean => (out.push(`${k} ${v ? "OK" : "FAIL"}`), v);
const email = `tf-check-${randomBytes(4).toString("hex")}@example.com`;
const h = {
  apikey: serviceKey,
  authorization: `Bearer ${serviceKey}`,
  "content-type": "application/json",
};
const cb = `${env.WEB_ORIGIN ?? "http://localhost:3000"}/auth/callback?next=%2Fme`;
const g = await fetch(`${url}/auth/v1/admin/generate_link`, {
  method: "POST",
  headers: h,
  body: JSON.stringify({ type: "magiclink", email, redirect_to: cb }),
});
const gj = (await g.json()) as {
  id?: string;
  action_link?: string;
  hashed_token?: string;
  properties?: { hashed_token?: string; action_link?: string };
};
const hashed = gj.properties?.hashed_token ?? gj.hashed_token ?? "";
const action = gj.properties?.action_link ?? gj.action_link ?? "";
ok("generate_link", g.ok && !!hashed);
ok("redirect_to 허용(사이트 URL 경로 유지)", decodeURIComponent(action).includes("/auth/callback"));
let all = true;
try {
  const ex = await auth.exchange(new URLSearchParams({ token_hash: hashed, type: "email" }));
  all &&= ok("exchange(token_hash)·ES256 서명 검증", ex.user.email === email);
  const t = decodeSession(ex.session);
  const p = JSON.parse(
    Buffer.from((t?.at ?? "..").split(".")[1] ?? "", "base64url").toString("utf8"),
  ) as { sub: string; session_id: string };
  // 로컬 shim에 같은 사용자·세션 행(실서비스는 Supabase DB의 GoTrue 행을 그대로 읽는다)
  await db.withService(async (tx) => {
    await q(tx, "insert into auth.users (id, email) values ($1, $2) on conflict do nothing", [
      p.sub,
      email,
    ]);
    await q(tx, "insert into auth.sessions (id, user_id) values ($1, $2) on conflict do nothing", [
      p.session_id,
      p.sub,
    ]);
  });
  const u = await auth.getUser(ex.session);
  all &&= ok("getUser", u?.id === p.sub && u.aal === "aal1");
  all &&= ok("변조 쿠키 거부", (await auth.getUser(ex.session.slice(0, -4) + "AAAA")) === null);
  await auth.signOut(ex.session);
  all &&= ok("signOut 후 getUser null", (await auth.getUser(ex.session)) === null);
  try {
    await auth.issueMagicLink(email, "/me");
    out.push("otp(PKCE) 발송 요청 OK");
  } catch (e) {
    out.push(`otp(PKCE) 발송 요청: ${String(e).slice(0, 160)}`);
  }
  await auth.adminDeleteUser(p.sub);
  const gone = await fetch(`${url}/auth/v1/admin/users/${p.sub}`, { headers: h });
  all &&= ok("adminDeleteUser", gone.status === 404);
  await db.withService((tx) => q(tx, "delete from auth.users where id = $1", [p.sub]));
} catch (e) {
  all = false;
  out.push(`오류 ${String(e)}`);
}
process.stdout.write(`${out.join("\n")}\n`);
await db.close();
process.exit(all ? 0 : 1);
