// 관리자 목록 표(00장 10.1 밀도 높은 표). 셀은 원시값을 문자열로, 객체는 JSON 한 줄로 보인다.
import type { ReactNode } from "react";
import { ADM } from "../../../copy/admin";

export type Row = Record<string, unknown>;

export function cell(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export function AdminTable({
  rows,
  columns,
  actions,
  caption,
}: {
  rows: Row[];
  columns?: string[];
  actions?: (r: Row) => ReactNode;
  caption?: string;
}) {
  if (!rows.length) return <p>{ADM["table.empty"]}</p>;
  const cols = columns ?? Object.keys(rows[0] ?? {});
  return (
    <div className="adm-table-wrap">
      <table className="adm-table">
        {caption ? <caption>{caption}</caption> : null}
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
            {actions ? <th scope="col" /> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={typeof r.id === "string" || typeof r.id === "number" ? String(r.id) : i}>
              {cols.map((c) => (
                <td key={c} className={typeof r[c] === "number" ? "adm-num" : undefined}>
                  {cell(r[c])}
                </td>
              ))}
              {actions ? <td>{actions(r)}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
