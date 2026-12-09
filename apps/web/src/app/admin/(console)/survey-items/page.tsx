// ADM-08 유형·자극물(00장 10.1): 문항 목록·활성 토글(PATCH active). 유형 T1~T8·프리셋 PS-T1~T8 텍스트는 데이터 파일 원천(편집 불가).
import { ADM } from "../../../../copy/admin";
import { adminGet } from "../../../../server/admin-page";
import { AdminAction } from "../../_ui/action";
import { AdminTable, type Row } from "../../_ui/table";

export const dynamic = "force-dynamic";

export default async function Page() {
  const r = await adminGet<{ items: Row[] }>("/api/admin/survey-items");
  return (
    <>
      <h1 className="svc-display">{ADM["surveyItems.title"]}</h1>
      <p>{ADM["surveyItems.lead"]}</p>
      <AdminTable
        rows={r.items}
        actions={(row) => (
          <AdminAction
            method="PATCH"
            path={`/api/admin/survey-items/${String(row.id)}`}
            fields={[
              {
                name: "active",
                label: ADM["surveyItems.active"],
                kind: "bool",
                value: row.status === "active",
              },
            ]}
          />
        )}
      />
    </>
  );
}
