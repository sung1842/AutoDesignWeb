// 08장 8.4.4 LICENSES.md·CREDITS.md·licenses/ 생성(규칙 2·3·5). 입력은 resolveExportAssets 통과 목록(정렬 완료).
// 같은 입력 → 같은 바이트(생성 일시는 상단 주석 1줄에만, AC-08-20). 네트워크 조회 0(전문은 readText로 레포에서).
import type { Asset, UsedAssets } from "@tastefit/assets";

export interface LicensesHeader {
  generatedAt: string;
  mockupId: string;
  versionNo: number;
  registryVersion: string;
}

const cell = (s: string): string => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

function displayName(a: Asset, used: UsedAssets): string {
  if (a.type === "icon_set") {
    const n = used.icons
      .filter((i) => i.asset_id === a.asset_id)
      .reduce((s, i) => s + new Set(i.icon_names).size, 0);
    return `${a.name} (${n} icons)`;
  }
  return a.name;
}

export function licensesMd(assets: readonly Asset[], used: UsedAssets, h: LicensesHeader): string {
  const rows = assets.map(
    (a) =>
      `| ${a.type} | \`${a.asset_id}\` | ${cell(displayName(a, used))} | ${a.version ?? "—"} | ${a.license_spdx} | ${
        a.commercial_use ? "가능" : "불가"
      } | ${cell(a.source_url)} | licenses/${a.license_spdx}.txt |`,
  );
  return [
    "# Third-party Licenses",
    `<!-- generated: ${h.generatedAt} · mockup ${h.mockupId} v${h.versionNo} · registry ${h.registryVersion} -->`,
    "",
    "| 구분 | asset_id | 이름 | 버전 | 라이선스 | 상업 이용 | 출처 | 전문 |",
    "|---|---|---|---|---|---|---|---|",
    ...rows,
    "",
  ].join("\n");
}

/** 규칙 5: 자산별 1줄. attribution_required가 아니어도 이미지는 작가·출처를 남긴다. */
export function creditsMd(assets: readonly Asset[], used: UsedAssets): string {
  return [
    "# Credits",
    "",
    ...assets.map(
      (a) => `- ${displayName(a, used)} — ${a.author}, ${a.source_url}, ${a.license_spdx}`,
    ),
    "",
  ].join("\n");
}

/** 내보낸 HTML 푸터 주석(규칙 5). 표시 의무 자산이 없으면 빈 문자열. */
export function creditsComment(assets: readonly Asset[]): string {
  const req = assets.filter((a) => a.attribution_required);
  if (req.length === 0) return "";
  const body = req
    .map((a) => `${a.name} (${a.license_spdx}, ${a.author})`)
    .join("; ")
    .replace(/--/g, "- -");
  return `<!-- Credits: ${body} -->`;
}

/**
 * 규칙 3: `licenses/<SPDX>.txt`(SPDX당 1개) + OFL 폰트는 `fonts/LICENSES/<font-id>.txt`(저작권 문구 + OFL 전문).
 * font-id = asset_id의 콜론을 `-`로 바꾼 값(예: tmp_font-kr-suit).
 */
export function licenseFiles(
  assets: readonly Asset[],
  readText: (path: string) => string,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const a of assets) {
    const key = `licenses/${a.license_spdx}.txt`;
    if (!out.has(key)) out.set(key, readText(a.license_text_path));
    if (a.type === "font" && a.license_spdx === "OFL-1.1") {
      const id = a.asset_id.replace(/:/g, "-");
      const notice = a.copyright_notice ?? `${a.name} — 저작권 문구 미확인(temp, 사람 확인 필요)`;
      out.set(`fonts/LICENSES/${id}.txt`, `${notice}\n\n${readText(a.license_text_path)}`);
    }
  }
  return out;
}
