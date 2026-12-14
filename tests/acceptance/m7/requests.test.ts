// M7 수용 테스트: 신고·문의·권리 요청 창구(06장 6.4.3·AC-06-66 T-16, 00장 AC-00-21·22·23, 08장 AC-08-06, 09장 9.4.9 ⑤).
// Turnstile local 드라이버: 빈 토큰·토큰 없음·"local-fail"은 실패(ASM-170 ①). 관리자 처리는 aal2 세션(ASM-166).
// 계약: ASSUMPTIONS ASM-170(opt-out 접수 즉시 excluded_domains, ADM-07 opt-out PATCH, 알림 Deps.notify, 영업일 계산).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createFsStorage, type StoragePort } from "../../../packages/storage/src/index.js";
import { handle } from "../../../apps/web/src/server/api.js";
import { Jar, ORIGIN, openPipe, type Pipe } from "../_support/pipe.js";
import { adminJar, mailCount, mailsTo } from "./helpers.js";

const ADMIN = "desk@example.com";
let P: Pipe;
let storage: StoragePort;
let admin: Jar;
const notified: { kind: string }[] = [];
const n = async (sql: string, p: unknown[] = []) => Number((await P.rows(sql, p))[0]?.n ?? 0);
const counts = async () => ({
  reports: await n("select count(*)::int n from reports"),
  support: await n("select count(*)::int n from support_tickets"),
  rights: await n("select count(*)::int n from rights_requests"),
  mail: await mailCount(P),
});
const ip = (k: number) => ({ "x-forwarded-for": `203.0.113.${k}` });
const VERIFY_RE = /\/api\/rights-requests\/[0-9a-f-]{36}\/verify\?token=[A-Za-z0-9_-]+/;

/** 결과 공유가 있는(공개) 로그인 사용자. */
async function owner(): Promise<{ jar: Jar; email: string; shareId: string; resultId: string }> {
  const u = await P.user();
  const id = String((await P.call(u.jar, "GET", "/api/me")).body.id);
  const email = String(
    (await P.rows("select email from auth.users where id = $1", [id]))[0]?.email,
  );
  const s = await P.call(u.jar, "POST", "/api/share", {
    targetType: "result",
    targetId: u.resultId,
  });
  expect([200, 201], JSON.stringify(s.body)).toContain(s.status);
  return { jar: u.jar, email, shareId: String(s.body.shareId), resultId: u.resultId };
}
const report = (shareId: string, reason: string, k: number, details = "확인 부탁드립니다") =>
  P.call(
    new Jar(),
    "POST",
    `/api/share/${shareId}/report`,
    { reason, details, turnstileToken: "local-ok" },
    ip(k),
  );

beforeAll(async () => {
  P = await openPipe("tastefit_m7req");
  storage = createFsStorage({
    root: mkdtempSync(join(tmpdir(), "tf-m7req-")),
    webOrigin: ORIGIN,
    secret: "m7-req-test-secret-000000000000000",
  });
  P.deps.storage = storage;
  P.deps.adminEmails = ADMIN;
  (P.deps as unknown as { notify: (e: { kind: string }) => Promise<void> }).notify = async (e) => {
    notified.push(e);
  };
  admin = await adminJar(P, ADMIN);
}, 600_000);
afterAll(async () => {
  await P?.close();
});

describe("AC-06-66 ① Turnstile 실패 → 403, DB·메일 변화 0", () => {
  it("AC-06-66 ① 세 창구 × (토큰 없음·빈 토큰·검증 실패 토큰) 모두 403 TURNSTILE_FAILED", async () => {
    const o = await owner();
    const before = await counts();
    const bodies: [string, Record<string, unknown>][] = [
      [`/api/share/${o.shareId}/report`, { reason: "phishing", details: "x" }],
      ["/api/support", { category: "bug", email: "t@example.com", body: "문의 내용입니다 확인 부탁드려요" }],
      [
        "/api/rights-requests",
        {
          type: "privacy_request",
          requesterEmail: o.email,
          requesterRole: "owner",
          details: "열람 요청",
        },
      ],
    ];
    for (const [path, b] of bodies)
      for (const tok of [undefined, "", "local-fail"]) {
        const r = await P.call(
          new Jar(),
          "POST",
          path,
          tok === undefined ? b : { ...b, turnstileToken: tok },
          ip(1),
        );
        expect(r.status, `${path} ${String(tok)}`).toBe(403);
        expect((r.body.error as { code?: string } | undefined)?.code, path).toBe(
          "TURNSTILE_FAILED",
        );
      }
    expect(await counts()).toEqual(before);
  });
});

describe("AC-06-66 ②③ privacy_request 본인 확인", () => {
  it("AC-06-66 ② 계정에 없는 주소 → 201(응답 키 동일)·메일 0·verify_token_hash null", async () => {
    const o = await owner();
    const mails = await mailCount(P);
    const a = await P.call(new Jar(), "POST", "/api/rights-requests", {
      type: "privacy_request",
      requesterEmail: `nobody_${randomUUID().slice(0, 6)}@example.com`,
      requesterRole: "owner",
      details: "열람 요청",
      turnstileToken: "local-ok",
    });
    expect(a.status).toBe(201);
    expect(await mailCount(P)).toBe(mails);
    const row = (
      await P.rows("select verify_token_hash from rights_requests where id = $1", [
        a.body.requestId,
      ])
    )[0];
    expect(row?.verify_token_hash).toBeNull();
    const b = await P.call(new Jar(), "POST", "/api/rights-requests", {
      type: "privacy_request",
      requesterEmail: o.email,
      requesterRole: "owner",
      details: "열람 요청",
      turnstileToken: "local-ok",
    });
    expect(b.status).toBe(201);
    expect(Object.keys(b.body).sort()).toEqual(Object.keys(a.body).sort());
  });

  it("AC-06-66 ③ 일치 주소 → privacy_verify 1통, 확인 전 처리 409, 링크 1회 302·2회째 410, 25시간 뒤 410", async () => {
    const o = await owner();
    const send = (email = o.email) =>
      P.call(new Jar(), "POST", "/api/rights-requests", {
        type: "privacy_request",
        requesterEmail: email,
        requesterRole: "owner",
        details: "삭제 요청",
        turnstileToken: "local-ok",
      });
    const r = await send();
    expect(r.status).toBe(201);
    const box = await mailsTo(P, o.email);
    // local 드라이버는 subject 앞에 템플릿 id를 붙인다(06장 6.4.3 메일 표 아래 문장)
    const verifyMails = box.filter((m) => m.subject.startsWith("[privacy_verify]"));
    expect(verifyMails.length).toBe(1);
    const url = (VERIFY_RE.exec(verifyMails[0]?.body ?? "") ?? [""])[0];
    expect(url).toContain(String(r.body.requestId));
    const early = await P.call(
      admin,
      "PATCH",
      `/api/admin/rights-requests/${String(r.body.requestId)}`,
      { status: "done" },
    );
    expect(early.status).toBe(409);
    expect((early.body.error as { code?: string } | undefined)?.code).toBe("REQUEST_NOT_VERIFIED");
    const open = async (u: string) =>
      handle(new Request(`${ORIGIN}${u}`, { method: "GET", redirect: "manual" }), P.deps);
    const first = await open(url);
    expect(first.status).toBe(302);
    expect(first.headers.get("location")).toMatch(/\/support\?verified=1$/);
    const row = (
      await P.rows("select verified_at, status from rights_requests where id = $1", [
        r.body.requestId,
      ])
    )[0];
    expect(row?.verified_at).not.toBeNull();
    expect(row?.status).toBe("received");
    const second = await open(url);
    expect(second.status).toBe(410);
    expect(((await second.json()) as { error?: { code?: string } }).error?.code).toBe(
      "VERIFY_LINK_INVALID",
    );
    // 같은 주소·템플릿은 하루 1통(8.9.5)이라 다른 계정의 새 요청 링크를 25시간 뒤에 연다
    const o2 = await owner();
    const r2 = await send(o2.email);
    const all = (await mailsTo(P, o2.email)).filter(
      (m) => m.subject.startsWith("[privacy_verify]") && m.body.includes(String(r2.body.requestId)),
    );
    const url2 = (VERIFY_RE.exec(all[0]?.body ?? "") ?? [""])[0];
    expect(url2).not.toBe("");
    const prev = P.deps.now;
    P.deps.now = () => new Date(Date.now() + 25 * 3_600_000);
    try {
      const late = await open(url2);
      expect(late.status).toBe(410);
    } finally {
      if (prev) P.deps.now = prev;
      else delete P.deps.now;
    }
    expect(
      (
        await P.call(admin, "PATCH", `/api/admin/rights-requests/${String(r.body.requestId)}`, {
          status: "done",
        })
      ).status,
    ).toBe(200);
  });
});

describe("AC-00-22 · AC-06-66 ④ 신고 자동 비공개", () => {
  it("AC-00-22 impersonation 1건 → 즉시 410 SHARE_HIDDEN, AC-06-66 ④ 소유자 메일 1통(details 없음)·shareStatus=under_review", async () => {
    const o = await owner();
    const secret = `비밀상세${randomUUID().slice(0, 6)}`;
    expect((await report(o.shareId, "impersonation", 50, secret)).status).toBe(202);
    const g = await P.call(new Jar(), "GET", `/api/share/${o.shareId}`);
    expect(g.status).toBe(410);
    expect((g.body.error as { code?: string } | undefined)?.code).toBe("SHARE_HIDDEN");
    const notice = (await mailsTo(P, o.email)).filter((m) =>
      m.subject.startsWith("[share_hidden_notice]"),
    );
    expect(notice.length).toBe(1);
    expect(notice[0]?.body).not.toContain(secret);
    expect(notice[0]?.subject).not.toContain(secret);
    const mine = await P.call(o.jar, "GET", "/api/surveys?mine=1");
    const item = (mine.body.items as { shareId?: string; shareStatus?: string }[]).find(
      (x) => x.shareId === o.shareId,
    );
    expect(item?.shareStatus).toBe("under_review");
  });
  it("AC-00-22 phishing 1건 → 즉시 410", async () => {
    const o = await owner();
    expect((await report(o.shareId, "phishing", 51)).status).toBe(202);
    expect((await P.call(new Jar(), "GET", `/api/share/${o.shareId}`)).status).toBe(410);
  });
  it("AC-00-22 copyright 서로 다른 ip_hmac 2건은 공개 유지, 3건째 410(같은 IP 반복은 1건으로 센다)", async () => {
    const o = await owner();
    expect((await report(o.shareId, "copyright", 60)).status).toBe(202);
    expect((await report(o.shareId, "copyright", 60)).status).toBe(202);
    expect((await P.call(new Jar(), "GET", `/api/share/${o.shareId}`)).status).toBe(200);
    expect((await report(o.shareId, "copyright", 61)).status).toBe(202);
    expect((await P.call(new Jar(), "GET", `/api/share/${o.shareId}`)).status).toBe(200);
    expect((await report(o.shareId, "copyright", 62)).status).toBe(202);
    expect((await P.call(new Jar(), "GET", `/api/share/${o.shareId}`)).status).toBe(410);
  });
});

describe("AC-00-21 문의", () => {
  it("AC-00-21 제출 → support_tickets 1행·알림 1회·접수 번호, 영업일 3일 지난 미응답 문의는 ADM-05에서 기한 초과", async () => {
    const before = await n("select count(*)::int n from support_tickets");
    const k = notified.length;
    const r = await P.call(
      new Jar(),
      "POST",
      "/api/support",
      {
        category: "generation",
        email: "help@example.com",
        body: "시안 생성이 중간에 멈췄어요. 다시 해도 같아요",
        turnstileToken: "local-ok",
      },
      ip(70),
    );
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(String(r.body.ticketId)).not.toBe("");
    expect(String(r.body.dueBy)).not.toBe("");
    expect(await n("select count(*)::int n from support_tickets")).toBe(before + 1);
    expect(notified.length - k).toBe(1);
    const old = String(
      (
        await P.rows(
          `insert into support_tickets (email, category, body, created_at) values ('old@example.com', 'bug', '오래전에 남긴 문의 내용입니다', now() - interval '8 days') returning id`,
          [],
        )
      )[0]?.id,
    );
    const list = await P.call(admin, "GET", "/api/admin/support");
    expect(list.status).toBe(200);
    const items = list.body.items as { id: string; overdue: boolean }[];
    expect(items.find((x) => x.id === old)?.overdue).toBe(true);
    expect(items.find((x) => x.id === String(r.body.ticketId))?.overdue).toBe(false);
  });
});

describe("opt-out(09장 9.4.9 ⑤, AC-00-23, AC-08-06, 05장 5.13.3)", () => {
  it("9.4.9 ⑤ 접수 즉시 다음 결과 조회부터 해당 도메인 제외 → AC-00-23 · AC-08-06 ADM-07 처리 시 스크린샷·레퍼런스 행 삭제·요청 done", async () => {
    const u = await P.user();
    const sid = String(
      (await P.rows("select session_id from diagnosis_results where id = $1", [u.resultId]))[0]
        ?.session_id,
    );
    const res1 = await P.call(u.jar, "GET", `/api/surveys/${sid}/result`);
    const sites = res1.body.similarSites as { domain: string }[];
    expect(sites.length).toBeGreaterThan(0);
    const domain = String(sites[0]?.domain);
    const ref = (await P.rows("select id from reference_sites where domain = $1", [domain]))[0];
    const caps = await P.rows("select id from reference_captures where reference_id = $1", [
      ref?.id,
    ]);
    const paths: string[] = [];
    for (const c of caps) {
      const p = `${String(ref?.id)}/${String(c.id)}/first.webp`;
      paths.push(p);
      await storage.put("ref-screenshots", p, Buffer.from("img"));
      await P.rows("update reference_captures set screenshot_first_path = $2 where id = $1", [
        c.id,
        p,
      ]);
    }
    const rq = await P.call(new Jar(), "POST", "/api/rights-requests", {
      type: "optout_domain",
      domain,
      requesterEmail: "site-owner@example.com",
      requesterRole: "owner",
      details: "우리 사이트를 빼 주세요",
      turnstileToken: "local-ok",
    });
    expect(rq.status).toBe(201);
    const res2 = await P.call(u.jar, "GET", `/api/surveys/${sid}/result`);
    expect((res2.body.similarSites as { domain: string }[]).map((s) => s.domain)).not.toContain(
      domain,
    );
    expect(
      await n("select count(*)::int n from similar_site_candidates where domain = $1", [domain]),
    ).toBe(0);

    const done = await P.call(admin, "PATCH", `/api/admin/references/${String(ref?.id)}`, {
      status: "opted_out",
      rightsRequestId: rq.body.requestId,
    });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    for (const p of paths) expect(await storage.get("ref-screenshots", p), p).toBeNull();
    const rr = (
      await P.rows("select status, closed_at from rights_requests where id = $1", [
        rq.body.requestId,
      ])
    )[0];
    expect(rr?.status).toBe("done");
    expect(rr?.closed_at).not.toBeNull();
    // AC-08-06: 해당 도메인 레퍼런스 행·캡처 0, excluded_domains 등록
    expect(await n("select count(*)::int n from reference_sites where domain = $1", [domain])).toBe(
      0,
    );
    expect(
      await n("select count(*)::int n from reference_captures where reference_id = $1", [ref?.id]),
    ).toBe(0);
    expect(
      await n("select count(*)::int n from excluded_domains where domain = $1", [domain]),
    ).toBe(1);
    const audit = await n(
      "select count(*)::int n from admin_audit_logs where target_type = 'reference' and target_id = $1",
      [String(ref?.id)],
    );
    expect(audit).toBe(1);
  });
});
