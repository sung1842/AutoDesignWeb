// 05장 5.13.3 opt-out 데이터 처리(ASM-170 ③·ASM-179 ②): ADM-07·ADM-11·ingest optout이 같은 함수를 쓴다.
// 레퍼런스 행 삭제(캡처·특징·L1·비전 태그·라벨은 FK cascade, phash_1280·originality_sig도 행과 함께), 스크린샷 객체 삭제,
// excluded_domains 등록, 남은 도메인 < 3 프리셋 needs_review, 연결 요청 done.
import { q, type Tx } from "./port.js";

export interface ObjectRemover {
  remove(bucket: string, path: string): Promise<void>;
}
export interface OptoutResult {
  domain: string;
  referenceIds: string[];
  removedObjects: number;
  presetsNeedsReview: string[];
}
/** 08장 G1·5.13.3: 프리셋 provenance.domains가 이 수보다 적으면 재검수. */
const PRESET_MIN_DOMAINS = 3;

/** 접수 즉시 제외(9.4.9 ⑤): excluded_domains만 등록. 이미 있으면 그대로. */
export async function excludeDomain(
  tx: Tx,
  domain: string,
  requestId: string | null,
): Promise<void> {
  await q(
    tx,
    "insert into excluded_domains (domain, reason, request_id) values ($1, 'optout', $2) on conflict (domain) do nothing",
    [domain.trim().toLowerCase(), requestId],
  );
}

/** 5.13.3 전체 실행. 객체 삭제는 행 삭제 전에 경로를 모아 둔다. */
export async function runOptout(
  tx: Tx,
  domain: string,
  o: { storage?: ObjectRemover | null; requestId?: string | null } = {},
): Promise<OptoutResult> {
  const d = domain.trim().toLowerCase();
  await excludeDomain(tx, d, o.requestId ?? null);
  const refs = (
    await q(tx, "select id from reference_sites where lower(domain) = $1", [d])
  ).rows.map((r) => String(r.id));
  const paths = (
    await q(
      tx,
      `select screenshot_first_path a, screenshot_full_path b from reference_captures where reference_id = any($1::uuid[])`,
      [refs],
    )
  ).rows.flatMap((r) =>
    [r.a, r.b].filter((x): x is string => typeof x === "string" && x.length > 0),
  );
  let removed = 0;
  if (o.storage)
    for (const p of paths) {
      await o.storage.remove("ref-screenshots", p);
      removed++;
    }
  if (refs.length) await q(tx, "delete from reference_sites where id = any($1::uuid[])", [refs]);
  const presets = await q(
    tx,
    "select id, provenance from presets where provenance->'domains' ? $1",
    [d],
  );
  const review: string[] = [];
  for (const p of presets.rows) {
    const doms = ((p.provenance as { domains?: string[] } | null)?.domains ?? []).filter(
      (x) => x !== d,
    );
    await q(
      tx,
      "update presets set provenance = jsonb_set(provenance, '{domains}', $2::jsonb) where id = $1",
      [p.id, JSON.stringify(doms)],
    );
    if (doms.length < PRESET_MIN_DOMAINS) {
      await q(tx, "update presets set status = 'needs_review' where id = $1", [p.id]);
      review.push(String(p.id));
    }
  }
  if (o.requestId)
    await q(
      tx,
      "update rights_requests set status = 'done', closed_at = coalesce(closed_at, now()) where id = $1",
      [o.requestId],
    );
  return { domain: d, referenceIds: refs, removedObjects: removed, presetsNeedsReview: review };
}
