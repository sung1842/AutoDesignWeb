// StoragePort(06장 6.13.1): put·get·remove·list·signedUrl·publicUrl. 드라이버 fs(local 전용)·supabase.
// fs: `<root>/<bucket>/<path>`(기본 /tmp/tastefit-storage), 서명 URL = `${webOrigin}/api/_storage/<bucket>/<path>?exp&sig`(HMAC),
// publicUrl = `${webOrigin}/api/_storage/public/<bucket>/<path>`(public 버킷만).
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";

export const PACKAGE_NAME = "@tastefit/storage";

/** 06장 Storage 버킷 표의 public 버킷. */
export const PUBLIC_BUCKETS: ReadonlySet<string> = new Set(["survey-assets"]);

export interface PutResult {
  /** 같은 바이트가 이미 있어 쓰지 않았으면 false(멱등 업로드). */
  written: boolean;
  sha256: string;
  bytes: number;
}
export interface StoragePort {
  put(bucket: string, path: string, body: Buffer, o?: { contentType?: string }): Promise<PutResult>;
  get(bucket: string, path: string): Promise<Buffer | null>;
  remove(bucket: string, path: string): Promise<void>;
  list(bucket: string, prefix?: string): Promise<string[]>;
  signedUrl(bucket: string, path: string, ttlSec: number): Promise<string>;
  publicUrl(bucket: string, path: string): string;
}

export const sha256Hex = (b: Buffer): string => createHash("sha256").update(b).digest("hex");

export interface FsStorageOptions {
  root?: string;
  webOrigin: string;
  /** 서명 URL HMAC 키(LOCAL_JWT_SECRET). */
  secret: string;
  now?: () => number;
}
export const FS_DEFAULT_ROOT = join(tmpdir(), "tastefit-storage");
const SEG = /^[A-Za-z0-9._-]+$/;

function safe(root: string, bucket: string, path: string): string {
  if (!SEG.test(bucket)) throw new Error(`storage: 버킷 이름 ${bucket}`);
  const segs = path.split("/");
  if (!path || segs.some((s) => !SEG.test(s) || s === "." || s === ".."))
    throw new Error(`storage: 경로 ${path}`);
  const p = resolve(root, bucket, ...segs);
  if (!p.startsWith(resolve(root, bucket) + sep)) throw new Error(`storage: 경로 이탈 ${path}`);
  return p;
}

const sigOf = (secret: string, bucket: string, path: string, exp: number): string =>
  createHmac("sha256", secret).update(`${bucket}/${path}:${exp}`).digest("base64url");

/** fs 드라이버 서명 검증(`/api/_storage/*` 라우트용). */
export function verifyFsSignature(
  secret: string,
  bucket: string,
  path: string,
  exp: number,
  sig: string,
  nowSec: number,
): boolean {
  if (!Number.isFinite(exp) || exp < nowSec) return false;
  const a = Buffer.from(sigOf(secret, bucket, path, exp));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createFsStorage(o: FsStorageOptions): StoragePort {
  const root = o.root ?? FS_DEFAULT_ROOT;
  const now = o.now ?? Date.now;
  const origin = o.webOrigin.replace(/\/$/, "");
  return {
    async put(bucket, path, body) {
      const f = safe(root, bucket, path);
      const sha = sha256Hex(body);
      if (existsSync(f) && sha256Hex(readFileSync(f)) === sha)
        return { written: false, sha256: sha, bytes: body.length };
      mkdirSync(dirname(f), { recursive: true });
      writeFileSync(f, body);
      return { written: true, sha256: sha, bytes: body.length };
    },
    async get(bucket, path) {
      const f = safe(root, bucket, path);
      return existsSync(f) ? readFileSync(f) : null;
    },
    async remove(bucket, path) {
      rmSync(safe(root, bucket, path), { force: true });
    },
    async list(bucket, prefix = "") {
      if (!SEG.test(bucket)) throw new Error(`storage: 버킷 이름 ${bucket}`);
      const base = join(root, bucket);
      const out: string[] = [];
      const walk = (d: string): void => {
        if (!existsSync(d)) return;
        for (const n of readdirSync(d)) {
          const p = join(d, n);
          if (statSync(p).isDirectory()) walk(p);
          else out.push(relative(base, p).split(sep).join("/"));
        }
      };
      walk(base);
      return out.filter((p) => p.startsWith(prefix)).sort();
    },
    async signedUrl(bucket, path, ttlSec) {
      safe(root, bucket, path);
      const exp = Math.floor(now() / 1000) + ttlSec;
      return `${origin}/api/_storage/${bucket}/${path}?exp=${exp}&sig=${sigOf(o.secret, bucket, path, exp)}`;
    },
    publicUrl(bucket, path) {
      if (!PUBLIC_BUCKETS.has(bucket)) throw new Error(`storage: ${bucket}는 public 버킷 아님`);
      safe(root, bucket, path);
      return `${origin}/api/_storage/public/${bucket}/${path}`;
    },
  };
}

// ---------------- supabase 드라이버(06장 6.6·6.13.1) ----------------
// Storage REST(service role 키, 서버 전용). 브라우저는 Storage API를 직접 부르지 않는다(P8).
// put은 같은 바이트면 쓰지 않는다(fs와 같은 멱등 계약: 기존 객체 sha256 비교).

/** 06장 6.6 버킷 표(이름 → public 여부). `storage:buckets`가 이 표로 버킷을 만든다. */
export const BUCKETS: Readonly<Record<string, boolean>> = {
  "survey-assets": true,
  renders: false,
  exports: false,
  "ref-screenshots": false,
  "llm-payloads": false,
  "eval-artifacts": false,
  "abuse-evidence": false,
};

export interface SupabaseStorageOptions {
  /** SUPABASE_URL(https://<ref>.supabase.co) */
  url: string;
  /** SUPABASE_SERVICE_ROLE_KEY */
  serviceKey: string;
  /** STORAGE_PUBLIC_ORIGIN(없으면 url). public 객체 URL 오리진. */
  publicOrigin?: string;
  fetch?: typeof fetch;
}

const encPath = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

export function createSupabaseStorage(o: SupabaseStorageOptions): StoragePort {
  const base = o.url.replace(/\/$/, "");
  const api = `${base}/storage/v1`;
  const pub = (o.publicOrigin ?? base).replace(/\/$/, "");
  const f = o.fetch ?? globalThis.fetch;
  const auth = { authorization: `Bearer ${o.serviceKey}`, apikey: o.serviceKey };
  const check = (bucket: string, path: string): void => {
    safe("/x", bucket, path);
  };
  const fail = async (what: string, r: Response): Promise<never> => {
    throw new Error(`storage(supabase): ${what} ${r.status} ${(await r.text()).slice(0, 200)}`);
  };
  const get = async (bucket: string, path: string): Promise<Buffer | null> => {
    check(bucket, path);
    const r = await f(`${api}/object/authenticated/${bucket}/${encPath(path)}`, { headers: auth });
    // 없는 객체: Storage API는 400(not_found) 또는 404
    if (r.status === 404 || r.status === 400) return null;
    if (!r.ok) return fail(`get ${bucket}/${path}`, r);
    return Buffer.from(await r.arrayBuffer());
  };
  return {
    async put(bucket, path, body, opt = {}) {
      check(bucket, path);
      const sha = sha256Hex(body);
      const cur = await get(bucket, path);
      if (cur && sha256Hex(cur) === sha) return { written: false, sha256: sha, bytes: body.length };
      const r = await f(`${api}/object/${bucket}/${encPath(path)}`, {
        method: "POST",
        headers: {
          ...auth,
          "content-type": opt.contentType ?? "application/octet-stream",
          "x-upsert": "true",
          // public 자극물은 내용 해시가 경로에 있어 불변(6.13.2 Cache-Control)
          ...(PUBLIC_BUCKETS.has(bucket) ? { "cache-control": "max-age=31536000" } : {}),
        },
        body: new Uint8Array(body),
      });
      if (!r.ok) return fail(`put ${bucket}/${path}`, r);
      return { written: true, sha256: sha, bytes: body.length };
    },
    get,
    async remove(bucket, path) {
      check(bucket, path);
      const r = await f(`${api}/object/${bucket}`, {
        method: "DELETE",
        headers: { ...auth, "content-type": "application/json" },
        body: JSON.stringify({ prefixes: [path] }),
      });
      if (!r.ok && r.status !== 404) await fail(`remove ${bucket}/${path}`, r);
    },
    async list(bucket, prefix = "") {
      if (!SEG.test(bucket)) throw new Error(`storage: 버킷 이름 ${bucket}`);
      // Storage list는 폴더 단위 → 하위 폴더를 따라 내려가며 파일 경로를 모은다
      const out: string[] = [];
      // 한 번에 받을 목록 항목 수(Storage API 상한 이하)
      const PAGE = 256;
      const walk = async (dir: string): Promise<void> => {
        for (let offset = 0; ; offset += PAGE) {
          const r = await f(`${api}/object/list/${bucket}`, {
            method: "POST",
            headers: { ...auth, "content-type": "application/json" },
            body: JSON.stringify({
              prefix: dir,
              limit: PAGE,
              offset,
              sortBy: { column: "name", order: "asc" },
            }),
          });
          if (!r.ok) return fail(`list ${bucket}/${dir}`, r);
          const items = (await r.json()) as { name: string; id: string | null }[];
          for (const it of items) {
            const p = dir ? `${dir}/${it.name}` : it.name;
            if (it.id === null) await walk(p);
            else out.push(p);
          }
          if (items.length < PAGE) return;
        }
      };
      await walk("");
      return out.filter((p) => p.startsWith(prefix)).sort();
    },
    async signedUrl(bucket, path, ttlSec) {
      check(bucket, path);
      const r = await f(`${api}/object/sign/${bucket}/${encPath(path)}`, {
        method: "POST",
        headers: { ...auth, "content-type": "application/json" },
        body: JSON.stringify({ expiresIn: ttlSec }),
      });
      if (!r.ok) return fail(`sign ${bucket}/${path}`, r);
      const j = (await r.json()) as { signedURL?: string; signedUrl?: string };
      const rel = j.signedURL ?? j.signedUrl ?? "";
      return rel.startsWith("http") ? rel : `${api}${rel.startsWith("/") ? "" : "/"}${rel}`;
    },
    publicUrl(bucket, path) {
      if (!PUBLIC_BUCKETS.has(bucket)) throw new Error(`storage: ${bucket}는 public 버킷 아님`);
      check(bucket, path);
      return `${pub}/storage/v1/object/public/${bucket}/${encPath(path)}`;
    },
  };
}

/** 06장 6.6 버킷을 만든다(있으면 public 여부만 맞춘다). 반환 = 만든 버킷 이름. */
export async function ensureSupabaseBuckets(
  o: Pick<SupabaseStorageOptions, "url" | "serviceKey" | "fetch">,
): Promise<string[]> {
  const api = `${o.url.replace(/\/$/, "")}/storage/v1`;
  const f = o.fetch ?? globalThis.fetch;
  const h = {
    authorization: `Bearer ${o.serviceKey}`,
    apikey: o.serviceKey,
    "content-type": "application/json",
  };
  const r = await f(`${api}/bucket`, { headers: h });
  if (!r.ok) throw new Error(`storage(supabase): bucket list ${r.status}`);
  const have = new Map(
    ((await r.json()) as { id: string; public: boolean }[]).map((b) => [b.id, b.public]),
  );
  const made: string[] = [];
  for (const [id, isPublic] of Object.entries(BUCKETS)) {
    if (!have.has(id)) {
      const c = await f(`${api}/bucket`, {
        method: "POST",
        headers: h,
        body: JSON.stringify({ id, name: id, public: isPublic }),
      });
      if (!c.ok)
        throw new Error(
          `storage(supabase): bucket ${id} ${c.status} ${(await c.text()).slice(0, 200)}`,
        );
      made.push(id);
    } else if (have.get(id) !== isPublic) {
      const u = await f(`${api}/bucket/${id}`, {
        method: "PUT",
        headers: h,
        body: JSON.stringify({ id, public: isPublic }),
      });
      if (!u.ok) throw new Error(`storage(supabase): bucket ${id} update ${u.status}`);
    }
  }
  return made;
}

/** env(STORAGE_DRIVER)로 StoragePort를 고른다: supabase | fs(local 전용) | 없음(null). */
export function storageFromEnv(
  v: Readonly<Record<string, string | undefined>>,
  o: { fsRoot?: string } = {},
): StoragePort | null {
  const driver = v.STORAGE_DRIVER ?? "fs";
  if (driver === "supabase") {
    if (!v.SUPABASE_URL || !v.SUPABASE_SERVICE_ROLE_KEY) return null;
    return createSupabaseStorage({
      url: v.SUPABASE_URL,
      serviceKey: v.SUPABASE_SERVICE_ROLE_KEY,
      ...(v.STORAGE_PUBLIC_ORIGIN ? { publicOrigin: v.STORAGE_PUBLIC_ORIGIN } : {}),
    });
  }
  if (driver === "fs" && (v.APP_ENV ?? "local") === "local")
    return createFsStorage({
      ...(o.fsRoot ? { root: o.fsRoot } : {}),
      webOrigin: v.WEB_ORIGIN ?? "http://localhost:3000",
      secret: v.LOCAL_JWT_SECRET ?? "",
    });
  return null;
}
