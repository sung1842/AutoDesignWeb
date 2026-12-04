// M6 내보내기 수용 테스트(9.4.8 ⑤, 04장 4.16, 06장 6.4.3 내보내기 잡, 08장 8.4.4·8.6).
// AC-06-48 · AC-08-18 · AC-08-19 · AC-08-20 · AC-08-21 · AC-08-27(내보내기 스냅샷) · AC-00-10(내보내기 2회 → 채택 1건).
// 시안·버전 준비: versions.test와 같은 픽스처(노출 0이면 후보로 mockups 행). 버전 렌더 게이트는 G-08(BLK-008)로
// 이 환경에서 passed가 될 수 없으므로, 내보내기 검사용으로 v1의 gate_status를 service 연결로 'passed'로 둔다
// (게이트 판정 자체는 versions.test AC-06-41 소관, ASM-143). 미등록 자산 주입 = 워커에 그 자산이 빠진 레지스트리를 넘긴다.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFsStorage, type StoragePort } from "../../../packages/storage/src/index.js";
import { openPipe, VARIANTS, type Jar, type Pipe } from "../_support/pipe.js";

interface RegistryLike {
  items: { asset_id: string; type: string }[];
}
interface ExportMod {
  runExportJob: (
    d: { db: unknown; storage: StoragePort; registry?: RegistryLike },
    exportId: string,
  ) => Promise<"succeeded" | "failed" | "missing">;
}
interface ZipMod {
  readZip: (b: Buffer) => Map<string, Buffer>;
}

const ROOT = join(import.meta.dirname, "../../..");
const REGISTRY = JSON.parse(
  readFileSync(join(ROOT, "packages/assets/registry.json"), "utf8"),
) as RegistryLike;
const FORMATS = ["html_zip", "react_zip", "dtcg_json"] as const;
const COMMON = [
  "README.md",
  "LICENSES.md",
  "CREDITS.md",
  "AI_NOTICE.md",
  "styleguide.html",
  "tokens/tokens.json",
];

let P: Pipe;
let jar: Jar;
let storage: StoragePort;
let W: ExportMod;
let Z: ZipMod;
let mockupId = "";
let versionId = "";
const zips: Record<string, Map<string, Buffer>> = {};

const key = () => `k_${randomUUID().replace(/-/g, "")}`;
const request = (format: string, k = key()) =>
  P.call(
    jar,
    "POST",
    `/api/mockup-versions/${versionId}/exports`,
    { format },
    { "idempotency-key": k },
  );

async function exportOnce(format: string, registry?: RegistryLike) {
  const r = await request(format);
  expect(r.status, JSON.stringify(r.body)).toBe(202);
  const exportId = String(r.body.exportId);
  const st = await W.runExportJob(
    { db: P.db, storage, ...(registry ? { registry } : {}) },
    exportId,
  );
  const row = (
    await P.rows(
      "select status, error_code, object_path, bytes, sha256 from exports where id = $1",
      [exportId],
    )
  )[0];
  return { exportId, st, row };
}

beforeAll(async () => {
  P = await openPipe("tastefit_m6exp");
  storage = createFsStorage({
    root: mkdtempSync(join(tmpdir(), "tf-m6exp-")),
    webOrigin: "http://localhost:3000",
    secret: "m6-export-test-secret-000000000000",
  });
  P.deps.storage = storage;
  W = (await import("../../../apps/worker/src/jobs/export.js")) as unknown as ExportMod;
  Z = (await import("../../../packages/exporter/src/zip.js")) as unknown as ZipMod;
  // 사진이 그려지는 유형으로 고정(AC-08-19 주입 검사 성립, ASM-143): 골든 GS-22(T8, photo-led)의 취향을 주입(ASM-116과 같은 방식)
  const gs = JSON.parse(readFileSync(join(ROOT, "data/golden/GS-22.json"), "utf8")) as {
    persona: { thetaStar: unknown };
    expected: { typeId: string };
  };
  const j = await P.job("ok", {
    seed: 7,
    beforeGenerate: async (projectId) => {
      await P.rows(
        `update projects set taste_snapshot = jsonb_set(jsonb_set(taste_snapshot, '{mu}', $2::jsonb), '{type_id}', to_jsonb($3::text))
         where id = $1`,
        [projectId, JSON.stringify(gs.persona.thetaStar), gs.expected.typeId],
      );
    },
  });
  jar = j.jar;
  let ms = await P.rows("select id, variant from mockups where job_id = $1", [j.jobId]);
  if (ms.length === 0) {
    for (const [i, v] of VARIANTS.entries()) {
      const c = await P.rows(
        "select id from candidates where job_id = $1 and slot = $2 and origin = 'llm' and schema_valid order by created_at limit 1",
        [j.jobId, i * 2],
      );
      await P.rows(
        `insert into mockups (job_id, project_id, owner_id, candidate_id, variant, is_fallback)
         values ($1, $2, $3, $4, $5, false)`,
        [j.jobId, j.projectId, j.row.owner_id, c[0]?.id, v],
      );
    }
    ms = await P.rows("select id, variant from mockups where job_id = $1", [j.jobId]);
  }
  // AC-08-19 주입 검사가 성립하도록 실제 사진이 그려지는 시안을 고른다: 이미지 슬롯이 있는 시안부터 v1을 만들어
  // html_zip을 한 번 만들어 보고 html/assets/images/가 있으면 그 시안을 쓴다(이 탐색 내보내기도 그 시안의 정상 내보내기다).
  const order = await P.rows(
    `select m.id, (c.layout_tree::text like '%tmp_img:%') as has_slot from mockups m
       join candidates c on c.id = m.candidate_id where m.job_id = $1 order by 2 desc, m.variant`,
    [j.jobId],
  );
  for (const m of order) {
    mockupId = String(m.id);
    const s = await P.call(jar, "POST", `/api/mockups/${mockupId}/select`);
    expect([200, 201], JSON.stringify(s.body)).toContain(s.status);
    versionId = String(
      (
        await P.rows("select id from mockup_versions where mockup_id = $1 and version_no = 1", [
          mockupId,
        ])
      )[0]?.id,
    );
    await P.rows("update mockup_versions set gate_status = 'passed' where id = $1", [versionId]);
    const probe = await exportOnce("html_zip");
    if (probe.st !== "succeeded") continue;
    const z = Z.readZip((await storage.get("exports", String(probe.row?.object_path))) as Buffer);
    if ([...z.keys()].some((k) => k.startsWith("html/assets/images/"))) break;
  }
}, 600_000);
afterAll(async () => {
  await P?.close();
});

describe("M6 내보내기(4.16, 8.4.4)", () => {
  const OWN_DIR: Record<string, string | null> = {
    html_zip: "html/index.html",
    react_zip: "react/package.json",
    dtcg_json: null,
  };
  for (const f of FORMATS)
    it(`AC-06-48 정상 ${f}: succeeded, exports 버킷 객체, 공통 파일(AI_NOTICE·LICENSES·CREDITS) 포함`, async () => {
      const { exportId, st, row } = await exportOnce(f);
      expect(st, JSON.stringify(row)).toBe("succeeded");
      expect(row?.status).toBe("succeeded");
      expect(String(row?.object_path)).toMatch(new RegExp(`/${exportId}\\.zip$`));
      const obj = await storage.get("exports", String(row?.object_path));
      expect(obj, "exports 버킷 객체").not.toBeNull();
      expect(obj?.length).toBe(Number(row?.bytes));
      const z = Z.readZip(obj as Buffer);
      zips[f] = z;
      for (const name of COMMON) expect(z.has(name), `${f}: ${name}`).toBe(true);
      expect([...z.keys()].some((k) => k.startsWith("licenses/"))).toBe(true);
      const own = OWN_DIR[f];
      if (own) expect([...z.keys()]).toContain(own);
      const other = FORMATS.filter((x) => x !== f).map((x) => OWN_DIR[x]?.split("/")[0]);
      for (const dir of other)
        if (dir)
          expect(
            [...z.keys()].some((k) => k.startsWith(`${dir}/`)),
            dir,
          ).toBe(false);
      const g = await P.call(jar, "GET", `/api/exports/${exportId}`);
      expect(g.status).toBe(200);
      expect(g.body).toMatchObject({ status: "succeeded", format: f, bytes: Number(row?.bytes) });
      expect(String(g.body.downloadUrl ?? "")).toContain("/api/_storage/");
    });

  it("AC-08-27 내보내기 스냅샷: <head> 첫 줄 HTML 주석·generator 메타·AI_NOTICE·README AI 문구", () => {
    const html = zips.html_zip?.get("html/index.html")?.toString("utf8") ?? "";
    expect(html).toMatch(/<head><!-- Generated with TasteFit \(AI\)\. See AI_NOTICE\.md -->/);
    expect(html).toContain(
      '<meta name="generator" content="TasteFit (AI-generated design draft)">',
    );
    for (const f of FORMATS) {
      const z = zips[f];
      expect(z?.get("AI_NOTICE.md")?.toString("utf8")).toContain("생성형 AI를 이용해");
      expect(z?.get("README.md")?.toString("utf8")).toContain("생성형 AI를 이용해");
    }
  });

  it("AC-04-34 E-14 styleguide: 팔레트 HEX·페어링 ID·radius 계열이 같은 zip tokens.json과 일치, 대비 쌍 표기, 외부 참조 0", () => {
    for (const f of FORMATS) {
      const z = zips[f];
      const sg = z?.get("styleguide.html")?.toString("utf8") ?? "";
      const tok = JSON.parse(z?.get("tokens/tokens.json")?.toString("utf8") ?? "{}") as {
        color: Record<string, { $value: { hex?: string } | string }>;
        $extensions: { "app.tastefit": { l2: Record<string, string> } };
      };
      const l2 = tok.$extensions["app.tastefit"].l2;
      const hexOf = (r: string) => {
        const v = tok.color[r]?.$value;
        return (typeof v === "string" ? v : (v?.hex ?? "")).toUpperCase();
      };
      const palette = ["bg", "surface", "fg", "primary", "accent"].map(hexOf).filter(Boolean);
      expect(sg, f).toContain(`data-palette-hex="${palette.join(",")}"`);
      expect(sg, f).toContain(`data-palette-id="${l2["color.palette_id"]}"`);
      expect(sg, f).toContain(`data-pairing-id="${l2["type.pairing_id"]}"`);
      expect(sg, f).toContain(`data-radius-family="${l2["shape.radius_family"]}"`);
      expect(sg.match(/data-contrast="\d+(\.\d+)?"/g)?.length ?? 0, f).toBeGreaterThan(0);
      expect(sg.match(/(src|href)\s*=\s*["']?(https?:)?\/\//gi) ?? [], f).toEqual([]);
      expect(sg, f).not.toMatch(/\sstyle="/);
      // S-35 사용 컴포넌트 variant×state 샘플(ASM-162): 시안에 쓰인 버튼 variant마다 상태 5개
      const html = z?.get(f === "html_zip" ? "html/index.html" : "")?.toString("utf8") ?? "";
      for (const v of ["primary", "secondary", "ghost"])
        if (f === "html_zip" && html.includes(`tf-button--${v}`))
          expect(sg.match(new RegExp(`data-case="C01\\.${v}\\.`, "g"))?.length ?? 0, v).toBe(5);
      expect(sg, f).toMatch(/<section id="components">[\s\S]*<iframe title="[^"]+" sandbox=""/);
    }
  });

  it("AC-08-21 HTML·CSS·JS·TSX 외부 오리진 URL 0(링크 슬롯 a[href] 제외)", () => {
    for (const f of FORMATS)
      for (const [name, buf] of zips[f] ?? []) {
        if (!/\.(html|css|js|mjs|tsx?|jsx)$/.test(name)) continue;
        const t = buf.toString("utf8").replace(/<a\b[^>]*>/g, "");
        expect(
          t.match(/(src|href|srcset)\s*=\s*["']?(https?:)?\/\//gi) ?? [],
          `${f}:${name}`,
        ).toEqual([]);
        expect(t.match(/url\(\s*["']?(https?:)?\/\//gi) ?? [], `${f}:${name}`).toEqual([]);
        expect(t.match(/@import\s+["']?(https?:)?\/\//gi) ?? [], `${f}:${name}`).toEqual([]);
      }
  });

  it("AC-08-18 LICENSES.md asset_id 집합 = 사용 자산(DOM 수집 + temp 대체 원본·코드 의존성), licenses/에 표의 SPDX 전문 전부", () => {
    // used_assets는 버전 컬럼이 없어(06장 DDL) 내보내기 잡이 컴파일 결과에서 만든다(ASM-143). 기대 집합은 내보낸 html에서 따로 수집한다.
    const html = zips.html_zip?.get("html/index.html")?.toString("utf8") ?? "";
    const css = zips.html_zip?.get("html/styles.css")?.toString("utf8") ?? "";
    const reg = REGISTRY.items as {
      asset_id: string;
      type: string;
      meta: Record<string, unknown>;
    }[];
    const dom = new Set<string>();
    for (const m of css.matchAll(/@font-face \{ font-family: "([^"]+)"; src: url\(/g)) {
      const a = reg.find(
        (x) => x.type === "font" && (x.meta.subsetFamily === m[1] || x.meta.family === m[1]),
      );
      expect(a, `font ${m[1]}`).toBeTruthy();
      if (a) dom.add(a.asset_id);
    }
    for (const m of html.matchAll(/data-icon-set="([^"]+)"/g)) dom.add(`tmp_icon-set:${m[1]}`);
    for (const k of zips.html_zip?.keys() ?? []) {
      if (!k.startsWith("html/assets/images/")) continue;
      const a = reg.find(
        (x) => x.meta.path === `data/images/${k.slice("html/assets/images/".length)}`,
      );
      expect(a, `image ${k}`).toBeTruthy();
      if (a) dom.add(a.asset_id);
    }
    expect(dom.size).toBeGreaterThan(0);
    for (const f of FORMATS) {
      const z = zips[f];
      const md = z?.get("LICENSES.md")?.toString("utf8") ?? "";
      // 열: | 구분 | asset_id | 이름 | 버전 | 라이선스 | 상업 이용 | 출처 | 전문 |
      const cells = md
        .split("\n")
        .filter((l) => /^\| (font|icon_set|image|texture|code_lib) \|/.test(l))
        .map((l) => l.split("|").map((c) => c.trim()));
      const ids = new Set(cells.map((c) => (c[2] ?? "").replace(/`/g, "")));
      for (const id of dom) expect(ids.has(id), `${f}: ${id} 누락`).toBe(true);
      for (const id of ids)
        expect(
          dom.has(id) || /^tmp_font:noto-/.test(id) || id.startsWith("tmp_code-lib:"),
          `${f}: ${id} 초과`,
        ).toBe(true);
      if (f === "react_zip")
        for (const lib of ["next", "react", "tailwindcss"])
          expect(ids.has(`tmp_code-lib:${lib}`), lib).toBe(true);
      for (const c of cells)
        expect(z?.has(`licenses/${c[5]}.txt`), `${f}: licenses/${c[5]}.txt`).toBe(true);
    }
  });

  it("AC-08-20 같은 used_assets로 두 번 만든 LICENSES.md는 생성 일시 줄 외 바이트 동일", async () => {
    const { row } = await exportOnce("html_zip");
    const z = Z.readZip((await storage.get("exports", String(row?.object_path))) as Buffer);
    const strip = (b?: Buffer) =>
      (b?.toString("utf8") ?? "")
        .split("\n")
        .filter((l) => !l.startsWith("<!-- generated:"))
        .join("\n");
    expect(strip(z.get("LICENSES.md"))).toBe(strip(zips.html_zip?.get("LICENSES.md")));
    expect(strip(z.get("LICENSES.md")).length).toBeGreaterThan(50);
  });

  it("AC-00-10 같은 시안 두 번 이상 내보내도 mockup_adopted 1건, adopted_via='export'", async () => {
    const ev = await P.rows(
      "select props from events where name = 'mockup_adopted' and props->>'mockup_id' = $1",
      [mockupId],
    );
    expect(ev.length).toBe(1);
    expect(ev[0]?.props).toMatchObject({ mockup_id: mockupId, via: "export" });
    const m = await P.rows("select adopted_via, adopted_at from mockups where id = $1", [mockupId]);
    expect(m[0]?.adopted_via).toBe("export");
    // export_complete 수 = 성공한 내보내기 행 수(2회 이상), 채택은 그중 처음 1회만
    const ok = await P.rows(
      "select count(*)::int as n from exports where version_id = $1 and status = 'succeeded'",
      [versionId],
    );
    const done = await P.rows(
      "select count(*)::int as n from events where name = 'export_complete' and props->>'mockup_id' = $1",
      [mockupId],
    );
    expect(Number(ok[0]?.n)).toBeGreaterThan(1);
    expect(Number(done[0]?.n)).toBe(Number(ok[0]?.n));
  });

  it("AC-08-19·AC-06-48 레지스트리 미등록 이미지 → failed/EXPORT_LICENSE_MISSING, 객체 0", async () => {
    const imgs = [...(zips.html_zip?.keys() ?? [])].filter((k) =>
      k.startsWith("html/assets/images/"),
    );
    expect(imgs.length, "픽스처 시안에 이미지가 있어야 주입 검사가 성립").toBeGreaterThan(0);
    const reg = {
      ...REGISTRY,
      items: REGISTRY.items.filter((a) => a.type !== "image" && a.type !== "texture"),
    };
    const before = await storage.list("exports");
    const { st, row } = await exportOnce("html_zip", reg);
    expect(st).toBe("failed");
    expect(row).toMatchObject({
      status: "failed",
      error_code: "EXPORT_LICENSE_MISSING",
      object_path: null,
    });
    expect((await storage.list("exports")).length).toBe(before.length);
    const ev = await P.rows(
      "select props from events where name = 'export_failed' and props->>'mockup_id' = $1",
      [mockupId],
    );
    expect(
      ev.some((e) => (e.props as { error_code?: string }).error_code === "EXPORT_LICENSE_MISSING"),
    ).toBe(true);
  });
});
