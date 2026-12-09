"use client";
// S09 저장(01장 1.8.6): op마다 로컬 백업, 마지막 op 후 5초 자동 저장·[저장]·내보내기/공유 직전 저장,
// POST /api/mockups/:id/versions(Idempotency-Key) → pending → 버전 게이트 결과 폴링. 실패 2·4·8초 재시도 후 배너.
import { useCallback, useEffect, useRef, useState } from "react";
import type { EditState } from "@tastefit/api-contract";
import type { GateItem } from "../../../server/editor";
import { statusAction } from "./actions";

export type SaveStatus =
  "saved" | "saving" | "pending" | "passed" | "failed" | "error" | "conflict";
export type SaveTrigger = "autosave" | "manual" | "pre_export" | "pre_share";
const AUTOSAVE_MS = 5_000;
const RETRY_S = [2, 4, 8];
const POLL_MS = 1_000;
const POLL_MAX = 120;
export const backupKey = (mockupId: string): string => `tf_edit_${mockupId}`;

export interface LocalBackup {
  baseVersionId: string;
  editState: EditState;
}
export function readBackup(mockupId: string): LocalBackup | null {
  try {
    const raw = window.localStorage.getItem(backupKey(mockupId));
    return raw ? (JSON.parse(raw) as LocalBackup) : null;
  } catch {
    return null;
  }
}

const idemKey = (): string => `k_${crypto.randomUUID().replace(/-/g, "")}`;

export function useSave(o: {
  mockupId: string;
  versionId: string;
  gateStatus: string;
  gateFailed: GateItem[];
  savedKey: string;
  editState: EditState;
  stateKey: string;
  /** 상태 트리거 초기값(ASM-208). */
  initial?: SaveStatus | undefined;
  /** 422 EDIT_GATE_FAILED: 저장 거부(서버 상태 그대로) → 화면이 배너 + 마지막 op 되돌림(1.12). */
  onRejected?: ((failed: string[]) => void) | undefined;
}) {
  const [status, setStatus] = useState<SaveStatus>(
    (o.initial ?? o.gateStatus === "failed")
      ? "failed"
      : o.gateStatus === "pending"
        ? "pending"
        : "passed",
  );
  const [failed, setFailed] = useState<GateItem[]>(o.gateFailed);
  const statusRef = useRef<SaveStatus>(status);
  statusRef.current = status;
  const [versionId, setVersionId] = useState(o.versionId);
  const versionRef = useRef(o.versionId);
  const savedKey = useRef(o.savedKey);
  const latest = useRef({ es: o.editState, key: o.stateKey });
  latest.current = { es: o.editState, key: o.stateKey };
  const inflight = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const tries = useRef(0);
  const onRejected = useRef(o.onRejected);
  onRejected.current = o.onRejected;

  const poll = useCallback(
    async (vid: string) => {
      for (let i = 0; i < POLL_MAX; i += 1) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        if (versionRef.current !== vid) return;
        const s = await statusAction(o.mockupId, vid);
        if (!s || s.gateStatus === "pending") continue;
        setFailed(s.gateFailed);
        setStatus(s.gateStatus === "passed" ? "passed" : "failed");
        return;
      }
    },
    [o.mockupId],
  );

  const save = useCallback(
    async (trigger: SaveTrigger): Promise<boolean> => {
      clearTimeout(timer.current);
      if (inflight.current) await inflight.current;
      const { es, key } = latest.current;
      if (key === savedKey.current) return true; // 직전 저장과 렌더 입력이 같으면 요청하지 않는다
      const before = statusRef.current;
      const run = (async (): Promise<boolean> => {
        setStatus("saving");
        let r: Response;
        try {
          r = await fetch(`/api/mockups/${o.mockupId}/versions`, {
            method: "POST",
            headers: { "content-type": "application/json", "idempotency-key": idemKey() },
            body: JSON.stringify({ baseVersionId: versionRef.current, editState: es, trigger }),
          });
        } catch {
          r = new Response(null, { status: 599 });
        }
        const body = (await r.json().catch(() => ({}))) as {
          versionId?: string;
          error?: { code?: string; details?: { failed?: string[] } };
        };
        if (r.status === 201 && body.versionId) {
          tries.current = 0;
          savedKey.current = key;
          versionRef.current = body.versionId;
          setVersionId(body.versionId);
          setFailed([]);
          setStatus("pending");
          void poll(body.versionId);
          return true;
        }
        if (r.status === 409 && body.error?.code === "VERSION_CONFLICT") {
          setStatus("conflict");
          return false;
        }
        if (r.status === 422) {
          tries.current = 0;
          setStatus(before === "saving" ? "passed" : before);
          onRejected.current?.(body.error?.details?.failed ?? []);
          return false;
        }
        // 네트워크·서버 오류: 2·4·8초 재시도, 3회 실패 후 배너(로컬 백업은 남아 있다)
        const wait = RETRY_S[tries.current];
        tries.current += 1;
        if (wait === undefined) {
          setStatus("error");
          return false;
        }
        setStatus("saving");
        timer.current = setTimeout(() => void save(trigger), wait * 1000);
        return false;
      })();
      inflight.current = run;
      try {
        return await run;
      } finally {
        inflight.current = null;
      }
    },
    [o.mockupId, poll],
  );

  // op마다 로컬 백업 + 5초 무입력 자동 저장
  useEffect(() => {
    if (o.stateKey === savedKey.current) return;
    try {
      const b: LocalBackup = { baseVersionId: versionRef.current, editState: o.editState };
      window.localStorage.setItem(backupKey(o.mockupId), JSON.stringify(b));
    } catch {
      // 저장소 불가(사파리 개인 모드 등): 서버 저장만
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save("autosave"), AUTOSAVE_MS);
  }, [o.stateKey, o.editState, o.mockupId, save]);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (o.gateStatus === "pending") void poll(o.versionId);
  }, [o.gateStatus, o.versionId, poll]);

  const dirty = o.stateKey !== savedKey.current;
  const retry = useCallback(() => {
    tries.current = 0;
    void save("manual");
  }, [save]);
  /** 저장·게이트 판정이 끝날 때까지 기다린다(공유 직전, 1.10.1). */
  const settled = useCallback(async (): Promise<SaveStatus> => {
    for (let i = 0; i < POLL_MAX; i += 1) {
      const s = statusRef.current;
      if (s !== "saving" && s !== "pending") return s;
      await new Promise((r) => setTimeout(r, POLL_MS / 2));
    }
    return statusRef.current;
  }, []);
  const currentVersion = useCallback(() => versionRef.current, []);
  return { status, failed, versionId, dirty, save, retry, settled, currentVersion };
}
