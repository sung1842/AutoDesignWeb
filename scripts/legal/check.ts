// pnpm legal:check — 07장 7.11.2 `legal-text`(G6 법무 원문 확정, 08장 8.11·S-10). 종료 코드 0 = 확정, 1 = 미확정 항목 있음.
// 검사: ① legal/{terms,privacy,sources}.md frontmatter(version = effective_date = YYYY-MM-DD, previous_versions 배열,
// provenance ≠ temp) ② 자리표시·미확인 표지 0("[임시 문안", "[원문 확인]", "TODO") ③ 08장 8.11.2(15)·8.11.3(조항)·
// 8.11.4(6) 필수 헤딩이 문서에 있음. 헤딩 목록은 FINAL 08장에서 읽는다(AC-08-46과 같은 파서). ASM-213.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const SPEC = readFileSync(join(ROOT, "docs/spec/FINAL/08_legal.md"), "utf8").split("\n");
const name = (x: string): string => (x.split(/[(:]/)[0]?.trim() ?? "").replace(/\.$/, "");
function heads(start: string): string[] {
  const a = SPEC.findIndex((l) => l.startsWith(start));
  const b = SPEC.findIndex((l, i) => i > a && /^#{2,4} /.test(l));
  const body = SPEC.slice(a + 1, b).filter((l) => l.trim());
  const nums = body.flatMap((l) => {
    const m = /^\s*\d+\.\s+(.+)$/.exec(l);
    return m ? [name(m[1] ?? "")] : [];
  });
  if (nums.length) return nums;
  return (body[0] ?? "").split(" / ").map(name).filter(Boolean);
}
const DOCS: [string, string][] = [
  ["terms", "### 8.11.3"],
  ["privacy", "### 8.11.2"],
  ["sources", "### 8.11.4"],
];
const MARKERS = ["[임시 문안", "[원문 확인]", "TODO", "TBD"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const problems: string[] = [];
for (const [doc, sec] of DOCS) {
  const p = join(ROOT, "legal", `${doc}.md`);
  if (!existsSync(p)) {
    problems.push(`${doc}: 파일 없음`);
    continue;
  }
  const text = readFileSync(p, "utf8");
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? "";
  const field = (k: string): string =>
    (new RegExp(`^${k}:\\s*(.*)$`, "m").exec(fm)?.[1] ?? "").trim().replace(/^["']|["']$/g, "");
  const version = field("version");
  const eff = field("effective_date");
  if (!DATE.test(version))
    problems.push(`${doc}: version이 YYYY-MM-DD가 아님(${version || "없음"})`);
  if (eff !== version)
    problems.push(`${doc}: effective_date(${eff || "없음"}) ≠ version(${version})`);
  if (!/^\[.*\]$/.test(field("previous_versions")) && !/^previous_versions:\s*\n(\s+-\s)/m.test(fm))
    problems.push(`${doc}: previous_versions 배열 없음`);
  if (field("provenance") === "temp") problems.push(`${doc}: provenance temp(자리표시 문안)`);
  const body = text.slice(fm.length);
  for (const m of MARKERS) if (body.includes(m)) problems.push(`${doc}: 미확정 표지 "${m}"`);
  const headings = body
    .split("\n")
    .filter((l) => /^#{1,4} /.test(l))
    .join("\n");
  for (const h of heads(sec))
    if (!headings.includes(h)) problems.push(`${doc}: 필수 헤딩 없음 "${h}"`);
}

if (problems.length === 0) {
  process.stdout.write("legal:check pass — terms·privacy·sources 확정\n");
  process.exit(0);
}
process.stdout.write(
  `legal:check fail — ${problems.length}건\n${problems.map((x) => `- ${x}`).join("\n")}\n`,
);
process.exit(1);
