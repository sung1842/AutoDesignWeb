// ADM-09 평가 세션(07장 7.8 P-1~P-5): 세트 등록(POST)·세트 조회(GET :id, 판정 수). 평가 페이지는 `pnpm eval:blind:pack`.
import { ADM } from "../../../../copy/admin";
import { adminGet } from "../../../../server/admin-page";
import { AdminAction } from "../../_ui/action";
import { AdminTable, type Row } from "../../_ui/table";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const sp = await searchParams;
  const id = sp.id && UUID.test(sp.id) ? sp.id : "";
  const set = id ? await adminGet<Row>(`/api/admin/eval-sets/${id}`) : null;
  return (
    <>
      <h1 className="svc-display">{ADM["evalSets.title"]}</h1>
      <p>{ADM["evalSets.lead"]}</p>
      <h2>{ADM["evalSets.create"]}</h2>
      <AdminAction
        method="POST"
        path="/api/admin/eval-sets"
        submit={ADM["evalSets.create"]}
        fields={[
          {
            name: "protocol",
            label: ADM["evalSets.protocol"],
            kind: "select",
            options: ["P-1", "P-2", "P-3", "P-4", "P-5"],
          },
          { name: "description", label: ADM["evalSets.description"], kind: "text", required: true },
        ]}
      />
      <h2>{ADM["evalSets.lookup"]}</h2>
      <form className="adm-form" method="get">
        <label>
          id
          <input className="svc-input" name="id" defaultValue={id} size={38} />
        </label>
        <button type="submit" className="svc-btn">
          {ADM["metrics.apply"]}
        </button>
      </form>
      {set ? (
        <AdminTable
          rows={Object.entries(set).map(([k, v]) => ({ key: k, value: v }))}
          columns={["key", "value"]}
        />
      ) : null}
    </>
  );
}
