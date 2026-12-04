// /terms 이용약관(08장 8.5·8.11.3, AC-08-26·46). 원문은 legal/terms.md(temp, 사람 확정).
import { LegalDoc, readLegal } from "../_components/legal-doc";

export const dynamic = "force-dynamic";

export default function Page() {
  return <LegalDoc md={readLegal("terms")} />;
}
