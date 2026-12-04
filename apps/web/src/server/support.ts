// 06장 6.4.3 익명 창구(T-16, 08장 8.9.5): 문의·권리 요청 본인 확인·신고 자동 비공개·메일 하루 1통·내 결과 목록 shareStatus.
// 계약: ASM-170(Turnstile local·opt-out 즉시 제외·notify·영업일·copyright 3 IP), ASM-174 ⑥⑧.
import { createHash } from "node:crypto";
import { z } from "zod";
import { excludeDomain, q, type Tx } from "@tastefit/db";
import { createLocalMail, type MailTemplate, type MailVars } from "@tastefit/mail";
import type { Deps } from "./api";
import { requireUser } from "./auth";
import { ApiError, ensureAnon, parsed, redirect, type Ctx } from "./http";
import { hit } from "./limits";

const nowOf = (d: Deps): Date => d.now?.() ?? new Date();
const DAY = 86_400;
const KST_MS = 9 * 3_600_000;

/** 6.13.1 TurnstilePort local: 토큰 없음·공백·"local-fail"은 실패(ASM-170 ①). 본문 검증보다 먼저 부른다. */
export function turnstileFirst(body: unknown): void {
  const t = (body as { turnstileToken?: unknown } | null)?.turnstileToken;
  if (typeof t !== "string" || !t.trim() || t.trim() === "local-fail")
    throw new ApiError("TURNSTILE_FAILED", "turnstile");
}

/** 08장 8.9.5: 같은 수신 주소·템플릿은 하루 1통(magic_link 제외). 넘으면 조용히 생략. */
export async function sendMailOnce<T extends MailTemplate>(
  d: Deps,
  template: T,
  to: string,
  vars: MailVars[T],
): Promise<boolean> {
  const addr = to.trim().toLowerCase();
  const key = `mail:day:to:${createHash("sha256").update(addr).digest("hex")}:${template}`;
  try {
    await d.db.withService((tx) => hit(tx, key, DAY, 1, nowOf(d)));
  } catch (e) {
    if (e instanceof ApiError && e.code === "RATE_LIMITED") return false;
    throw e;
  }
  await (d.mail ?? createLocalMail(d.db)).send(template, addr, vars);
  return true;
}

/** 접수 후 영업일 n일(KST 월~금) 끝 시각. */
export function addBusinessDays(from: Date, n: number): Date {
  const k = new Date(from.getTime() + KST_MS);
  let left = n;
  while (left > 0) {
    k.setUTCDate(k.getUTCDate() + 1);
    const wd = k.getUTCDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  k.setUTCHours(23, 59, 59, 0);
  return new Date(k.getTime() - KST_MS);
}
const SUPPORT_DUE_BUSINESS_DAYS = 3;
/** 00장 10.3·AC-08-43b: 7일 안 dismissed가 이 수 이상인 ip_hmac의 사칭·피싱 신고는 자동 비공개하지 않는다. */
const ABUSER_DISMISSED_MIN = 4;
/** AC-00-22: 저작권·상표 신고는 서로 다른 ip_hmac 이 수부터 자동 비공개. */
const RIGHTS_DISTINCT_IPS = 3;

const SupportReqSchema = z
  .object({
    category: z.enum(["account", "generation", "export", "privacy", "rights", "bug", "other"]),
    email: z.string().email().max(254),
    body: z.string().min(10).max(2000),
    turnstileToken: z.string().min(1),
  })
  .strict();

/** POST /api/support → 201 {ticketId, dueBy}. 알림 1회·접수 메일 하루 1통. */
export async function createSupport(
  c: Ctx,
  d: Deps,
  body: unknown,
): Promise<{ ticketId: string; dueBy: string }> {
  turnstileFirst(body);
  const b = parsed(SupportReqSchema.safeParse(body));
  const anon = ensureAnon(c);
  const user = c.session ? await requireUser(c, d).catch(() => null) : null;
  const now = nowOf(d);
  const r = await d.db.withService((tx) =>
    q(
      tx,
      `insert into support_tickets (user_id, anon_id, email, category, body, created_at) values ($1, $2, $3, $4, $5, $6) returning id`,
      [
        user?.id ?? null,
        anon,
        b.email.trim().toLowerCase(),
        b.category,
        b.body.normalize("NFKC"),
        now.toISOString(),
      ],
    ),
  );
  const ticketId = String(r.rows[0]?.id);
  const dueBy = addBusinessDays(now, SUPPORT_DUE_BUSINESS_DAYS).toISOString();
  await d.notify?.({
    rule: "support",
    severity: "info",
    message: "문의 접수",
    ticketId,
    category: b.category,
  });
  await sendMailOnce(d, "support_received", b.email, { ticketId, dueBy });
  return { ticketId, dueBy };
}

/** privacy_request 확인 링크(1회용·24h). */
export async function verifyRightsRequest(c: Ctx, d: Deps, id: string): Promise<Response> {
  const token = c.url.searchParams.get("token") ?? "";
  const hash = createHash("sha256").update(token).digest("hex");
  const ok = await d.db.withService(async (tx) => {
    const r = (
      await q(
        tx,
        `update rights_requests set verified_at = $3, verify_token_hash = null, verify_expires_at = null, status = 'received'
          where id::text = $1 and verify_token_hash = $2 and verify_expires_at > $3::timestamptz and status = 'awaiting_verification'
          returning id`,
        [id, hash, nowOf(d).toISOString()],
      )
    ).rowCount;
    return r > 0;
  });
  if (!ok || !token) throw new ApiError("VERIFY_LINK_INVALID", "verify link invalid");
  return redirect(c, "/support?verified=1");
}

/** 신고 자동 비공개 판정(00장 10.3, AC-00-22·AC-08-43b, ASM-170 ⑥·ASM-174 ⑧). true면 숨긴다. */
export async function shouldAutoHide(
  tx: Tx,
  shareId: string,
  reason: string,
  ipHmac: string,
  now: Date,
): Promise<boolean> {
  // 판정은 DB에서(기준 수는 파라미터): 사칭·피싱은 같은 ip_hmac의 7일 dismissed가 4건 미만일 때, 저작권·상표는 서로 다른 ip_hmac 3개부터
  if (reason === "impersonation" || reason === "phishing") {
    const r = await q(
      tx,
      `select count(*) < $3 as hide from reports where ip_hmac = $1 and status = 'dismissed' and handled_at > $2::timestamptz - interval '7 days'`,
      [ipHmac, now.toISOString(), ABUSER_DISMISSED_MIN],
    );
    return r.rows[0]?.hide === true;
  }
  if (reason === "copyright" || reason === "trademark") {
    const r = await q(
      tx,
      `select count(distinct ip_hmac) >= $2 as hide from reports where share_id = $1 and reason in ('copyright','trademark') and status in ('open','hidden')`,
      [shareId, RIGHTS_DISTINCT_IPS],
    );
    return r.rows[0]?.hide === true;
  }
  return false;
}

/** 자동 비공개 실행 + 소유자 메일(신고 내용 미포함) + A7 알림. */
export async function autoHide(d: Deps, shareId: string): Promise<void> {
  const owner = await d.db.withService(async (tx) => {
    const s = (
      await q(
        tx,
        `update share_links set hidden_reason = 'report_auto', hidden_at = $2 where id = $1 and hidden_at is null
         returning owner_user_id, target_type`,
        [shareId, nowOf(d).toISOString()],
      )
    ).rows[0];
    if (!s) return null;
    await q(tx, "update reports set status = 'hidden' where share_id = $1 and status = 'open'", [
      shareId,
    ]);
    if (!s.owner_user_id) return null;
    const u = (await q(tx, "select email from auth.users where id = $1", [s.owner_user_id]))
      .rows[0];
    return u
      ? { email: String(u.email), kind: s.target_type === "mockup" ? "시안" : "진단 결과" }
      : null;
  });
  await d.notify?.({ rule: "A7", severity: "info", message: "신고 자동 비공개", shareId });
  if (owner)
    await sendMailOnce(d, "share_hidden_notice", owner.email, {
      shareKind: owner.kind,
      myPageUrl: `${d.webOrigin}/me`,
    });
}

/** optout_domain 접수 즉시 제외(9.4.9 ⑤). */
export const excludeOnReceipt = (tx: Tx, domain: string, requestId: string): Promise<void> =>
  excludeDomain(tx, domain, requestId);

/** GET /api/surveys?mine=1: 계정 귀속 결과 목록 + shareStatus(06장 6.4.3 T-16). */
export async function myResults(
  c: Ctx,
  d: Deps,
): Promise<{ items: Record<string, unknown>[]; nextCursor: null }> {
  const u = await requireUser(c, d);
  const r = await d.db.withService((tx) =>
    q(
      tx,
      `select r.id as "resultId", s.id as "surveyId", r.type_id as "typeId", r.taxonomy_version as "taxonomyVersion",
              s.completed_at as "completedAt", sl.id as "shareId", sl.is_public, sl.hidden_reason,
              exists(select 1 from reports p where p.share_id = sl.id and p.status in ('open','hidden')) as pending
         from diagnosis_results r join diagnosis_sessions s on s.id = r.session_id
         left join share_links sl on sl.result_id = r.id and sl.target_type = 'result'
        where s.user_id = $1 order by s.completed_at desc nulls last limit 100`,
      [u.id],
    ),
  );
  return {
    items: r.rows.map((x) => {
      const shareStatus = !x.shareId
        ? null
        : x.hidden_reason === "report_auto" && x.pending
          ? "under_review"
          : x.hidden_reason
            ? "private"
            : x.is_public
              ? "public"
              : "private";
      return {
        resultId: x.resultId,
        surveyId: x.surveyId,
        typeId: x.typeId,
        taxonomyVersion: x.taxonomyVersion,
        completedAt: x.completedAt,
        shareId: x.shareId ?? null,
        shareStatus,
      };
    }),
    nextCursor: null,
  };
}
