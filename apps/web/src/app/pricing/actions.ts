"use server";
// S14 /pricing 페이크 도어(00장 9.6, A7): [출시 알림 받기] → paywall_interest 서버 이벤트(ASM-147).
import { cookies } from "next/headers";
import { requireUser } from "../../server/auth";
import { paywallInterest } from "../../server/events";
import { ANON_COOKIE, makeCtx } from "../../server/http";
import { appDeps } from "../../server/next";

export async function registerInterest(): Promise<{ ok: boolean; loggedIn: boolean }> {
  const jar = await cookies();
  const d = appDeps();
  const c = makeCtx(new Request("http://local/pricing", { headers: { cookie: jar.toString() } }));
  const user = c.session ? await requireUser(c, d).catch(() => null) : null;
  try {
    const r = await paywallInterest(c, d, user?.id ?? null, "pricing");
    if (c.issued)
      jar.set(ANON_COOKIE.name, c.issued, {
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        path: "/",
        maxAge: ANON_COOKIE.maxAgeS,
      });
    return { ok: true, loggedIn: r.loggedIn };
  } catch {
    return { ok: false, loggedIn: user !== null };
  }
}
