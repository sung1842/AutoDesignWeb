// 06장 6.4.3 내보내기 라우트(M6): POST /api/mockup-versions/:id/exports(게이트 통과 버전만, R-13)·GET /api/exports/:id.
// zip 조립·라이선스 대조는 워커 export 잡(@tastefit/exporter, M6-02·04).
import { ExportReqSchema, IDEMPOTENCY_KEY } from "@tastefit/api-contract";
import { q } from "@tastefit/db";
import type { Deps } from "./api";
import { requireUser } from "./auth";
import { ApiError, parsed, readJson, type Ctx } from "./http";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function createExport(
  c: Ctx,
  d: Deps,
  versionId: string,
): Promise<{ status: number; body: { exportId: string } }> {
  const u = await requireUser(c, d);
  const key = c.req.headers.get("idempotency-key");
  if (!key) throw new ApiError("IDEMPOTENCY_KEY_REQUIRED", "Idempotency-Key required");
  if (!IDEMPOTENCY_KEY.test(key))
    throw new ApiError("VALIDATION_FAILED", "bad Idempotency-Key", {
      issues: [{ path: "headers.idempotency-key", code: "format" }],
    });
  const b = parsed(ExportReqSchema.safeParse(await readJson(c)));
  if (!UUID.test(versionId)) throw new ApiError("NOT_FOUND", "no version");
  return d.db.withService(async (tx) => {
    const v = await q(
      tx,
      "select id, gate_status from mockup_versions where id = $1 and owner_id = $2",
      [versionId, u.id],
    );
    const row = v.rows[0];
    if (!row) throw new ApiError("NOT_FOUND", "no version");
    const prev = await q(
      tx,
      "select id, version_id, format from exports where owner_id = $1 and idempotency_key = $2",
      [u.id, key],
    );
    if (prev.rows[0]) {
      if (prev.rows[0].version_id !== versionId || prev.rows[0].format !== b.format)
        throw new ApiError("IDEMPOTENCY_KEY_REUSED", "same key, different body");
      return { status: 202, body: { exportId: String(prev.rows[0].id) } };
    }
    if (row.gate_status !== "passed")
      throw new ApiError("VERSION_GATE_NOT_PASSED", "version gate not passed", {
        gateStatus: String(row.gate_status),
      });
    const r = await q(
      tx,
      `insert into exports (owner_id, version_id, format, status, idempotency_key)
       values ($1, $2, $3, 'queued', $4) returning id`,
      [u.id, versionId, b.format, key],
    );
    return { status: 202, body: { exportId: String(r.rows[0]?.id) } };
  });
}

export async function getExport(c: Ctx, d: Deps, id: string): Promise<Record<string, unknown>> {
  const u = await requireUser(c, d);
  if (!UUID.test(id)) throw new ApiError("NOT_FOUND", "no export");
  const r = await d.db.withService((tx) =>
    q(
      tx,
      "select status, format, bytes, error_code, object_path from exports where id = $1 and owner_id = $2",
      [id, u.id],
    ),
  );
  const e = r.rows[0];
  if (!e) throw new ApiError("NOT_FOUND", "no export");
  // 다운로드 URL은 요청마다 5분 서명(6.4.3, 스토리지 표 exports)
  const downloadUrl =
    e.status === "succeeded" && e.object_path && d.storage
      ? await d.storage.signedUrl("exports", String(e.object_path), 300)
      : null;
  return {
    status: String(e.status),
    format: String(e.format),
    ...(e.bytes !== null && e.bytes !== undefined ? { bytes: Number(e.bytes) } : {}),
    ...(downloadUrl ? { downloadUrl } : {}),
    ...(e.error_code ? { errorCode: String(e.error_code) } : {}),
  };
}
