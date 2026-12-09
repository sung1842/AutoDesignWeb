// 05장 레퍼런스 트렌드 집계(관리자 로컬). 입력은 레퍼런스 테이블(reference_sites·reference_l1)뿐이다 —
// 사용자 데이터 테이블은 참조하지 않는다(08장 AC-08-07a). 결과는 축별 평균·분포(10분위 개수).
import { q, type DbPort } from "../../../../packages/db/src/index.js";

export interface TrendSummary {
  sites: number;
  axes: Record<string, { mean: number | null; deciles: number[] }>;
}
const AXES = ["expression", "temperature", "shape", "density", "depth"] as const;

export async function trendSummary(db: DbPort): Promise<TrendSummary> {
  const rows = (
    await db.withService((tx) =>
      q(
        tx,
        `select l.vector from reference_l1 l
           join reference_captures c on c.id = l.capture_id
           join reference_sites s on s.id = c.reference_id
          where s.status = 'active'`,
        [],
      ),
    )
  ).rows as { vector: number[] | null }[];
  const axes: TrendSummary["axes"] = {};
  AXES.forEach((k, i) => {
    const vs = rows.map((r) => r.vector?.[i]).filter((v): v is number => typeof v === "number");
    const deciles = Array.from({ length: 10 }, () => 0);
    for (const v of vs) deciles[Math.min(9, Math.max(0, Math.floor(v * 10)))]! += 1;
    axes[k] = { mean: vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null, deciles };
  });
  return { sites: rows.length, axes };
}
