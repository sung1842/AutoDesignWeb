// S14 /support 문의(01장 1.10.3·1.12.2 support.verified, 06장 6.4.3). 본인 확인 링크 성공 착지 = ?verified=1 배너.
import { KO } from "../../copy/ko";
import { SiteFooter } from "../_components/site-footer";
import { SupportForm } from "./support-form";

export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ verified?: string }>;
}) {
  const sp = await searchParams;
  return (
    <>
      <main className="svc-wrap">
        {sp.verified === "1" ? (
          <p role="status" data-testid="support-verified">
            {KO["support.verified"]}
          </p>
        ) : null}
        <h1>{KO["support.title"]}</h1>
        <SupportForm
          turnstileToken={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ? "" : "local-ok"}
        />
      </main>
      <SiteFooter />
    </>
  );
}
