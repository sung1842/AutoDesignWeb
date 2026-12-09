"use client";
// ADM-01 CSV 내려받기: 화면에 이미 있는 일별 행을 RFC 4180 CSV로(추가 요청 없음).
import { ADM } from "../../../../copy/admin";

type Row = Record<string, unknown>;

export function toCsv(rows: Row[]): string {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const esc = (v: unknown): string => {
    const s =
      v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\r\n");
}

export function CsvButton({ rows, name }: { rows: Row[]; name: string }) {
  return (
    <button
      type="button"
      className="svc-btn"
      onClick={() => {
        const url = URL.createObjectURL(
          new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.click();
        URL.revokeObjectURL(url);
      }}
    >
      {ADM["metrics.csv"]}
    </button>
  );
}
