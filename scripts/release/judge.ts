// release:check 판정(07장 7.11.2, 09장 9.9.1): 카탈로그 대조·보류 허용표·blockable·종료 코드. 순수 함수(입력 = 단계 결과·정책·BLK·보류 조건).
import { existsSync, readFileSync } from "node:fs";

export type Status = "pass" | "fail" | "temp" | "manual" | "needs_live" | "needs_ci";
export const STATUSES: readonly Status[] = [
  "pass",
  "fail",
  "temp",
  "manual",
  "needs_live",
  "needs_ci",
];
export const DEFERRED: readonly Status[] = ["temp", "manual", "needs_live", "needs_ci"];

export interface StepResult {
  id: string;
  gate: string;
  status: Status;
  blockedBy: string | null;
  evidence: string;
}
export interface Policy {
  steps: [string, string][];
  deferrable: Record<string, string[]>;
  blockable: string[];
  exitCodes: { pass: number; fail: number; deferredOk: number; blockedRecorded: number };
}
export interface Blk {
  id: string;
  kind: string;
  open: boolean;
  repro: string[];
  /** "- 단계: a, b" 줄에 적힌 release:check 단계 ID(그 단계의 fail에 자동 연결). */
  steps: string[];
}
/** 보류 상태별 조건이 지금 충족되는지(단계 ID별). */
export type DeferCondition = (status: Status, id: string) => boolean;

/** BLOCKED.md(9.5.3 형식): `## BLK-n · M · 유형 · 시각`, `- 재현…: 명령`, `- 상태: open`. */
export function readBlocked(path: string): Blk[] {
  if (!existsSync(path)) return [];
  const out: Blk[] = [];
  let cur: Blk | null = null;
  for (const l of readFileSync(path, "utf8").split("\n")) {
    const h = /^## (BLK-\d+) · [^·]+ · ([\w-]+)/.exec(l);
    if (h?.[1] && h[2]) {
      cur = { id: h[1], kind: h[2], open: false, repro: [], steps: [] };
      out.push(cur);
    } else if (cur && /^- 재현/.test(l)) {
      const cmd = l.replace(/^- 재현[^:]*:\s*/, "").trim();
      if (cmd) cur.repro.push(cmd);
    } else if (cur && /^- 단계:/.test(l))
      cur.steps.push(
        ...l
          .replace(/^- 단계:\s*/, "")
          .split(/[,\s]+/)
          .map((x) => x.replace(/`/g, ""))
          .filter(Boolean),
      );
    else if (cur && /^- 상태:\s*open/.test(l)) cur.open = true;
  }
  return out;
}

/** 허용표에서 이 단계가 보류될 수 있는 상태(`*`는 접두어 일치). 없으면 null. */
export function deferrableAs(policy: Policy, id: string): Status | null {
  for (const [st, ids] of Object.entries(policy.deferrable))
    if (ids.some((p) => (p.endsWith("*") ? id.startsWith(p.slice(0, -1)) : p === id)))
      return st as Status;
  return null;
}

/** blockable 단계의 fail에 자동으로 연결할 BLK 유형(09장 9.9.2: sim-limit·survey-items). */
export const BLOCKABLE_KIND: Record<string, string> = {
  "sim-diagnosis-gate": "sim-limit",
  "survey-items-count": "survey-items",
};

export interface Judgement {
  exitCode: number;
  problems: string[];
  steps: StepResult[];
}

export function judge(
  policy: Policy,
  reported: StepResult[],
  blks: Blk[],
  cond: DeferCondition,
): Judgement {
  const problems: string[] = [];
  const catalog = new Map(policy.steps.map(([id, g]) => [id, g]));
  const seen = new Set<string>();
  const steps: StepResult[] = [];
  for (const r of reported) {
    if (!catalog.has(r.id)) problems.push(`카탈로그 밖 단계 ${r.id}`);
    if (seen.has(r.id)) problems.push(`중복 단계 ${r.id}`);
    seen.add(r.id);
    if (!STATUSES.includes(r.status))
      problems.push(`${r.id}: 상태 ${String(r.status)} 카탈로그 밖`);
    const s = { ...r };
    // blockable 단계 fail에 BLK가 없으면 같은 유형의 open BLK를 연결한다
    const kind = BLOCKABLE_KIND[s.id];
    if (s.status === "fail" && !s.blockedBy && kind)
      s.blockedBy = blks.find((b) => b.open && b.kind === kind && b.repro.length > 0)?.id ?? null;
    // BLK 항목이 "- 단계:"로 이 단계를 가리키면 연결한다(blockable 판정은 아래에서 BLK 유형으로)
    if (s.status === "fail" && !s.blockedBy)
      s.blockedBy = blks.find((b) => b.open && b.steps.includes(s.id))?.id ?? null;
    steps.push(s);
  }
  for (const id of catalog.keys()) if (!seen.has(id)) problems.push(`누락 단계 ${id}`);

  let fails = 0;
  let unblocked = 0;
  let deferred = 0;
  for (const s of steps) {
    if (DEFERRED.includes(s.status)) {
      deferred++;
      const allowed = deferrableAs(policy, s.id);
      if (allowed !== s.status) problems.push(`${s.id}: 허용표 밖 보류 ${s.status}`);
      else if (!cond(s.status, s.id)) problems.push(`${s.id}: 보류 ${s.status} 조건 불충족`);
    } else if (s.status === "fail") {
      fails++;
      const b = s.blockedBy ? blks.find((x) => x.id === s.blockedBy) : undefined;
      const ok =
        !!b &&
        b.open &&
        b.repro.length > 0 &&
        (policy.blockable.includes(s.id) || b.kind === "locked-conflict");
      if (!ok) {
        unblocked++;
        problems.push(
          `${s.id}: fail${s.blockedBy ? `(blockedBy ${s.blockedBy}: open·재현 명령·blockable 조건 불충족)` : ""}`,
        );
      }
    }
  }
  const e = policy.exitCodes;
  const exitCode =
    problems.length > 0 || unblocked > 0
      ? e.fail
      : fails > 0
        ? e.blockedRecorded
        : deferred > 0
          ? e.deferredOk
          : e.pass;
  return { exitCode, problems, steps };
}

/** 게이트 상태: fail 하나라도 → fail, 전부 pass → pass, 그 밖은 첫 보류 상태. */
export function gateStatus(steps: StepResult[]): Status {
  if (steps.some((s) => s.status === "fail")) return "fail";
  return steps.find((s) => s.status !== "pass")?.status ?? "pass";
}
