// M6 수용 테스트: S09 편집기 상태·속성(01장 1.8.3~1.8.6, 04장 4.15, 07장 TC-D-05).
// AC-01-35 연속 수치 0 · AC-01-37 undo 50회 → 원본 해시 · AC-01-38 1,000 시퀀스 대비 AA · AC-01-39 편집 중 LLM 호출 0(llm_calls 행 수).
// 조작 시퀀스는 편집기가 내놓는 선택지(editOptions, 비활성 제외)에서 시드 고정 PRNG로 뽑는다(ASM-157).
// AC-01-39는 실행 시 호출 수(llm_calls)와 편집 계산 모듈의 import 그래프로 본다. 화면 파일은 공용 의존 묶음(server/next appDeps)을
// 거쳐 @tastefit/llm 모듈에 정적으로 닿으므로 그래프 검사 대상에서 뺀다(ASM-157).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { loadDesignData, standardTree } from "../../../packages/design-spec/src/index.js";
import type { DesignSpec } from "../../../packages/design-spec/src/index.js";
import { EditStateSchema, PURPOSES } from "../../../packages/api-contract/src/index.js";
import type { EditState } from "../../../packages/api-contract/src/index.js";
import {
  initModel,
  pushOp,
  stateKey,
  toEditState,
  undo,
  type EditModel,
  type EditOrig,
  type OpInput,
} from "../../../apps/web/src/lib/editor-state.js";
import { applyEdit, tokenContrast } from "../../../apps/web/src/server/edit.js";
import { editOptions, type EditOptions } from "../../../apps/web/src/server/edit-options.js";
import { ROOT } from "../_support/sh.js";
import { openPipe, VARIANTS, type Jar, type Pipe } from "../_support/pipe.js";

const data = loadDesignData(ROOT);
const TYPES = [...new Set(data.presets.map((p) => p.typeId))].sort();
const CASES = TYPES.flatMap((t) => PURPOSES.map((p) => [t, p] as const));

/** 시드 고정 PRNG(mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;

/** 편집기(editor.tsx origOf)와 같은 v1 값. */
function origOf(o: EditOptions): EditOrig {
  return {
    l2: o.original,
    order: o.sections.map((s) => s.id),
    variants: Object.fromEntries(o.sections.map((s) => [s.id, s.variant])),
    texts: Object.fromEntries(o.texts.map((x) => [x.path, x.value])),
    images: Object.fromEntries(o.images.map((x) => [x.path, x.current])),
  };
}

/** 편집기가 한 번에 낼 수 있는 조작 1개(비활성 스텝·숨김 불가 섹션 제외). */
function randomOp(r: () => number, o: EditOptions, m: EditModel): OpInput {
  const kinds = ["step", "pairing", "palette", "order", "hide", "variant", "text", "image"];
  for (;;) {
    const k = pick(r, kinds);
    if (k === "step") {
      const key = pick(r, Object.keys(o.steps) as (keyof EditOptions["steps"])[]);
      const ok = o.steps[key].filter((s) => !s.disabled);
      if (ok.length) return { kind: "step", path: key, after: pick(r, ok).value };
    } else if (k === "pairing" && o.pairings.length) {
      return { kind: "candidate", path: "type.pairing_id", after: pick(r, o.pairings).id };
    } else if (k === "palette" && o.palettes.length) {
      return { kind: "candidate", path: "color.palette_id", after: pick(r, o.palettes).id };
    } else if (k === "order" && o.sections[1] !== undefined) {
      const ord = [...(toEditState(m).sections.order ?? o.sections.map((s) => s.id))];
      const i = Math.floor(r() * (ord.length - 1));
      [ord[i], ord[i + 1]] = [ord[i + 1] as string, ord[i] as string];
      return { kind: "section_order", path: "sections.order", after: ord };
    } else if (k === "hide") {
      const hs = o.sections.filter((s) => s.hideable);
      if (hs.length)
        return {
          kind: "section_hide",
          path: `sections[${pick(r, hs).id}].hidden`,
          after: r() < 0.5,
        };
    } else if (k === "variant") {
      const vs = o.sections.filter((s) => s.variants.length > 1);
      if (vs.length) {
        const s = pick(r, vs);
        const v = pick(r, s.variants) as unknown;
        const id = typeof v === "string" ? v : String((v as { id: string }).id);
        return { kind: "candidate", path: `sections[${s.id}].variant`, after: id };
      }
    } else if (k === "text" && o.texts.length) {
      const t = pick(r, o.texts);
      return {
        kind: "text",
        path: t.path,
        after: `${t.value.slice(0, 20)} ${Math.floor(r() * 99)}`,
      };
    } else if (k === "image") {
      const im = o.images.filter((i) => i.candidates.length);
      if (im.length) {
        const i = pick(r, im);
        return { kind: "candidate", path: i.path, after: pick(r, i.candidates) };
      }
    }
  }
}

let seq = 0;
const ts = (): string => new Date(Date.UTC(2026, 11, 1, 0, 0, seq++)).toISOString();

describe("AC-01-35 · AC-01-37 편집 상태(01장 1.8.6)", () => {
  const numbersOf = (x: unknown, path: string, out: [string, number][] = []) => {
    if (typeof x === "number") out.push([path, x]);
    else if (Array.isArray(x)) x.forEach((v, i) => numbersOf(v, `${path}[${i}]`, out));
    else if (x && typeof x === "object")
      for (const [k, v] of Object.entries(x)) numbersOf(v, `${path}.${k}`, out);
    return out;
  };

  it("AC-01-35 무작위 조작 시퀀스의 저장 EditState: 스키마 통과, 수치는 정수 인덱스(depth.shadow_level)뿐 — 연속 수치 필드 0", () => {
    for (const [t, p] of CASES) {
      const { spec, tree } = standardTree(t, p, data);
      const o = editOptions(spec as DesignSpec, tree, data);
      const r = rng(0x135 + seq);
      let m = initModel(origOf(o));
      m = Array.from({ length: 60 }).reduce<EditModel>(
        (acc) => pushOp(acc, randomOp(r, o, acc), randomUUID(), ts()),
        m,
      );
      const es = toEditState(m);
      expect(EditStateSchema.safeParse(es).success, `${t}·${p}`).toBe(true);
      const nums = numbersOf({ ...es, ops: undefined }, "$");
      for (const [path, v] of nums) {
        expect(Number.isInteger(v), `${t}·${p} ${path}=${v}`).toBe(true);
        expect(path, `${t}·${p}`).toBe("$.l2.depth.shadow_level");
      }
      for (const op of es.ops)
        for (const v of [op.before, op.after])
          if (typeof v === "number") expect(Number.isInteger(v), `${op.path}`).toBe(true);
    }
  });

  it("AC-01-37 undo 50회 → 생성 원본: 상태 해시·적용 결과(tokens·layout_tree) 해시가 원본과 같다(TC-D-05)", () => {
    for (const [t, p] of CASES) {
      const { spec, tree } = standardTree(t, p, data);
      const s = spec as DesignSpec;
      const o = editOptions(s, tree, data);
      const orig = origOf(o);
      const r = rng(0x137 + seq);
      let m = initModel(orig);
      const k0 = stateKey(toEditState(m));
      const v1 = { tokens: s.tokens, layout_tree: tree };
      const a0 = applyEdit(s, v1, toEditState(m), { name: "" });
      // 50개를 넘게 쌓아도 히스토리는 최근 50 → 처음 50개 조작만 쌓고 되돌린다
      for (let i = 0; i < 50; i += 1) m = pushOp(m, randomOp(r, o, m), randomUUID(), ts());
      expect(m.ops.length, `${t}·${p}`).toBeLessThanOrEqual(50);
      for (let i = 0; i < 50; i += 1) m = undo(m);
      const es = toEditState(m);
      expect(stateKey(es), `${t}·${p}`).toBe(k0);
      const a = applyEdit(s, v1, es, { name: "" });
      expect(JSON.stringify(a.tokens), `${t}·${p} tokens`).toBe(JSON.stringify(a0.tokens));
      expect(JSON.stringify(a.tree), `${t}·${p} tree`).toBe(JSON.stringify(a0.tree));
    }
  });
});

describe("AC-01-38 속성 기반: 1,000 조작 시퀀스 → 저장 상태 텍스트 대비 AA", () => {
  it("AC-01-38 편집기 선택지만으로 만든 1,000 시퀀스(유형×용도 순환, 길이 1~12)의 적용 결과에 G-02 대비 위반·토큰 대비 위반 0", () => {
    const N = 1000;
    const prepared = CASES.map(([t, p]) => {
      const { spec, tree } = standardTree(t, p, data);
      const s = spec as DesignSpec;
      return {
        t,
        p,
        s,
        o: editOptions(s, tree, data),
        v1: { tokens: s.tokens, layout_tree: tree },
      };
    });
    const bad: string[] = [];
    const r = rng(0x138);
    for (const n of Array.from({ length: N }, (_, i) => i)) {
      const c = prepared[n % prepared.length];
      if (!c) continue;
      let m = initModel(origOf(c.o));
      const len = 1 + Math.floor(r() * 12);
      for (let i = 0; i < len; i += 1) m = pushOp(m, randomOp(r, c.o, m), `op-${n}-${i}`, ts());
      const es: EditState = toEditState(m);
      const a = applyEdit(c.s, c.v1, es, { name: "" });
      // 허용 범위 밖(G-12)은 저장이 거부된다 → 저장 상태가 아니다. 편집기 선택지 조합이 G-12면 그것도 결함으로 센다
      const g = a.violations.filter((v) => v.gateId === "G-02" || v.gateId === "G-12");
      const tc = tokenContrast(a.tokens);
      if (g.length || tc.length)
        bad.push(
          `#${n} ${c.t}·${c.p} ${JSON.stringify(es.l2)} → ${[...g.map((v) => `${v.gateId}:${String(v.reason ?? v.value)}`), ...tc].join(",")}`,
        );
    }
    expect(bad.slice(0, 10), `위반 ${bad.length}/${N}`).toEqual([]);
  });
});

/** apps/web 편집 경로의 import 그래프(상대 경로·@tastefit/* 작업 공간 패키지)를 따라간다. */
function importGraph(entries: string[]): Set<string> {
  const seen = new Set<string>();
  const pkgs = new Set<string>();
  const stack = entries.map((e) => resolve(ROOT, e));
  const asFile = (p: string): string | null => {
    for (const c of [p, `${p}.ts`, `${p}.tsx`, join(p, "index.ts")])
      if (existsSync(c) && statSync(c).isFile()) return c;
    const js = p.replace(/\.js$/, "");
    for (const c of [`${js}.ts`, `${js}.tsx`]) if (existsSync(c)) return c;
    return null;
  };
  while (stack.length) {
    const f = stack.pop() as string;
    if (seen.has(f)) continue;
    seen.add(f);
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(
      /(?:import|export)[^"';]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g,
    )) {
      const spec = m[1] ?? m[2] ?? "";
      if (spec.startsWith(".")) {
        const r = asFile(resolve(dirname(f), spec));
        if (r) stack.push(r);
      } else if (spec.startsWith("@/")) {
        const r = asFile(resolve(ROOT, "apps/web/src", spec.slice(2)));
        if (r) stack.push(r);
      } else if (spec.startsWith("@tastefit/")) {
        const name = spec.split("/")[1] ?? "";
        pkgs.add(name);
        const r = asFile(resolve(ROOT, "packages", name, "src/index.ts"));
        if (r) stack.push(r);
      }
    }
  }
  for (const p of pkgs) seen.add(`pkg:${p}`);
  return seen;
}

describe("AC-01-39 편집기 조작 중 LLM 호출 0", () => {
  let P: Pipe;
  let jar: Jar;
  let jobId = "";
  let mockupId = "";

  beforeAll(async () => {
    P = await openPipe("tastefit_m6editor");
    const j = await P.job("ok");
    jar = j.jar;
    jobId = j.jobId;
    let ms = await P.rows("select id, variant from mockups where job_id = $1", [jobId]);
    if (ms.length === 0) {
      // 노출 시안 0(G-08, BLK-008)이면 versions.test와 같이 후보로 시안 행을 만든다(ASM-150)
      for (const [i, v] of VARIANTS.entries()) {
        const c = await P.rows(
          "select id from candidates where job_id = $1 and slot = $2 and origin = 'llm' and schema_valid order by created_at limit 1",
          [jobId, i * 2],
        );
        await P.rows("update candidates set eligible = true where id = $1", [c[0]?.id]);
        await P.rows(
          `insert into mockups (job_id, project_id, owner_id, candidate_id, variant, is_fallback)
           values ($1, $2, $3, $4, $5, false)`,
          [jobId, j.projectId, j.row.owner_id, c[0]?.id, v],
        );
      }
      ms = await P.rows("select id, variant from mockups where job_id = $1", [jobId]);
    }
    mockupId = String(ms.find((m) => m.variant === "v_true")?.id);
  }, 600_000);
  afterAll(async () => {
    await P?.close();
  });

  it("AC-01-39 편집 계산 모듈(편집기 상태·적용/게이트·선택지/미리보기·버전 게이트 잡) import 그래프에 @tastefit/llm 0", () => {
    // 화면·서버 액션 파일은 공용 의존 묶음(appDeps)을 거쳐 모든 패키지에 닿으므로 계산 모듈만 본다(ASM-157)
    const entries = [
      "apps/web/src/lib/editor-state.ts",
      "apps/web/src/server/edit.ts",
      "apps/web/src/server/edit-options.ts",
      "apps/worker/src/jobs/version-gate.ts",
    ];
    for (const e of entries) expect(existsSync(join(ROOT, e)), e).toBe(true);
    const g = importGraph(entries);
    expect(g.has("pkg:llm"), [...g].filter((x) => x.startsWith("pkg:")).join(",")).toBe(false);
  });

  it("AC-01-39 선택·저장 5회(스텝·후보·섹션·텍스트)·422 거부·복원 동안 llm_calls 행 증가 0(MockProvider 호출 카운터 = llm_calls)", async () => {
    const count = async () =>
      Number((await P.rows("select count(*)::int as n from llm_calls", []))[0]?.n ?? 0);
    const n0 = await count();
    const sel = await P.call(jar, "POST", `/api/mockups/${mockupId}/select`);
    expect([200, 201], JSON.stringify(sel.body)).toContain(sel.status);
    const v1 = String(sel.body.versionId);
    const cur = await P.call(jar, "GET", `/api/mockups/${mockupId}`);
    const spec = cur.body;
    expect(cur.status, JSON.stringify(spec).slice(0, 300)).toBe(200);
    const bodies = [
      { l2: { "depth.shadow_level": 0 } },
      { l2: { "space.density": "regular" } },
      { l2: { "color.palette_id": "PAL-T9-0" } }, // 형식 밖 → 400/422
      { texts: {} },
      { sections: {} },
    ];
    let base = v1;
    for (const b of bodies) {
      const r = await P.call(
        jar,
        "POST",
        `/api/mockups/${mockupId}/versions`,
        {
          baseVersionId: base,
          editState: { l2: {}, sections: {}, texts: {}, images: {}, ops: [], ...b },
          trigger: "manual",
        },
        { "idempotency-key": `k_${randomUUID().replace(/-/g, "")}` },
      );
      expect([200, 201, 400, 409, 422], JSON.stringify(r.body)).toContain(r.status);
      if (r.status === 201 && r.body.versionId) base = String(r.body.versionId);
    }
    const rs = await P.call(jar, "POST", `/api/mockups/${mockupId}/restore`, { versionId: v1 });
    expect([200, 201], JSON.stringify(rs.body)).toContain(rs.status);
    expect(await count()).toBe(n0);
  });
});
