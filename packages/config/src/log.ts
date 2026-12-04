// 06장 6.12.1 구조화 로그(ASM-173 ①): JSON 1줄, 공통 필드 {ts, level, service, env, version, requestId, …}.
// pino는 허용 목록 밖이라 쓰지 않는다. 리댁션 키 + 이메일·전화·IPv4 정규식 치환을 싱크 전에 적용(08장 AC-08-53, AC-06-29).
export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogService = "web" | "preview" | "worker" | "ingest" | "eval";
export type LogFields = Record<string, unknown>;

/** 6.12.1 redact 경로의 마지막 키(`*.brand` 등). 값은 "[redacted]". */
const REDACT_KEYS = new Set([
  "brand",
  "email",
  "phone",
  "password",
  "cookie",
  "authorization",
  "ip",
  "prompt",
  "copy",
]);
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE = /(?:\+?82[-.\s]?)?0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}/g;
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
/** 리댁션 재귀 상한. */
const MAX_DEPTH = 10;
const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

type Sink = (line: string) => void;
// src·dist 두 모듈 인스턴스가 섞여도(테스트) 같은 싱크를 쓰도록 전역 심볼에 둔다
const KEY = Symbol.for("tastefit.logSink");
const g = globalThis as unknown as Record<symbol, Sink | null | undefined>;

/** 테스트용: 모든 로그 줄을 받는다. null이면 기본(stdout). */
export function setLogSink(fn: Sink | null): void {
  g[KEY] = fn;
}

/** 문자열 안의 이메일·전화·IPv4를 치환한다. */
export function scrubText(s: string): string {
  return s.replace(EMAIL, "[email]").replace(IPV4, "[ip]").replace(PHONE, "[phone]");
}
/** 리댁션 키는 값 전체를, 나머지 문자열은 정규식 치환을 적용한 사본. */
export function redact(v: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return "[depth]";
  if (typeof v === "string") return scrubText(v);
  if (Array.isArray(v)) return v.map((x) => redact(x, depth + 1));
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v))
      out[k] = REDACT_KEYS.has(k) ? "[redacted]" : redact(x, depth + 1);
    return out;
  }
  return v;
}

export interface Logger {
  log(level: LogLevel, msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
}

/** service별 로거. env·version은 APP_ENV·GIT_SHA(없으면 'dev'), 최소 수준은 LOG_LEVEL(기본 info). */
export function createLogger(service: LogService): Logger {
  const min = (): number => LEVELS[(process.env.LOG_LEVEL as LogLevel) ?? "info"] ?? LEVELS.info;
  const log = (level: LogLevel, msg: string, fields: LogFields = {}): void => {
    const sink = g[KEY] ?? null;
    if (LEVELS[level] < min() && !sink) return;
    const rec = {
      ts: new Date().toISOString(),
      level,
      service,
      env: process.env.APP_ENV ?? "local",
      version: process.env.GIT_SHA ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "dev",
      msg: scrubText(msg),
      ...(redact(fields) as LogFields),
    };
    const line = JSON.stringify(rec);
    if (sink) sink(line);
    else (level === "error" ? process.stderr : process.stdout).write(`${line}\n`);
  };
  return {
    log,
    info: (m, f) => log("info", m, f),
    warn: (m, f) => log("warn", m, f),
    error: (m, f) => log("error", m, f),
  };
}
