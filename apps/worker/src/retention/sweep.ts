// pnpm retention:sweep(08장 8.7.7 일일 배치를 1회 실행, ASM-168 ⑤). failed가 있으면 종료 코드 1.
// RETENTION_NOW는 APP_ENV=local에서만 받는다(prod 거부, 06장 AC-06-32).
import { findRepoRoot, withDotenv } from "@tastefit/config";
import { createDbPort } from "@tastefit/db";
import { createFsStorage } from "@tastefit/storage";
import { retentionNow, runRetention } from "../jobs/retention.js";

const env = withDotenv(findRepoRoot());
if (env.RETENTION_NOW && env.APP_ENV !== "local") {
  process.stderr.write("retention:sweep: RETENTION_NOW는 APP_ENV=local에서만 쓸 수 있습니다\n");
  process.exit(1);
}
const url = env.DATABASE_URL_DIRECT ?? "";
if (!url) {
  process.stderr.write("retention:sweep: DATABASE_URL_DIRECT 없음\n");
  process.exit(1);
}
const db = createDbPort(url);
const storage =
  (env.STORAGE_DRIVER ?? "fs") === "fs"
    ? createFsStorage({
        webOrigin: env.WEB_ORIGIN ?? "http://localhost:3000",
        secret: env.LOCAL_JWT_SECRET ?? "x".repeat(32),
      })
    : null;
const now = retentionNow(env.RETENTION_NOW);
const r = await runRetention(db, { now, storage });
await db.close();
for (const x of r.results)
  process.stdout.write(`${x.rule}\t${x.deleted}${x.error ? `\tERROR ${x.error}` : ""}\n`);
process.stdout.write(`retention:sweep: 규칙 ${r.results.length}개, 실패 ${r.failed.length}개\n`);
process.exit(r.failed.length ? 1 : 0);
