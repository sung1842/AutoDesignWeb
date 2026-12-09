// ADM-10 고위험 브랜드(08장 8.9.2): 목록·추가(POST)·삭제(DELETE), 변경마다 감사 1행.
import { ADM } from "../../../../copy/admin";
import { adminGet } from "../../../../server/admin-page";
import { AdminAction } from "../../_ui/action";
import { AdminTable, type Row } from "../../_ui/table";
import { BrandForm } from "./brand-form";

export const dynamic = "force-dynamic";

export default async function Page() {
  const r = await adminGet<{ items: Row[] }>("/api/admin/blocked-brands");
  return (
    <>
      <h1 className="svc-display">{ADM["blockedBrands.title"]}</h1>
      <h2>{ADM["blockedBrands.add"]}</h2>
      <BrandForm />
      <AdminTable
        rows={r.items}
        actions={(row) => (
          <AdminAction
            method="DELETE"
            path={`/api/admin/blocked-brands/${String(row.id)}`}
            submit={ADM["blockedBrands.delete"]}
            fields={[]}
          />
        )}
      />
    </>
  );
}
