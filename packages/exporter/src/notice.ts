// 08장 8.6 AI 고지 고정 문구(내보내기 쪽)와 8.5 README 이용 조건 문구. 화면 문구는 apps/web copy/ko.ts가 소유한다.

/** 내보낸 HTML `<head>` 첫 줄 주석(8.6). */
export const HTML_HEAD_COMMENT = "<!-- Generated with TasteFit (AI). See AI_NOTICE.md -->";
/** 내보낸 HTML `<head>` 메타(8.6, 04장 CM-16). */
export const GENERATOR_META =
  '<meta name="generator" content="TasteFit (AI-generated design draft)">';
/** 게시자 판단 문장(8.6, README·AI_NOTICE 공통). */
export const PUBLISHER_NOTE =
  "최종 게시물에 AI 생성 표시가 필요한지는 게시자의 상황에 따라 다를 수 있습니다.";

/** README AI 고지 절(8.6). 날짜는 생성일(YYYY-MM-DD). */
export const readmeAiSection = (date: string): string =>
  `이 결과물은 생성형 AI를 이용해 ${date}에 생성되었습니다. 문구·수치·연락처를 사실에 맞게 수정한 뒤 게시하세요.`;

/** README 이용 조건·이미지 안내(8.5 생성 규칙 7). 약관 조항 번호는 legal/terms.md 확정 전 자리표시(B17 temp). */
export const README_TERMS =
  "이 코드와 디자인의 이용 조건은 TasteFit 이용약관 제○조(생성 결과물)에 따른다. 포함된 폰트·아이콘·이미지·라이브러리는 LICENSES.md의 각 라이선스를 따른다.";
export const README_IMAGES = "이미지는 실제 서비스에서 자체 사진으로 교체 권장";

/** AI_NOTICE.md(04장 D-0412, 8.6: README 문구 + 게시자 판단 문장). */
export function aiNoticeMd(date: string): string {
  return `# AI 생성 고지\n\n${readmeAiSection(date)}\n\n${PUBLISHER_NOTE}\n`;
}
