// /sources 레퍼런스·권리자 문의(08장 8.11.4, AC-08-46). 요청 양식은 /support·POST /api/rights-requests.
import { LegalDoc, readLegal } from "../_components/legal-doc";

export const dynamic = "force-dynamic";

export default function Page() {
  return <LegalDoc md={readLegal("sources")} />;
}
