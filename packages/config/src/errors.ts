// 06장 6.12 오류 보고(Sentry 형식 이벤트, ASM-198 ③): sendDefaultPii=false + beforeSend 리댁션(6.12.1 키·이메일·전화·IPv4 치환, 08장 AC-08-53).
// Sentry SDK는 의존성 허용 목록 밖(HUMAN_TODO) → 이벤트 조립·스크러빙은 여기서 하고 전송은 주입한 transport로만 한다.
// dsn이 없으면 no-op(09장 9.6.3).
import { redact } from "./log.js";

export interface ErrorEvent {
  event_id: string;
  timestamp: string;
  level: "error" | "warning" | "info";
  environment: string;
  release: string;
  message?: string;
  exception?: { type: string; value: string; stacktrace?: string }[];
  request?: Record<string, unknown>;
  user?: Record<string, unknown>;
  extra?: Record<string, unknown>;
  tags?: Record<string, string>;
}
export interface ErrorTransport {
  send(e: ErrorEvent): Promise<void>;
}
export interface ErrorContext {
  request?: Record<string, unknown>;
  user?: Record<string, unknown>;
  extra?: Record<string, unknown>;
  tags?: Record<string, string>;
}
export interface ErrorReporter {
  captureException(err: unknown, ctx?: ErrorContext): Promise<void>;
  captureMessage(msg: string, ctx?: ErrorContext): Promise<void>;
}

/** sendDefaultPii=false: 사용자 식별은 id만, 요청은 URL 경로·메서드만(헤더·쿠키·쿼리·본문 제거). */
function minimize(ctx: ErrorContext): ErrorContext {
  const out: ErrorContext = {};
  if (ctx.user?.id !== undefined) out.user = { id: String(ctx.user.id) };
  if (ctx.request) {
    const url = typeof ctx.request.url === "string" ? ctx.request.url.split("?")[0] : undefined;
    out.request = {
      ...(url ? { url } : {}),
      ...(typeof ctx.request.method === "string" ? { method: ctx.request.method } : {}),
    };
  }
  if (ctx.extra) out.extra = ctx.extra;
  if (ctx.tags) out.tags = ctx.tags;
  return out;
}

/** beforeSend: 남은 모든 문자열에 리댁션·정규식 치환. */
export function beforeSend(e: ErrorEvent): ErrorEvent {
  return redact(e) as ErrorEvent;
}

export function createErrorReporter(o: {
  dsn?: string;
  transport: ErrorTransport;
  environment?: string;
  release?: string;
}): ErrorReporter {
  const dsn = o.dsn ?? process.env.SENTRY_DSN ?? "";
  const base = (): Pick<ErrorEvent, "event_id" | "timestamp" | "environment" | "release"> => ({
    event_id: crypto.randomUUID().replace(/-/g, ""),
    timestamp: new Date().toISOString(),
    environment: o.environment ?? process.env.APP_ENV ?? "local",
    release: o.release ?? process.env.GIT_SHA ?? "dev",
  });
  const send = async (e: ErrorEvent): Promise<void> => {
    if (!dsn) return;
    await o.transport.send(beforeSend(e));
  };
  return {
    captureException: (err, ctx = {}) => {
      const x = err instanceof Error ? err : new Error(String(err));
      return send({
        ...base(),
        level: "error",
        exception: [
          { type: x.name, value: x.message, ...(x.stack ? { stacktrace: x.stack } : {}) },
        ],
        ...minimize(ctx),
      });
    },
    captureMessage: (msg, ctx = {}) =>
      send({ ...base(), level: "info", message: msg, ...minimize(ctx) }),
  };
}
