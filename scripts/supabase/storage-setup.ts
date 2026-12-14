// Supabase Storage 준비·점검(06장 6.6): 버킷 7개 생성(멱등) → 임시 객체 왕복(put·get·멱등 put·list·서명 URL·remove).
// 사용: pnpm supabase:storage-setup  (.env.local의 SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY)
import { randomUUID } from "node:crypto";
import { findRepoRoot, withDotenv } from "../../packages/config/src/index.js";
import { createSupabaseStorage, ensureSupabaseBuckets } from "../../packages/storage/src/index.js";

const env = withDotenv(findRepoRoot());
const url = env.SUPABASE_URL ?? "";
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY ?? "";
if (!url || !serviceKey) {
  process.stderr.write("SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY 필요\n");
  process.exit(1);
}
const made = await ensureSupabaseBuckets({ url, serviceKey });
process.stdout.write(`buckets: 새로 만듦 ${made.length ? made.join(", ") : "없음"}\n`);
const s = createSupabaseStorage({ url, serviceKey, publicOrigin: env.STORAGE_PUBLIC_ORIGIN });
const path = `_healthcheck/${randomUUID()}.txt`;
const body = Buffer.from(`tastefit ${new Date().toISOString()}`);
const a = await s.put("renders", path, body, { contentType: "text/plain" });
const b = await s.put("renders", path, body, { contentType: "text/plain" });
const got = await s.get("renders", path);
const listed = await s.list("renders", "_healthcheck/");
const signed = await s.signedUrl("renders", path, 300);
const fetched = await fetch(signed);
const viaSigned = Buffer.from(await fetched.arrayBuffer());
await s.remove("renders", path);
// 삭제 직후 조회는 CDN 캐시로 잠시 남을 수 있다 → 목록 기준으로 확인
const gone = !(await s.list("renders", "_healthcheck/")).includes(path) ? null : path;
const ok =
  a.written &&
  !b.written &&
  got?.equals(body) === true &&
  listed.includes(path) &&
  fetched.ok &&
  viaSigned.equals(body) &&
  gone === null;
process.stdout.write(
  `roundtrip: put ${a.written} · 멱등 ${!b.written} · get ${got?.equals(body) === true} · list ${listed.includes(path)} · 서명URL ${fetched.status} · remove ${gone === null} → ${ok ? "OK" : "FAIL"}\n`,
);
process.exit(ok ? 0 : 1);
