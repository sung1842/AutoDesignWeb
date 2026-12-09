// ingest CLI 핵심(05장 5.4.1, 08장 8.1.4, 06장 6.11.6, ASM-175·ASM-193): 원본 사이트 1곳의 수치 특징 캡처.
// 네트워크는 주입한 NetPort로만(테스트·관리자 로컬 모두). 본문 텍스트·HTML·이미지·폰트 파일은 저장하지 않고 메모리에서만 계산한다.
// 순서: URL 검사(https·443) → sources 허용 목록(manual_only·blocked·excluded면 거부) → excluded_domains → robots.txt(24h 캐시)
//       → tdmrep.json → 문서 요청(도메인당 5초 간격, 401·403·429 즉시 중단·재시도 0) → TDM 신호(헤더·X-Robots-Tag·meta noai)
//       → 렌더·특징(L2)·L1(외부 요청 0인 하네스 렌더). 방문 범위: 기본 홈 1쪽, pages 옵션 상한 3쪽(5.4.1·8.1.4).
import { q, type DbPort } from "../../../packages/db/src/index.js";
import { toL1 } from "../../../packages/extractor/src/index.js";
import { openHarness, type Harness } from "../../worker/src/render/harness.js";

export interface NetRes {
  status: number;
  headers: Record<string, string>;
  body: string;
}
export type Net = (
  url: string,
  init: { method: string; headers: Record<string, string> },
) => Promise<NetRes>;
export interface IngestDeps {
  db: DbPort;
  net: Net;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** 방문 페이지 수(기본 1 = MVP 홈만, 상한 3). */
  pages?: number;
}
export interface CaptureResult {
  status: "ok" | "rejected";
  rejectReason: string | null;
  tdmReserved: boolean;
  features: Record<string, number> | null;
  l1: number[] | null;
  screenshots: number;
}

/** 08장 8.1.4 원문 UA. 서비스 도메인은 WEB_ORIGIN(없으면 예시 도메인). */
export function userAgent(): string {
  const host = (() => {
    try {
      return new URL(process.env.WEB_ORIGIN ?? "").host || "tastefit.example";
    } catch {
      return "tastefit.example";
    }
  })();
  return `TasteFitBot/1.0 (+https://${host}/sources)`;
}
/** 8.1.4 요청 속도: 도메인당 5초에 1요청(rate_limit_rps 0.2) — 문서·하위 페이지 요청 기준. */
export const MIN_INTERVAL_MS = 5000;
/** 8.1.4 정책 상한 3쪽(홈 + 운영자 지정 하위 2개). */
export const PAGE_CAP = 3;
/** 운영자 지정 하위 페이지 후보(관리자 로컬 설정이 없을 때의 기본 순서). */
export const SUBPAGE_CANDIDATES = ["/about", "/work", "/blog"] as const;
const ROBOTS_TTL_MS = 24 * 3600 * 1000;
const AXES = ["expression", "temperature", "shape", "density", "depth"] as const;

/** NetPort별 상태(같은 deps로 여러 번 캡처하면 간격·robots 캐시를 공유). */
interface NetState {
  lastPageAt: Map<string, number>;
  robots: Map<string, { at: number; text: string | null; status: number }>;
}
const STATE = new WeakMap<Net, NetState>();
const stateOf = (n: Net): NetState => {
  let s = STATE.get(n);
  if (!s) STATE.set(n, (s = { lastPageAt: new Map(), robots: new Map() }));
  return s;
};

let H: Promise<Harness> | null = null;
const harness = (): Promise<Harness> => (H ??= openHarness());
/** 하네스(브라우저) 정리. CLI 종료 시 호출. */
export async function closeIngest(): Promise<void> {
  if (H) await (await H).close();
  H = null;
}

/** robots.txt: TasteFitBot 그룹이 있으면 그 규칙, 없으면 * 규칙. path가 Disallow 접두면 true. */
export function robotsDisallows(text: string, path: string): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; p: string }[] }[] = [];
  let cur: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = (m[1] ?? "").toLowerCase();
    const val = (m[2] ?? "").trim();
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) groups.push((cur = { agents: [], rules: [] }));
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else if (cur && (key === "disallow" || key === "allow")) {
      if (val) cur.rules.push({ allow: key === "allow", p: val });
      lastWasAgent = false;
    }
  }
  const g =
    groups.find((x) => x.agents.some((a) => a === "tastefitbot")) ??
    groups.find((x) => x.agents.includes("*"));
  if (!g) return false;
  // 가장 긴 일치 규칙이 이긴다(같은 길이면 allow)
  let best: { allow: boolean; len: number } | null = null;
  for (const r of g.rules)
    if (
      path.startsWith(r.p) &&
      (!best || r.p.length > best.len || (r.p.length === best.len && r.allow))
    )
      best = { allow: r.allow, len: r.p.length };
  return best ? !best.allow : false;
}

const hdr = (r: NetRes, k: string): string =>
  Object.entries(r.headers).find(([x]) => x.toLowerCase() === k)?.[1] ?? "";
const NOAI = /\bno(?:image)?ai\b/i;

/** TDM·AI 예약 신호(응답 헤더 tdm-reservation·X-Robots-Tag, meta robots noai·noimageai). */
function tdmSignal(r: NetRes): boolean {
  if (hdr(r, "tdm-reservation").trim() === "1") return true;
  if (NOAI.test(hdr(r, "x-robots-tag"))) return true;
  for (const m of r.body.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    if (
      /name\s*=\s*["']?robots/i.test(tag) &&
      NOAI.test(/content\s*=\s*["']([^"']*)/i.exec(tag)?.[1] ?? "")
    )
      return true;
  }
  return false;
}

async function blockSource(db: DbPort, id: string, note: string, tdm = false): Promise<void> {
  await db.withService((tx) =>
    q(
      tx,
      `update sources set status = 'blocked', note = $2, tdm_reserved = case when $3 then true else tdm_reserved end
        where source_id = $1`,
      [id, note.slice(0, 500), tdm],
    ),
  );
}

export async function capture(url: string, deps: IngestDeps): Promise<CaptureResult> {
  const u = new URL(url);
  // 6.11.6 허용 스킴 https·포트 443만
  if (u.protocol !== "https:" || (u.port !== "" && u.port !== "443"))
    throw new Error(`ingest: https·443만 허용(${u.protocol}//${u.host})`);
  const host = u.hostname.toLowerCase();
  const { db, net } = deps;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const src = (
    await db.withService((tx) =>
      q(
        tx,
        "select source_id, status from sources where $1 ~ url_pattern order by source_id limit 1",
        [u.href],
      ),
    )
  ).rows[0];
  if (!src) throw new Error(`ingest: sources 허용 목록 밖 ${u.href}`);
  if (src.status !== "active") throw new Error(`ingest: 소스 상태 ${String(src.status)} ${u.href}`);
  const excluded = (
    await db.withService((tx) =>
      q(tx, "select domain from excluded_domains where $1 = domain or $1 like '%.' || domain", [
        host,
      ]),
    )
  ).rows[0];
  if (excluded) throw new Error(`ingest: excluded_domains ${String(excluded.domain)}`);
  const sourceId = String(src.source_id);
  const st = stateOf(net);
  const headers = { "user-agent": userAgent() };
  const get = (p: string): Promise<NetRes> =>
    net(`https://${host}${p}`, { method: "GET", headers });
  const rejected = (reason: string, tdm = false): CaptureResult => ({
    status: "rejected",
    rejectReason: reason,
    tdmReserved: tdm,
    features: null,
    l1: null,
    screenshots: 0,
  });

  // robots.txt(24h 캐시): 5xx = 도메인 전체 금지, 404 = 허용
  let rb = st.robots.get(host);
  if (!rb || now() - rb.at > ROBOTS_TTL_MS) {
    const r = await get("/robots.txt");
    rb = { at: now(), status: r.status, text: r.status === 200 ? r.body : null };
    st.robots.set(host, rb);
  }
  if (rb.status >= 500) return rejected("robots_5xx");
  const paths = ["/", ...SUBPAGE_CANDIDATES].slice(
    0,
    Math.max(1, Math.min(PAGE_CAP, deps.pages ?? 1)),
  );
  if (rb.text !== null && robotsDisallows(rb.text, u.pathname || "/"))
    return rejected("robots_disallow");

  // tdmrep.json(경로별 tdm-reservation)
  const tr = await get("/.well-known/tdmrep.json");
  if (tr.status === 200) {
    try {
      const list = JSON.parse(tr.body) as { location?: string; "tdm-reservation"?: number }[];
      if (
        Array.isArray(list) &&
        list.some(
          (x) => x["tdm-reservation"] === 1 && (u.pathname || "/").startsWith(x.location ?? "/"),
        )
      ) {
        await blockSource(db, sourceId, "tdm_reserved: tdmrep.json", true);
        return rejected("tdm_reserved", true);
      }
    } catch {
      // 형식이 틀린 tdmrep.json은 신호 없음으로 본다
    }
  }

  let features: Record<string, number> | null = null;
  let l1: number[] | null = null;
  let fail5xx = 0;
  for (const p of paths) {
    if (rb.text !== null && robotsDisallows(rb.text, p)) continue;
    // 도메인당 5초 간격(동시 연결 1: 순차 실행)
    const last = st.lastPageAt.get(host);
    if (last !== undefined && now() - last < MIN_INTERVAL_MS)
      await sleep(MIN_INTERVAL_MS - (now() - last));
    st.lastPageAt.set(host, now());
    const r = await get(p);
    if ([401, 403, 429].includes(r.status)) {
      await blockSource(db, sourceId, `HTTP ${r.status} (${p})`);
      return rejected("blocked_429_403");
    }
    if (r.status >= 500) {
      if (++fail5xx >= 2) {
        await blockSource(db, sourceId, `연속 5xx 2회 (${p})`);
        return rejected("blocked_5xx");
      }
      continue;
    }
    if (r.status !== 200) continue;
    if (tdmSignal(r)) {
      await blockSource(db, sourceId, "tdm_reserved: 응답 신호", true);
      return rejected("tdm_reserved", true);
    }
    // 홈 문서만 특징 추출(하위 페이지는 신호 확인용 방문). 렌더는 외부 요청 0인 하네스에서
    if (p === "/") {
      const h = await harness();
      const raw = await h.features(r.body, 1280);
      features = Object.fromEntries(
        Object.entries(raw).filter((e): e is [string, number] => typeof e[1] === "number"),
      );
      const v = toL1(raw as Record<string, unknown>, h.normalizer());
      l1 = AXES.map((k) => v[k] ?? 0);
    }
  }
  if (!features) return rejected("no_document");
  return { status: "ok", rejectReason: null, tdmReserved: false, features, l1, screenshots: 0 };
}

/** 여러 URL을 순차 캡처(같은 도메인 간격·robots 캐시 공유). 실패(예외)는 rejected/error로 담는다. */
export async function captureMany(urls: string[], deps: IngestDeps): Promise<CaptureResult[]> {
  const out: CaptureResult[] = [];
  for (const u of urls) {
    try {
      out.push(await capture(u, deps));
    } catch (e) {
      out.push({
        status: "rejected",
        rejectReason: `error: ${String((e as Error).message).slice(0, 120)}`,
        tdmReserved: false,
        features: null,
        l1: null,
        screenshots: 0,
      });
    }
  }
  return out;
}
