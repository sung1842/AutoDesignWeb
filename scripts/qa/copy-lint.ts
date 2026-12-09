// pnpm copy:lint [--file <ts>] — 01장 AC-01-49(ASM-176 ①): MC-3(과장어·이모지·느낌표 연속)·MC-4(성격·심리 표현)·MC-8(전문용어 노출)
// 금칙어를 01장 1.13 원문 줄에서 읽어(코드에 금칙어 리터럴을 두지 않는다) copy/ko.ts 문구와 화면 S01~S15 소스의 문구에 대조하고,
// 버튼 라벨 > 12자를 잡는다. 위반이 있으면 규칙 ID와 함께 종료 1, 없으면 화면별 요약.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const APP = join(ROOT, "apps/web/src/app");
const BUTTON_MAX = 12;

/** 01장 MC-n 행의 큰따옴표 안 낱말(예시 괄호 안 "모서리(radius)" 같은 권장 표기는 제외). */
function rules(): { id: string; terms: string[] }[] {
  const lines = readFileSync(join(ROOT, "docs/spec/FINAL/01_ux_screens.md"), "utf8").split("\n");
  const out: { id: string; terms: string[] }[] = [];
  for (const id of ["MC-3", "MC-4", "MC-8"]) {
    const l = lines.find((x) => x.startsWith(`| ${id} |`)) ?? "";
    const rule = l.split("|")[2] ?? "";
    // MC-8은 "화면에는 … 노출 금지" 뒤의 낱말만, MC-4는 결과 명칭 권장어("디자인 성향 유형") 제외
    const scope = id === "MC-8" ? rule.slice(rule.indexOf("화면에는")) : rule;
    const terms = [...scope.matchAll(/"([^"]+)"/g)]
      .map((m) => m[1] ?? "")
      .filter((t) => t && !t.includes("디자인 성향 유형") && !/\(/.test(t));
    out.push({ id, terms });
  }
  return out;
}
const EMOJI = /\p{Extended_Pictographic}/u;

function violations(text: string, R: { id: string; terms: string[] }[]): string[] {
  const v: string[] = [];
  for (const r of R) for (const t of r.terms) if (text.includes(t)) v.push(`${r.id} "${t}"`);
  if (EMOJI.test(text)) v.push("MC-3 이모지");
  if (/[!！]{2,}/.test(text)) v.push("MC-3 느낌표 연속");
  return v;
}

/** "key": "value" 쌍(copy/ko.ts 형식). */
function copyPairs(src: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const x of src.matchAll(/"([a-zA-Z0-9_.]+)"\s*:\s*\n?\s*"((?:[^"\\]|\\.)*)"/g))
    m.set(x[1] ?? "", (x[2] ?? "").replace(/\\"/g, '"'));
  return m;
}
function walk(d: string): string[] {
  if (!existsSync(d)) return [];
  return readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|ts)$/.test(n) ? [p] : [];
  });
}
/** 01장 1.2 화면 → 소스 폴더(S10·S11은 S09 모달, S15는 공용 오류 문구 error.*). */
const SCREENS: { id: string; dirs: string[]; prefixes?: string[] }[] = [
  { id: "S01", dirs: ["page.tsx", "start-button.tsx", "_components"] },
  { id: "S02", dirs: ["d/[id]/page.tsx", "d/[id]/survey.tsx"] },
  { id: "S03", dirs: ["d/[id]/result", "r"] },
  { id: "S04", dirs: ["login"] },
  { id: "S05", dirs: ["onboarding"] },
  { id: "S06", dirs: ["brief"] },
  { id: "S07", dirs: ["g"] },
  { id: "S08", dirs: ["g"] },
  { id: "S09", dirs: ["edit"] },
  { id: "S10", dirs: ["edit"], prefixes: ["export."] },
  { id: "S11", dirs: ["edit"], prefixes: ["share."] },
  { id: "S12", dirs: ["me"] },
  { id: "S13", dirs: ["p"] },
  { id: "S14", dirs: ["terms", "privacy", "sources", "licenses", "pricing", "support"] },
  { id: "S15", dirs: [], prefixes: ["error."] },
];

function main(): number {
  const a = process.argv.slice(2);
  const i = a.indexOf("--file");
  const R = rules();
  const problems: string[] = [];
  if (R.some((r) => r.terms.length === 0)) problems.push("01장 MC 규칙 낱말을 읽지 못함");
  if (i >= 0 && a[i + 1]) {
    for (const [k, v] of copyPairs(readFileSync(resolve(a[i + 1] as string), "utf8")))
      for (const x of violations(v, R)) problems.push(`${k}: ${x}`);
    for (const p of problems) process.stdout.write(`copy:lint FAIL ${p}\n`);
    process.stdout.write(`copy:lint --file: 위반 ${problems.length}\n`);
    return problems.length ? 1 : 0;
  }
  const ko = copyPairs(readFileSync(join(ROOT, "apps/web/src/copy/ko.ts"), "utf8"));
  for (const [k, v] of ko) for (const x of violations(v, R)) problems.push(`copy/ko.ts ${k}: ${x}`);
  for (const s of SCREENS) {
    const files = s.dirs.flatMap((d) => {
      const p = join(APP, d);
      return existsSync(p) && statSync(p).isFile() ? [p] : walk(p);
    });
    const keys = new Set<string>();
    let literals = 0;
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/KO\[\s*["`]([a-zA-Z0-9_.]+)["`]\s*\]/g)) keys.add(m[1] ?? "");
      for (const m of src.matchAll(/t\(\s*"([a-zA-Z0-9_.]+)"/g)) keys.add(m[1] ?? "");
      // JSX 안 한글 리터럴(문구 원천 밖에 쓴 것)도 같은 규칙
      for (const m of src.matchAll(/>([^<>{}]*[가-힣][^<>{}]*)</g)) {
        literals++;
        for (const x of violations(m[1] ?? "", R))
          problems.push(`${s.id} ${f.slice(ROOT.length + 1)}: ${x}`);
      }
      // 버튼 라벨: <button …>{KO["k"]}</button>
      for (const m of src.matchAll(/<button[^>]*>\s*\{KO\["([a-zA-Z0-9_.]+)"\]\}\s*<\/button>/g)) {
        const label = ko.get(m[1] ?? "") ?? "";
        if (Array.from(label).length > BUTTON_MAX)
          problems.push(`${s.id} 버튼 라벨 ${BUTTON_MAX}자 초과: ${m[1]} "${label}"`);
      }
    }
    for (const p of s.prefixes ?? []) for (const k of ko.keys()) if (k.startsWith(p)) keys.add(k);
    let bad = 0;
    for (const k of keys) {
      const v = ko.get(k);
      if (v === undefined) continue;
      const x = violations(v, R);
      bad += x.length;
    }
    process.stdout.write(`${s.id}: 문구 ${keys.size}개 · 리터럴 ${literals}개 · 위반 ${bad}\n`);
  }
  for (const p of problems) process.stdout.write(`copy:lint FAIL ${p}\n`);
  process.stdout.write(
    `copy:lint: 규칙 ${R.map((r) => `${r.id}(${r.terms.length})`).join(" ")} · 위반 ${problems.length}\n`,
  );
  return problems.length ? 1 : 0;
}

process.exitCode = main();
