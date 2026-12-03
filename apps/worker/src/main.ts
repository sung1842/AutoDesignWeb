// worker 진입점(09장 9.4.2 ④⑤): env 검증 → pg-boss 기동(migrate) → GET /health 200.
// `--check-env`: env 검증만 하고 종료(AC-06-32).
import { createServer } from "node:http";
import { findRepoRoot, loadEnvOrExit, withDotenv } from "@tastefit/config";
import { randomUUID } from "node:crypto";
import { createDbPort } from "@tastefit/db";
import { PgBoss } from "pg-boss";
import { runGenerationJob, openPipelineHarness } from "./jobs/generation.js";
import { applyKillSwitch } from "./jobs/finish.js";
import { runNextVersionGate } from "./jobs/version-gate.js";
import { runNextExport } from "./jobs/export.js";
import { createFsStorage } from "@tastefit/storage";
import { WORKER_BEAT_MS, beat, claimNext, workerConcurrency } from "./jobs/queue.js";

/** health 서버 주소(ASM-001: 고정 포트, env 아님). */
export const WORKER_HEALTH_PORT = 8081;

const env = loadEnvOrExit("worker", withDotenv(findRepoRoot()));
if (process.argv.includes("--check-env")) process.exit(0);

const boss = new PgBoss({ connectionString: env.values.DATABASE_URL_DIRECT, migrate: true });
boss.on("error", (e: unknown) => process.stderr.write(`[worker] pg-boss: ${String(e)}\n`));
await boss.start();

let ready = true;
const server = createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(ready ? 200 : 503, { "content-type": "application/json" });
    res.end(JSON.stringify({ status: ready ? "ok" : "stopping" }));
    return;
  }
  res.writeHead(404).end();
});
server.listen(WORKER_HEALTH_PORT, "127.0.0.1", () => {
  process.stdout.write(`[worker] health http://127.0.0.1:${WORKER_HEALTH_PORT}/health\n`);
});

// 생성 잡 소비(ASM-112·127): 1초마다 킬 스위치 정리 → 빈 자리(머신당 WORKER_GEN_CONCURRENCY)가 있으면 1건 claim → 실행
const db = createDbPort(env.values.DATABASE_URL_DIRECT ?? "");
const workerId = `w-${randomUUID().slice(0, 8)}`;
const version = process.env.GIT_SHA ?? "local";
const perWorker = workerConcurrency(env.values.WORKER_GEN_CONCURRENCY);
const harness = await openPipelineHarness();
let running = 0;
let claiming = false;
const POLL_MS = 1000;
const sendBeat = (): void =>
  void beat(db, workerId, { version, runningJobs: running }).catch((e: unknown) =>
    process.stderr.write(`[worker] beat: ${String(e)}\n`),
  );
sendBeat();
const beatTimer = setInterval(sendBeat, WORKER_BEAT_MS);
const timer = setInterval(() => {
  if (claiming || !ready || running >= perWorker) return;
  claiming = true;
  void (async () => {
    try {
      await applyKillSwitch(db);
      const id = await claimNext(db, workerId, { perWorker });
      if (!id) return;
      running++;
      void runGenerationJob({ db, harness }, id, { claimedBy: workerId })
        .catch((e: unknown) =>
          process.stderr.write(`[worker] job ${id}: ${String((e as Error).stack ?? e)}\n`),
        )
        .finally(() => {
          running--;
        });
    } catch (e) {
      process.stderr.write(`[worker] loop: ${String((e as Error).stack ?? e)}\n`);
    } finally {
      claiming = false;
    }
  })();
}, POLL_MS);

// 버전 렌더 게이트(06장 6.4.3 render 잡, D-0623): pending 버전을 1건씩 순서대로 판정(생성 잡과 하네스 공유)
let gating = false;
const gateTimer = setInterval(() => {
  if (gating || !ready) return;
  gating = true;
  void runNextVersionGate({ db, harness })
    .catch((e: unknown) =>
      process.stderr.write(`[worker] version-gate: ${String((e as Error).stack ?? e)}\n`),
    )
    .finally(() => {
      gating = false;
    });
}, POLL_MS);

// 내보내기 잡(06장 6.4.3, 04장 4.16): queued 1건씩. fs 드라이버만(STORAGE_DRIVER=fs, 6.13.1). supabase 드라이버는 needs_ci
const storage =
  env.values.APP_ENV === "local" && env.values.STORAGE_DRIVER === "fs"
    ? createFsStorage({
        webOrigin: env.values.WEB_ORIGIN ?? "",
        secret: env.values.LOCAL_JWT_SECRET ?? "",
      })
    : null;
let exporting = false;
const exportTimer = setInterval(() => {
  if (exporting || !ready || !storage) return;
  exporting = true;
  void runNextExport({ db, storage })
    .catch((e: unknown) =>
      process.stderr.write(`[worker] export: ${String((e as Error).stack ?? e)}\n`),
    )
    .finally(() => {
      exporting = false;
    });
}, POLL_MS);

async function shutdown(): Promise<void> {
  ready = false;
  clearInterval(timer);
  clearInterval(gateTimer);
  clearInterval(exportTimer);
  clearInterval(beatTimer);
  await harness.close();
  await db.close();
  server.close();
  await boss.stop({ graceful: true });
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
