// M7 수용 테스트 공용: aal2 관리자 세션(local AuthPort TOTP, ASM-166)과 메일함 조회.
import { createHmac } from "node:crypto";
import { expect } from "vitest";
import { latestMagicLink } from "../../../packages/db/src/testing/fixtures.js";
import { requestMagicLink } from "../../../apps/web/src/server/auth.js";
import { Jar, type Pipe } from "../_support/pipe.js";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32(s: string): Buffer {
  let bits = "";
  for (const ch of s.replace(/=+$/, "").toUpperCase()) {
    const v = B32.indexOf(ch);
    if (v < 0) throw new Error(`base32 ${ch}`);
    bits += v.toString(2).padStart(5, "0");
  }
  const out: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}
/** RFC 6238(SHA-1·30초·6자리). */
export function totp(secret: string, at: number): string {
  const ctr = Buffer.alloc(8);
  ctr.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const h = createHmac("sha1", base32(secret)).update(ctr).digest();
  const o = (h[h.length - 1] ?? 0) & 0x0f;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

let ipSeq = 0;
/** 매직링크 로그인(매번 다른 IP로 auth:day:ip 한도를 피한다). */
export async function loginAs(P: Pipe, email: string): Promise<Jar> {
  const jar = new Jar();
  await requestMagicLink(
    P.deps,
    { email, next: "/me", turnstileToken: "local-ok" },
    { ip: `192.0.2.${(++ipSeq % 250) + 1}` },
  );
  const link = new URL(await latestMagicLink(P.db, email));
  await P.call(jar, "GET", `${link.pathname}${link.search}`);
  return jar;
}

/** ADMIN_EMAILS에 있는 이메일로 로그인 → TOTP 등록·검증 → aal2 세션. */
export async function adminJar(P: Pipe, email: string, now: () => number = Date.now): Promise<Jar> {
  const jar = await loginAs(P, email);
  const e = await P.call(jar, "POST", "/api/auth/mfa/enroll", {});
  expect(e.status, JSON.stringify(e.body)).toBe(200);
  const v = await P.call(jar, "POST", "/api/auth/mfa/verify", {
    code: totp(String(e.body.secret), now()),
  });
  expect(v.status, JSON.stringify(v.body)).toBe(204);
  return jar;
}

/** dev_mail_outbox에서 수신자별 메일. */
export async function mailsTo(P: Pipe, to: string): Promise<{ subject: string; body: string }[]> {
  return (
    await P.rows(
      "select subject, body from dev_mail_outbox where to_email = $1 order by created_at",
      [to],
    )
  ).map((r) => ({ subject: String(r.subject), body: String(r.body) }));
}
export const mailCount = async (P: Pipe): Promise<number> =>
  Number((await P.rows("select count(*)::int n from dev_mail_outbox", []))[0]?.n ?? 0);
