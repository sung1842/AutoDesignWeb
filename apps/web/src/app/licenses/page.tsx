// /licenses 오픈소스 라이선스(08장 8.11.5·8.4.5): 의존성 허용 목록(docs/dependency-allowlist.md)의 패키지·라이선스 + 서비스 폰트 고지.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findRepoRoot } from "@tastefit/config";
import { KO } from "../../copy/ko";
import { SiteFooter } from "../_components/site-footer";

export const dynamic = "force-dynamic";

function licenseRows(): { name: string; license: string }[] {
  const md = readFileSync(join(findRepoRoot(), "docs/dependency-allowlist.md"), "utf8");
  const rows: { name: string; license: string }[] = [];
  for (const l of md.split("\n")) {
    const c = l.split("|").map((x) => x.trim());
    if (c.length < 5 || !c[1] || c[1] === "패키지" || /^-+$/.test(c[1])) continue;
    rows.push({ name: c[1].replace(/`/g, ""), license: (c[4] ?? "").replace(/`/g, "") });
  }
  return rows;
}

export default function Page() {
  return (
    <>
      <main className="svc-wrap">
        <h1>{KO["licenses.title"]}</h1>
        <ul>
          {licenseRows().map((r) => (
            <li key={r.name}>
              {r.name} — {r.license}
            </li>
          ))}
        </ul>
        <p className="svc-muted">{KO["licenses.fonts"]}</p>
      </main>
      <SiteFooter />
    </>
  );
}
