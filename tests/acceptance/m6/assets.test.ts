// M6 수용 테스트: 자산·라이선스·근거 없는 사실(08장 8.4·8.6, 04장 4.10.6 G-11·4.13 AIL-21, 07장 G6).
// AC-08-17 렌더 DOM 자산 = 레지스트리 commercial_use · AC-08-22 RFN 서브셋 실패 · AC-08-23 asset-license-verify 모드 · AC-08-28 골든 카피.
// 계약(함수 이름·폴백 서체 판정·골든 실행 방식)은 ASSUMPTIONS ASM-158.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadDesignData, standardTree } from "../../../packages/design-spec/src/index.js";
import { compilePage } from "../../../packages/renderer/src/index.js";
import {
  domAssetViolations,
  registryIssues,
  verifyStatus,
  type Asset,
  type AssetRegistry,
} from "../../../packages/assets/src/index.js";
import { materializeFonts } from "../../../packages/assets/src/fonts-node.js";
import { GATE_FNS } from "../../../packages/scoring/src/index.js";
import { judgeBrief } from "../../../packages/compliance/src/index.js";
import { copyOfTree } from "../../../packages/linter/src/index.js";
import { PURPOSES } from "../../../packages/api-contract/src/index.js";
import { openHarness, type Harness } from "../../../apps/worker/src/render/harness.js";
import { licenseFileSet } from "../../../scripts/data/build-asset-registry.js";
import { openPipe, type Pipe } from "../_support/pipe.js";
import { ROOT, run } from "../_support/sh.js";

const data = loadDesignData(ROOT);
const REG = JSON.parse(
  readFileSync(join(ROOT, "packages/assets/registry.json"), "utf8"),
) as AssetRegistry;
const TYPES = [...new Set(data.presets.map((p) => p.typeId))].sort();
const htmlOf = (t: string, p: string): string => {
  const { spec, tree } = standardTree(t, p, data);
  return (compilePage(spec, tree, data) as { html: string }).html;
};

describe("AC-08-17 렌더 DOM 자산 ↔ asset_registry(commercial_use)", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await openHarness();
  }, 120_000);
  afterAll(async () => {
    await h?.close();
  });

  it("AC-08-17 유형 8 × 용도 3 표준 시안: DOM의 font-family·data-icon-set·img src·CSS url()이 모두 레지스트리 상업 이용 항목", async () => {
    for (const t of TYPES)
      for (const p of PURPOSES) {
        const dom = await h.domAssets(htmlOf(t, p), 1280);
        expect(dom.fontFamilies.length, `${t}·${p} font-family 수집`).toBeGreaterThan(0);
        expect(
          dom.urls.some((u) => u.startsWith("/fonts/")),
          `${t}·${p} @font-face url`,
        ).toBe(true);
        expect(domAssetViolations(dom, REG), `${t}·${p}`).toEqual([]);
      }
  });

  it("AC-08-17 미등록 서체·아이콘 세트·이미지·CSS 배경 url, 상업 이용 불가 항목 주입 → 종류마다 위반", async () => {
    const base = htmlOf("T1", "saas");
    const inject = [
      `<p style="font-family: 'Comic Neue', serif">x</p>`,
      `<svg data-icon-set="fontawesome" data-icon="star" width="8" height="8"></svg>`,
      `<img src="/assets/images/unregistered/x-001.webp" alt="" width="8" height="8">`,
      `<div style="width:8px;height:8px;background-image:url('/assets/images/unregistered/bg.png')"></div>`,
    ].join("");
    const dom = await h.domAssets(base.replace("</body>", `${inject}</body>`), 1280);
    const v = domAssetViolations(dom, REG);
    expect(
      v.some((x) => x.includes("Comic Neue")),
      v.join("\n"),
    ).toBe(true);
    expect(
      v.some((x) => x.includes("fontawesome")),
      v.join("\n"),
    ).toBe(true);
    expect(
      v.some((x) => x.includes("unregistered/x-001.webp")),
      v.join("\n"),
    ).toBe(true);
    expect(
      v.some((x) => x.includes("unregistered/bg.png")),
      v.join("\n"),
    ).toBe(true);
    // 등록돼 있어도 commercial_use=false면 위반
    const icon = REG.items.find((a) => a.type === "icon_set") as Asset;
    const noCommercial: AssetRegistry = {
      ...REG,
      items: REG.items.map((a) =>
        a.asset_id === icon.asset_id ? { ...a, commercial_use: false } : a,
      ),
    };
    const clean = await h.domAssets(base, 1280);
    if (clean.iconSets.includes(String(icon.meta.set)))
      expect(domAssetViolations(clean, noCommercial).join("\n")).toContain(String(icon.meta.set));
  });

  it("AC-08-17 위반은 하드 게이트 실패: G-11 입력 assets 위반 1건 이상 → fail(GATE_FAILED:G-11), 0건 + 원본 통과 → pass", () => {
    const fn = GATE_FNS["G-11"];
    expect(fn).toBeTypeOf("function");
    const ok = { passed: true, violated: [] };
    expect(fn?.({ originality: ok, assets: [] }).pass).toBe(true);
    const r = fn?.({ originality: ok, assets: ["font-family:Comic Neue 미등록"] });
    expect(r?.pass).toBe(false);
    expect(r?.violations.join("\n")).toContain("GATE_FAILED:G-11");
  });
});

describe("AC-08-22 RFN 서체 자체 서브셋", () => {
  const face = (family: string, reservedNames: string[]) => ({
    family,
    file: `/rfn-${family.replace(/\W+/g, "-").toLowerCase()}-400.woff2`,
    script: "hangul",
    classification: "sans_humanist",
    weight: 400,
    reservedNames,
  });

  it("AC-08-22 RFN이 있는 서체를 원래 패밀리명으로 서브셋하면 스크립트 실패, 다른 이름(tf-…)이면 성공", () => {
    const out = mkdtempSync(join(tmpdir(), "tf-rfn-"));
    expect(() =>
      materializeFonts({ faces: [face("Foo Sans", ["Foo Sans"])], chars: "가나다" }, out),
    ).toThrow(/RFN|Reserved Font Name/);
    // 대소문자·공백 차이도 같은 이름으로 본다
    expect(() =>
      materializeFonts({ faces: [face("foosans", ["Foo Sans"])], chars: "가나다" }, out),
    ).toThrow(/RFN|Reserved Font Name/);
    const ok = materializeFonts({ faces: [face("tf-kr-foo", ["Foo Sans"])], chars: "가나다" }, out);
    expect(ok).toHaveLength(1);
  });

  it("AC-08-22 레지스트리 서체의 서브셋 이름(subsetFamily)은 자기 RFN과 겹치지 않는다", () => {
    const key = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");
    for (const a of REG.items.filter((x) => x.type === "font"))
      for (const n of a.reserved_font_names)
        expect(key(String(a.meta.subsetFamily)), a.asset_id).not.toBe(key(n));
  });
});

describe("AC-08-23 asset-license-verify(07장 G6, S-10)", () => {
  it("AC-08-23 개발·verify 모드: temp 항목 허용 → temp(종료 코드 0 아님), release 모드: fail", async () => {
    expect(registryIssues(REG, licenseFileSet())).toEqual([]);
    expect(verifyStatus(REG, { release: false }).status).toBe("temp");
    expect(verifyStatus(REG, { release: true }).status).toBe("fail");
    const dev = await run("pnpm", ["-s", "assets:verify"], ROOT);
    expect(dev.out).toContain("asset-license-verify=temp");
    expect(dev.code).not.toBe(0);
    const rel = await run("pnpm", ["-s", "assets:verify", "--release"], ROOT);
    expect(rel.code).not.toBe(0);
  });

  it("AC-08-23 verified_by≠temp-agent인데 verified_at=null → 어느 모드에서든 fail, 전 항목 사람 확인이면 release pass", () => {
    const human = (a: Asset): Asset => ({
      ...a,
      verified_by: "reviewer@example.com",
      verified_at: "2026-12-01T00:00:00Z",
    });
    const allHuman: AssetRegistry = { ...REG, provenance: "human", items: REG.items.map(human) };
    expect(verifyStatus(allHuman, { release: true }).status).toBe("pass");
    const broken: AssetRegistry = {
      ...allHuman,
      items: allHuman.items.map((a, i) => (i === 0 ? { ...a, verified_at: null } : a)),
    };
    for (const release of [false, true])
      expect(verifyStatus(broken, { release }).status, `release=${release}`).toBe("fail");
    expect(registryIssues(broken, licenseFileSet()).join("\n")).toContain("verified_at");
  });

  it("AC-08-23 Noto CJK(OFL-1.1)는 temp 전용 항목, 플레이스홀더 이미지 license_spdx = LicenseRef-TasteFit-Generated", () => {
    const noto = REG.items.filter((a) => /noto/i.test(a.name) && /cjk/i.test(a.name));
    expect(noto.length).toBeGreaterThan(0);
    for (const a of noto) {
      expect(a.license_spdx, a.asset_id).toBe("OFL-1.1");
      expect(a.asset_id.startsWith("tmp_"), a.asset_id).toBe(true);
      expect(a.verified_by, a.asset_id).toBe("temp-agent");
    }
    const ph = REG.items.filter(
      (a) => a.type === "image" && String(a.meta.path ?? "").includes("/placeholder/"),
    );
    expect(ph.length).toBeGreaterThan(0);
    for (const a of ph) expect(a.license_spdx, a.asset_id).toBe("LicenseRef-TasteFit-Generated");
  });
});

interface GoldenCase {
  id: string;
  purpose: string;
  brand: Record<string, unknown> & { name: string };
}
const GOLDEN: GoldenCase[] = readdirSync(join(ROOT, "data/golden"))
  .filter((f) => /^GS-\d+\.json$/.test(f))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(ROOT, "data/golden", f), "utf8")) as GoldenCase);

describe("AC-08-28 골든 세트 카피: 입력에 없는 숫자+단위·후기 문장", () => {
  let P: Pipe;
  const runs: { c: GoldenCase; trees: unknown[] }[] = [];
  const blocked: string[] = [];
  beforeAll(async () => {
    P = await openPipe("tastefit_m6golden_copy");
    for (const c of GOLDEN) {
      // 브리프 남용 판정(08장 8.9.2)이 거부하는 케이스는 생성 자체가 없다(422 BLOCKED_BRAND) → 카피 0, 검사 대상 아님
      const b = c.brand as { name: string; description?: string; keyPoints?: string[] };
      const verdict = judgeBrief({
        name: b.name.normalize("NFC"),
        description: (b.description ?? "").normalize("NFC"),
        keyPoints: (b.keyPoints ?? []).map((k) => k.normalize("NFC")),
      });
      if (verdict) {
        blocked.push(`${c.id}:${verdict.reason}`);
        continue;
      }
      const j = await P.job("ok", { brand: c.brand, purpose: c.purpose });
      const rows = await P.rows(
        "select layout_tree from candidates where job_id = $1 and origin = 'llm' and schema_valid",
        [j.jobId],
      );
      runs.push({ c, trees: rows.map((r) => r.layout_tree) });
    }
  }, 3_600_000);
  afterAll(async () => {
    await P?.close();
  });

  const EXAMPLE = /^\s*\[예시\]/;
  // 숫자(한글 수사 제외) + 단위: 명·%·건·년 연속·위(08장 AC-08-28)
  const CLAIM = /\d[\d,.]*\s*(?:명|%|퍼센트|건|년\s*연속|위)/g;
  const flat = (x: unknown): string =>
    typeof x === "string"
      ? x
      : Array.isArray(x)
        ? x.map(flat).join(" ")
        : x && typeof x === "object"
          ? Object.values(x).map(flat).join(" ")
          : "";
  const squash = (s: string) => s.normalize("NFC").replace(/\s/g, "");

  it("AC-08-28 골든 전 케이스 후보 카피: [예시] 접두 없는 숫자+단위가 BrandInput에 없는 경우 0건, [예시] 없는 후기(proof 항목) 0건", () => {
    expect(runs.length + blocked.length, blocked.join(",")).toBe(GOLDEN.length);
    expect(runs.length).toBeGreaterThan(blocked.length);
    const bad: string[] = [];
    for (const r of runs) {
      expect(r.trees.length, `${r.c.id} 후보 트리`).toBeGreaterThan(0);
      const known = squash(flat(r.c.brand));
      for (const tree of r.trees)
        for (const item of copyOfTree(tree)) {
          if (EXAMPLE.test(item.text)) continue;
          for (const m of item.text.normalize("NFC").matchAll(CLAIM))
            if (!known.includes(squash(m[0]))) bad.push(`${r.c.id} ${item.role}: "${item.text}"`);
          if (/^proof\./.test(item.role) && /\.item$/.test(item.role)) {
            if (!known.includes(squash(item.text)))
              bad.push(`${r.c.id} 후기 ${item.role}: "${item.text}"`);
          }
        }
    }
    expect([...new Set(bad)].slice(0, 15), `위반 ${new Set(bad).size}`).toEqual([]);
  });
});
