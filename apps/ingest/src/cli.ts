// pnpm ingest <quota|optout|tag> — 05장 관리자 로컬 CLI(ASM-179·ASM-194).
//   quota [--seed <file>]  : 5.2.2 분포 할당 판정(차원별 줄 + 마지막 `위반 0` 또는 위반 목록·종료 1)
//   optout <domain>        : 5.13.3 opt-out 배치(관리자 ADM-07·ADM-11과 같은 runOptout)
//   tag                    : 5.6 비전 태깅(ref_tagger) — 공급자·사람 라벨 확정 전 미구현(종료 1)
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createDbPort, runOptout } from "../../../packages/db/src/index.js";
import { etldPlusOne } from "../../../scripts/data/validate.js";

const ROOT = resolve(import.meta.dirname, "../../..");
type Item = Record<string, unknown>;

interface Line {
  dim: string;
  ok: boolean;
  detail: string;
}

const count = (xs: unknown[]): Map<string, number> => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(String(x), (m.get(String(x)) ?? 0) + 1);
  return m;
};
const fmt = (m: Map<string, number>): string =>
  [...m.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k} ${v}`)
    .join(" · ");

/** 05장 5.2.2 표(사람 라벨 기준). 수치는 5.2.2 원문(시드 쿼터 규칙, 임계값 파일 밖 사양 값). */
export function quota(items: Item[]): Line[] {
  const L: Line[] = [];
  const domains = items.map((i) => etldPlusOne(String(i.domain ?? i.url ?? "")));
  const dup = [...count(domains).entries()].filter(([, n]) => n > 1).map(([d]) => d);
  L.push({
    dim: "총수",
    ok: items.length === 60 && dup.length === 0,
    detail: `${items.length}개${dup.length ? `, 도메인 중복 ${dup.join(", ")}` : ", 도메인 중복 0"}`,
  });
  const tiers = count(items.map((i) => i.tier));
  L.push({
    dim: "티어",
    ok: ["T1", "T2", "T3"].every((t) => tiers.get(t) === 20),
    detail: fmt(tiers),
  });
  const purposes = count(items.map((i) => i.purpose));
  L.push({
    dim: "용도",
    ok: ["saas", "portfolio", "local_business"].every((p) => purposes.get(p) === 20),
    detail: fmt(purposes),
  });
  const cells = count(items.map((i) => `${String(i.tier)}×${String(i.purpose)}`));
  L.push({
    dim: "티어×용도 셀",
    ok: cells.size === 9 && [...cells.values()].every((n) => n >= 4 && n <= 10),
    detail: fmt(cells),
  });
  const types = count(items.map((i) => i.typeId));
  const typeDomains = new Map<string, Set<string>>();
  items.forEach((it, k) => {
    const t = String(it.typeId);
    typeDomains.set(t, new Set([...(typeDomains.get(t) ?? []), domains[k] ?? ""]));
  });
  L.push({
    dim: "유형",
    ok: ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8"].every((t) => {
      const n = types.get(t) ?? 0;
      return n >= 6 && n <= 10 && (typeDomains.get(t)?.size ?? 0) >= 6;
    }),
    detail: fmt(types),
  });
  const axes = ["expression", "temperature", "shape", "density", "depth"];
  const axisBad: string[] = [];
  for (const ax of axes) {
    const lv = count(items.map((i) => (i.humanLabels as Record<string, number> | undefined)?.[ax]));
    const at = (n: number): number => lv.get(String(n)) ?? 0;
    if (![1, 2, 3, 4, 5].every((n) => at(n) >= 4) || at(1) + at(5) < 12) axisBad.push(ax);
  }
  L.push({
    dim: "축 수준",
    ok: axisBad.length === 0,
    detail: axisBad.length ? `미달 ${axisBad.join(", ")}` : "5축 모두 수준별 ≥ 4, 양 끝 ≥ 12",
  });
  const theme = count(items.map((i) => i.theme));
  L.push({
    dim: "테마",
    ok: (theme.get("dark") ?? 0) >= 9 && (theme.get("light") ?? 0) >= 40,
    detail: fmt(theme),
  });
  const lang = count(items.map((i) => i.lang));
  L.push({
    dim: "언어",
    ok: (lang.get("ko") ?? 0) >= 24 && (lang.get("en") ?? 0) >= 18,
    detail: fmt(lang),
  });
  const era = count(items.map((i) => i.era));
  L.push({
    dim: "era",
    ok: (era.get("current") ?? 0) >= 36 && (era.get("classic") ?? 0) >= 12,
    detail: fmt(era),
  });
  const src = count(items.map((i) => i.sourceId));
  L.push({
    dim: "발견 소스",
    ok:
      items.every((i) => typeof i.sourceId === "string") && [...src.values()].every((n) => n <= 12),
    detail: `최대 ${Math.max(0, ...src.values())}`,
  });
  const maker = count(items.map((i) => i.maker).filter((x) => x));
  const tpl = count(items.map((i) => i.templateOrigin).filter((x) => x));
  const builder = items.filter((i) => i.builder).length;
  L.push({
    dim: "제작 주체",
    ok:
      [...maker.values()].every((n) => n <= 3) &&
      [...tpl.values()].every((n) => n <= 2) &&
      builder <= 15,
    detail: `스튜디오 최대 ${Math.max(0, ...maker.values())} · 템플릿 최대 ${Math.max(0, ...tpl.values())} · 빌더 ${builder}`,
  });
  const flags = items.flatMap((i) => (Array.isArray(i.flags) ? (i.flags as string[]) : []));
  const canvas = flags.filter((f) => f === "canvas_heavy").length;
  const popup = flags.filter((f) => f === "popup_suspect").length;
  L.push({
    dim: "품질 플래그",
    ok: canvas <= 3 && popup === 0,
    detail: `canvas_heavy ${canvas} · popup_suspect ${popup}`,
  });
  return L;
}

async function main(): Promise<number> {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === "quota") {
    const i = rest.indexOf("--seed");
    const file =
      i >= 0 && rest[i + 1]
        ? resolve(rest[i + 1] as string)
        : join(ROOT, "data/references/seed.json");
    const items = (JSON.parse(readFileSync(file, "utf8")) as { items?: Item[] }).items ?? [];
    const lines = quota(items);
    for (const l of lines)
      process.stdout.write(`${l.ok ? "ok  " : "FAIL"} ${l.dim}: ${l.detail}\n`);
    const bad = lines.filter((l) => !l.ok);
    process.stdout.write(
      `ingest quota: 위반 ${bad.length}${bad.length ? ` (${bad.map((b) => b.dim).join(", ")})` : ""}\n`,
    );
    return bad.length ? 1 : 0;
  }
  if (cmd === "optout") {
    const domain = (rest[0] ?? "").trim().toLowerCase();
    if (!/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(domain)) {
      process.stderr.write("ingest optout <domain>\n");
      return 2;
    }
    const url = process.env.DATABASE_URL_DIRECT;
    if (!url) {
      process.stderr.write("ingest optout: DATABASE_URL_DIRECT 필요\n");
      return 2;
    }
    const db = createDbPort(url);
    try {
      const r = await db.withService((tx) =>
        runOptout(tx, domain, { storage: null, requestId: null }),
      );
      process.stdout.write(`ingest optout ${domain}: ${JSON.stringify(r)}\n`);
      return 0;
    } finally {
      await db.close();
    }
  }
  if (cmd === "tag") {
    process.stderr.write(
      "ingest tag: 비전 태깅은 ref_tagger 공급자·사람 라벨 확정 뒤(BLK-027, ASM-194)\n",
    );
    return 1;
  }
  process.stderr.write("ingest <quota|optout|tag>\n");
  return 2;
}

main().then(
  (c) => process.exit(c),
  (e: unknown) => {
    process.stderr.write(`ingest 실패: ${String(e)}\n`);
    process.exit(2);
  },
);
