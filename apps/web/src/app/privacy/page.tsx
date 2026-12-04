// /privacy 개인정보처리방침(08장 8.11.2, AC-08-36·46·55). 6. 처리위탁·국외 이전 표는 legal/processors.yaml의 approved: true만 렌더.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findRepoRoot } from "@tastefit/config";
import { KO } from "../../copy/ko";
import { LegalDoc, readLegal } from "../_components/legal-doc";

export const dynamic = "force-dynamic";

interface Proc {
  id: string;
  name: string;
  country: string;
  purpose: string;
  approved: boolean;
}
/** processors.yaml(최상위 `- id:` 목록, 들여쓰기 2칸 키) 최소 파서. */
function approvedProcessors(): Proc[] {
  const raw = readFileSync(join(findRepoRoot(), "legal/processors.yaml"), "utf8");
  const out: Proc[] = [];
  for (const block of raw.split(/\n(?=- id:)/)) {
    const get = (k: string) =>
      (new RegExp(`^\\s*-?\\s*${k}:\\s*(.+)$`, "m").exec(block)?.[1] ?? "").trim();
    const id = get("id");
    if (!id) continue;
    out.push({
      id,
      name: get("name"),
      country: get("country"),
      purpose: get("purpose"),
      approved: get("approved") === "true",
    });
  }
  return out.filter((p) => p.approved);
}

export default function Page() {
  const procs = approvedProcessors();
  const md = readLegal("privacy");
  const heading = /^## (6\. .+)$/m.exec(md)?.[1] ?? "";
  const table =
    procs.length === 0 ? (
      <p>{KO["legal.processors.empty"]}</p>
    ) : (
      <table>
        <tbody>
          {procs.map((p) => (
            <tr key={p.id} data-processor={p.id}>
              <td>{p.name}</td>
              <td>{p.country}</td>
              <td>{p.purpose}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  return <LegalDoc md={md} after={heading ? { [heading]: table } : {}} />;
}
