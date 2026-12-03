// S14 /pricing 요금 안내(01장 1.15 S14, 00장 9.6 페이크 도어, D-007 가격 숫자 표시 금지).
import { t } from "../../copy/ko";
import { Interest } from "./interest";

export const metadata = { title: t("pricing.title") };

export default function Page() {
  return (
    <main className="svc-wrap">
      <h1>{t("pricing.title")}</h1>
      <p>{t("pricing.beta")}</p>
      <section aria-labelledby="plan-pro">
        <h2 id="plan-pro">{t("pricing.plan.name")}</h2>
        <p>{t("pricing.plan.benefit")}</p>
        <Interest />
      </section>
    </main>
  );
}
