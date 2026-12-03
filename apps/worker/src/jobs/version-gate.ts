// 06장 6.4.3 버전 저장 처리의 `render` 잡(D-0623, 04장 4.15.2 렌더 게이트): pending 버전을 컴파일·렌더해
// 5개 뷰포트 하드 게이트(G-01~G-13, R-28 axe)로 passed|failed를 기록한다. H·TM은 차단 사유가 아니다(4.15.2).
// axe 실행기가 없으면 G-08은 evaluateCandidate가 fail로 기록한다(BLK-008, 통과로 꾸미지 않음).
import { findRepoRoot } from "@tastefit/config";
import { q, type DbPort } from "@tastefit/db";
import { loadDesignData, type DesignData, type DesignSpec } from "@tastefit/design-spec";
import { compilePage } from "@tastefit/renderer";
import { evaluateCandidate, type EvaluateOptions } from "../quality/evaluate.js";
import { openHarness, type Harness } from "../render/harness.js";

let DATA: DesignData | null = null;
const data = (): DesignData => (DATA ??= loadDesignData(findRepoRoot()));
let SHARED: Promise<Harness> | null = null;

export interface VersionGateDeps {
  db: DbPort;
  harness?: Harness;
  axe?: EvaluateOptions["axe"];
}

/** 버전 1건 판정. 이미 passed|failed면 그대로 둔다(멱등). 반환 = 최종 gate_status. */
export async function runVersionGateJob(
  d: VersionGateDeps,
  versionId: string,
): Promise<"passed" | "failed" | "missing"> {
  const row = await d.db.withService(
    async (tx) =>
      (
        await q(
          tx,
          `select v.id, v.gate_status, v.tokens, v.layout_tree, v.edit_state, m.variant, g.design_spec, p.brand
           from mockup_versions v
           join mockups m on m.id = v.mockup_id
           join generation_jobs g on g.id = m.job_id
           join projects p on p.id = m.project_id
          where v.id = $1`,
          [versionId],
        )
      ).rows[0],
  );
  if (!row) return "missing";
  if (row.gate_status === "passed" || row.gate_status === "failed") return row.gate_status;
  const base = ((row.design_spec ?? {}) as Record<string, DesignSpec>)[String(row.variant)];
  if (!base) return "missing";
  const edits = ((row.edit_state as { l2?: Record<string, unknown> } | null)?.l2 ?? {}) as Record<
    string,
    unknown
  >;
  const l2 = { ...base.l2 };
  for (const [k, v] of Object.entries(edits)) if (v !== undefined) l2[k] = String(v);
  const spec: DesignSpec = { ...base, l2, tokens: row.tokens as DesignSpec["tokens"] };
  const tree = row.layout_tree as Parameters<typeof compilePage>[1];
  const D = data();
  const h = d.harness ?? (await (SHARED ??= openHarness()));
  let failed: string[];
  let hard: unknown;
  try {
    const html = compilePage(spec, tree, D).html;
    const { report } = await evaluateCandidate(h, { spec, tree, html }, D, {
      brand: (row.brand ?? {}) as Record<string, unknown>,
      ...(d.axe ? { axe: d.axe } : {}),
    });
    hard = report.hard;
    failed = report.hard.filter((g) => g.status === "fail").map((g) => `GATE_FAILED:${g.id}`);
  } catch (e) {
    hard = [];
    failed = ["RENDER_ERROR"];
    process.stderr.write(`[version-gate] ${versionId} ${String((e as Error).message ?? e)}\n`);
  }
  const status = failed.length ? "failed" : "passed";
  await d.db.withService((tx) =>
    q(
      tx,
      "update mockup_versions set gate_status = $2, gate_report = $3 where id = $1 and gate_status = 'pending'",
      [versionId, status, JSON.stringify({ failed, hard })],
    ),
  );
  return status;
}

/** 워커 루프용: 가장 오래된 pending 버전 1건을 판정한다(없으면 null). */
export async function runNextVersionGate(d: VersionGateDeps): Promise<string | null> {
  const r = await d.db.withService((tx) =>
    q(
      tx,
      "select id from mockup_versions where gate_status = 'pending' order by created_at limit 1",
      [],
    ),
  );
  const id = r.rows[0]?.id;
  if (!id) return null;
  await runVersionGateJob(d, String(id));
  return String(id);
}

/** 공유 하네스 정리(테스트·종료 시). */
export async function closeVersionGate(): Promise<void> {
  const h = SHARED;
  SHARED = null;
  if (h) await (await h).close();
}
