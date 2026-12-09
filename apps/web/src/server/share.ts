// 06장 6.4.3 공유·신고·권리 요청(M5 범위, ASM-122).
// POST /api/share: 결과(anon·user 소유, 기본 공개) 또는 시안(user 소유, 기본 비공개·게이트 통과 버전만, 409 VERSION_GATE_NOT_PASSED).
// POST /api/share/:shareId/report: 신고 접수 202(본문의 "비밀번호"·"OTP" 같은 낱말은 걸러내지 않는다, AC-08-41d).
// POST /api/rights-requests: 08장 8.1.6 접수 201 {requestId, dueAt}. privacy_request는 본인 확인 대기(awaiting_verification).
import { createHash, randomBytes } from "node:crypto";
import {
  RightsRequestReqSchema,
  ShareCreateReqSchema,
  ShareReportReqSchema,
  ShareToggleReqSchema,
} from "@tastefit/api-contract";
import { q, type Tx } from "@tastefit/db";
import { signedPreviewUrl } from "../lib/preview-sign";
import type { Deps } from "./api";
import { requireUser } from "./auth";
import { serverEvent } from "./events";
import { ApiError, ensureAnon, parsed, type Ctx } from "./http";
import { QUOTA_DEFAULTS, rateLimit } from "./quota";
import { ipHmac } from "./limits";
import {
  autoHide,
  excludeOnReceipt,
  sendMailOnce,
  shouldAutoHide,
  turnstileFirst,
} from "./support";
import { currentSeason, publicResultView } from "./survey";

/** 08장 8.1.6 처리 기한(시간). optout·copyright·trademark = 7일, privacy = 10일, abuse = 24시간. */
const DUE_HOURS: Record<string, number> = {
  optout_domain: 7 * 24,
  copyright_claim: 7 * 24,
  trademark_claim: 7 * 24,
  privacy_request: 10 * 24,
  abuse_report: 24,
};
/** 06장 6.4.3 privacy_request 본인 확인 토큰 유효 시간(발급 + 24시간). */
const VERIFY_TTL_H = 24;

const nowOf = (d: Deps): Date => d.now?.() ?? new Date();
/** TURNSTILE_DRIVER=local은 비어 있지 않은 토큰을 통과시킨다(6.13.1). */
function turnstile(token: string): void {
  if (!token.trim() || token.trim() === "local-fail")
    throw new ApiError("TURNSTILE_FAILED", "turnstile");
}
const newShareId = (): string => randomBytes(16).toString("base64url");
const urlOf = (d: Deps, t: string, id: string): string =>
  `${d.webOrigin}/${t === "result" ? "r" : "p"}/${id}`;

export async function createShare(
  c: Ctx,
  d: Deps,
  body: unknown,
): Promise<{ status: 200 | 201; body: { shareId: string; url: string; isPublic: boolean } }> {
  const b = parsed(ShareCreateReqSchema.safeParse(body));
  if (b.targetType === "result") {
    const user = c.session ? await requireUser(c, d).catch(() => null) : null;
    const anon = c.anonId;
    return d.db.withService(async (tx) => {
      const r = (
        await q(
          tx,
          `select r.id, s.anon_id, s.user_id from diagnosis_results r join diagnosis_sessions s on s.id = r.session_id
            where r.id = $1`,
          [b.targetId],
        )
      ).rows[0];
      const mine =
        r &&
        ((user && r.user_id === user.id) ||
          (anon !== null && anon !== undefined && r.anon_id === anon));
      if (!r || !mine) throw new ApiError("NOT_FOUND", "no result");
      const old = (
        await q(tx, "select id, is_public from share_links where result_id = $1", [b.targetId])
      ).rows[0];
      if (old)
        return {
          status: 200 as const,
          body: {
            shareId: String(old.id),
            url: urlOf(d, "result", String(old.id)),
            isPublic: old.is_public === true,
          },
        };
      const id = newShareId();
      await q(
        tx,
        `insert into share_links (id, target_type, result_id, owner_user_id, owner_anon_id, is_public)
         values ($1, 'result', $2, $3, $4, true)`,
        [id, b.targetId, user?.id ?? null, user ? null : (anon ?? null)],
      );
      return {
        status: 201 as const,
        body: { shareId: id, url: urlOf(d, "result", id), isPublic: true },
      };
    });
  }
  const u = await requireUser(c, d);
  return d.db.withService(async (tx) => {
    const m = (
      await q(tx, "select id, owner_id, current_version_id from mockups where id = $1", [
        b.targetId,
      ])
    ).rows[0];
    if (!m || m.owner_id !== u.id) throw new ApiError("NOT_FOUND", "no mockup");
    const versionId = b.versionId ?? (m.current_version_id as string | null);
    const v = versionId
      ? (
          await q(
            tx,
            "select id, gate_status from mockup_versions where id = $1 and mockup_id = $2",
            [versionId, b.targetId],
          )
        ).rows[0]
      : undefined;
    if (!v) throw new ApiError("NOT_FOUND", "no version");
    if (v.gate_status !== "passed")
      throw new ApiError("VERSION_GATE_NOT_PASSED", "version gate not passed", {
        versionId,
        gateStatus: v.gate_status,
      });
    const old = (
      await q(tx, "select id, is_public from share_links where mockup_id = $1", [b.targetId])
    ).rows[0];
    if (old) {
      await q(tx, "update share_links set version_id = $2 where id = $1", [old.id, versionId]);
      return {
        status: 200 as const,
        body: {
          shareId: String(old.id),
          url: urlOf(d, "mockup", String(old.id)),
          isPublic: old.is_public === true,
        },
      };
    }
    const id = newShareId();
    await q(
      tx,
      `insert into share_links (id, target_type, mockup_id, version_id, owner_user_id, is_public)
       values ($1, 'mockup', $2, $3, $4, false)`,
      [id, b.targetId, versionId, u.id],
    );
    return {
      status: 201 as const,
      body: { shareId: id, url: urlOf(d, "mockup", id), isPublic: false },
    };
  });
}

export async function reportShare(c: Ctx, d: Deps, shareId: string, body: unknown): Promise<void> {
  turnstileFirst(body);
  const b = parsed(ShareReportReqSchema.safeParse(body));
  turnstile(b.turnstileToken);
  if (!/^[A-Za-z0-9_-]{22}$/.test(shareId)) throw new ApiError("NOT_FOUND", "no share");
  const reporter = ensureAnon(c);
  const user = c.session ? await requireUser(c, d).catch(() => null) : null;
  const ip = ipHmac(c);
  const now = nowOf(d);
  const out = await d.db.withService(async (tx) => {
    const s = (
      await q(
        tx,
        `select s.id, s.target_type, s.version_id, s.owner_user_id, v.render_hash
           from share_links s left join mockup_versions v on v.id = s.version_id where s.id = $1`,
        [shareId],
      )
    ).rows[0];
    if (!s) throw new ApiError("NOT_FOUND", "no share");
    const ownerHash = s.owner_user_id
      ? createHash("sha256").update(String(s.owner_user_id)).digest("hex")
      : null;
    // 사칭·피싱: 공유 버전의 렌더 객체 경로를 증거로 남긴다(ASM-174 ⑥, U-04)
    let objectPaths: string[] = [];
    if (
      (b.reason === "impersonation" || b.reason === "phishing") &&
      s.render_hash &&
      s.owner_user_id &&
      d.storage
    ) {
      const prefix = `${String(s.owner_user_id)}/${String(s.render_hash)}/`;
      objectPaths = (await d.storage.list("renders", prefix).catch(() => [])).map((p) =>
        p.startsWith(prefix) ? `renders/${p}` : `renders/${prefix}${p}`,
      );
    }
    const r = await q(
      tx,
      `insert into reports (share_id, evidence, reason, details, reporter_anon_id, reporter_user_id, reporter_email, ip_hmac, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
      [
        shareId,
        JSON.stringify({
          targetType: s.target_type,
          versionId: s.version_id ?? null,
          ownerHash,
          objectPaths,
        }),
        b.reason,
        b.details ?? null,
        reporter,
        user?.id ?? null,
        b.email ?? null,
        ip,
        now.toISOString(),
      ],
    );
    await serverEvent(tx, {
      name: "report_submit",
      anonId: reporter,
      tv: await currentSeason(tx),
      props: { target_type: String(s.target_type), reason: b.reason },
    });
    const hide = await shouldAutoHide(tx, shareId, b.reason, ip, now);
    return { reportId: String(r.rows[0]?.id), hide };
  });
  if (out.hide) await autoHide(d, shareId);
  if (b.email) await sendMailOnce(d, "report_received", b.email, { reportId: out.reportId });
}

export async function createRightsRequest(
  c: Ctx,
  d: Deps,
  body: unknown,
): Promise<{ requestId: string; dueAt: string }> {
  turnstileFirst(body);
  const b = parsed(RightsRequestReqSchema.safeParse(body));
  turnstile(b.turnstileToken);
  const now = nowOf(d);
  const due = new Date(now.getTime() + (DUE_HOURS[b.type] ?? 24) * 3600_000);
  const privacy = b.type === "privacy_request";
  const email = b.requesterEmail.trim().toLowerCase();
  const out = await d.db.withService(async (tx) => {
    // T-16: 계정 이메일과 일치할 때만 토큰·메일. 응답 모양은 같다(계정 존재 은닉)
    const match = privacy
      ? (await q(tx, "select 1 from auth.users where lower(email) = $1 limit 1", [email]))
          .rowCount > 0
      : false;
    const token = match ? randomBytes(32).toString("base64url") : null;
    const r = await q(
      tx,
      `insert into rights_requests (type, domain, target_url, requester_email, requester_role, details, status,
         verify_token_hash, verify_expires_at, received_at, due_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
      [
        b.type,
        b.domain ?? null,
        b.targetUrl ?? null,
        email,
        b.requesterRole,
        b.details,
        privacy ? "awaiting_verification" : "received",
        token ? createHash("sha256").update(token).digest("hex") : null,
        token ? new Date(now.getTime() + VERIFY_TTL_H * 3600_000).toISOString() : null,
        now.toISOString(),
        due.toISOString(),
      ],
    );
    const requestId = String(r.rows[0]?.id);
    // 9.4.9 ⑤: opt-out 접수 즉시 다음 요청부터 노출 제외
    if (b.type === "optout_domain" && b.domain) await excludeOnReceipt(tx, b.domain, requestId);
    return { requestId, token };
  });
  if (out.token)
    await sendMailOnce(d, "privacy_verify", email, {
      verifyUrl: `${d.webOrigin}/api/rights-requests/${out.requestId}/verify?token=${out.token}`,
      expiresAt: new Date(now.getTime() + VERIFY_TTL_H * 3600_000).toISOString(),
    });
  else if (!privacy)
    await sendMailOnce(d, "rights_received", email, {
      requestId: out.requestId,
      dueAt: due.toISOString(),
    });
  return { requestId: out.requestId, dueAt: due.toISOString() };
}

const SHARE_ID = /^[A-Za-z0-9_-]{22}$/;
/** 08장 8.9.4 시안 공유 프레임 상단 고정 배너 문구. */
export const SHARE_BANNER_KO = "취향핏에서 AI로 만든 시안 미리보기입니다. 실제 서비스가 아닙니다.";

async function ownedShare(tx: Tx, shareId: string, userId: string) {
  if (!SHARE_ID.test(shareId)) throw new ApiError("NOT_FOUND", "no share");
  const s = (
    await q(
      tx,
      `select s.id, s.target_type, s.mockup_id, s.result_id, s.is_public, m.variant, m.is_fallback
         from share_links s left join mockups m on m.id = s.mockup_id
        where s.id = $1 and s.owner_user_id = $2`,
      [shareId, userId],
    )
  ).rows[0];
  if (!s) throw new ApiError("NOT_FOUND", "no share");
  return s;
}

/**
 * PATCH /api/share/:shareId {isPublic}: 소유자만. 상태가 바뀌면 share_link_enable|disable(00장 8.3),
 * 시안 공개 전환이면 mark_adopted(…,'share') 조건부 UPDATE가 1행일 때만 mockup_adopted(6.3.4, AC-00-10).
 */
export async function toggleShare(
  c: Ctx,
  d: Deps,
  shareId: string,
  body: unknown,
): Promise<{ shareId: string; isPublic: boolean }> {
  const u = await requireUser(c, d);
  const b = parsed(ShareToggleReqSchema.safeParse(body));
  const anon = ensureAnon(c);
  return d.db.withService(async (tx) => {
    const s = await ownedShare(tx, shareId, u.id);
    if ((s.is_public === true) !== b.isPublic) {
      await q(tx, "update share_links set is_public = $2 where id = $1", [shareId, b.isPublic]);
      const tv = await currentSeason(tx);
      const targetId = String(s.target_type === "mockup" ? s.mockup_id : s.result_id);
      await serverEvent(tx, {
        name: b.isPublic ? "share_link_enable" : "share_link_disable",
        anonId: anon,
        userId: u.id,
        tv,
        props: { target_type: String(s.target_type), target_id: targetId, share_id: shareId },
      });
      if (b.isPublic && s.target_type === "mockup") {
        const a = await q(
          tx,
          "update mockups set adopted_at = now(), adopted_via = 'share' where id = $1 and adopted_at is null returning id",
          [targetId],
        );
        if (a.rows[0])
          await serverEvent(tx, {
            name: "mockup_adopted",
            anonId: anon,
            userId: u.id,
            tv,
            props: {
              mockup_id: targetId,
              via: "share",
              is_fallback: s.is_fallback === true,
              variant: String(s.variant),
            },
          });
      }
    }
    return { shareId, isPublic: b.isPublic };
  });
}

/** DELETE /api/share/:shareId: 소유자만, 이후 /r·/p·GET 404. */
export async function deleteShare(c: Ctx, d: Deps, shareId: string): Promise<void> {
  const u = await requireUser(c, d);
  await d.db.withService(async (tx) => {
    await ownedShare(tx, shareId, u.id);
    await q(tx, "delete from share_links where id = $1", [shareId]);
  });
}

/**
 * GET /api/share/:shareId → ShareView. IP당 분당 한도(6.10.1 `view:min:ip`) 초과 429, 없음·비공개(비소유자) 404,
 * 숨김 410 SHARE_HIDDEN. 결과 공유는 공개용 ResultView 부분집합(publicResultView)을 싣는다(ASM-165).
 */
export async function getShare(c: Ctx, d: Deps, shareId: string): Promise<Record<string, unknown>> {
  const now = d.now?.() ?? new Date();
  const viewer = c.session ? await requireUser(c, d).catch(() => null) : null;
  // 카운트는 별도 트랜잭션: 404·410으로 끝나는 조회도 한도에 센다(롤백되면 열거 방어가 안 된다)
  await d.db.withService((tx) =>
    rateLimit(tx, `view:min:ip:${ipHmac(c)}`, 60, QUOTA_DEFAULTS.shareViewPerMinIp, now),
  );
  if (!SHARE_ID.test(shareId)) throw new ApiError("NOT_FOUND", "no share");
  return d.db.withService(async (tx) => {
    const s = (
      await q(
        tx,
        `select s.id, s.target_type, s.mockup_id, s.version_id, s.result_id, s.owner_user_id, s.owner_anon_id,
                s.is_public, s.hidden_at, m.variant, r.session_id, ds.anon_id as session_anon_id,
                ds.user_id as session_user_id
           from share_links s
           left join mockups m on m.id = s.mockup_id
           left join diagnosis_results r on r.id = s.result_id
           left join diagnosis_sessions ds on ds.id = r.session_id
          where s.id = $1`,
        [shareId],
      )
    ).rows[0];
    if (!s) throw new ApiError("NOT_FOUND", "no share");
    if (s.hidden_at) throw new ApiError("SHARE_HIDDEN", "share hidden");
    // 01장 1.5.2 보기 모드: 소유자 = 귀속 계정 로그인 또는 anon_id 일치(결과 공유)
    const anon = c.anonId ?? null;
    const isOwner =
      (!!viewer && (viewer.id === s.owner_user_id || viewer.id === s.session_user_id)) ||
      (s.target_type === "result" &&
        anon !== null &&
        (anon === s.owner_anon_id || anon === s.session_anon_id));
    if (s.is_public !== true && !isOwner) throw new ApiError("NOT_FOUND", "no share");
    if (s.target_type === "mockup")
      return {
        targetType: "mockup",
        isOwner,
        mockup: {
          previewUrl: d.preview
            ? signedPreviewUrl(
                { origin: d.preview.origin, secret: d.preview.secret, now: () => now.getTime() },
                "share",
                shareId,
                1280,
              )
            : "",
          variant: String(s.variant),
          banner: SHARE_BANNER_KO,
        },
      };
    return {
      targetType: "result",
      isOwner,
      ...(isOwner && s.session_id ? { surveyId: String(s.session_id) } : {}),
      ...(s.session_id ? { result: await publicResultView(tx, String(s.session_id)) } : {}),
    };
  });
}

/**
 * /r 메타데이터용(01장 1.5.2.3 OG): 공개·숨김 아님 결과 공유의 유형 id(최종 표시 = 앵커 보정 우선). 없으면 null.
 * 레이트리밋·이벤트 없는 읽기 전용(같은 요청의 getShare가 이미 센다).
 */
export async function shareOgType(d: Deps, shareId: string): Promise<string | null> {
  if (!SHARE_ID.test(shareId)) return null;
  const r = await d.db.withService((tx) =>
    q(
      tx,
      `select coalesce(r.anchor_override_type_id, r.type_id) as t
         from share_links s join diagnosis_results r on r.id = s.result_id
        where s.id = $1 and s.target_type = 'result' and s.is_public and s.hidden_at is null`,
      [shareId],
    ),
  );
  const t = r.rows[0]?.t;
  return typeof t === "string" && /^T[1-8]$/.test(t) ? t : null;
}
