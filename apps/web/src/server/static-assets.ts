// 6.11.4·6.6.1 자산 서빙: /assets/images/* = data/images, /fonts/* = 페이지 서브셋 woff2(ASM-133).
// preview 호스트와 WEB_ORIGIN 모두 같은 응답(sandbox 문서는 opaque origin → CORS `*`).
// 서브셋은 미리보기 렌더 때 materializeFonts로 만든다(같은 파일 이름 = 같은 글자 집합, 결정적).
import { existsSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, normalize, sep } from "node:path";
import { materializeFonts } from "@tastefit/assets/fonts-node";

/** 웹 프로세스의 서브셋 캐시(컨테이너마다 새로 만들어도 결과 동일). */
export const WEB_FONT_DIR = join(tmpdir(), "tastefit-web-fonts");
export const IMAGE_PREFIX = "/assets/images/";
export const FONT_PREFIX = "/fonts/";

const TYPES: Readonly<Record<string, string>> = {
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
  woff2: "font/woff2",
};

/** 6.11.4: `/assets/*` 응답 헤더(폰트도 같은 규칙). */
export function assetHeaders(type: string): Record<string, string> {
  return {
    "content-type": type,
    "access-control-allow-origin": "*",
    "cache-control": "public, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
    "cross-origin-resource-policy": "cross-origin",
  };
}

const notFound = (): Response =>
  new Response("", { status: 404, headers: { "cache-control": "no-store" } });

/** base 아래 rel 파일의 절대 경로. 디렉터리 밖·숨김 파일·알 수 없는 확장자 = null. */
export function safeJoin(base: string, rel: string): string | null {
  let dec: string;
  try {
    dec = decodeURIComponent(rel);
  } catch {
    return null;
  }
  if (dec.includes("\0") || dec.split("/").some((p) => p === "" || p.startsWith("."))) return null;
  const abs = normalize(join(base, dec));
  if (!abs.startsWith(normalize(base) + sep)) return null;
  const ext = abs.split(".").pop() ?? "";
  if (!TYPES[ext]) return null;
  return abs;
}

/** GET /assets/images/<rel> · /fonts/<file>. 해당 경로가 아니면 null(호출자가 다른 처리). */
export function serveAsset(req: Request, o: { root: string; fontDir?: string }): Response | null {
  const path = new URL(req.url).pathname;
  let file: string | null;
  if (path.startsWith(IMAGE_PREFIX))
    file = safeJoin(join(o.root, "data/images"), path.slice(IMAGE_PREFIX.length));
  else if (path.startsWith(FONT_PREFIX))
    file = safeJoin(o.fontDir ?? WEB_FONT_DIR, path.slice(FONT_PREFIX.length));
  else return null;
  if (req.method !== "GET" && req.method !== "HEAD") return notFound();
  if (!file || !existsSync(file) || !statSync(file).isFile()) return notFound();
  const type = TYPES[file.split(".").pop() ?? ""] ?? "application/octet-stream";
  const body = req.method === "HEAD" ? null : new Uint8Array(readFileSync(file));
  return new Response(body, { status: 200, headers: assetHeaders(type) });
}

export interface PlanFace {
  family: string;
  file: string;
  script: string;
  classification: string;
  weight: number;
}

/** 컴파일 폰트 계획의 빠진 서브셋만 만든다(python 기동은 빠진 게 있을 때 1회). */
export function ensureFonts(
  plan: { faces: readonly PlanFace[]; chars: string },
  fontDir: string = WEB_FONT_DIR,
): number {
  const missing = plan.faces
    .filter((f) => f.file.startsWith(FONT_PREFIX))
    .filter((f) => !existsSync(join(fontDir, f.file.slice(FONT_PREFIX.length))))
    .map((f) => ({
      family: f.family,
      file: f.file.slice(FONT_PREFIX.length),
      script: f.script,
      classification: f.classification,
      weight: f.weight,
    }));
  if (missing.length === 0) return 0;
  materializeFonts({ faces: missing, chars: plan.chars }, fontDir);
  return missing.length;
}
