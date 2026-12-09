// S13 공유 시안 보기 /p/[shareId](01장 1.10.2): 고정 배너(08장 8.9.4) + 다른 등록 도메인 sandbox="" iframe + CTA.
// 상태 코드를 그대로 돌려줘야 해서(404·410·429) 페이지 대신 라우트 핸들러로 HTML을 만든다(ASM-152). 스크립트 0.
import { KO } from "../../../copy/ko";
import { serverEvent } from "../../../server/events";
import { ANON_COOKIE, ApiError, ensureAnon, makeCtx } from "../../../server/http";
import { appDeps } from "../../../server/next";
import { getShare } from "../../../server/share";
import { currentSeason } from "../../../server/survey";
import { serverEnv } from "../../../server-env";
import { createHash } from "node:crypto";
import { esc } from "@tastefit/renderer";
import { forcedState } from "../../../lib/dev-state";
import { REPORT_REASONS } from "../../_components/report-reasons";

export const dynamic = "force-dynamic";

const CSS = `body{margin:0;font:16px/1.6 "Pretendard Variable",system-ui,sans-serif;background:#f7f6f3;color:#1a1a18}
.banner{position:sticky;top:0;min-height:40px;display:flex;align-items:center;gap:12px;padding:8px 16px;background:#1a1a18;color:#fff;font-size:14px;z-index:1}
.banner a{color:#fff}
main{padding:16px;max-width:1312px;margin:0 auto}
nav a{margin-right:8px}
iframe{display:block;border:1px solid #c8c8c8;background:#fff;margin:12px auto;width:100%}
.cta{display:inline-block;margin:16px 0;padding:12px 20px;background:#b83a16;color:#fff;text-decoration:none}
#report{display:none;position:fixed;inset:0;background:rgba(26,26,24,.5);z-index:2;align-items:center;justify-content:center;padding:16px}
#report:target{display:flex}
#report .box{background:#fff;max-width:32rem;width:100%;padding:16px;border:1px solid #8a8780;border-radius:4px}
#report form,#report fieldset{display:flex;flex-direction:column;gap:8px}
#report textarea,#report input[type=email]{font:inherit;padding:4px 8px;border:1px solid #8a8780}
#report button{font:inherit;padding:8px 16px;background:#b83a16;color:#fff;border:0}`;

/** 1.10.3 신고 모달(S13): 스크립트 0 원칙의 예외 1개(CSP 해시 고정, connect-src 'self'만). 열기는 :target(#report). */
const REPORT_JS = `(function(){var f=document.getElementById("report-form");if(!f)return;var m=document.getElementById("report-msg");f.addEventListener("submit",function(e){e.preventDefault();var d=new FormData(f),b={reason:String(d.get("reason")||""),turnstileToken:f.dataset.token||""},x=String(d.get("details")||"").trim(),y=String(d.get("email")||"").trim();if(x)b.details=x;if(y)b.email=y;fetch(f.dataset.action,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(b)}).then(function(r){if(r.ok){f.hidden=true;m.setAttribute("role","status");m.textContent=f.dataset.done}else{m.setAttribute("role","alert");m.textContent=r.status===403?f.dataset.tsfail:f.dataset.fail}},function(){m.setAttribute("role","alert");m.textContent=f.dataset.fail})})})();`;
const REPORT_JS_HASH = `'sha256-${createHash("sha256").update(REPORT_JS).digest("base64")}'`;

function reportModal(shareId: string): string {
  const token = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ? "" : "local-ok";
  const radios = REPORT_REASONS.map(
    (k, i) =>
      `<label><input type="radio" name="reason" value="${k}" required${i === 0 ? " checked" : ""}> ${esc(KO[`report.reason.${k}`])}</label>`,
  ).join("");
  return `<div id="report" role="dialog" aria-modal="true" aria-labelledby="report-title"><div class="box">
<h2 id="report-title">${esc(KO["report.title"])}</h2>
<form id="report-form" data-action="/api/share/${esc(shareId)}/report" data-token="${token}" data-done="${esc(KO["report.done"])}" data-fail="${esc(KO["report.failed"])}" data-tsfail="${esc(KO["report.turnstileFailed"])}">
<fieldset><legend>${esc(KO["report.reason"])}</legend>${radios}</fieldset>
<label for="report-details">${esc(KO["report.details"])}</label><textarea id="report-details" name="details" maxlength="1000"></textarea>
<label for="report-email">${esc(KO["report.email"])}</label><input id="report-email" name="email" type="email">
<button type="submit"${token ? "" : " disabled"}>${esc(KO["report.submit"])}</button></form>
<p id="report-msg" aria-live="polite"></p>
<a href="#">${esc(KO["report.close"])}</a></div></div><script>${REPORT_JS}</script>`;
}

/** 01장 1.3.2 S13 푸터(SiteFooter와 같은 링크, 개인정보처리방침 굵게). */
const FOOTER = `<footer data-testid="site-footer"><nav aria-label="사이트 정보">${(
  [
    ["/terms", KO["footer.terms"], false],
    ["/privacy", KO["footer.privacy"], true],
    ["/sources", KO["footer.sources"], false],
    ["/licenses", KO["footer.licenses"], false],
    ["/pricing", KO["footer.pricing"], false],
    ["/support", KO["footer.support"], false],
  ] as const
)
  .map(([h, t, b]) => `<a href="${h}">${b ? `<strong>${esc(t)}</strong>` : esc(t)}</a>`)
  .join(" · ")}</nav></footer>`;

function page(status: number, body: string, headers: Record<string, string> = {}): Response {
  const frame = serverEnv().values.PREVIEW_ORIGIN ?? "'none'";
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(KO["share.p.title"])}</title><style>${CSS}</style></head><body>${body}${FOOTER}</body></html>`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
      "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; script-src ${REPORT_JS_HASH}; connect-src 'self'; frame-src ${frame}; base-uri 'none'; form-action 'none'`,
      ...headers,
    },
  });
}

const S13_STATES = ["loading", "not_found", "share_hidden", "share_disabled"] as const;
function statePage(state: (typeof S13_STATES)[number], shareId: string): Response {
  const root = (inner: string): string =>
    `<main data-screen="S13" data-state="${state}">${inner}</main>`;
  if (state === "loading")
    return page(
      200,
      `<div class="banner" role="note">${esc(KO["share.p.banner"])}</div>` +
        root(
          `<p role="status">${esc(KO["share.p.loading"])}</p><div style="height:480px;background:#e2e2e2;margin:12px auto"></div>`,
        ),
    );
  if (state === "share_hidden")
    return page(
      410,
      root(
        `<h1 data-testid="share-hidden">${esc(KO["share.p.hidden"])}</h1><p><a class="cta" href="/">${esc(KO["s15.home"])}</a></p>`,
      ),
    );
  if (state === "share_disabled")
    return page(
      503,
      root(
        `<h1>${esc(KO["error.SHARE_DISABLED"])}</h1><p><a class="cta" href="/">${esc(KO["s15.home"])}</a></p>`,
      ),
    );
  void shareId;
  return page(
    404,
    root(
      `<h1>${esc(KO["share.p.notFound"])}</h1><p><a class="cta" href="/">${esc(KO["s15.home"])}</a></p>`,
    ),
  );
}

export async function GET(req: Request, ctx: { params: Promise<{ shareId: string }> }) {
  const { shareId } = await ctx.params;
  // 01장 1.12.1 S13 상태 트리거(ASM-208): 고정 픽스처 화면
  const state = forcedState(new URL(req.url).searchParams, S13_STATES);
  if (state) return statePage(state, shareId);
  const c = makeCtx(req);
  const d = appDeps();
  try {
    const v = (await getShare(c, d, shareId)) as {
      targetType: string;
      mockup?: { previewUrl: string; banner: string };
    };
    if (v.targetType !== "mockup" || !v.mockup) throw new ApiError("NOT_FOUND", "no share");
    const anon = ensureAnon(c);
    await d.db.withService(async (tx) =>
      serverEvent(tx, {
        name: "share_page_view",
        anonId: anon,
        tv: await currentSeason(tx),
        props: { target_type: "mockup", share_id: shareId },
      }),
    );
    const vp = new URL(req.url).searchParams.get("vp") === "375" ? 375 : 1280;
    // 문서는 폭과 무관한 같은 HTML(반응형) → 서명 URL 그대로, iframe 폭만 바꾼다
    const src = v.mockup.previewUrl;
    const body = `<div class="banner" role="note" data-testid="share-banner">${esc(KO["share.p.banner"])} <a href="#report">${esc(KO["share.p.report"])}</a></div>
<main><nav aria-label="미리보기 폭"><a href="?vp=1280" aria-current="${vp === 1280}">${esc(KO["preview.desktop"])}</a><a href="?vp=375" aria-current="${vp === 375}">${esc(KO["preview.mobile"])}</a></nav>
${src ? `<iframe title="${esc(KO["preview.title"])}" sandbox="" src="${esc(src)}" style="max-width:${vp}px;height:${vp === 375 ? 760 : 800}px" referrerpolicy="no-referrer"></iframe>` : ""}
<a class="cta" href="/?ref=p">${esc(KO["share.p.cta"])}</a></main>${reportModal(shareId)}`;
    const cookie: Record<string, string> = c.issued
      ? {
          "set-cookie": `${ANON_COOKIE.name}=${c.issued}; Path=/; Max-Age=${ANON_COOKIE.maxAgeS}; HttpOnly; Secure; SameSite=Lax`,
        }
      : {};
    return page(200, body, cookie);
  } catch (e) {
    const code = e instanceof ApiError ? e.code : "INTERNAL";
    if (code === "SHARE_HIDDEN")
      return page(
        410,
        `<main><h1 data-testid="share-hidden">${esc(KO["share.p.hidden"])}</h1></main>`,
      );
    if (code === "RATE_LIMITED")
      return page(429, `<main><h1>잠시 뒤 다시 시도해 주세요</h1></main>`);
    return page(404, `<main><h1>${esc(KO["share.p.notFound"])}</h1></main>`);
  }
}
