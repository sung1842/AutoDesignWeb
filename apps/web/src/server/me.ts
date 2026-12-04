// 06장 6.4.3 DELETE /api/me(ASM-169 ②): 확인 문구 '탈퇴' → 같은 요청 안에서 ⑤(정지 이력 sanctions) → ①(status=deleting,
// 세션 폐기, 소유 공유 비공개) 후 202. 나머지 단계는 worker account-delete(큐 원천 users.status='deleting').
import { createHmac } from "node:crypto";
import { q } from "@tastefit/db";
import type { Deps } from "./api";
import { requireUser } from "./auth";
import { ApiError, type Ctx } from "./http";

const CONFIRM = "탈퇴";
/** 정지 상태 승계 기간 상한(6.2.5 ⑤: 남은 정지 기간, 최대 1년). */
const SANCTION_MAX_DAYS = 365;

export async function deleteMe(c: Ctx, d: Deps, body: unknown): Promise<void> {
  const u = await requireUser(c, d);
  if ((body as { confirm?: unknown } | null)?.confirm !== CONFIRM)
    throw new ApiError("VALIDATION_FAILED", "confirm", {
      issues: [{ path: "confirm", code: "confirm" }],
    });
  if (!d.auth) throw new ApiError("INTERNAL", "auth driver not configured");
  const key = d.consentHashKey ?? process.env.CONSENT_HASH_KEY ?? "";
  const emailHash = createHmac("sha256", key).update(u.email.trim().toLowerCase()).digest("hex");
  await d.db.withService(async (tx) => {
    const st = (await q(tx, "select status from users where id = $1 for update", [u.id])).rows[0]
      ?.status;
    // ⑤ status를 deleting으로 덮기 전에 정지 상태를 sanctions로 옮긴다(키는 DB에 없으므로 web이 해시)
    if (st === "gen_suspended" || st === "suspended")
      await q(
        tx,
        `insert into sanctions (email_hash, level, until, reason_code) values ($1, $2, now() + make_interval(days => $3), 'account_deleted')
         on conflict (email_hash) do update set level = excluded.level, until = greatest(sanctions.until, excluded.until)`,
        [emailHash, st, SANCTION_MAX_DAYS],
      );
    // ① 로그인 차단·공유 비공개 즉시
    await q(tx, "update users set status = 'deleting' where id = $1", [u.id]);
    await q(tx, "update share_links set is_public = false where owner_user_id = $1", [u.id]);
  });
  await d.auth.adminSignOutAll(u.id);
}
