import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AssetRegistry, UsedAssets } from "@tastefit/assets";
import { type ExportInput, buildExport, externalRefs, placeholderItems } from "./package.js";
import { readZip, zipFiles } from "./zip.js";

const ROOT = join(import.meta.dirname, "../../..");
const registry = JSON.parse(
  readFileSync(join(ROOT, "packages/assets/registry.json"), "utf8"),
) as AssetRegistry;
const readText = (p: string) => readFileSync(join(ROOT, p), "utf8");

const HTML =
  '<!doctype html><html lang="ko"><head><!-- Generated with TasteFit (AI). See AI_NOTICE.md --><meta charset="utf-8">' +
  '<title>한결</title><link rel="preload" href="/fonts/tf-kr-suit-700-ab.woff2" as="font" type="font/woff2" crossorigin>' +
  '<style>@font-face { font-family: "tf-kr-suit"; src: url("/fonts/tf-kr-suit-700-ab.woff2") format("woff2"); }\n:root{--c:#fff}</style></head>' +
  '<body><main id="main"><h1>한결 커피</h1><p>[예시] 고객 후기가 들어갈 자리</p>' +
  '<img src="/assets/images/placeholder/saas.workspace-001.svg" alt="책상">' +
  '<a href="https://instagram.com/x">인스타그램</a><p>02-000-0000</p></main></body></html>';

const used: UsedAssets = {
  fonts: [
    { asset_id: "tmp_font:kr-suit", weights: [700], file_names: ["tf-kr-suit-700-ab.woff2"] },
  ],
  icons: [{ asset_id: "tmp_icon-set:phosphor", icon_names: ["check", "arrow-right", "check"] }],
  images: [{ asset_id: "tmp_img:saas.workspace-001", file_name: "saas.workspace-001.svg" }],
  textures: [],
  code_libs: [{ asset_id: "tmp_code-lib:tailwindcss" }],
};

const input = (over: Partial<ExportInput> = {}): ExportInput => ({
  format: "html_zip",
  mockupId: "00000000-0000-4000-8000-000000000001",
  versionNo: 2,
  brandSlug: "hangyeol",
  variant: "v_true",
  typeId: "tmp_type_1",
  presetId: "tmp_preset_1",
  taxonomyVersion: "2026-S4",
  generatedAt: "2026-12-04T05:30:00+09:00",
  html: HTML,
  assetFiles: new Map([
    ["/fonts/tf-kr-suit-700-ab.woff2", new Uint8Array([1, 2, 3])],
    ["/assets/images/placeholder/saas.workspace-001.svg", new TextEncoder().encode("<svg/>")],
  ]),
  used,
  registry,
  readText,
  tokens: { color: { bg: { $type: "color", $value: "#ffffff" } } },
  styleguideHtml: "<!doctype html><title>styleguide</title>",
  ...over,
});

describe("zip(ASM-142)", () => {
  it("왕복·결정적·경로 정렬", () => {
    const files = new Map<string, string | Uint8Array>([
      ["b.txt", "둘".repeat(200)],
      ["a/x.bin", new Uint8Array([0, 255, 7])],
    ]);
    const z1 = zipFiles(files);
    expect(z1.equals(zipFiles(new Map([...files].reverse())))).toBe(true);
    const back = readZip(z1);
    expect([...back.keys()]).toEqual(["a/x.bin", "b.txt"]);
    expect(back.get("b.txt")?.toString("utf8")).toBe("둘".repeat(200));
    expect([...(back.get("a/x.bin") ?? [])]).toEqual([0, 255, 7]);
  });
  it("상위 경로·절대 경로 금지", () => {
    expect(() => zipFiles(new Map([["../x", "a"]]))).toThrow();
    expect(() => zipFiles(new Map([["/x", "a"]]))).toThrow();
  });
});

describe("html_zip(4.16.1, 8.4.4)", () => {
  it("공통 파일 + html 폴더, 자산 상대 경로, 외부 참조 0", () => {
    const r = buildExport(input());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fileName).toBe("hangyeol-v_true-v2-html_zip.zip");
    const z = readZip(r.zip);
    expect([...z.keys()].sort()).toEqual(
      [
        "AI_NOTICE.md",
        "CREDITS.md",
        "LICENSES.md",
        "README.md",
        "fonts/LICENSES/tmp_font-kr-suit.txt",
        "html/assets/fonts/tf-kr-suit-700-ab.woff2",
        "html/assets/images/placeholder/saas.workspace-001.svg",
        "html/index.html",
        "html/styles.css",
        "licenses/LicenseRef-TasteFit-Generated.txt",
        "licenses/MIT.txt",
        "licenses/OFL-1.1.txt",
        "styleguide.html",
        "tokens/tokens.json",
      ].sort(),
    );
    const html = z.get("html/index.html")?.toString("utf8") ?? "";
    expect(html).toContain("<head><!-- Generated with TasteFit (AI). See AI_NOTICE.md -->");
    expect(html).toContain('<link rel="stylesheet" href="styles.css">');
    expect(html).toContain('src="assets/images/placeholder/saas.workspace-001.svg"');
    expect(html).toContain('href="assets/fonts/tf-kr-suit-700-ab.woff2"');
    expect(html).not.toContain("<style>");
    expect(html).toContain("<!-- Credits: tailwindcss (MIT");
    expect(z.get("html/styles.css")?.toString("utf8")).toContain(
      'url("assets/fonts/tf-kr-suit-700-ab.woff2")',
    );
    expect(externalRefs(html)).toEqual([]);
    const lic = z.get("LICENSES.md")?.toString("utf8") ?? "";
    expect(lic).toContain(
      "| icon_set | `tmp_icon-set:phosphor` | phosphor (temp 자체 도형) (2 icons) |",
    );
    const tok = JSON.parse(z.get("tokens/tokens.json")?.toString("utf8") ?? "{}") as {
      $extensions: { tastefit: { licenses: unknown[] } };
    };
    expect(tok.$extensions.tastefit.licenses).toEqual([
      { asset_id: "tmp_font:kr-suit", spdx: "OFL-1.1" },
    ]);
    const readme = z.get("README.md")?.toString("utf8") ?? "";
    expect(readme).toContain("- [예시] 고객 후기가 들어갈 자리");
    expect(readme).toContain("- 02-000-0000");
    expect(readme).toContain("Samsung Internet ≥22");
  });
  it("LICENSES.md는 생성 일시 줄만 다르고 바이트 동일(AC-08-20 단위)", () => {
    const a = buildExport(input());
    const b = buildExport(input({ generatedAt: "2026-12-05T01:00:00+09:00" }));
    if (!a.ok || !b.ok) throw new Error("실패");
    const strip = (v: string | Uint8Array | undefined) =>
      String(v)
        .split("\n")
        .filter((l) => !l.startsWith("<!-- generated:"))
        .join("\n");
    expect(strip(a.files.get("LICENSES.md"))).toBe(strip(b.files.get("LICENSES.md")));
    expect(
      buildExport(input()).ok && a.zip.equals((buildExport(input()) as { zip: Buffer }).zip),
    ).toBe(true);
  });
  it("미등록 이미지 → EXPORT_LICENSE_MISSING, zip 없음(AC-08-19 단위)", () => {
    const r = buildExport(
      input({ used: { ...used, images: [{ asset_id: "img:unknown", file_name: "u.webp" }] } }),
    );
    expect(r).toMatchObject({ ok: false, code: "EXPORT_LICENSE_MISSING" });
    expect("zip" in r).toBe(false);
  });
  it("외부 오리진 이미지·누락 자산 → EXPORT_ERROR(E-01)", () => {
    const r = buildExport(
      input({ html: HTML.replace("</main>", '<img src="https://cdn.x/y.png" alt=""></main>') }),
    );
    expect(r).toMatchObject({ ok: false, code: "EXPORT_ERROR" });
    const r2 = buildExport(input({ assetFiles: new Map() }));
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.problems.join()).toContain("자산 파일 없음");
  });
  it("예시 문구 목록", () => {
    expect(
      placeholderItems("<p>[예시] 후기</p><style>[예시]{}</style><p>hello@example.com</p>"),
    ).toEqual(["[예시] 후기", "hello@example.com"]);
  });
});
