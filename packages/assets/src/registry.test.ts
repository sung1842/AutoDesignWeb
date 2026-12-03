import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type AssetRegistry,
  type UsedAssets,
  registryIndex,
  registryIssues,
  resolveExportAssets,
  verifyStatus,
} from "./index.js";

const ROOT = join(import.meta.dirname, "../../..");
const reg = JSON.parse(
  readFileSync(join(ROOT, "packages/assets/registry.json"), "utf8"),
) as AssetRegistry;
const files = new Set(
  readdirSync(join(ROOT, "packages/assets/licenses")).map((f) => `packages/assets/licenses/${f}`),
);
const empty: UsedAssets = { fonts: [], icons: [], images: [], textures: [], code_libs: [] };

describe("asset registry temp(8.4.1)", () => {
  it("구조·허용 라이선스·전문 경로가 모두 맞다", () => {
    expect(registryIssues(reg, files)).toEqual([]);
    expect(reg.items.filter((a) => a.type === "font").length).toBe(29);
    expect(reg.items.filter((a) => a.type === "image").length).toBe(180);
    expect(reg.items.filter((a) => a.type === "texture").length).toBe(12);
  });
  it("temp 항목이 있으면 verify=temp, release 모드는 fail(AC-08-23)", () => {
    expect(verifyStatus(reg, { release: false }).status).toBe("temp");
    expect(verifyStatus(reg, { release: true }).status).toBe("fail");
  });
  it("verified_by가 temp-agent가 아닌데 verified_at이 없으면 오류(S-10)", () => {
    const [first] = reg.items;
    if (!first) throw new Error("빈 레지스트리");
    const bad = { ...reg, items: [{ ...first, verified_by: "someone" }] };
    expect(registryIssues(bad, files).join()).toContain("S-10");
  });
  it("미등록 자산이 하나라도 있으면 EXPORT_LICENSE_MISSING(AC-08-19 단위)", () => {
    const r = resolveExportAssets(reg, {
      ...empty,
      images: [{ asset_id: "img:not-registered", file_name: "x.webp" }],
      code_libs: [{ asset_id: "tmp_code-lib:react" }],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems).toEqual(["img:not-registered: 미등록"]);
  });
  it("재배포 불가 자산은 실패한다", () => {
    const items = reg.items.map((a) =>
      a.asset_id === "tmp_code-lib:react" ? { ...a, redistribution_in_export: false } : a,
    );
    const r = resolveExportAssets(
      { ...reg, items },
      { ...empty, code_libs: [{ asset_id: "tmp_code-lib:react" }] },
    );
    expect(r.ok).toBe(false);
  });
  it("통과 시 유형 → asset_id 순 정렬·중복 제거", () => {
    const r = resolveExportAssets(reg, {
      ...empty,
      code_libs: [{ asset_id: "tmp_code-lib:react" }],
      icons: [{ asset_id: "tmp_icon-set:phosphor", icon_names: ["check"] }],
      fonts: [
        { asset_id: "tmp_font:kr-suit", weights: [400], file_names: ["a.woff2"] },
        { asset_id: "tmp_font:en-dm-sans", weights: [400], file_names: ["b.woff2"] },
        { asset_id: "tmp_font:kr-suit", weights: [700], file_names: ["c.woff2"] },
      ],
    });
    expect(r.ok && r.assets.map((a) => a.asset_id)).toEqual([
      "tmp_font:en-dm-sans",
      "tmp_font:kr-suit",
      "tmp_icon-set:phosphor",
      "tmp_code-lib:react",
    ]);
  });
  it("data-icon-set·font-family로 조회된다(AC-08-17 색인)", () => {
    const ix = registryIndex(reg);
    expect(ix.iconSet.get("tabler")?.asset_id).toBe("tmp_icon-set:tabler");
    expect(ix.fontFamily.get("Noto Sans CJK KR")?.asset_id).toBe("tmp_font:noto-sans-cjk-kr");
    expect(ix.fontFamily.get("tf-kr-suit")?.asset_id).toBe("tmp_font:kr-suit");
  });
});
