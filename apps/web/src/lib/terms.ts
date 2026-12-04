// legal/*.md → 블록(제목·단락). HTML·링크 문법은 해석하지 않는다(텍스트 그대로 이스케이프 렌더).
export function termsBlocks(md: string): { kind: "h1" | "h2" | "p"; text: string }[] {
  // 8.11.1 frontmatter(version·effective_date·previous_versions)는 본문이 아니다
  return stripFrontmatter(md)
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b) =>
      b.startsWith("## ")
        ? { kind: "h2" as const, text: b.slice(3) }
        : b.startsWith("# ")
          ? { kind: "h1" as const, text: b.slice(2) }
          : { kind: "p" as const, text: b },
    );
}

/** 맨 앞 `---` … `---` 블록 제거. */
export function stripFrontmatter(md: string): string {
  const m = /^---\n[\s\S]*?\n---\n/.exec(md);
  return m ? md.slice(m[0].length) : md;
}
/** frontmatter의 version(시행일 YYYY-MM-DD). 없으면 null. */
export function legalVersion(md: string): string | null {
  const m = /^---\n[\s\S]*?^version:\s*(\S+)[\s\S]*?\n---\n/m.exec(md);
  return m?.[1] ?? null;
}
