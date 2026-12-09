// pnpm release:streak --milestone m8 [--dir reports] — 09장 9.9.2 "verify:m8 3회 연속 녹색"(AC-09-16, ASM-197 ⑤).
// reports/verify-<m>-<n>.json 중 n이 큰 순서로 이어지는 녹색(pass|pass_blocked)·같은 gitSha 개수. 세션이 달라도 gitSha가 같으면 인정.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const NEED = 3;
function main(): number {
  const a = process.argv.slice(2);
  const at = (k: string): string | undefined => {
    const i = a.indexOf(k);
    return i >= 0 ? a[i + 1] : undefined;
  };
  const m = at("--milestone") ?? "m8";
  const dir = resolve(at("--dir") ?? join(import.meta.dirname, "../../reports"));
  if (!existsSync(dir)) {
    process.stdout.write(`streak: 0 (${dir} 없음)\n`);
    return 1;
  }
  const re = new RegExp(`^verify-${m}-(\\d+)\\.json$`);
  const reps = readdirSync(dir)
    .map((f) => ({ f, n: Number(re.exec(f)?.[1] ?? NaN) }))
    .filter((x) => Number.isFinite(x.n))
    .sort((x, y) => y.n - x.n)
    .map(
      (x) =>
        JSON.parse(readFileSync(join(dir, x.f), "utf8")) as { result?: string; gitSha?: string },
    );
  let n = 0;
  const sha = reps[0]?.gitSha;
  for (const r of reps) {
    if (!sha || r.gitSha !== sha || !["pass", "pass_blocked"].includes(r.result ?? "")) break;
    n++;
  }
  process.stdout.write(`streak: ${n} (${m}, gitSha ${sha ?? "-"})\n`);
  return n >= NEED ? 0 : 1;
}
process.exitCode = main();
