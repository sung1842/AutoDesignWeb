// 05장 AC-05-09·08장 AC-08-08: 저장소 버킷 공개 여부가 06장 6.6 "공개" 열과 같은지(ref-screenshots 등 private 버킷이 public이면 실패).
// 기대값은 FINAL 06장 6.6 표에서 읽는다(코드에 버킷 목록을 따로 두지 않는다).
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");

export function expectedBuckets(): Map<string, boolean> {
  const lines = readFileSync(join(ROOT, "docs/spec/FINAL/06_architecture.md"), "utf8").split("\n");
  const a = lines.findIndex((l) => l.startsWith("## 6.6 "));
  const b = lines.findIndex((l, i) => i > a && /^##+ /.test(l) && !l.startsWith("## 6.6 "));
  const out = new Map<string, boolean>();
  for (const l of lines.slice(a, b)) {
    const m = /^\| `([a-z-]+)` \| (\*\*public\*\*|public|private) \|/.exec(l);
    if (m) out.set(m[1] ?? "", (m[2] ?? "").includes("public"));
  }
  return out;
}

export function checkBuckets(buckets: { name: string; public: boolean }[]): {
  ok: boolean;
  problems: string[];
} {
  const want = expectedBuckets();
  const problems: string[] = [];
  for (const b of buckets) {
    const w = want.get(b.name);
    if (w === undefined) problems.push(`${b.name}: 06장 6.6에 없는 버킷`);
    else if (w !== b.public)
      problems.push(`${b.name}: public=${String(b.public)} ≠ 6.6 ${w ? "public" : "private"}`);
  }
  for (const [name] of want)
    if (!buckets.some((b) => b.name === name)) problems.push(`${name}: 버킷 없음`);
  return { ok: problems.length === 0, problems };
}
