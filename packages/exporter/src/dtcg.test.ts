import { describe, expect, it } from "vitest";
import { dtcgIssues, dtcgLeaves, withFontLicenses } from "./dtcg.js";
import { aiNoticeMd, HTML_HEAD_COMMENT, PUBLISHER_NOTE } from "./notice.js";

const tokens = {
  $schemaVersion: "tokens-1",
  color: {
    bg: { $type: "color", $value: { hex: "#FFFFFF" } },
    surface: { $type: "color", $value: "{color.bg}" },
  },
  space: { "1": { $type: "dimension", $value: { value: 4, unit: "px" } } },
};

describe("DTCG(E-09, 9.4.8 ⑤)", () => {
  it("$value·$type 있는 토큰·그룹만이면 위반 0", () => {
    expect(dtcgIssues(tokens)).toEqual([]);
  });
  it("$type 없는 토큰·빈 그룹은 위반", () => {
    expect(dtcgIssues({ a: { $value: 1 }, b: {} })).toEqual(["a: $type 없음", "b: 빈 그룹"]);
  });
  it("잎 경로 1:1(별칭은 문자열 그대로)", () => {
    expect([...dtcgLeaves(tokens).entries()]).toEqual([
      ["color.bg", { hex: "#FFFFFF" }],
      ["color.surface", "{color.bg}"],
      ["space.1", { value: 4, unit: "px" }],
    ]);
  });
  it("폰트 라이선스 확장 메타는 asset_id 순, 기존 확장 유지", () => {
    const j = withFontLicenses(
      { ...tokens, $extensions: { "app.tastefit": { presetId: "PS-T1" } } },
      [
        { assetId: "font:kr-suit", spdx: "OFL-1.1" },
        { assetId: "font:en-inter", spdx: "OFL-1.1" },
      ],
    );
    expect(j.$extensions).toEqual({
      "app.tastefit": { presetId: "PS-T1" },
      tastefit: {
        licenses: [
          { asset_id: "font:en-inter", spdx: "OFL-1.1" },
          { asset_id: "font:kr-suit", spdx: "OFL-1.1" },
        ],
      },
    });
  });
});

describe("AI 고지(8.6)", () => {
  it("AI_NOTICE.md = README 문구 + 게시자 판단 문장, HTML 주석 고정", () => {
    const md = aiNoticeMd("2026-12-03");
    expect(md).toContain("이 결과물은 생성형 AI를 이용해 2026-12-03에 생성되었습니다.");
    expect(md).toContain(PUBLISHER_NOTE);
    expect(HTML_HEAD_COMMENT).toBe("<!-- Generated with TasteFit (AI). See AI_NOTICE.md -->");
  });
});
