// 클라이언트 이벤트 전송(00장 8.2, POST /api/events, ASM-096). 실패는 화면 동작에 영향 주지 않는다.
const SID_KEY = "tf_sid";

function sessionId(): string {
  try {
    const v = sessionStorage.getItem(SID_KEY);
    if (v) return v;
    const n = crypto.randomUUID();
    sessionStorage.setItem(SID_KEY, n);
    return n;
  } catch {
    return crypto.randomUUID();
  }
}
function device(): "mobile" | "tablet" | "desktop" {
  const w = window.innerWidth;
  return w < 768 ? "mobile" : w < 1024 ? "tablet" : "desktop";
}

export function track(name: string, props: Record<string, unknown>): void {
  const body = JSON.stringify({
    events: [
      {
        eventId: crypto.randomUUID(),
        name,
        sessionId: sessionId(),
        device: device(),
        clientTs: new Date().toISOString(),
        props,
      },
    ],
  });
  void fetch("/api/events", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => undefined);
}
