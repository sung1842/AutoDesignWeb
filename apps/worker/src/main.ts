// worker 진입점(09장 9.4.2 ④⑤): env 검증 → pg-boss 기동(migrate) → GET /health 200.
// `--check-env`: env 검증만 하고 종료(AC-06-32).
import { createServer } from "node:http";
import { findRepoRoot, loadEnvOrExit, withDotenv } from "@tastefit/config";
import { randomUUID } from "node:crypto";
import { createDbPort, q } from "@tastefit/db";
import { PgBoss } from "pg-boss";
import { runGenerationJob, openPipelineHarness } from "./jobs/generation.js";
import { applyKillSwitch } from "./jobs/finish.js";
import { runNextVersionGate } from "./jobs/version-gate.js";
import { runNextExport } from "./jobs/export.js";
import { createFsStorage } from "@tastefit/storage";
import { pendingAccountDeletes, runAccountDelete } from "./jobs/account-delete.js";
import { runAlerts } from "./jobs/alerts.js";
import { runRetention } from "./jobs/retention.js";
import { runProjectCleanup } from "./jobs/project-cleanup.js";
import { WORKER_BEAT_MS, beat, claimNext, workerConcurrency } from "./jobs/queue.js";

/** 6.2.5 account-delete retryLimit 5. */
const ACCOUNT_DELETE_RETRIES = 5;
/** 6.2.5 retention 크론 0 18 * * * (UTC). */
const RETENTION_HOUR_UTC = 18;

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

// M7 운영 잡(ASM-168·169·173): 계정 삭제 폴링(1s), alerts(5분), retention(매일 18:00 UTC = 03:00 KST)
const authAdmin = {
  // native 프로파일: shim auth 스키마를 직접 다룬다(local AuthPort와 같은 SQL). supabase 드라이버는 needs_ci
  adminSignOutAll: (uid: string) =>
    db
      .withService((tx) =>
        q(
          tx,
          "update auth.sessions set not_after = now(), updated_at = now() where user_id = $1 and (not_after is null or not_after > now())",
          [uid],
        ),
      )
      .then(() => undefined),
  adminDeleteUser: (uid: string) =>
    db
      .withService((tx) => q(tx, "delete from auth.users where id = $1", [uid]))
      .then(() => undefined),
};
let deleting = false;
const deleteFails = new Map<string, number>();
const deleteTimer = setInterval(() => {
  if (deleting || !ready) return;
  deleting = true;
  void (async () => {
    for (const uid of await pendingAccountDeletes(db)) {
      if ((deleteFails.get(uid) ?? 0) >= ACCOUNT_DELETE_RETRIES) continue;
      try {
        await runAccountDelete(
          { db, storage, auth: authAdmin, consentHashKey: env.values.CONSENT_HASH_KEY ?? "" },
          uid,
        );
        deleteFails.delete(uid);
      } catch (e) {
        const n = (deleteFails.get(uid) ?? 0) + 1;
        deleteFails.set(uid, n);
        process.stderr.write(
          `[worker] account-delete ${n}/${ACCOUNT_DELETE_RETRIES}: ${String((e as Error).message ?? e)}\n`,
        );
        if (n >= ACCOUNT_DELETE_RETRIES)
          await db.withService((tx) =>
            q(
              tx,
              "insert into admin_audit_logs (admin_hash, action, target_type, target_id) values (null, 'account_delete_failed', 'user', null)",
              [],
            ),
          );
      }
    }
  })()
    .catch((e: unknown) => process.stderr.write(`[worker] account-delete: ${String(e)}\n`))
    .finally(() => {
      deleting = false;
    });
}, POLL_MS);
const ALERTS_MS = 5 * 60_000;
const alertsTimer = setInterval(() => {
  if (!ready) return;
  void runAlerts({ db }).catch((e: unknown) =>
    process.stderr.write(`[worker] alerts: ${String(e)}\n`),
  );
}, ALERTS_MS);
// DELETE /api/projects 즉시 잡(U-04, ASM-174 ⑦): 증거 이동 → 참조 없는 렌더 객체 삭제(1분 간격)
let cleaning = false;
const cleanupTimer = setInterval(() => {
  if (cleaning || !ready || !storage) return;
  cleaning = true;
  void runProjectCleanup({ db, storage })
    .catch((e: unknown) => process.stderr.write(`[worker] project-cleanup: ${String(e)}\n`))
    .finally(() => {
      cleaning = false;
    });
}, 60_000);
let lastRetentionDay = "";
const retentionTimer = setInterval(() => {
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  if (!ready || now.getUTCHours() < RETENTION_HOUR_UTC || lastRetentionDay === day) return;
  lastRetentionDay = day;
  void runRetention(db, { now, storage }).catch((e: unknown) =>
    process.stderr.write(`[worker] retention: ${String(e)}\n`),
  );
}, 60_000);

async function shutdown(): Promise<void> {
  clearInterval(deleteTimer);
  clearInterval(alertsTimer);
  clearInterval(retentionTimer);
  clearInterval(cleanupTimer);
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
