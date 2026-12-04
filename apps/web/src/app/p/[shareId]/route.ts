// S13 공유 시안 보기 /p/[shareId](01장 1.10.2): 고정 배너(08장 8.9.4) + 다른 등록 도메인 sandbox="" iframe + CTA.
// 상태 코드를 그대로 돌려줘야 해서(404·410·429) 페이지 대신 라우트 핸들러로 HTML을 만든다(ASM-152). 스크립트 0.
import { KO } from "../../../copy/ko";
import { serverEvent } from "../../../server/events";
import { ANON_COOKIE, ApiError, ensureAnon, makeCtx } from "../../../server/http";
import { appDeps } from "../../../server/next";
import { getShare } from "../../../server/share";
import { currentSeason } from "../../../server/survey";
import { serverEnv } from "../../../server-env";
import { esc } from "@tastefit/renderer";

export const dynamic = "force-dynamic";

const CSS = `body{margin:0;font:16px/1.6 system-ui,sans-serif;background:#f7f6f3;color:#1a1a18}
.banner{position:sticky;top:0;min-height:40px;display:flex;align-items:center;gap:12px;padding:8px 16px;background:#1a1a18;color:#fff;font-size:14px;z-index:1}
.banner a{color:#fff}
main{padding:16px;max-width:1312px;margin:0 auto}
nav a{margin-right:8px}
iframe{display:block;border:1px solid #c8c8c8;background:#fff;margin:12px auto;width:100%}
.cta{display:inline-block;margin:16px 0;padding:12px 20px;background:#b83a16;color:#fff;text-decoration:none}`;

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
      "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; frame-src ${frame}; base-uri 'none'; form-action 'none'`,
      ...headers,
    },
  });
}

export async function GET(req: Request, ctx: { params: Promise<{ shareId: string }> }) {
  const { shareId } = await ctx.params;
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
    const body = `<div class="banner" role="note" data-testid="share-banner">${esc(KO["share.p.banner"])} <a href="/p/${esc(shareId)}/report">${esc(KO["share.p.report"])}</a></div>
<main><nav aria-label="미리보기 폭"><a href="?vp=1280" aria-current="${vp === 1280}">${esc(KO["preview.desktop"])}</a><a href="?vp=375" aria-current="${vp === 375}">${esc(KO["preview.mobile"])}</a></nav>
${src ? `<iframe title="${esc(KO["preview.title"])}" sandbox="" src="${esc(src)}" style="max-width:${vp}px;height:${vp === 375 ? 760 : 800}px" referrerpolicy="no-referrer"></iframe>` : ""}
<a class="cta" href="/?ref=p">${esc(KO["share.p.cta"])}</a></main>`;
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
