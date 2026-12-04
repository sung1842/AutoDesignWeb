// 06장 6.2.5 account-delete(S-21·T-13·T-15·U-03·U-04, ASM-169). 실행 순서 ⑤ → ⑤b → ① → ② → ③b → ③ → ④ → ⑥ → ⑥b → ⑦.
// 단계마다 멱등(상태 판정으로 건너뜀)이라 실패 후 처음부터 다시 돌려도 최종 상태가 같다. 큐 원천 = users.status='deleting'.
import { createHmac } from "node:crypto";
import { q, type DbPort } from "@tastefit/db";
import type { StoragePort } from "@tastefit/storage";
import { copyEvidence, deleteOwnedRenders } from "./owned-renders.js";

export interface AccountDeleteDeps {
  db: DbPort;
  storage: StoragePort | null;
  /** AuthPort의 관리 메서드(web·worker 공용, @tastefit/auth 의존 없이). */
  auth: { adminSignOutAll(uid: string): Promise<void>; adminDeleteUser(uid: string): Promise<void> };
  consentHashKey: string;
  /** 테스트 전용: 이 단계를 마친 직후 1회 throw(AC-06-53). */
  failAfter?: string;
}
export const STEPS = ["⑤", "⑤b", "①", "②", "③b", "③", "④", "⑥", "⑥b", "⑦"] as const;
const HOLD_DAYS = 90;
const SANCTION_MAX_DAYS = 365;
const hex = (key: string, s: string): string => createHmac("sha256", key).update(s).digest("hex");

/** 대기 중인 삭제 대상(오래된 순). */
export async function pendingAccountDeletes(db: DbPort): Promise<string[]> {
  const r = await db.withService((tx) =>
    q(tx, "select id from users where status = 'deleting' order by created_at", []),
  );
  return r.rows.map((x) => String(x.id));
}

export async function runAccountDelete(
  d: AccountDeleteDeps,
  uid: string,
): Promise<{ done: boolean; steps: string[] }> {
  const steps: string[] = [];
  const mark = (s: (typeof STEPS)[number]): void => {
    steps.push(s);
    if (d.failAfter === s) {
      d.failAfter = undefined;
      throw new Error(`account-delete: 주입 실패(${s} 직후)`);
    }
  };
  const userHash = hex(d.consentHashKey, uid);
  const auth = await d.db.withService((tx) =>
    q(tx, "select email from auth.users where id = $1", [uid]),
  );
  const email = auth.rows[0]?.email ? String(auth.rows[0].email) : null;
  const emailHash = email ? hex(d.consentHashKey, email.trim().toLowerCase()) : null;
  const exists = (
    await d.db.withService((tx) => q(tx, "select status from users where id = $1", [uid]))
  ).rows[0];

  if (exists) {
    // ⑤ 정지 이력(web이 deleting 전환 전에 이미 upsert, ASM-169 ②). 여기서는 suspend_source가 남아 있으면 보강만
    await d.db.withService(async (tx) => {
      const u = (await q(tx, "select suspend_source from users where id = $1", [uid])).rows[0];
      if (emailHash && (u?.suspend_source === "admin" || u?.suspend_source === "sanction"))
        await q(
          tx,
          `insert into sanctions (email_hash, level, until, reason_code) values ($1, 'suspended', now() + make_interval(days => $2), 'account_deleted')
           on conflict (email_hash) do nothing`,
          [emailHash, SANCTION_MAX_DAYS],
        );
    });
    mark("⑤");

    // ⑤b 사칭·피싱 신고가 걸린 소유 공유 → abuse_holds(+ actioned면 sanctions)
    await d.db.withService(async (tx) => {
      const reps = await q(
        tx,
        `select r.id, r.status, r.handled_at from reports r join share_links s on s.id = r.share_id
          where s.owner_user_id = $1 and r.reason in ('impersonation','phishing') and r.status in ('open','hidden','actioned')`,
        [uid],
      );
      if (!emailHash || reps.rows.length === 0) return;
      const ids = reps.rows.map((r) => String(r.id));
      await q(
        tx,
        `insert into abuse_holds (email_hash, report_ids, until) values ($1, $2::uuid[], now() + make_interval(days => $3))
         on conflict (email_hash) do update set report_ids = (select array_agg(distinct x) from unnest(abuse_holds.report_ids || excluded.report_ids) x),
                                               until = greatest(abuse_holds.until, excluded.until)`,
        [emailHash, ids, HOLD_DAYS],
      );
      if (reps.rows.some((r) => r.status === "actioned"))
        await q(
          tx,
          `insert into sanctions (email_hash, level, until, reason_code) values ($1, 'suspended', now() + make_interval(days => $2), 'abuse_actioned')
           on conflict (email_hash) do update set level = 'suspended', until = greatest(sanctions.until, excluded.until)`,
          [emailHash, SANCTION_MAX_DAYS],
        );
    });
    mark("⑤b");

    // ① 로그인 차단·세션 폐기·공유 비공개(web과 같은 값 재설정)
    await d.db.withService(async (tx) => {
      await q(tx, "update users set status = 'deleting' where id = $1", [uid]);
      await q(tx, "update share_links set is_public = false where owner_user_id = $1", [uid]);
    });
    await d.auth.adminSignOutAll(uid);
    mark("①");

    // ② LLM 원문 객체(⑥ 전에: 뒤에는 owner_id가 null이 된다)
    const pay = await d.db.withService((tx) =>
      q(
        tx,
        "select id, payload_path from llm_calls where owner_id = $1 and payload_path is not null",
        [uid],
      ),
    );
    if (d.storage)
      for (const r of pay.rows)
        await d.storage.remove(
          "llm-payloads",
          String(r.payload_path).replace(/^llm-payloads\//, ""),
        );
    await d.db.withService((tx) =>
      q(
        tx,
        "update llm_calls set payload_path = null where owner_id = $1 and payload_path is not null",
        [uid],
      ),
    );
    mark("②");

    // ③b 증거 이동(U-03: ③보다 먼저)
    if (d.storage) await copyEvidence(d.db, d.storage, { ownerId: uid });
    mark("③b");

    // ③ renders/<uid>/·exports/<uid>/ 삭제(deleteOwnedRenders, 증거 경로는 ③b 기록이 있어야 지운다)
    if (d.storage) await deleteOwnedRenders(d.db, d.storage, uid, "all");
    mark("③");

    // ④ consents → consents_archive(한 트랜잭션)
    await d.db.withService(async (tx) => {
      await q(
        tx,
        `insert into consents_archive (user_hash, doc_type, doc_version, agreed, agreed_at)
         select $2, doc_type, doc_version, agreed, agreed_at from consents where user_id = $1`,
        [uid, userHash],
      );
      await q(tx, "delete from consents where user_id = $1", [uid]);
    });
    mark("④");
  } else {
    // 이미 ⑥까지 끝난 재실행: 앞 단계는 대상이 없으므로 건너뛴다
    for (const s of ["⑤", "⑤b", "①", "②", "③b", "③", "④"] as const) steps.push(s);
  }

  // ⑥ auth.users 삭제 → users·소유 행 cascade
  await d.auth.adminDeleteUser(uid);
  mark("⑥");
  // ⑥b 인증 서버 기록
  await d.db.withService(async (tx) => {
    await q(tx, "delete from auth.audit_log_entries where payload->>'actor_id' = $1", [uid]);
    await q(tx, "delete from auth.sessions where user_id = $1", [uid]);
  });
  mark("⑥b");
  // ⑦ 감사 행(target_id = user_hash, 중복 삽입 방지)
  await d.db.withService(async (tx) => {
    const has = await q(
      tx,
      "select 1 from admin_audit_logs where action = 'account_deleted' and target_id = $1",
      [userHash],
    );
    if (has.rowCount === 0)
      await q(
        tx,
        "insert into admin_audit_logs (admin_hash, action, target_type, target_id) values (null, 'account_deleted', 'user', $1)",
        [userHash],
      );
  });
  mark("⑦");
  return { done: true, steps };
}
