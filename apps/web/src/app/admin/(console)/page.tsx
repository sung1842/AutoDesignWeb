// 운영 홈(00장 10.1, 6.12.3 v_ops 요약): 큐 깊이·최장 대기·워커 하트비트·오늘 원가.
import { ADM } from "../../../copy/admin";
import { adminGet } from "../../../server/admin-page";
import { AdminTable, type Row } from "../_ui/table";

export const dynamic = "force-dynamic";

interface Deep {
  queueDepth: number;
  oldestQueuedS: number | null;
  workers: Row[];
  spendTodayUsd: number;
}

export default async function Page() {
  const h = await adminGet<Deep>("/api/health/deep");
  return (
    <>
      <h1 className="svc-display">{ADM["home.title"]}</h1>
      <AdminTable
        rows={[
          {
            queueDepth: h.queueDepth,
            oldestQueuedS: h.oldestQueuedS === null ? null : Math.round(h.oldestQueuedS),
            spendTodayUsd: h.spendTodayUsd,
          },
        ]}
      />
      <AdminTable rows={h.workers} caption="worker_heartbeats" />
    </>
  );
}
