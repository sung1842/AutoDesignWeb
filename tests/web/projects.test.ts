// GET /api/projects·/api/projects/:id(06장 6.4.3, ASM-123) 단위·통합 테스트(로컬 PG).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { createDbPort, q, type DbPort } from "../../packages/db/src/index.js";
import {
  latestMagicLink,
  seedSimilarSites,
  seedSurveyFixture,
} from "../../packages/db/src/testing/fixtures.js";
import { createLocalAuth } from "../../packages/auth/src/index.js";
import {
  ProjectDetailViewSchema,
  ProjectListViewSchema,
} from "../../packages/api-contract/src/index.js";
import { handle, type Deps } from "../../apps/web/src/server/api.js";
import { requestMagicLink } from "../../apps/web/src/server/auth.js";
import { ROOT, run } from "../acceptance/_support/sh.js";

const DB_URL = "postgres://tastefit_app:tastefit_app@127.0.0.1:54322/tastefit_webproj";
const ENV = { DATABASE_URL_DIRECT: DB_URL, DATABASE_URL_POOLED: DB_URL, STACK_PROFILE: "native" };
const ORIGIN = "http://localhost:3000";
let db: DbPort;
let deps: Deps;

class Jar {
  m = new Map<string, string>();
  take(h: Headers): void {
    for (const sc of h.getSetCookie()) {
      const [kv = "", ...attrs] = sc.split(";");
      const [k = "", v = ""] = kv.split("=");
      if (attrs.some((a) => /max-age=0/i.test(a.trim()))) this.m.delete(k.trim());
      else this.m.set(k.trim(), v.trim());
    }
  }
}
async function call(jar: Jar, method: string, path: string, body?: unknown) {
  const h = new Headers({ origin: ORIGIN });
  if (method !== "GET") h.set("content-type", "application/json");
  if (jar.m.size) h.set("cookie", [...jar.m].map(([k, v]) => `${k}=${v}`).join("; "));
  const res = await handle(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: h,
      redirect: "manual",
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
    deps,
  );
  jar.take(res.headers);
  const t = await res.text();
  return {
    status: res.status,
    body: (t.startsWith("{") ? JSON.parse(t) : {}) as Record<string, unknown>,
  };
}
type View = {
  id: string;
  resultId: string | null;
  question: { seq: number; itemKey: string; items: string[] } | null;
};
async function readyUser(): Promise<{ jar: Jar; resultId: string }> {
  const jar = new Jar();
  let v = (await call(jar, "POST", "/api/surveys", { entry: "landing" })).body as unknown as View;
  while (v.question)
    v = (
      await call(jar, "POST", `/api/surveys/${v.id}/responses`, {
        seq: v.question.seq,
        itemKey: v.question.itemKey,
        shownItemIds: v.question.items,
        answer: "option",
        chosenItemId: v.question.items[0],
        latencyMs: 1500,
        clientTs: new Date().toISOString(),
      })
    ).body as unknown as View;
  const email = `p-${randomBytes(4).toString("hex")}@example.com`;
  await requestMagicLink(deps, { email, next: "/me", turnstileToken: "local-ok" });
  const link = new URL(await latestMagicLink(db, email));
  expect((await call(jar, "GET", `${link.pathname}${link.search}`)).status).toBe(302);
  const items = ["age_14", "terms", "privacy_notice"].map((docType) => ({
    docType,
    docVersion: "2026-11-16",
    agreed: true,
  }));
  expect((await call(jar, "POST", "/api/consents", { items })).status).toBe(204);
  return { jar, resultId: v.resultId ?? "" };
}
const newProject = async (jar: Jar, resultId: string, name: string) =>
  String(
    (
      await call(jar, "POST", "/api/projects", {
        resultId,
        purpose: "local_business",
        brand: {
          name,
          description: "망원동에서 매일 아침 굽는 사워도우 빵집",
          primaryAction: "reserve",
        },
        useSampleContent: false,
      })
    ).body.projectId,
  );

beforeAll(async () => {
  expect((await run("pnpm", ["-s", "db:native", "up"], ROOT)).code).toBe(0);
  expect((await run("pnpm", ["-s", "db:reset"], ROOT, ENV)).code).toBe(0);
  expect((await run("pnpm", ["-s", "db:seed"], ROOT, ENV)).code).toBe(0);
  db = createDbPort(DB_URL);
  await seedSurveyFixture(db);
  await seedSimilarSites(db);
  deps = {
    db,
    webOrigin: ORIGIN,
    auth: createLocalAuth({ db, secret: randomBytes(32).toString("base64url"), webOrigin: ORIGIN }),
  };
}, 120_000);
afterAll(async () => {
  await db?.close();
});

describe("GET /api/projects·/api/projects/:id", () => {
  it("비로그인 401, 목록은 본인 것만 최신순, activeJobId는 queued·running 잡", async () => {
    expect((await call(new Jar(), "GET", "/api/projects")).status).toBe(401);
    const a = await readyUser();
    const b = await readyUser();
    const p1 = await newProject(a.jar, a.resultId, "온결 베이커리");
    const p2 = await newProject(a.jar, a.resultId, "새벽 제빵소");
    await newProject(b.jar, b.resultId, "남의 가게");
    const owner = (
      await db.withService((tx) => q(tx, "select owner_id from projects where id = $1", [p1]))
    ).rows[0]?.owner_id;
    const job = (
      await db.withService((tx) =>
        q(
          tx,
          `insert into generation_jobs (project_id, owner_id, kind, job_seed, status, phase, idempotency_key, request_id, config_snapshot)
           values ($1, $2, 'initial', 7, 'running', 'generating', $3, 'req-test', '{}') returning id`,
          [p1, owner, `k_${randomUUID()}`],
        ),
      )
    ).rows[0]?.id as string;
    const list = await call(a.jar, "GET", "/api/projects");
    expect(list.status).toBe(200);
    const v = ProjectListViewSchema.parse(list.body);
    expect(v.items.map((i) => i.projectId)).toEqual([p2, p1]);
    expect(v.items[1]?.activeJobId).toBe(job);
    expect(v.items[1]?.activeJobPhase).toBe("generating");
    expect(v.items[0]?.activeJobId).toBeNull();
    expect(v.nextCursor).toBeNull();

    const d = await call(a.jar, "GET", `/api/projects/${p1}`);
    expect(d.status).toBe(200);
    const dv = ProjectDetailViewSchema.parse(d.body);
    expect(dv.activeJobId).toBe(job);
    expect(dv.jobs.map((j) => j.jobId)).toEqual([job]);
    expect(dv.project.title).toBe("온결 베이커리");
    // 남의 것·없는 것·형식 오류 모두 404
    expect((await call(b.jar, "GET", `/api/projects/${p1}`)).status).toBe(404);
    expect((await call(a.jar, "GET", `/api/projects/${randomUUID()}`)).status).toBe(404);
    expect((await call(a.jar, "GET", "/api/projects/nope")).status).toBe(404);
    expect((await call(a.jar, "GET", "/api/projects?cursor=xx")).status).toBe(400);
  });
});
