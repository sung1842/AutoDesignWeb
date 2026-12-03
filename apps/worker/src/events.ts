// 워커 서버 이벤트(00장 8.3): checkEvent 검증 → events INSERT(anon_id = 최근 identity_links, 없으면 user_id).
import { randomUUID } from "node:crypto";
import { checkEvent } from "@tastefit/api-contract";
import { q, type Tx } from "@tastefit/db";

const APP_VERSION = process.env.APP_VERSION ?? "dev";

export async function workerEvent(
  tx: Tx,
  userId: string,
  name: string,
  props: Record<string, unknown>,
): Promise<void> {
  const c = checkEvent(name, props, "server");
  if (!c.ok) throw new Error(`workerEvent: ${c.issue}`);
  const anon = await q(
    tx,
    "select anon_id from identity_links where user_id = $1 order by linked_at desc limit 1",
    [userId],
  );
  const tv = await q(
    tx,
    "select version from taxonomy_releases where status = 'active' order by release_date desc, version desc limit 1",
    [],
  );
  await q(
    tx,
    `insert into events (event_id, name, ts, anon_id, user_id, session_id, source, app_version, taxonomy_version, device, props)
     values ($1, $2, now(), $3, $4, 'server', 'server', $5, $6, 'desktop', $7)`,
    [
      randomUUID(),
      name,
      String(anon.rows[0]?.anon_id ?? userId),
      userId,
      APP_VERSION,
      String(tv.rows[0]?.version ?? "unknown"),
      JSON.stringify(c.props),
    ],
  );
}
