// 06장 6.3.4 claim_generation_job의 TS 구현(ASM-112·127): 전역 슬롯 안에서 가장 오래된 queued 잡 1건을
// running으로 바꾼다(SKIP LOCKED, 동시 워커 안전). 대기열 소비는 DB 폴링(1s)이다. pg-boss는 재시도·스케줄 잡(M7)에 쓴다.
// 전역 실효 상한 = min(GEN_MAX_CONCURRENT_JOBS, 살아 있는 워커 수 × WORKER_GEN_CONCURRENCY)(6.2.5, S-14).
import { flagValue, q, type DbPort } from "@tastefit/db";

/** 6.10.4 GEN_MAX_CONCURRENT_JOBS 기본값(R-16). */
const MAX_CONCURRENT_DEFAULT = 5;
/** 6.13.2 WORKER_GEN_CONCURRENCY 기본값. */
export const WORKER_GEN_CONCURRENCY_DEFAULT = 2;
/** 살아 있는 워커 = worker_heartbeats.last_beat_at > now − 60s(6.2.5). */
export const WORKER_LIVE_SEC = 60;
/** 6.2.5 하트비트 간격: 프로세스 30s, 실행 중 잡 10s. */
export const WORKER_BEAT_MS = 30_000;
export const JOB_BEAT_MS = 10_000;

/** env 값 → 머신당 동시 잡 수(1~8, 잘못된 값은 기본 2). */
export function workerConcurrency(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 8 ? n : WORKER_GEN_CONCURRENCY_DEFAULT;
}

/** 프로세스 하트비트(worker_heartbeats upsert). */
export async function beat(
  db: DbPort,
  workerId: string,
  o: { version: string; runningJobs: number; now?: Date },
): Promise<void> {
  const at = (o.now ?? new Date()).toISOString();
  await db.withService((tx) =>
    q(
      tx,
      `insert into worker_heartbeats (worker_id, version, last_beat_at, running_jobs) values ($1, $2, $3, $4)
       on conflict (worker_id) do update set version = excluded.version, last_beat_at = excluded.last_beat_at,
         running_jobs = excluded.running_jobs`,
      [workerId, o.version, at, o.runningJobs],
    ),
  );
}

export async function claimNext(
  db: DbPort,
  workerId: string,
  o: { now?: Date; perWorker?: number } = {},
): Promise<string | null> {
  const at = (o.now ?? new Date()).toISOString();
  const perWorker = o.perWorker ?? WORKER_GEN_CONCURRENCY_DEFAULT;
  return db.withService(async (tx) => {
    if ((await flagValue(tx, "GEN_ENABLED", true)) === false) return null;
    await q(tx, "select pg_advisory_xact_lock(hashtext('gen:claim'))");
    const flagMax = Number(await flagValue(tx, "GEN_MAX_CONCURRENT_JOBS", MAX_CONCURRENT_DEFAULT));
    // 이 워커 자신은 하트비트 전이라도 살아 있는 것으로 센다
    const live = await q(
      tx,
      `select count(*)::int as n from worker_heartbeats
        where last_beat_at > $1::timestamptz - make_interval(secs => $2) and worker_id <> $3`,
      [at, WORKER_LIVE_SEC, workerId],
    );
    const max = Math.min(flagMax, (Number(live.rows[0]?.n ?? 0) + 1) * perWorker);
    const run = await q(
      tx,
      "select count(*)::int as n from generation_jobs where status = 'running'",
    );
    if (Number(run.rows[0]?.n) >= max) return null;
    const r = await q(
      tx,
      `update generation_jobs set status = 'running', phase = 'compiling', started_at = $2, heartbeat_at = $2, worker_id = $1
        where id = (select id from generation_jobs where status = 'queued' order by queued_at, id for update skip locked limit 1)
        returning id`,
      [workerId, at],
    );
    return r.rows[0] ? String(r.rows[0].id) : null;
  });
}
