import { describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadDesignData, standardTree } from "../../../../packages/design-spec/src/index.js";
import { compilePage } from "../../../../packages/renderer/src/index.js";
import { ensureFonts, safeJoin, serveAsset } from "./static-assets.js";

const ROOT = join(import.meta.dirname, "../../../..");
const O = "http://127.0.0.1:3001";

describe("자산 서빙(6.11.4·6.6.1, ASM-133)", () => {
  it("이미지 → 200·CORS *·immutable·nosniff, HEAD 본문 없음", async () => {
    const img = readdirSync(join(ROOT, "data/images/placeholder"))[0] ?? "";
    const res = serveAsset(new Request(`${O}/assets/images/placeholder/${img}`), { root: ROOT });
    expect(res?.status).toBe(200);
    expect(res?.headers.get("access-control-allow-origin")).toBe("*");
    expect(res?.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(res?.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res?.headers.get("content-type")).toBe("image/svg+xml");
    expect((await res?.arrayBuffer())?.byteLength).toBeGreaterThan(0);
    const head = serveAsset(
      new Request(`${O}/assets/images/placeholder/${img}`, { method: "HEAD" }),
      { root: ROOT },
    );
    expect(head?.status).toBe(200);
    expect(head?.body).toBeNull();
  });

  it("경로 탈출·숨김·알 수 없는 확장자·없는 파일 → 404, 다른 경로 → null", () => {
    for (const p of [
      "/assets/images/..%2F..%2Fpackage.json",
      "/assets/images/.hidden.svg",
      "/assets/images/placeholder/none.svg",
      "/assets/images/manifest.json",
      "/fonts/%2e%2e%2fx.woff2",
    ])
      expect(serveAsset(new Request(`${O}${p}`), { root: ROOT })?.status, p).toBe(404);
    expect(serveAsset(new Request(`${O}/render/candidate/x`), { root: ROOT })).toBeNull();
    expect(safeJoin("/a", "b/../../c.svg")).toBeNull();
    expect(safeJoin("/a", "b/c.svg")).toBe("/a/b/c.svg");
  });

  it("미리보기 폰트 계획 → /fonts/ 서브셋 생성 후 200 font/woff2, 2회차 생성 0", () => {
    const data = loadDesignData(ROOT);
    const { spec, tree } = standardTree("T3", "portfolio", data);
    const { fonts } = compilePage(spec, tree, data);
    expect(fonts.faces.length).toBeGreaterThan(0);
    const dir = mkdtempSync(join(tmpdir(), "tf-web-fonts-"));
    expect(ensureFonts(fonts, dir)).toBe(fonts.faces.length);
    expect(ensureFonts(fonts, dir)).toBe(0);
    for (const f of fonts.faces) {
      expect(existsSync(join(dir, f.file.slice("/fonts/".length)))).toBe(true);
      const res = serveAsset(new Request(`${O}${f.file}`), { root: ROOT, fontDir: dir });
      expect(res?.status).toBe(200);
      expect(res?.headers.get("content-type")).toBe("font/woff2");
      expect(res?.headers.get("access-control-allow-origin")).toBe("*");
    }
  });
});
