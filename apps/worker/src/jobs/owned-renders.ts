// 06장 6.2.5 deleteOwnedRenders(U-04, ASM-174 ⑦): 렌더·내보내기 객체를 지우는 유일한 함수.
// (1) 사칭·피싱 신고(open·hidden·actioned)의 증거를 abuse-evidence/<report_id>/로 복사·sha256 검증·경로 갱신(③b)
// (2) 남은 객체 삭제(③). 증거 경로가 아직 renders/를 가리키면 그 객체는 지우지 않는다.
import { createHash } from "node:crypto";
import { q, type DbPort } from "@tastefit/db";
import type { StoragePort } from "@tastefit/storage";

const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");
const PENDING = `reason in ('impersonation','phishing') and status in ('open','hidden','actioned')`;

/** ③b: renders/ 경로를 가리키는 증거를 옮긴다. ownerId가 있으면 그 사용자 경로만. 반환 = 옮긴 객체 수. */
export async function copyEvidence(
  db: DbPort,
  storage: StoragePort,
  o: { ownerId?: string } = {},
): Promise<number> {
  const reps = await db.withService((tx) =>
    q(
      tx,
      `select id, evidence from reports where ${PENDING} and evidence->'objectPaths' is not null`,
      [],
    ),
  );
  let moved = 0;
  for (const r of reps.rows) {
    const ev = (r.evidence ?? {}) as { objectPaths?: string[] };
    const paths = ev.objectPaths ?? [];
    if (!paths.some((p) => p.startsWith("renders/"))) continue;
    const next: string[] = [];
    for (const p of paths) {
      const rel = p.replace(/^renders\//, "");
      if (!p.startsWith("renders/") || (o.ownerId && !rel.startsWith(`${o.ownerId}/`))) {
        next.push(p);
        continue;
      }
      const dest = `${String(r.id)}/${rel.split("/").pop() ?? "object"}`;
      const have = await storage.get("abuse-evidence", dest);
      const src = await storage.get("renders", rel);
      if (!have) {
        if (!src) {
          next.push(p); // 원본이 없으면 경로를 그대로 둔다(나중 실행에서 다시 판정)
          continue;
        }
        await storage.put("abuse-evidence", dest, src);
        const back = await storage.get("abuse-evidence", dest);
        if (!back || sha(back) !== sha(src)) throw new Error(`증거 sha256 불일치 ${dest}`);
        moved++;
      } else if (src && sha(have) !== sha(src)) throw new Error(`증거 sha256 불일치 ${dest}`);
      next.push(`abuse-evidence/${dest}`);
    }
    await db.withService((tx) =>
      q(
        tx,
        "update reports set evidence = jsonb_set(evidence, '{objectPaths}', $2::jsonb) where id = $1",
        [r.id, JSON.stringify(next)],
      ),
    );
  }
  return moved;
}

/** 증거가 아직 가리키는 renders 경로 집합. */
async function pendingEvidence(db: DbPort): Promise<Set<string>> {
  const r = await db.withService((tx) =>
    q(
      tx,
      `select jsonb_array_elements_text(evidence->'objectPaths') p from reports where ${PENDING}`,
      [],
    ),
  );
  return new Set(r.rows.map((x) => String(x.p)));
}

/** ③: uid의 렌더(versionIds면 그 버전 hash만)·내보내기 객체 삭제. 반환 = 지운 객체 수. */
export async function deleteOwnedRenders(
  db: DbPort,
  storage: StoragePort,
  uid: string,
  versionIds: string[] | "all",
): Promise<number> {
  const keep = await pendingEvidence(db);
  let hashes: Set<string> | null = null;
  if (versionIds !== "all") {
    const r = await db.withService((tx) =>
      q(tx, "select render_hash from mockup_versions where id = any($1::uuid[])", [versionIds]),
    );
    hashes = new Set(r.rows.map((x) => String(x.render_hash)));
  }
  let n = 0;
  for (const p of await storage.list("renders", `${uid}/`)) {
    const rel = p.startsWith(`${uid}/`) ? p : `${uid}/${p}`;
    if (keep.has(`renders/${rel}`)) continue;
    if (hashes && !hashes.has(rel.split("/")[1] ?? "")) continue;
    await storage.remove("renders", rel);
    n++;
  }
  if (versionIds === "all")
    for (const p of await storage.list("exports", `${uid}/`)) {
      await storage.remove("exports", p.startsWith(`${uid}/`) ? p : `${uid}/${p}`);
      n++;
    }
  return n;
}

/** DELETE /api/projects/:id 뒤의 즉시 잡(ASM-124·174 ⑦): 증거 이동 → 참조가 사라진 렌더 객체 삭제. */
export async function runProjectCleanup(d: { db: DbPort; storage: StoragePort }): Promise<number> {
  await copyEvidence(d.db, d.storage);
  const keep = await pendingEvidence(d.db);
  let n = 0;
  for (const p of await d.storage.list("renders", "")) {
    const [, hash] = p.split("/");
    if (!hash || keep.has(`renders/${p}`)) continue;
    const used = await d.db.withService(
      async (tx) =>
        (
          await q(
            tx,
            `select exists (select 1 from candidates where render_hash = $1) or exists (select 1 from mockup_versions where render_hash = $1) as u`,
            [hash],
          )
        ).rows[0]?.u === true,
    );
    if (used) continue;
    await d.storage.remove("renders", p);
    n++;
  }
  return n;
}
