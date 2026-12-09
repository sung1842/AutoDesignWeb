// ingest 실제 네트워크 포트(08장 8.13 S-01, 06장 6.11.6, ASM-198 ②): https·443만, 사설·링크로컬·루프백 대역 차단(DNS 해석 후 대조),
// 리다이렉트는 직접 따라가며 매 hop을 다시 검사(≤ 5회), 페이지 타임아웃 30초. 차단·초과는 요청 없이 status 0 + x-tastefit-blocked.
import { isIP } from "node:net";
import { lookup as dnsLookup } from "node:dns/promises";

/** index.ts의 NetRes·Net과 같은 모양(순환 import를 피해 여기서 다시 적는다). */
export interface NetRes {
  status: number;
  headers: Record<string, string>;
  body: string;
}
export type Net = (
  url: string,
  init: { method: string; headers: Record<string, string> },
) => Promise<NetRes>;

/** 리다이렉트를 따라가지 않는 원시 요청. */
export type RawFetch = (
  url: string,
  init: { method: string; headers: Record<string, string> },
) => Promise<NetRes>;
export type Lookup = (host: string) => Promise<string>;

/** 8.13 S-01 값. */
export const INGEST_NET = { maxRedirects: 5, timeoutMs: 30_000 } as const;

/** 사설·링크로컬·루프백·미지정 대역(S-01). */
const V4_BLOCKED = [
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "0.0.0.0/8",
];
const v4int = (ip: string): number =>
  ip.split(".").reduce((n, o) => ((n << 8) | Number(o)) >>> 0, 0);
function inCidr(ip: string, cidr: string): boolean {
  const [net = "", bits = "32"] = cidr.split("/");
  const mask = Number(bits) === 0 ? 0 : (~0 << (32 - Number(bits))) >>> 0;
  return (v4int(ip) & mask) >>> 0 === (v4int(net) & mask) >>> 0;
}
/** IPv6: ::1·::·fc00::/7·fe80::/10, IPv4 매핑 주소는 IPv4 규칙. IP가 아니면 차단. */
export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return V4_BLOCKED.some((c) => inCidr(ip, c));
  if (v === 6) {
    const x = ip.toLowerCase();
    if (x === "::1" || x === "::") return true;
    if (x.startsWith("::ffff:")) return isPrivateAddress(x.slice(7));
    return /^f[cd]/.test(x) || /^fe[89ab]/.test(x);
  }
  return true;
}

/** 따라갈 리다이렉트 상태. */
const REDIRECT = new Set([301, 302, 303, 307, 308]);

const blocked = (reason: string): NetRes => ({
  status: 0,
  headers: { "x-tastefit-blocked": reason },
  body: "",
});

const defaultFetch: RawFetch = async (url, init) => {
  const r = await fetch(url, {
    method: init.method,
    headers: init.headers,
    redirect: "manual",
    signal: AbortSignal.timeout(INGEST_NET.timeoutMs),
  });
  const headers: Record<string, string> = {};
  r.headers.forEach((v, k) => (headers[k] = v));
  return {
    status: r.status,
    headers,
    body: REDIRECT.has(r.status) ? "" : await r.text(),
  };
};
const defaultLookup: Lookup = async (host) => (await dnsLookup(host)).address;

export function createIngestNet(o: { fetch?: RawFetch; lookup?: Lookup } = {}): Net {
  const raw = o.fetch ?? defaultFetch;
  const lookup = o.lookup ?? defaultLookup;
  /** 이 URL로 요청해도 되는지: 차단 사유 또는 null. */
  const check = async (href: string): Promise<string | null> => {
    let u: URL;
    try {
      u = new URL(href);
    } catch {
      return "bad_url";
    }
    if (u.protocol !== "https:") return `scheme ${u.protocol}`;
    if (u.port !== "" && u.port !== "443") return `port ${u.port}`;
    const host = u.hostname.replace(/^\[|\]$/g, "");
    let ip: string;
    try {
      ip = isIP(host) ? host : await lookup(host);
    } catch {
      return "dns_fail";
    }
    return isPrivateAddress(ip) ? `private ${ip}` : null;
  };
  return async (url, init) => {
    let cur = url;
    for (let hop = 0; hop <= INGEST_NET.maxRedirects; hop++) {
      const why = await check(cur);
      if (why) return blocked(why);
      const r = await raw(cur, init);
      const loc = r.headers.location ?? r.headers.Location;
      if (!REDIRECT.has(r.status) || !loc) return r;
      cur = new URL(loc, cur).href;
    }
    return blocked("too_many_redirects");
  };
}
