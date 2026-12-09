// ADM-03 잡 상세: 잡 행(PII 제거)·후보별 점수·QualityReport(하드 게이트 G-01~G-13·비전 기록). 조회는 pii_view 감사(admin.ts).
import { ADM } from "../../../../../copy/admin";
import { adminGet } from "../../../../../server/admin-page";
import { AdminTable, cell, type Row } from "../../../_ui/table";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await adminGet<{ job: Row; candidates: Row[] }>(
    `/api/admin/jobs/${encodeURIComponent(id)}`,
  );
  return (
    <>
      <h1 className="svc-display">{ADM["jobs.detail"]}</h1>
      <AdminTable
        rows={Object.entries(r.job).map(([k, v]) => ({ key: k, value: v }))}
        columns={["key", "value"]}
      />
      <h2>{ADM["jobs.candidates"]}</h2>
      <AdminTable
        rows={r.candidates}
        columns={Object.keys(r.candidates[0] ?? {}).filter((k) => k !== "quality_report")}
      />
      {r.candidates.map((c) => (
        <details key={String(c.id)}>
          <summary>{`${cell(c.variant)} · slot ${cell(c.slot)} · quality_report`}</summary>
          <pre className="adm-pre">{JSON.stringify(c.quality_report, null, 2)}</pre>
        </details>
      ))}
    </>
  );
}
