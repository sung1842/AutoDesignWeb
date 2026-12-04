// 08장 8.11 S14 법무 문서 공용 화면: legal/<name>.md(frontmatter version·effective_date) → 제목·단락 렌더 + 시행일 + 푸터.
// HTML·링크 문법은 해석하지 않는다(텍스트 이스케이프 렌더).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import { findRepoRoot } from "@tastefit/config";
import { KO } from "../../copy/ko";
import { legalVersion, termsBlocks } from "../../lib/terms";
import { SiteFooter } from "./site-footer";

export function readLegal(name: "terms" | "privacy" | "sources"): string {
  return readFileSync(join(findRepoRoot(), "legal", `${name}.md`), "utf8");
}

export function LegalDoc({ md, after }: { md: string; after?: Record<string, ReactNode> }) {
  const version = legalVersion(md);
  return (
    <>
      <main className="svc-wrap">
        {termsBlocks(md).map((b, i) =>
          b.kind === "h1" ? (
            <h1 key={i}>{b.text}</h1>
          ) : b.kind === "h2" ? (
            <section key={i}>
              <h2>{b.text}</h2>
              {after?.[b.text] ?? null}
            </section>
          ) : (
            <p key={i}>{b.text}</p>
          ),
        )}
        {version ? (
          <p className="svc-muted">
            {KO["legal.effective"]} {version}
          </p>
        ) : null}
      </main>
      <SiteFooter />
    </>
  );
}
