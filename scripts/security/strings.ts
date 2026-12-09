// pnpm security:strings [--extra <dir>] — 08장 8.10.1·AC-08-44: 외부 노출 산출물에서 금지 문자열 0건(대소문자 무시).
// 대상: apps/web/.next/static(빌드 산출물), 메시지 파일(apps/web/src/copy), OG 템플릿·이미지 생성기(scripts/og, apps/web/public/og),
//   이메일 템플릿(packages/mail/src), 내보내기 템플릿(packages/exporter/src, 테스트 제외). 금지 목록은 08장 원문에서 읽는다(ASM-198 ①).
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const TARGETS = [
  "apps/web/.next/static",
  "apps/web/src/copy",
  "scripts/og",
  "apps/web/public/og",
  "packages/mail/src",
  "packages/exporter/src",
];
const TEXT = /\.(js|mjs|cjs|css|html|json|ts|tsx|md|txt|svg|map)$/;

export function forbidden(): string[] {
  const s = readFileSync(join(ROOT, "docs/spec/v2/08_legal.md"), "utf8");
  const line = s.split("\n").find((l) => l.includes("다음 문자열 0건")) ?? "";
  return [...line.matchAll(/`([^`]+)`/g)]
    .map((m) => m[1] ?? "")
    .filter((x) => x && !x.includes("/"));
}

function files(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) files(p, out);
    else if (TEXT.test(n) && !/\.test\.ts$/.test(n)) out.push(p);
  }
  return out;
}

function main(): number {
  const a = process.argv.slice(2);
  const extra = a.flatMap((x, i) =>
    x === "--extra" && a[i + 1] ? [resolve(a[i + 1] as string)] : [],
  );
  const words = forbidden();
  if (words.length === 0) {
    process.stderr.write("security:strings: 08장 8.10.1 금지 목록을 읽지 못함\n");
    return 2;
  }
  if (!existsSync(join(ROOT, "apps/web/.next/static")))
    process.stdout.write("WARN apps/web/.next/static 없음(next build 전) — 소스 대상만 검사\n");
  const res = words.map((w) => new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
  const all = [...TARGETS.map((t) => join(ROOT, t)), ...extra].flatMap((d) => files(d));
  const hits: string[] = [];
  for (const f of all) {
    const t = readFileSync(f, "utf8");
    for (const [i, re] of res.entries())
      if (re.test(t)) hits.push(`${f.startsWith(ROOT) ? relative(ROOT, f) : f}: ${words[i] ?? ""}`);
  }
  for (const h of hits) process.stdout.write(`FAIL ${h}\n`);
  process.stdout.write(`security:strings: 검사 파일 ${all.length}, 금지 문자열 ${hits.length}건\n`);
  return hits.length ? 1 : 0;
}
process.exitCode = main();
