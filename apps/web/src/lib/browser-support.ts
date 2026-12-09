// 01장 1.3 지원 브라우저(R-33): Chrome/Edge ≥ 111, Safari·iOS Safari ≥ 16.4, Firefox ≥ 128, Samsung Internet ≥ 22.
// 미지원이면 S01 상단 배너만(차단하지 않음). UA를 알 수 없으면 지원으로 본다(배너 과다 노출 방지).
const MIN = {
  chrome: [111, 0],
  edge: [111, 0],
  firefox: [128, 0],
  safari: [16, 4],
  samsung: [22, 0],
} as const;

const ver = (s: string | undefined): [number, number] => {
  const [a = "0", b = "0"] = (s ?? "").split(/[._]/);
  return [Number(a) || 0, Number(b) || 0];
};
const atLeast = (v: [number, number], m: readonly [number, number]): boolean =>
  v[0] > m[0] || (v[0] === m[0] && v[1] >= m[1]);

export function isSupportedBrowser(ua: string | null | undefined): boolean {
  if (!ua) return true;
  let m: RegExpExecArray | null;
  if ((m = /SamsungBrowser\/([\d.]+)/.exec(ua))) return atLeast(ver(m[1]), MIN.samsung);
  if ((m = /Edg(?:e|A|iOS)?\/([\d.]+)/.exec(ua))) return atLeast(ver(m[1]), MIN.edge);
  if ((m = /Firefox\/([\d.]+)/.exec(ua)) || (m = /FxiOS\/([\d.]+)/.exec(ua)))
    return /FxiOS/.test(ua) ? true : atLeast(ver(m[1]), MIN.firefox);
  if ((m = /CriOS\/([\d.]+)/.exec(ua))) return atLeast(ver(m[1]), MIN.chrome);
  if ((m = /Chrome\/([\d.]+)/.exec(ua))) return atLeast(ver(m[1]), MIN.chrome);
  // iOS의 다른 브라우저도 WebKit이므로 Version/ 또는 OS 버전으로 판정
  if ((m = /Version\/([\d.]+).*Safari/.exec(ua))) return atLeast(ver(m[1]), MIN.safari);
  if ((m = /OS (\d+[_.]\d+)[_.\d]* like Mac OS X/.exec(ua))) return atLeast(ver(m[1]), MIN.safari);
  return true;
}
