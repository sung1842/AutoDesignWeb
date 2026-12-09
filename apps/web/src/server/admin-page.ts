// /admin 화면(00장 10.1) 서버 공용: 쿠키로 Ctx를 만들어 관리자 판정(6.5.4)·/api/admin/* 조회를 같은 프로세스에서 한다.
// 화면은 API와 같은 handle()을 거치므로 권한·감사·PII 제거 규칙이 한 곳(admin.ts)에만 있다.
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import type { AuthUser } from "@tastefit/auth";
import { adminCandidate } from "./auth";
import { makeCtx } from "./http";
import { appDeps, route } from "./next";

async function cookieHeader(): Promise<string> {
  return (await cookies()).toString();
}

/** 관리자 후보(role=admin ∧ ADMIN_EMAILS, aal 무관). 아니면 null. */
export async function adminSession(): Promise<AuthUser | null> {
  const c = makeCtx(
    new Request("http://local/admin", { headers: { cookie: await cookieHeader() } }),
  );
  return adminCandidate(c, appDeps());
}

/** GET <path>(/api/admin/*·/api/health/deep) 결과 JSON. 404면 존재 은닉(notFound), 그 밖의 오류는 throw. */
export async function adminGet<T = Record<string, unknown>>(path: string): Promise<T> {
  const r = await route(
    new Request(`http://local${path}`, { headers: { cookie: await cookieHeader() } }),
  );
  if (r.status === 404) notFound();
  if (!r.ok) throw new Error(`admin GET ${path}: ${r.status}`);
  return (await r.json()) as T;
}
