// pnpm compliance:flows [--flows <yaml>] [--processors <yaml>] — 06장 6.1.3 흐름표(S-26)·AC-06-58(ASM-176 ⑤).
// ① data-flows.yaml 각 항목이 {component, processor_ids, process, transit}를 모두 갖고, 표의 같은 행과 ●(process)·○(transit) 집합이 같다
// ② processors.yaml 각 processor_id의 items ⊇ 표에서 그 id가 나온 모든 행의 ● ∪ ○ ③ models.yaml 역할 4개의 processor_id(1차·폴백)가 processors.yaml에 있다
// ④ 모든 processors 항목의 country가 비어 있지 않다 ⑤ 표의 최소 기대값(flyio·vercel·llm-judge). 위반 1건 이상이면 종료 1.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "yaml";

const ROOT = resolve(import.meta.dirname, "../..");
type Row = { label: string; ids: string[]; process: Set<string>; transit: Set<string> };

function arg(a: string[], k: string, d: string): string {
  const i = a.indexOf(k);
  return resolve(i >= 0 && a[i + 1] ? (a[i + 1] as string) : join(ROOT, d));
}

/** FINAL 06장 6.1.3 표: 행 = 구성요소(`id`, …), 칸 P1~P13 = ●/○/빈칸. */
function specTable(): Row[] {
  const lines = readFileSync(join(ROOT, "docs/spec/FINAL/06_architecture.md"), "utf8").split("\n");
  const a = lines.findIndex((l) => l.startsWith("### 6.1.3"));
  const b = lines.findIndex((l, i) => i > a && l.startsWith("### "));
  const out: Row[] = [];
  for (const l of lines.slice(a, b)) {
    if (!l.startsWith("| ") || l.startsWith("| 구성요소") || l.startsWith("|---")) continue;
    const cells = l
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    const label = cells[0] ?? "";
    const ids = [...label.matchAll(/`([a-z0-9-]+)`/g)]
      .map((m) => m[1] ?? "")
      .filter((x) => !/_/.test(x));
    const process = new Set<string>();
    const transit = new Set<string>();
    cells.slice(1, 14).forEach((c, i) => {
      if (c === "●") process.add(`P${i + 1}`);
      else if (c === "○") transit.add(`P${i + 1}`);
    });
    if (ids.length) out.push({ label, ids, process, transit });
  }
  return out;
}

const same = (a: Set<string>, b: Set<string>): boolean =>
  a.size === b.size && [...a].every((x) => b.has(x));
const fmt = (s: Set<string>): string => [...s].sort().join(",") || "-";

function main(): number {
  const a = process.argv.slice(2);
  const flowsPath = arg(a, "--flows", "legal/data-flows.yaml");
  const procPath = arg(a, "--processors", "legal/processors.yaml");
  const table = specTable();
  const problems: string[] = [];
  const flows = parse(readFileSync(flowsPath, "utf8")) as Record<string, unknown>[] | null;
  const procs = parse(readFileSync(procPath, "utf8")) as Record<string, unknown>[] | null;
  if (!Array.isArray(flows)) problems.push("data-flows.yaml이 목록이 아님");
  if (!Array.isArray(procs)) problems.push("processors.yaml이 목록이 아님");
  const F = Array.isArray(flows) ? flows : [];
  const P = Array.isArray(procs) ? procs : [];
  // ① data-flows ↔ 표(행 순서 무관, processor_ids 집합으로 짝)
  if (F.length !== table.length)
    problems.push(`data-flows 항목 ${F.length} ≠ 표 행 ${table.length}`);
  for (const [i, f] of F.entries()) {
    for (const k of ["component", "processor_ids", "process", "transit"])
      if (!(k in f) || f[k] === null || f[k] === undefined)
        problems.push(`data-flows[${i}] ${k} 없음`);
  }
  for (const r of table) {
    const f = F.find(
      (x) =>
        Array.isArray(x.processor_ids) &&
        same(new Set(x.processor_ids as string[]), new Set(r.ids)) &&
        String(x.component ?? "").trim() === r.label.replace(/\(`[^)]*\)/g, "").trim(),
    );
    if (!f) {
      problems.push(`표 행 "${r.label}"에 맞는 data-flows 항목 없음`);
      continue;
    }
    const pr = new Set(Array.isArray(f.process) ? (f.process as string[]) : []);
    const tr = new Set(Array.isArray(f.transit) ? (f.transit as string[]) : []);
    if (!same(pr, r.process))
      problems.push(`${r.label} process ${fmt(pr)} ≠ 표 ● ${fmt(r.process)}`);
    if (!same(tr, r.transit))
      problems.push(`${r.label} transit ${fmt(tr)} ≠ 표 ○ ${fmt(r.transit)}`);
  }
  // ② processors items ⊇ 표 행 합집합 ④ country
  const need = new Map<string, Set<string>>();
  for (const r of table)
    for (const id of r.ids)
      need.set(id, new Set([...(need.get(id) ?? []), ...r.process, ...r.transit]));
  for (const [id, items] of need) {
    const p = P.find((x) => x.id === id);
    if (!p) {
      problems.push(`processors.yaml에 ${id} 없음`);
      continue;
    }
    const have = new Set(Array.isArray(p.items) ? (p.items as string[]) : []);
    const miss = [...items].filter((x) => !have.has(x));
    if (miss.length) problems.push(`${id} items에 ${miss.join(",")} 없음`);
  }
  for (const p of P)
    if (!String(p.country ?? "").trim()) problems.push(`${String(p.id)} country 비어 있음`);
  // ③ models.yaml 역할 processor_id
  const models = parse(readFileSync(join(ROOT, "packages/llm/models.yaml"), "utf8")) as {
    roles: Record<
      string,
      { primary: { processor_id: string }; fallbacks?: { processor_id: string }[] }
    >;
  };
  for (const [role, r] of Object.entries(models.roles ?? {}))
    for (const pid of [r.primary.processor_id, ...(r.fallbacks ?? []).map((x) => x.processor_id)])
      if (!P.some((x) => x.id === pid))
        problems.push(`models.yaml ${role} processor_id ${pid}가 processors.yaml에 없음`);
  // ⑤ 최소 기대값
  const MIN: Record<string, string[]> = {
    flyio: ["P2", "P4", "P5", "P6"],
    vercel: ["P1", "P2", "P3", "P4", "P8", "P9", "P11", "P13"],
    "llm-judge": ["P5"],
  };
  for (const [id, items] of Object.entries(MIN)) {
    const f = F.find(
      (x) => Array.isArray(x.processor_ids) && (x.processor_ids as string[]).includes(id),
    );
    const all = new Set([...((f?.process as string[]) ?? []), ...((f?.transit as string[]) ?? [])]);
    const miss = items.filter((x) => !all.has(x));
    if (miss.length) problems.push(`${id} 최소 기대값 ${miss.join(",")} 없음`);
  }
  for (const p of problems) process.stdout.write(`compliance:flows FAIL ${p}\n`);
  process.stdout.write(
    `compliance:flows: 표 ${table.length}행 · 위탁 ${P.length} · 위반 ${problems.length}\n`,
  );
  return problems.length ? 1 : 0;
}

process.exitCode = main();
