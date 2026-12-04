// 06장 6.4.3 DELETE /api/me(ASM-169 ②): 확인 문구 '탈퇴' → 같은 요청 안에서 ⑤(정지 이력 sanctions) → ①(status=deleting,
// 세션 폐기, 소유 공유 비공개) 후 202. 나머지 단계는 worker account-delete(큐 원천 users.status='deleting').
import { createHmac } from "node:crypto";
import { q } from "@tastefit/db";
import { zipFiles } from "@tastefit/exporter";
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

/** 08장 8.7.9 내 데이터 내려받기 파일(ASM-174 ②). 비공개 버킷 경로·브리프 원문(마스킹 전)·다른 사용자 데이터 0. */
export async function exportMe(c: Ctx, d: Deps): Promise<Response> {
  const u = await requireUser(c, d);
  const files = await d.db.withService(async (tx) => {
    const one = async (sql: string): Promise<Record<string, unknown>[]> =>
      (await q(tx, sql, [u.id])).rows;
    const account = (
      await one(
        "select u.id, a.email, u.role, u.status, u.created_at, u.last_login_at from users u join auth.users a on a.id = u.id where u.id = $1",
      )
    )[0];
    const results = await one(
      `select r.id, r.taxonomy_version, r.type_id, r.type_id_second, r.is_boundary, r.profile, r.rating, r.anchor_override_type_id, r.created_at
         from diagnosis_results r join diagnosis_sessions s on s.id = r.session_id where s.user_id = $1 order by r.created_at`,
    );
    const projects = await one(
      "select id, result_id, purpose, brand, use_sample_content, created_at from projects where owner_id = $1 order by created_at",
    );
    const mockups = await one(
      `select m.id, m.job_id, m.project_id, m.variant, m.is_fallback, m.selected_at, m.adopted_at, m.feedback, m.created_at,
              coalesce((select json_agg(json_build_object('id', v.id, 'versionNo', v.version_no, 'gateStatus', v.gate_status, 'createdAt', v.created_at) order by v.version_no)
                          from mockup_versions v where v.mockup_id = m.id), '[]'::json) as versions
         from mockups m where m.owner_id = $1 order by m.created_at`,
    );
    const consents = await one(
      "select doc_type, doc_version, agreed, agreed_at from consents where user_id = $1 order by agreed_at",
    );
    const shares = await one(
      "select id, target_type, is_public, created_at from share_links where owner_user_id = $1 order by created_at",
    );
    const enc = (v: unknown) => JSON.stringify(v, null, 2);
    return new Map<string, string>([
      ["account.json", enc(account ?? {})],
      ["diagnosis_results.json", enc(results)],
      ["projects.json", enc(projects)],
      ["mockups.json", enc(mockups)],
      ["consents.json", enc(consents)],
      ["share_links.json", enc(shares)],
      [
        "README.txt",
        "취향핏 내 데이터 사본입니다. 계정·진단 결과·프로젝트(마스킹된 브리프)·시안 메타·동의 기록·공유 링크가 들어 있어요.\n",
      ],
    ]);
  });
  const zip = zipFiles(files);
  const res = new Response(new Uint8Array(zip), {
    status: 200,
    headers: {
      "content-type": "application/zip",
      "content-disposition": 'attachment; filename="tastefit-my-data.zip"',
      "cache-control": "no-store",
      "x-request-id": c.requestId,
    },
  });
  for (const ck of c.cookies) res.headers.append("set-cookie", ck);
  return res;
}
