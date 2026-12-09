// 01장 1.12.1 개발용 상태 트리거 `?__state=<state>`(ASM-208): NODE_ENV ≠ production 또는 APP_ENV ∈ {local, test}에서만.
// 배포 환경(staging·production)에서는 항상 무시한다. 상태 화면은 화면별 고정 픽스처로 렌더한다(시각 회귀 결정성).
type SP = Record<string, string | string[] | undefined> | URLSearchParams | null | undefined;

export function stateTriggerAllowed(): boolean {
  return (
    process.env.NODE_ENV !== "production" || ["local", "test"].includes(process.env.APP_ENV ?? "")
  );
}

/** 요청의 강제 상태(허용 목록 밖이면 null). */
export function forcedState<S extends string>(sp: SP, allowed: readonly S[]): S | null {
  if (!sp || !stateTriggerAllowed()) return null;
  const raw = sp instanceof URLSearchParams ? sp.get("__state") : sp.__state;
  const v = Array.isArray(raw) ? raw[0] : raw;
  return v && (allowed as readonly string[]).includes(v) ? (v as S) : null;
}
