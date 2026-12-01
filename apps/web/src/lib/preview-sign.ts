// 미리보기 서명 URL(6.11.4): sig = HMAC-SHA256(PREVIEW_SIGNING_SECRET, kind|id|vp|exp). 렌더러를 import하지 않는다
// (생성 API가 서명만 하므로 진단·생성 서버 경로에 렌더 코드가 들어가지 않게, AC-02-23).
import { createHmac } from "node:crypto";

export type PreviewKind = "candidate" | "version" | "share";

/** 6.11.4 서명 유효 기간(발급 + 15분 이하). 발급은 10분으로 둔다. */
export const PREVIEW_TTL_SEC = 600;

export function signPreview(
  secret: string,
  kind: PreviewKind,
  id: string,
  vp: number,
  exp: number,
): string {
  return createHmac("sha256", secret).update(`${kind}|${id}|${vp}|${exp}`).digest("hex");
}

/** 서명 URL 발급에 필요한 값(web Deps.preview, ASM-129). */
export interface PreviewSigner {
  origin: string;
  secret: string;
  now: () => number;
}
/** {origin}/render/{kind}/{id}?vp&exp&sig. exp = 지금 + PREVIEW_TTL_SEC. 소유 확인은 호출자 몫. */
export function signedPreviewUrl(
  s: PreviewSigner,
  kind: PreviewKind,
  id: string,
  vp: number,
): string {
  const exp = Math.floor(s.now() / 1000) + PREVIEW_TTL_SEC;
  const u = new URL(`/render/${kind}/${encodeURIComponent(id)}`, s.origin);
  u.searchParams.set("vp", String(vp));
  u.searchParams.set("exp", String(exp));
  u.searchParams.set("sig", signPreview(s.secret, kind, id, vp, exp));
  return u.toString();
}
