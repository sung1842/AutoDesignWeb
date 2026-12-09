// ADM-12 초대 코드: 발급(최대 사용 수·만료일, 코드 비우면 서버 생성)·사용 현황.
import { ADM } from "../../../../copy/admin";
import { adminGet } from "../../../../server/admin-page";
import { AdminAction } from "../../_ui/action";
import { AdminTable, type Row } from "../../_ui/table";

export const dynamic = "force-dynamic";

export default async function Page() {
  const r = await adminGet<{ items: Row[] }>("/api/admin/invites");
  return (
    <>
      <h1 className="svc-display">{ADM["invites.title"]}</h1>
      <AdminAction
        method="POST"
        path="/api/admin/invites"
        submit={ADM["invites.issue"]}
        fields={[
          { name: "maxUses", label: ADM["invites.maxUses"], kind: "number", required: true },
          { name: "expiresAt", label: ADM["invites.expiresAt"], kind: "date" },
          { name: "code", label: ADM["invites.code"], kind: "text" },
        ]}
      />
      <AdminTable rows={r.items} />
    </>
  );
}
