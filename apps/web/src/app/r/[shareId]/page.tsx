// S03 결과 공유 보기 /r/[shareId](01장 1.5.2 보기 모드, ASM-165): 소유자면 전체 구성(소유자 보기 컴포넌트 재사용),
// 아니면 공개 보기 = ShareView.result(유형·축·가이드·닮은 사이트)만. 공감 평가·지난 결과·삭제·시안 만들기·재검사 안내 숨김.
// noindex(08장 8.9.4): metadata robots + next.config x-robots-tag.
import { ReportDialog } from "../../_components/report-dialog";
import { SiteFooter } from "../../_components/site-footer";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { AXIS_POLES, KO } from "../../../copy/ko";
import { ApiError, makeCtx } from "../../../server/http";
import { appDeps } from "../../../server/next";
import { getShare, shareOgType } from "../../../server/share";
import type { PublicResultView } from "../../../server/survey";
import { Result } from "../../d/[id]/result/result";

export const dynamic = "force-dynamic";
/** noindex + 01장 1.5.2.3 OG(유형별 사전 생성 이미지, 개인 축 값 없음, ASM-188). */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ shareId: string }>;
}): Promise<Metadata> {
  const { shareId } = await params;
  const t = await shareOgType(appDeps(), shareId).catch(() => null);
  return {
    robots: { index: false, follow: false },
    ...(t
      ? {
          openGraph: {
            title: KO["result.label"],
            images: [{ url: `/og/${t}.png`, width: 1200, height: 630 }],
          },
        }
      : {}),
  };
}

const pct = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 100);

export default async function Page({ params }: { params: Promise<{ shareId: string }> }) {
  const { shareId } = await params;
  const jar = await cookies();
  const c = makeCtx(new Request("http://local/", { headers: { cookie: jar.toString() } }));
  let v: { targetType: string; isOwner: boolean; surveyId?: string; result?: PublicResultView };
  try {
    v = (await getShare(c, appDeps(), shareId)) as typeof v;
  } catch (e) {
    if (e instanceof ApiError && e.code === "SHARE_HIDDEN")
      return (
        <main className="svc-wrap">
          <h1 data-testid="share-hidden">{KO["share.p.hidden"]}</h1>
        </main>
      );
    notFound();
  }
  if (v.targetType !== "result") notFound();
  if (v.isOwner && v.surveyId) return <Result id={v.surveyId} />;
  const r = v.result;
  if (!r) notFound();
  return (
    <main className="svc-wrap" data-testid="result-public">
      <p className="svc-muted">{KO["result.label"]}</p>
      <h1 data-testid="type-name">{r.type.nameKo}</h1>
      <p data-testid="type-description">{r.type.descriptionKo}</p>
      <p data-testid="type-keywords">{(r.type.keywordsKo ?? []).join(" · ")}</p>
      <p>
        <a className="svc-btn svc-btn--primary" href="/?ref=r">
          {KO["share.r.cta"]}
        </a>{" "}
        <ReportDialog shareId={shareId} />
      </p>

      <section className="svc-section" aria-labelledby="axes-h">
        <h2 id="axes-h">{KO["result.axes.title"]}</h2>
        <table data-testid="axes-table">
          <thead>
            <tr>
              <th>축</th>
              <th>왼쪽</th>
              <th>오른쪽</th>
              <th>값</th>
            </tr>
          </thead>
          <tbody>
            {r.axes.map((a) => {
              const [name, lo, hi] = AXIS_POLES[a.key] ?? ["", "", ""];
              return (
                <tr key={a.key}>
                  <td>{name}</td>
                  <td>{lo}</td>
                  <td>{hi}</td>
                  <td>{a.state === "open" ? KO["result.axis.open"] : pct(a.mu)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="svc-section">
        <h2>{KO["result.guide.title"]}</h2>
        <p>서체: {r.guide.pairingName}</p>
        <p>
          {r.guide.paletteHex.map((hx) => (
            <span className="svc-chip" key={hx}>
              <i style={{ background: hx }} aria-hidden="true" />
              {hx}
            </span>
          ))}
        </p>
        <p>모서리: {r.guide.radiusFamily}</p>
      </section>

      <section className="svc-section" data-testid="similar-sites">
        <h2>{KO["result.sites.title"]}</h2>
        {r.similarSites.length === 0 ? <p>{KO["result.sites.empty"]}</p> : null}
        <ul>
          {r.similarSites.map((s) => (
            <li key={s.domain}>
              <a href={s.url} target="_blank" rel="noopener noreferrer nofollow">
                {s.title}
              </a>{" "}
              <span className="svc-muted">· {s.domain}</span>
            </li>
          ))}
        </ul>
        <p className="svc-notice-small">{KO["result.sites.notice"]}</p>
      </section>
      <p>
        <a className="svc-muted" href={`/r/${shareId}/report`}>
          {KO["share.p.report"]}
        </a>
      </p>
      <SiteFooter />
    </main>
  );
}
