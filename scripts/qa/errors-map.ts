// pnpm errors:map — 01장 AC-01-60 ①(U-13): 06장 6.4.2 오류 코드 중 사용자 경로(관리자 전용 제외)에서 날 수 있는 코드가
// 01장 1.12.2 표의 행 또는 기본 규칙(행 없음 → INTERNAL 행과 같이 표시)으로 100% 대응하는지 정적 대조(ASM-176 ②).
// 실패 조건: INTERNAL 행 없음, 1.12.2 표에 카탈로그 밖 코드, copy/ko.ts error.<CODE> 누락. 마지막 줄 "대응 100%".
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const read = (p: string): string[] => readFileSync(join(ROOT, p), "utf8").split("\n");
function section(lines: string[], start: string, end: string): string[] {
  const a = lines.findIndex((l) => l.startsWith(start));
  const b = lines.findIndex((l, i) => i > a && l.startsWith(end));
  return a < 0 ? [] : lines.slice(a, b < 0 ? undefined : b);
}

/** 6.4.2 행의 첫 칸 코드(`A` / `B` 묶음 포함)와 조건 칸. */
function catalog(): { code: string; cond: string }[] {
  return section(read("docs/spec/v2/06_architecture.md"), "### 6.4.2", "### 6.4.3").flatMap((l) => {
    if (!l.startsWith("| `")) return [];
    const cells = l.split("|").map((c) => c.trim());
    const codes = [...(cells[1] ?? "").matchAll(/`([A-Z_]+)`/g)].map((m) => m[1] ?? "");
    return codes.map((code) => ({ code, cond: cells[4] ?? "" }));
  });
}
/** 관리자 처리에서만 나는 코드: 조건 칸이 관리자 처리만 말하는 행(예: REQUEST_NOT_VERIFIED). */
const adminOnly = (cond: string): boolean => /관리자 처리/.test(cond) && !/사용자|익명/.test(cond);

function main(): number {
  const cat = catalog();
  // API 오류(HTTP) 소절만(잡·내보내기·클라이언트 전용 코드는 6.4.2 카탈로그 밖)
  const rows = section(
    section(read("docs/spec/v2/01_ux_screens.md"), "### 1.12.2", "### 1.13"),
    "**API 오류(HTTP)**",
    "**잡·내보내기 오류 코드**",
  );
  const mapped = new Set(
    rows.flatMap((l) =>
      l.startsWith("| `")
        ? [...(l.split("|")[1] ?? "").matchAll(/`([A-Z_]+)`/g)].map((m) => m[1] ?? "")
        : [],
    ),
  );
  const ko = readFileSync(join(ROOT, "apps/web/src/copy/ko.ts"), "utf8");
  const problems: string[] = [];
  const codes = new Set(cat.map((c) => c.code));
  if (!mapped.has("INTERNAL")) problems.push("1.12.2에 INTERNAL 행 없음(기본 규칙 대상 없음)");
  for (const m of mapped)
    if (!codes.has(m) && /^[A-Z][A-Z_]+$/.test(m) && m.length > 2)
      problems.push(`1.12.2 행 ${m}이 6.4.2 카탈로그에 없음`);
  const user = cat.filter((c) => !adminOnly(c.cond));
  let byRow = 0;
  let byDefault = 0;
  for (const c of user) {
    if (mapped.has(c.code)) byRow++;
    else byDefault++;
    if (!new RegExp(`"error\\.${c.code}"\\s*:`).test(ko))
      problems.push(`copy/ko.ts error.${c.code} 없음`);
  }
  for (const p of problems) process.stdout.write(`errors:map FAIL: ${p}\n`);
  process.stdout.write(
    `errors:map: 카탈로그 ${cat.length}(관리자 전용 ${cat.length - user.length} 제외) · 행 ${byRow} · 기본 규칙 ${byDefault}\n`,
  );
  if (problems.length) {
    process.stdout.write(
      `대응 ${Math.floor(((user.length - problems.length) / Math.max(user.length, 1)) * 100)}%\n`,
    );
    return 1;
  }
  process.stdout.write("대응 100%\n");
  return 0;
}

process.exitCode = main();
