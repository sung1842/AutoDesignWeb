// pnpm db:migrate-check --base <git ref> — 06장 AC-06-33(ASM-176 ③): 임시 DB에 base 시점 마이그레이션을 적용한 뒤,
// 그 뒤에 추가된 마이그레이션을 한 트랜잭션으로 적용(apply ok) → ROLLBACK 후 스키마가 base와 같음(rollback ok) →
// 다시 한 트랜잭션으로 적용(reapply ok). base 이후 내용이 바뀐 기존 마이그레이션은 실패(마이그레이션은 불변, 6.13.4).
// native 프로파일 전용(실제 Supabase 브랜치 검사는 CI).
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { asPg, MIGRATIONS_DIR, PG_DIR, PG_PORT, pgBin, up } from "../stack/native-pg.js";

const ROOT = resolve(import.meta.dirname, "../..");
const SHIM = "packages/db/shim/0000_supabase_shim.sql";
const DB = "tastefit_migcheck";
const git = (...a: string[]): string => execFileSync("git", a, { cwd: ROOT, encoding: "utf8" });

const psqlArgs = (db: string): string[] => [
  "-h",
  PG_DIR,
  "-p",
  PG_PORT,
  "-d",
  db,
  "-v",
  "ON_ERROR_STOP=1",
  "-qAt",
];
const sql = (q: string, db = DB): string => asPg(pgBin("psql"), [...psqlArgs(db), "-c", q]);
/** 스키마 지문: public·auth 스키마의 테이블·열·제약·인덱스·함수 이름 목록. */
const fingerprint = (): string =>
  sql(`select string_agg(x, ',' order by x) from (
         select 'c:' || table_schema || '.' || table_name || '.' || column_name || ':' || data_type as x
           from information_schema.columns where table_schema in ('public','auth')
         union all select 'i:' || schemaname || '.' || indexname from pg_indexes where schemaname in ('public','auth')
         union all select 'k:' || conname from pg_constraint join pg_namespace n on n.oid = connamespace where n.nspname in ('public','auth')
         union all select 'f:' || p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','auth')
       ) t`).trim();

function main(): number {
  const a = process.argv.slice(2);
  const i = a.indexOf("--base");
  const base = i >= 0 ? a[i + 1] : undefined;
  if (!base) {
    process.stderr.write("db:migrate-check: --base <git ref> 필요\n");
    return 2;
  }
  const baseFiles = git("ls-tree", "--name-only", `${base}:${MIGRATIONS_DIR}`)
    .split("\n")
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const nowFiles = git("ls-files", MIGRATIONS_DIR)
    .split("\n")
    .filter((f) => f.endsWith(".sql"))
    .map((f) => basename(f))
    .sort();
  const problems: string[] = [];
  for (const f of baseFiles) {
    if (!nowFiles.includes(f)) problems.push(`base 마이그레이션 삭제됨: ${f}`);
    else if (
      git("show", `${base}:${MIGRATIONS_DIR}/${f}`) !==
      readFileSync(join(ROOT, MIGRATIONS_DIR, f), "utf8")
    )
      problems.push(`base 마이그레이션 내용 변경: ${f}`);
  }
  const added = nowFiles.filter((f) => !baseFiles.includes(f));
  process.stdout.write(
    `db:migrate-check: base ${base} ${baseFiles.length}개, 신규 ${added.length}개(${added.join(", ") || "-"})\n`,
  );
  if (problems.length) {
    for (const p of problems) process.stdout.write(`FAIL ${p}\n`);
    return 1;
  }
  up(ROOT);
  sql(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`, "postgres");
  sql(`CREATE DATABASE ${DB}`, "postgres");
  const tmp = mkdtempSync(join(tmpdir(), "tf-migcheck-"));
  chmodSync(tmp, 0o755); // psql은 postgres 사용자로 돈다(asPg)
  const baseArgs = [join(ROOT, SHIM)];
  for (const f of baseFiles) {
    const p = join(tmp, f);
    writeFileSync(p, git("show", `${base}:${MIGRATIONS_DIR}/${f}`));
    baseArgs.push(p);
  }
  asPg(pgBin("psql"), [...psqlArgs(DB), ...baseArgs.flatMap((f) => ["-f", f])]);
  const fp0 = fingerprint();
  const files = added.map((f) => join(ROOT, MIGRATIONS_DIR, f));
  // ① 한 트랜잭션으로 적용 후 ROLLBACK(psql 스크립트: BEGIN; \i …; ROLLBACK;)
  const script = join(tmp, "apply-rollback.sql");
  writeFileSync(script, ["BEGIN;", ...files.map((f) => `\\i ${f}`), "ROLLBACK;", ""].join("\n"));
  try {
    asPg(pgBin("psql"), [...psqlArgs(DB), "-f", script]);
    process.stdout.write("apply ok\n");
  } catch (e) {
    process.stdout.write(`FAIL apply: ${String(e).slice(0, 800)}\n`);
    return 1;
  }
  if (fingerprint() !== fp0) {
    process.stdout.write("FAIL rollback: ROLLBACK 뒤 스키마가 base와 다름\n");
    return 1;
  }
  process.stdout.write("rollback ok\n");
  try {
    asPg(pgBin("psql"), [...psqlArgs(DB), "-1", ...files.flatMap((f) => ["-f", f])]);
  } catch (e) {
    process.stdout.write(`FAIL reapply: ${String(e).slice(0, 800)}\n`);
    return 1;
  }
  process.stdout.write(`reapply ok(${added.length}개)\n`);
  sql(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`, "postgres");
  return 0;
}

process.exitCode = main();
