// 06장 6.12.4 alerts 잡(5분 크론). 규칙을 평가해 notify로 보내고 alert_state로 중복을 막는다(ASM-173 ③).
// 중복 방지 키: 규칙 단위 'A5' 등 = 1시간에 1회, 잡 단위 'A11:<jobId>' = 1회만, A1 = 'A1:<임계>:<KST 날짜>' 하루 1회.
import { thresholdNumber } from "@tastefit/config";
import { flagValue, q, type DbPort, type Tx } from "@tastefit/db";

export interface AlertEvent {
  rule: string;
  severity: "info" | "warn" | "critical";
  message: string;
  [k: string]: unknown;
}
export interface AlertsDeps {
  db: DbPort;
  notify?: (e: AlertEvent) => Promise<void>;
  now?: Date;
}

const HOUR_MS = 3_600_000;
const KST_MS = 9 * HOUR_MS;

/** ALERT_WEBHOOK_URL이 있으면 Slack/Discord 호환 JSON POST, 없으면 생략(6.12.4). */
export async function webhookNotify(e: AlertEvent): Promise<void> {
  const url = process.env.ALERT_WEBHOOK_URL;
  if (!url) return;
  await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      text: `[${e.severity}] ${e.rule} ${e.message}`,
      content: `${e.rule} ${e.message}`,
      ...e,
    }),
  });
}

/** alert_state 행으로 발송 여부를 정한다. once=true면 한 번만, 아니면 windowMs 지나야 다시. */
async function claim(
  tx: Tx,
  key: string,
  now: Date,
  windowMs: number | null,
  value: number | null,
): Promise<boolean> {
  const cur = (
    await q(tx, "select last_fired_at from alert_state where rule_id = $1 for update", [key])
  ).rows[0];
  if (cur) {
    if (windowMs === null) return false;
    const last = new Date(String(cur.last_fired_at)).getTime();
    if (now.getTime() - last < windowMs) return false;
    await q(tx, "update alert_state set last_fired_at = $2, last_value = $3 where rule_id = $1", [
      key,
      now.toISOString(),
      value,
    ]);
    return true;
  }
  await q(tx, "insert into alert_state (rule_id, last_fired_at, last_value) values ($1, $2, $3)", [
    key,
    now.toISOString(),
    value,
  ]);
  return true;
}

interface Candidate {
  key: string;
  windowMs: number | null;
  value: number | null;
  event: AlertEvent;
}

const num = (v: unknown): number => Number(v ?? 0);

async function evaluate(tx: Tx, now: Date): Promise<Candidate[]> {
  const at = now.toISOString();
  const out: Candidate[] = [];
  const rule = (
    key: string,
    event: AlertEvent,
    value: number | null = null,
    windowMs: number | null = HOUR_MS,
  ) => out.push({ key, windowMs, value, event });

  // A1 일·월 원가(상한의 50/80/100%, 월 80/100%) — 임계값별 하루 1회
  const dayCap = num(await flagValue(tx, "GEN_DAILY_BUDGET_USD", 10));
  const monthCap = num(await flagValue(tx, "GEN_MONTHLY_BUDGET_USD", 150));
  const spend = (
    await q(
      tx,
      `select coalesce(sum(cost_usd) filter (where kst_day(started_at) = kst_day($1::timestamptz)), 0)::float8 d,
              coalesce(sum(cost_usd) filter (where kst_month(started_at) = kst_month($1::timestamptz)), 0)::float8 m
         from llm_calls where purpose = 'user_job'`,
      [at],
    )
  ).rows[0];
  const kstDate = new Date(now.getTime() + KST_MS).toISOString().slice(0, 10);
  for (const [p, sev] of [
    [100, "critical"],
    [80, "warn"],
    [50, "info"],
  ] as const)
    if (dayCap > 0 && num(spend?.d) >= (dayCap * p) / 100) {
      rule(
        `A1:day${p}:${kstDate}`,
        { rule: "A1", severity: sev, message: `일 원가 ${p}% 도달`, spendUsd: num(spend?.d) },
        num(spend?.d),
        null,
      );
      break;
    }
  for (const [p, sev] of [
    [100, "critical"],
    [80, "warn"],
  ] as const)
    if (monthCap > 0 && num(spend?.m) >= (monthCap * p) / 100) {
      rule(
        `A1:month${p}:${kstDate.slice(0, 7)}`,
        { rule: "A1", severity: sev, message: `월 원가 ${p}% 도달`, spendUsd: num(spend?.m) },
        num(spend?.m),
        null,
      );
      break;
    }

  // A2·A3 최근 1시간 잡
  const jobs = (
    await q(
      tx,
      `select count(*)::int n, count(*) filter (where status = 'failed')::int f, count(*) filter (where status = 'fallback')::int fb
         from generation_jobs where finished_at > $1::timestamptz - interval '1 hour' and finished_at <= $1::timestamptz`,
      [at],
    )
  ).rows[0];
  const n = num(jobs?.n);
  if (n >= 5 && num(jobs?.f) / n > 0.1)
    rule(
      "A2",
      { rule: "A2", severity: "warn", message: "최근 1시간 실패율 10% 초과" },
      num(jobs?.f) / n,
    );
  if (n >= 5 && num(jobs?.fb) / n > 0.3)
    rule(
      "A3",
      { rule: "A3", severity: "warn", message: "최근 1시간 폴백 비율 30% 초과" },
      num(jobs?.fb) / n,
    );

  // A5 워커 하트비트 최신 값 > 2분 전, 또는 queued 최장 대기 > 60s
  const hb = (
    await q(
      tx,
      `select extract(epoch from ($1::timestamptz - max(last_beat_at)))::float8 s from worker_heartbeats`,
      [at],
    )
  ).rows[0];
  const qw = (
    await q(
      tx,
      `select extract(epoch from ($1::timestamptz - min(queued_at)))::float8 s from generation_jobs where status = 'queued'`,
      [at],
    )
  ).rows[0];
  if ((hb?.s !== null && num(hb?.s) > 120) || (qw?.s !== null && num(qw?.s) > 60))
    rule(
      "A5",
      {
        rule: "A5",
        severity: "critical",
        message: "워커 하트비트 정지 또는 대기 지연",
        heartbeatAgeS: hb?.s ?? null,
        queuedMaxS: qw?.s ?? null,
      },
      num(hb?.s),
    );

  // A8 retention 마지막 성공 > 26시간 전(감사 행이 하나라도 있을 때만 판정)
  const ret = (
    await q(
      tx,
      `select max(created_at) filter (where after->>'error' is null) ok, count(*)::int n from admin_audit_logs where action = 'retention_sweep'`,
      [],
    )
  ).rows[0];
  if (
    num(ret?.n) > 0 &&
    ret?.ok &&
    now.getTime() - new Date(String(ret.ok)).getTime() > 26 * HOUR_MS
  )
    rule("A8", { rule: "A8", severity: "warn", message: "retention 마지막 성공 26시간 초과" });

  // A10 권리 요청 기한 24시간 안·미완료
  const due = (
    await q(
      tx,
      `select count(*)::int n from rights_requests where status not in ('done','rejected') and due_at - $1::timestamptz < interval '24 hours'`,
      [at],
    )
  ).rows[0];
  if (num(due?.n) > 0)
    rule(
      "A10",
      { rule: "A10", severity: "warn", message: "권리 요청 기한 임박", count: num(due?.n) },
      num(due?.n),
    );

  // A11 잡 원가: llm_calls 합계와 차이 > 0.001 또는 cost_usd > capEff — 잡당 1회
  const flagCap = num(
    await flagValue(tx, "JOB_COST_CAP_USD", thresholdNumber("generation.costGuard.capUsd")),
  );
  const capEff = Math.min(flagCap, thresholdNumber("generation.costGuard.capUsd"));
  const over = await q(
    tx,
    `select j.id, j.cost_usd::float8 c, coalesce(sum(l.cost_usd), 0)::float8 s
       from generation_jobs j left join llm_calls l on l.job_id = j.id
      where j.status in ('succeeded','partial','fallback','failed','canceled')
      group by j.id, j.cost_usd
     having j.cost_usd > $1 or abs(j.cost_usd - coalesce(sum(l.cost_usd), 0)) > 0.001`,
    [capEff],
  );
  for (const r of over.rows)
    rule(
      `A11:${String(r.id)}`,
      {
        rule: "A11",
        severity: "warn",
        message: "잡 원가 이상",
        jobId: String(r.id),
        costUsd: num(r.c),
        callsUsd: num(r.s),
      },
      num(r.c),
      null,
    );

  // A12 사칭·피싱 신고 미처리 90일 초과 — 신고당 1회
  const overdue = await q(
    tx,
    `select id from reports where reason in ('impersonation','phishing') and status in ('open','hidden') and created_at < $1::timestamptz - interval '90 days'`,
    [at],
  );
  for (const r of overdue.rows)
    rule(
      `A12:${String(r.id)}`,
      { rule: "A12", severity: "warn", message: "report_overdue", reportId: String(r.id) },
      null,
      null,
    );
  return out;
}

/** 규칙을 평가하고 새로 보낼 것만 보낸다. 반환 = 보낸 알림. */
export async function runAlerts(d: AlertsDeps): Promise<AlertEvent[]> {
  const now = d.now ?? new Date();
  const notify = d.notify ?? webhookNotify;
  const sent: AlertEvent[] = [];
  const cands = await d.db.withService((tx) => evaluate(tx, now));
  for (const c of cands) {
    const go = await d.db.withService((tx) => claim(tx, c.key, now, c.windowMs, c.value));
    if (!go) continue;
    await notify(c.event);
    sent.push(c.event);
  }
  return sent;
}
