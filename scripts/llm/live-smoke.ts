// 실제 공급자 스모크(AD-038): LLM_MODE=live로 생성 잡 1건을 API → 워커(같은 프로세스)로 끝까지 돌리고
// 호출·후보·노출 결과를 요약한다. 외부 네트워크·실제 키를 쓰므로 수용 테스트·verify에 넣지 않는다(사람/소유자 실행 전용).
// 사용: pnpm llm:live-smoke [--purpose saas|portfolio|local_business] [--db tastefit_live]
import { randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { findRepoRoot, withDotenv } from "../../packages/config/src/index.js";
import { createDbPort, q } from "../../packages/db/src/index.js";
import {
  latestMagicLink,
  seedSimilarSites,
  seedSurveyFixture,
} from "../../packages/db/src/testing/fixtures.js";
import { createLocalAuth } from "../../packages/auth/src/index.js";
import { handle, type Deps } from "../../apps/web/src/server/api.js";
import { requestMagicLink } from "../../apps/web/src/server/auth.js";

const ROOT = findRepoRoot();
const arg = (k: string, d: string): string => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? (process.argv[i + 1] ?? d) : d;
};
const dbName = arg("db", "tastefit_live");
const purpose = arg("purpose", "local_business");
const ORIGIN = "http://localhost:3000";

// .env.local의 키를 프로세스 env로(이미 있는 값 우선), 모드는 live 고정
for (const [k, v] of Object.entries(withDotenv(ROOT)))
  if (process.env[k] === undefined) process.env[k] = v;
process.env.LLM_MODE = "live";
if (!process.env.LLM_PRIMARY_API_KEY)
  process.stderr.write("[smoke] LLM_PRIMARY_API_KEY 없음(프록시 시크릿 가정)\n");

const url = `postgres://tastefit_app:tastefit_app@127.0.0.1:54322/${dbName}`;
const ENV = {
  ...process.env,
  DATABASE_URL_DIRECT: url,
  DATABASE_URL_POOLED: url,
  STACK_PROFILE: "native",
};
for (const cmd of [["db:native", "up"], ["db:reset"], ["db:seed"]]) {
  const r = spawnSync("pnpm", ["-s", ...cmd], { cwd: ROOT, env: ENV, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${cmd.join(" ")}: ${r.stdout}${r.stderr}`);
}
process.env.DATABASE_URL_DIRECT = url;
const db = createDbPort(url);
await seedSurveyFixture(db);
await seedSimilarSites(db);
const deps: Deps = {
  db,
  webOrigin: ORIGIN,
  auth: createLocalAuth({ db, secret: randomBytes(32).toString("base64url"), webOrigin: ORIGIN }),
};
const jar = new Map<string, string>();
type Row = Record<string, unknown>;
async function call(
  method: string,
  path: string,
  body?: unknown,
  extra: Record<string, string> = {},
): Promise<{ status: number; body: Row }> {
  const h = new Headers({ origin: ORIGIN, ...extra });
  if (method !== "GET") h.set("content-type", "application/json");
  if (jar.size) h.set("cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; "));
  const res = await handle(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: h,
      redirect: "manual",
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
    deps,
  );
  for (const sc of res.headers.getSetCookie()) {
    const [kv = ""] = sc.split(";");
    const [k = "", v = ""] = kv.split("=");
    jar.set(k.trim(), v.trim());
  }
  const t = await res.text();
  return { status: res.status, body: t.startsWith("{") ? (JSON.parse(t) as Row) : {} };
}
const rows = async (sql: string, p: unknown[]): Promise<Row[]> =>
  (await db.withService((tx) => q(tx, sql, p))).rows;

type View = {
  id: string;
  resultId: string | null;
  question: { seq: number; itemKey: string; items: string[] } | null;
};
let v = (await call("POST", "/api/surveys", { entry: "landing" })).body as unknown as View;
while (v.question)
  v = (
    await call("POST", `/api/surveys/${v.id}/responses`, {
      seq: v.question.seq,
      itemKey: v.question.itemKey,
      shownItemIds: v.question.items,
      answer: "option",
      chosenItemId: v.question.items[0],
      latencyMs: 1500,
      clientTs: new Date().toISOString(),
    })
  ).body as unknown as View;
const addr = `live-${randomBytes(4).toString("hex")}@example.com`;
await requestMagicLink(deps, { email: addr, next: "/me", turnstileToken: "local-ok" });
const link = new URL(await latestMagicLink(db, addr));
await call("GET", `${link.pathname}${link.search}`);
await call("POST", "/api/consents", {
  items: ["age_14", "terms", "privacy_notice"].map((docType) => ({
    docType,
    docVersion: "2026-11-16",
    agreed: true,
  })),
});
const BRANDS: Record<string, Row> = {
  local_business: {
    name: "온결 베이커리",
    description: "망원동에서 매일 아침 굽는 사워도우 빵집",
    primaryAction: "reserve",
    keyPoints: ["매일 아침 굽는 빵", "천연 발효종"],
    brandColor: "#1F2A44",
  },
  saas: {
    name: "노트핏",
    description: "팀 회의록을 자동으로 정리해 주는 협업 도구",
    primaryAction: "signup",
    keyPoints: ["회의 요약 자동화", "할 일 추출"],
    brandColor: "#2B5BD7",
  },
  portfolio: {
    name: "이서진 스튜디오",
    description: "브랜드 아이덴티티와 편집 디자인을 하는 1인 스튜디오",
    primaryAction: "contact",
    keyPoints: ["브랜드 아이덴티티", "편집 디자인"],
    brandColor: "#222222",
  },
};
const p = await call("POST", "/api/projects", {
  resultId: v.resultId,
  purpose,
  brand: BRANDS[purpose],
  useSampleContent: false,
});
if (p.status !== 201) throw new Error(`project ${p.status} ${JSON.stringify(p.body)}`);
const g = await call(
  "POST",
  `/api/projects/${String(p.body.projectId)}/generations`,
  { kind: "initial" },
  { "idempotency-key": `k_${randomUUID()}` },
);
if (g.status !== 202) throw new Error(`generation ${g.status} ${JSON.stringify(g.body)}`);
const jobId = String(g.body.jobId);
const worker = await import("../../apps/worker/src/jobs/generation.js");
const harness = await worker.openPipelineHarness();
const t0 = Date.now();
await worker.runGenerationJob({ db, harness }, jobId);
const job = (
  await rows(
    "select status, phase, n_real, n_fallback, warnings, error_code from generation_jobs where id = $1",
    [jobId],
  )
)[0];
const calls = await rows(
  "select role, call_kind, mode, processor_id, model, status, error_code, is_fallback, tokens_in, tokens_out, cost_usd, latency_ms from llm_calls where job_id = $1 order by started_at",
  [jobId],
);
const cands = await rows(
  "select slot, variant, origin, schema_valid, eligible from candidates where job_id = $1 order by slot, created_at",
  [jobId],
);
const mockups = await rows(
  "select variant, is_fallback from mockups where job_id = $1 order by variant",
  [jobId],
);
const cost = calls.reduce((s, c) => s + Number(c.cost_usd ?? 0), 0);
process.stdout.write(
  `${JSON.stringify({ jobId, seconds: Math.round((Date.now() - t0) / 1000), job, costUsd: Math.round(cost * 1e5) / 1e5, calls, cands, mockups }, null, 1)}\n`,
);
await harness.close();
await db.close();
process.exit(0);
