// supabase StoragePort 단위 테스트(AD-039): 가짜 fetch로 요청 경로·멱등·공개 URL만 본다(외부 네트워크 없음).
import { describe, expect, it } from "vitest";
import { createSupabaseStorage, storageFromEnv } from "./index.js";

type Call = { url: string; method: string };
function fake(store: Map<string, Buffer>): { f: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    calls.push({ url, method });
    const m = /\/storage\/v1\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/.exec(url);
    if (method === "GET" && m) {
      const b = store.get(`${m[1]}/${decodeURIComponent(m[2] ?? "")}`);
      return b
        ? new Response(new Uint8Array(b))
        : new Response(JSON.stringify({ error: "not_found" }), { status: 400 });
    }
    if (method === "POST" && m && !url.includes("/sign/") && !url.includes("/list/")) {
      store.set(`${m[1]}/${decodeURIComponent(m[2] ?? "")}`, Buffer.from(init.body as Uint8Array));
      return new Response("{}");
    }
    if (url.includes("/object/sign/"))
      return new Response(JSON.stringify({ signedURL: "/object/sign/renders/a.png?token=t" }));
    return new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe("supabase storage 드라이버", () => {
  const url = "https://ref.supabase.co";
  it("put 멱등·get·서명 URL 절대 경로", async () => {
    const store = new Map<string, Buffer>();
    const { f, calls } = fake(store);
    const s = createSupabaseStorage({ url, serviceKey: "k", fetch: f });
    const b = Buffer.from("hello");
    expect((await s.put("renders", "u/a.png", b)).written).toBe(true);
    expect((await s.put("renders", "u/a.png", b)).written).toBe(false);
    expect((await s.get("renders", "u/a.png"))?.equals(b)).toBe(true);
    expect(await s.get("renders", "u/none.png")).toBeNull();
    expect(await s.signedUrl("renders", "u/a.png", 300)).toBe(
      `${url}/storage/v1/object/sign/renders/a.png?token=t`,
    );
    expect(
      calls.filter((c) => c.method === "POST" && c.url.includes("/object/renders/")),
    ).toHaveLength(1);
  });
  it("publicUrl은 public 버킷만, 경로 이탈 거부", () => {
    const s = createSupabaseStorage({ url, serviceKey: "k", publicOrigin: "https://cdn.example" });
    expect(s.publicUrl("survey-assets", "v/a.webp")).toBe(
      "https://cdn.example/storage/v1/object/public/survey-assets/v/a.webp",
    );
    expect(() => s.publicUrl("renders", "a.png")).toThrow();
    expect(() => s.publicUrl("survey-assets", "../x")).toThrow();
  });
  it("storageFromEnv: supabase·fs(local)·prod fs 거부", () => {
    expect(storageFromEnv({ STORAGE_DRIVER: "supabase" })).toBeNull();
    expect(
      storageFromEnv({
        STORAGE_DRIVER: "supabase",
        SUPABASE_URL: url,
        SUPABASE_SERVICE_ROLE_KEY: "k",
      }),
    ).not.toBeNull();
    expect(
      storageFromEnv({ STORAGE_DRIVER: "fs", APP_ENV: "local", LOCAL_JWT_SECRET: "x" }),
    ).not.toBeNull();
    expect(storageFromEnv({ STORAGE_DRIVER: "fs", APP_ENV: "prod" })).toBeNull();
  });
});
