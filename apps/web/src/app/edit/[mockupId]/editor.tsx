"use client";
// S09 편집(01장 1.8): 스텝·후보 카드·섹션·텍스트 조작 → EditState → 브라우저 컴파일(ASM-160, 서버 확인은 디바운스) → srcdoc 교체(더블 버퍼).
// 표시 iframe은 sandbox="" + 스크립트 0, postMessage·message 리스너 0(R-17, AC-01-52). 슬롯 위치는 측정용 iframe
// (sandbox="allow-same-origin", 스크립트 불가)에서 부모가 직접 잰다(04장 D-0413).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EditOptions, EditPreview } from "../../../server/edit-options";
import type { EditorView, S09State } from "../../../server/editor";
import { KO, t, type CopyKey } from "../../../copy/ko";
import {
  canRedo,
  canUndo,
  initModel,
  pushOp,
  redo,
  stateKey,
  toEditState,
  undo,
  valueOf,
  type EditModel,
  type EditOrig,
  type OpInput,
} from "../../../lib/editor-state";
import { clientPreview } from "../../../lib/edit-preview";
import { previewAction } from "./actions";
import type { S10State, S11State } from "../../../lib/edit-states";
import { ExportModal } from "./export-modal";
import { ShareModal } from "./share-modal";
import { backupKey, readBackup, useSave, type SaveStatus } from "./use-save";

/** 브라우저 미리보기 뒤 서버 확인(조화·게이트·서체 서브셋) 지연. AC-06-42 측정 구간에 요청이 끼지 않게 1초보다 길게. */
const VERIFY_DEBOUNCE_MS = 1500;

const VIEWPORTS = [
  { w: 1280, key: "preview.desktop" },
  { w: 768, key: "preview.tablet" },
  { w: 375, key: "preview.mobile" },
] as const;
type Vw = (typeof VIEWPORTS)[number]["w"];
const STEP_KEYS = [
  ["shape.radius_family", "edit.radius"],
  ["space.density", "edit.density"],
  ["depth.shadow_level", "edit.shadow"],
  ["type.scale_ratio", "edit.scale"],
] as const;
type Tab = "style" | "section" | "text";
type Rect = { x: number; y: number; w: number; h: number };
/** 텍스트 입력 정지 = 1 op(1.8.4). */
const TEXT_IDLE_MS = 500;
const HIGHLIGHT_MS = 1000;

function origOf(o: EditOptions): EditOrig {
  return {
    l2: o.original,
    order: o.sections.map((s) => s.id),
    variants: Object.fromEntries(o.sections.map((s) => [s.id, s.variant])),
    texts: Object.fromEntries(o.texts.map((x) => [x.path, x.value])),
    images: Object.fromEntries(o.images.map((x) => [x.path, x.current])),
  };
}
let opSeq = 0;
const newOpId = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `op-${Date.now()}-${(opSeq += 1)}`;

/** 상태 트리거(01장 1.12.1, ASM-208)의 초기 배너·저장 상태·배치. */
const FORCED_BANNER: Partial<Record<S09State, CopyKey>> = {
  auto_fixed: "edit.contrastFixed",
  contrast_rejected: "edit.contrastReject",
  edit_gate_failed: "error.EDIT_GATE_FAILED",
};
const FORCED_SAVE: Partial<Record<S09State, SaveStatus>> = {
  save_failed: "error",
  version_conflict: "conflict",
};
const FORCED_MODE: Partial<Record<S09State, "narrow" | "touch">> = {
  mobile_readonly: "touch",
  narrow_edit: "narrow",
};

export function Editor({
  view,
  forced,
  forcedModal,
}: {
  view: EditorView;
  forced?: S09State | undefined;
  /** S10·S11 상태 트리거(?modal=…&__state=…). */
  forcedModal?: { export?: S10State; share?: S11State } | undefined;
}) {
  const o = view.options;
  const orig = useMemo(() => origOf(o), [o]);
  const [model, setModel] = useState<EditModel>(() => initModel(orig, view.saved.editState));
  const [pv, setPv] = useState<EditPreview>(view.preview);
  const [banner, setBanner] = useState<CopyKey | null>(
    forced ? (FORCED_BANNER[forced] ?? null) : null,
  );
  const es = useMemo(() => toEditState(model), [model]);
  const sk = useMemo(() => stateKey(es), [es]);
  const saver = useSave({
    mockupId: view.mockupId,
    versionId: view.saved.versionId,
    gateStatus: view.saved.gateStatus,
    gateFailed: view.saved.gateFailed,
    savedKey: useMemo(() => stateKey(view.saved.editState), [view.saved.editState]),
    editState: es,
    stateKey: sk,
    initial: forced ? FORCED_SAVE[forced] : undefined,
    onRejected: (failed) => {
      // 1.12 EDIT_GATE_FAILED: 배너 + 마지막 op 되돌림(G-13 텍스트 남용은 별도 문구)
      setBanner(
        failed.includes("GATE_FAILED:G-13") ? "edit.g13Reverted" : "error.EDIT_GATE_FAILED",
      );
      undoRef.current();
    },
  });
  const undoRef = useRef<() => void>(() => undefined);
  const [showGate, setShowGate] = useState(forced === "gate_failed");
  const saveFn = saver.save;
  const preExport = useCallback(() => saveFn("pre_export"), [saveFn]);
  const preShare = useCallback(() => saveFn("pre_share"), [saveFn]);
  // 모달(?modal=export|share, 1.9·1.10.1)
  const [modal, setModal] = useState<"export" | "share" | null>(null);
  useEffect(() => {
    const m = new URLSearchParams(window.location.search).get("modal");
    if (m === "export" || m === "share") setModal(m);
  }, []);
  // 모달을 닫으면 초점을 연 트리거로 되돌린다(01장 1.13.3 Modal, AC-01-48). URL로 바로 연 경우는 그 모달의 헤더 버튼
  const modalTrigger = useRef<HTMLElement | null>(null);
  const openModal = (m: "export" | "share" | null) => {
    if (m) modalTrigger.current = document.activeElement as HTMLElement | null;
    else {
      const back =
        modalTrigger.current && modalTrigger.current !== document.body
          ? modalTrigger.current
          : document.querySelector<HTMLElement>(`[data-testid="${modal ?? "export"}"]`);
      modalTrigger.current = null;
      setTimeout(() => back?.focus(), 0);
    }
    setModal(m);
    const u = new URL(window.location.href);
    if (m) u.searchParams.set("modal", m);
    else u.searchParams.delete("modal");
    window.history.replaceState(null, "", u);
  };
  const [tab, setTab] = useState<Tab>("style");
  const [narrowTab, setNarrowTab] = useState<"preview" | "edit">(
    forced === "narrow_edit" ? "edit" : "preview",
  );
  const [vw, setVw] = useState<Vw>(1280);
  const [comparing, setComparing] = useState(false);
  const [mode, setMode] = useState<"wide" | "tablet" | "narrow" | "touch">(
    (forced && FORCED_MODE[forced]) ?? "wide",
  );
  const [drawer, setDrawer] = useState(false);
  const seq = useRef(0);
  const modelRef = useRef(model);
  modelRef.current = model;

  // 로컬 백업 복원(같은 기준 버전의 미저장 변경, 1.8.6 ①)
  useEffect(() => {
    const b = readBackup(view.mockupId);
    if (!b || b.baseVersionId !== view.saved.versionId) return;
    if (stateKey(b.editState) === stateKey(view.saved.editState)) return;
    void commit(initModel(orig, b.editState));
    // 마운트 1회
  }, []);
  // 뷰포트 판정(1.8.2·1.8.7): ≥1024 wide, 768~1023 tablet(드로어), <768 1열, 터치 전용 소형 = 편집 불가
  useEffect(() => {
    // 편집 허용 판정은 마운트 때 1회(AC-01-56 ②), 배치(드로어·1열)는 폭 변화를 따른다
    // 01장 1.3.1: 편집 허용 = (pointer: fine) 또는 screen.width ≥ 768. 아니면 터치 전용 소형 기기(읽기 전용)
    if (forced && FORCED_MODE[forced]) return; // 상태 트리거가 배치를 고정
    const touch = !(window.matchMedia("(pointer: fine)").matches || window.screen.width >= 768);
    const narrow = window.matchMedia("(max-width: 767px)");
    const tablet = window.matchMedia("(max-width: 1023px)");
    const f = () =>
      setMode(touch ? "touch" : narrow.matches ? "narrow" : tablet.matches ? "tablet" : "wide");
    f();
    for (const m of [narrow, tablet]) m.addEventListener("change", f);
    return () => {
      for (const m of [narrow, tablet]) m.removeEventListener("change", f);
    };
  }, []);
  useEffect(() => {
    if (mode === "narrow" || mode === "touch") setVw(375);
    else if (mode === "tablet") setVw(768);
  }, [mode]);

  /** 모델 갱신 → 브라우저 미리보기(05g3, ASM-160: 키트 병합 + isomorphic 컴파일, 네트워크 0). 대비 위반이면 조작 거부
   *  (이전 모델 유지, 1.8.5). 조화 점수·정적 게이트 배너와 글자가 바뀐 서체 서브셋은 디바운스 서버 확인이 채운다.
   *  키트에 없는 조합이거나 서브셋이 아직 없는 글자 집합(텍스트 편집)이면 서버 미리보기(ASM-148 경로). */
  const fontsReady = useRef(new Set(view.compile.fontHashes));
  const verifyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(verifyTimer.current), []);
  const commit = useCallback(
    async (next: EditModel) => {
      const prev = modelRef.current;
      if (next === prev) return;
      const es = toEditState(next);
      const my = (seq.current += 1);
      clearTimeout(verifyTimer.current);
      const reject = () => {
        setModel(prev);
        setBanner("edit.contrastReject");
        const back = clientPreview(view.compile, view.kit, toEditState(prev));
        if (back) setPv((p) => ({ ...p, html: back.html, headlineWarn: back.headlineWarn }));
      };
      const local = clientPreview(view.compile, view.kit, es);
      if (local && fontsReady.current.has(local.fonts.hash)) {
        if (local.contrast.length > 0) {
          setBanner("edit.contrastReject");
          return;
        }
        setModel(next);
        setPv((p) => ({ ...p, html: local.html, headlineWarn: local.headlineWarn }));
        setBanner((b) => (b === "edit.contrastReject" ? null : b));
        verifyTimer.current = setTimeout(() => {
          void previewAction(view.mockupId, es).then((r) => {
            if (my !== seq.current || !r) return;
            if (r.contrast.length > 0) return reject();
            setPv(r);
          });
        }, VERIFY_DEBOUNCE_MS);
        return;
      }
      setModel(next);
      const r = await previewAction(view.mockupId, es);
      if (local && r) fontsReady.current.add(local.fonts.hash);
      if (my !== seq.current || !r) return;
      if (r.contrast.length > 0) return reject();
      setPv(r);
      setBanner((b) => (b === "edit.contrastReject" ? null : b));
    },
    [view.mockupId, view.compile, view.kit],
  );
  const op = useCallback(
    (i: OpInput) => void commit(pushOp(modelRef.current, i, newOpId(), new Date().toISOString())),
    [commit],
  );
  /** 조화 경고 [추천값으로 되돌리기]: 스타일(L2)만 v1 값으로(op 여러 개, 미리보기 1회). */
  const revertStyle = () => {
    let m = modelRef.current;
    for (const [k, v] of Object.entries(o.original))
      m = pushOp(m, { kind: "step", path: k, after: v }, newOpId(), new Date().toISOString());
    void commit(m);
  };
  const doUndo = useCallback(() => void commit(undo(modelRef.current)), [commit]);
  const doRedo = useCallback(() => void commit(redo(modelRef.current)), [commit]);
  undoRef.current = doUndo;

  // 단축키(1.8.6): 입력란 안에서는 브라우저 기본 동작
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        doUndo();
      } else if ((k === "z" && e.shiftKey) || (k === "y" && e.ctrlKey)) {
        e.preventDefault();
        doRedo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doUndo, doRedo]);

  const val = (key: string): string => String(valueOf(model, key));
  const heroPath = o.texts.find((x) => /^slots\.[^.]+\.headline$/.test(x.path))?.path ?? "";
  const heroHeadline = heroPath ? val(`T:${heroPath}`) : "";
  const harmonyLow = pv.harmony < pv.harmonyFloor;
  const shown = comparing ? view.original : pv;

  // ── 미리보기: 더블 버퍼 표시 iframe + 측정 iframe ──
  const [bufs, setBufs] = useState<[string, string]>([shown.html, ""]);
  const [front, setFront] = useState(0);
  const pending = useRef<string | null>(null);
  useEffect(() => {
    if (bufs[front] === shown.html) return;
    // 뒤 버퍼가 이미 같은 문서면(A→B→A) load가 다시 오지 않는다 → 바로 교대
    if (bufs[1 - front] === shown.html) {
      setFront(1 - front);
      return;
    }
    pending.current = shown.html;
    setBufs((b) => (front === 0 ? [b[0], shown.html] : [shown.html, b[1]]));
  }, [shown.html, bufs, front]);
  const onBufLoad = (i: number) => {
    if (i !== front && bufs[i] === pending.current) {
      pending.current = null;
      setFront(i);
    }
  };
  const [height, setHeight] = useState(800);
  const [rects, setRects] = useState<Record<string, Rect[]>>({});
  const measure = useRef<HTMLIFrameElement | null>(null);
  const onMeasure = async () => {
    const doc = measure.current?.contentDocument;
    if (!doc) return;
    await doc.fonts.ready;
    setHeight(doc.documentElement.scrollHeight);
    const out: Record<string, Rect[]> = {};
    for (const el of Array.from(doc.querySelectorAll<HTMLElement>("[data-slot-id]"))) {
      const id = el.dataset.slotId ?? "";
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      (out[id] ??= []).push({
        x: r.left,
        y: r.top + doc.documentElement.scrollTop,
        w: r.width,
        h: r.height,
      });
    }
    setRects(out);
  };
  // SSR된 srcdoc은 하이드레이션 전에 load가 끝날 수 있다 → 마운트 때 한 번 직접 잰다
  useEffect(() => {
    if (measure.current?.contentDocument?.readyState === "complete") void onMeasure();
  }, []);
  const stage = useRef<HTMLDivElement | null>(null);
  const [stageW, setStageW] = useState(1000);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStageW(el.clientWidth));
    ro.observe(el);
    setStageW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const scale = Math.min(1, stageW / vw);
  const [hl, setHl] = useState<string | null>(null);
  const focusSlot = (path: string) => {
    setTab("text");
    setNarrowTab("edit");
    setDrawer(true);
    setTimeout(() => document.getElementById(`slot-${path}`)?.focus(), 0);
  };
  const scrollTo = (sectionId: string) => {
    const r = Object.entries(rects).find(([k]) => k.startsWith(`${sectionId}.`))?.[1]?.[0];
    if (r && stage.current) stage.current.scrollTop = r.y * scale;
    setHl(sectionId);
    setTimeout(() => setHl(null), HIGHLIGHT_MS);
  };

  // ── 패널 ──
  const stylePanel = (
    <div className="svc-edit-tabpanel" role="tabpanel" aria-label={KO["edit.tab.style"]}>
      <h3>{KO["edit.pairing"]}</h3>
      <div role="radiogroup" aria-label={KO["edit.pairing"]} className="svc-edit-cards">
        {o.pairings.map((p) => {
          const on = val("type.pairing_id") === p.id;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={on}
              className="svc-edit-card"
              onClick={() => op({ kind: "candidate", path: "type.pairing_id", after: p.id })}
            >
              <span
                style={{ fontFamily: `"${p.headingFamily}"` }}
                className="svc-edit-card__sample"
              >
                {view.brandName}
                <br />
                {heroHeadline.slice(0, 20)}
              </span>
              <span className="svc-muted">{p.nameKo}</span>
              {p.id === o.original["type.pairing_id"] ? (
                <span className="svc-badge">{KO["edit.recommended"]}</span>
              ) : null}
            </button>
          );
        })}
      </div>
      <h3>{KO["edit.palette"]}</h3>
      <div role="radiogroup" aria-label={KO["edit.palette"]} className="svc-edit-cards">
        {o.palettes.map((p) => {
          const on = val("color.palette_id") === p.id;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={on}
              className="svc-edit-card"
              onClick={() => op({ kind: "candidate", path: "color.palette_id", after: p.id })}
            >
              <span className="svc-edit-chips">
                {p.chips.map((c, i) => (
                  <span key={i} className="svc-edit-chip">
                    <span
                      className="svc-edit-swatch"
                      style={{ background: c.hex }}
                      aria-hidden="true"
                    />
                    <span>{c.brand ? KO["edit.brandChip"] : c.name}</span>
                  </span>
                ))}
              </span>
              {p.id === o.original["color.palette_id"] ? (
                <span className="svc-badge">{KO["edit.recommended"]}</span>
              ) : null}
            </button>
          );
        })}
      </div>
      {STEP_KEYS.map(([key, label]) => {
        const steps = o.steps[key];
        const cur = val(key);
        const idx = steps.findIndex((s) => s.value === cur);
        const name = (v: string) => KO[`edit.step.${key}.${v}` as CopyKey];
        const move = (to: number) => {
          const s = steps[to];
          if (!s || s.disabled) return;
          op({ kind: "step", path: key, after: s.value });
        };
        const nextEnabled = (dir: 1 | -1) => {
          for (let i = idx + dir; i >= 0 && i < steps.length; i += dir)
            if (!steps[i]?.disabled) return i;
          return -1;
        };
        return (
          <div key={key} className="svc-edit-step">
            <h3 id={`lbl-${key}`}>{KO[label]}</h3>
            <div
              role="slider"
              tabIndex={0}
              aria-labelledby={`lbl-${key}`}
              aria-valuemin={0}
              aria-valuemax={steps.length - 1}
              aria-valuenow={idx}
              aria-valuetext={name(cur)}
              data-key={key}
              onKeyDown={(e) => {
                const enabled = steps.map((s, i) => (s.disabled ? -1 : i)).filter((i) => i >= 0);
                let to = -1;
                if (e.key === "ArrowRight" || e.key === "ArrowUp") to = nextEnabled(1);
                else if (e.key === "ArrowLeft" || e.key === "ArrowDown") to = nextEnabled(-1);
                else if (e.key === "Home") to = enabled[0] ?? -1;
                else if (e.key === "End") to = enabled[enabled.length - 1] ?? -1;
                else return;
                e.preventDefault();
                if (to >= 0 && to !== idx) move(to);
              }}
              className="svc-edit-dots"
            >
              {steps.map((s, i) => (
                <button
                  key={s.value}
                  type="button"
                  tabIndex={-1}
                  aria-hidden="true"
                  data-value={s.value}
                  data-current={i === idx}
                  disabled={s.disabled}
                  title={s.disabled ? KO["edit.stepDisabled"] : undefined}
                  className="svc-edit-dot"
                  onClick={() => move(i)}
                >
                  <span>{name(s.value)}</span>
                  {s.value === o.original[key] ? (
                    <span className="svc-badge">{KO["edit.recommended"]}</span>
                  ) : null}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      <button
        type="button"
        className="svc-btn svc-btn--text"
        onClick={() => {
          if (window.confirm(KO["edit.reset.confirm"])) op({ kind: "reset", path: "*", after: "" });
        }}
      >
        {KO["edit.reset"]}
      </button>
    </div>
  );

  const order = (valueOf(model, "sections.order") as string[]) ?? orig.order;
  const secById = new Map(o.sections.map((s) => [s.id, s]));
  const sectionPanel = (
    <div className="svc-edit-tabpanel" role="tabpanel" aria-label={KO["edit.tab.section"]}>
      <ol className="svc-edit-sections">
        {order.map((id, i) => {
          const s = secById.get(id);
          if (!s) return null;
          const hidden = valueOf(model, `sections[${id}].hidden`) === true;
          const variant = val(`sections[${id}].variant`);
          const moveTo = (to: number) => {
            const next = [...order];
            next.splice(i, 1);
            next.splice(to, 0, id);
            op({ kind: "section_order", path: "sections.order", after: next });
            scrollTo(id);
          };
          return (
            <li key={id} data-section={id} data-hidden={hidden}>
              <span>{s.nameKo}</span>
              <button
                type="button"
                className="svc-btn svc-btn--text"
                disabled={s.fixed || i <= 1}
                onClick={() => moveTo(i - 1)}
                aria-label={`${s.nameKo} 위로`}
              >
                ↑
              </button>
              <button
                type="button"
                className="svc-btn svc-btn--text"
                disabled={s.fixed || i === order.length - 1}
                onClick={() => moveTo(i + 1)}
                aria-label={`${s.nameKo} 아래로`}
              >
                ↓
              </button>
              <button
                type="button"
                className="svc-btn svc-btn--text"
                aria-pressed={!hidden}
                disabled={!s.hideable && !hidden}
                title={s.hideReason ?? undefined}
                aria-label={`${s.nameKo} ${hidden ? "보이기" : "숨기기"}`}
                onClick={() =>
                  op({ kind: "section_hide", path: `sections[${id}].hidden`, after: !hidden })
                }
              >
                {hidden ? "숨김" : "보임"}
              </button>
              {s.variants.length ? (
                <div role="radiogroup" aria-label={`${s.nameKo} 구성`} className="svc-edit-cards">
                  {[s.variant, ...s.variants].map((v) => (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={variant === v}
                      className="svc-edit-card"
                      onClick={() =>
                        op({ kind: "candidate", path: `sections[${id}].variant`, after: v })
                      }
                    >
                      {v.split(".")[1] ?? v}
                    </button>
                  ))}
                </div>
              ) : null}
              {o.images
                .filter((im) => im.path.startsWith(`slots.${id}.`))
                .map((im) => (
                  <div
                    key={im.path}
                    role="radiogroup"
                    aria-label={`${s.nameKo} 이미지`}
                    className="svc-edit-cards"
                  >
                    {[im.current, ...im.candidates].map((a) => (
                      <button
                        key={a}
                        type="button"
                        role="radio"
                        aria-checked={val(`I:${im.path}`) === a}
                        className="svc-edit-card"
                        onClick={() => op({ kind: "candidate", path: im.path, after: a })}
                      >
                        {a.replace(/^tmp_img:/, "")}
                      </button>
                    ))}
                  </div>
                ))}
            </li>
          );
        })}
      </ol>
    </div>
  );

  const examples = o.texts.filter((x) => x.example && val(`T:${x.path}`) === x.value).length;
  const textPanel = (
    <div className="svc-edit-tabpanel" role="tabpanel" aria-label={KO["edit.tab.text"]}>
      {examples > 0 ? <p className="svc-muted">확인이 필요한 예시 문구 {examples}곳</p> : null}
      {o.texts.map((x) => (
        <TextField
          key={x.path}
          id={`slot-${x.path}`}
          label={`${x.sectionNameKo} · ${x.slotLabel}`}
          maxLength={x.maxLength}
          value={val(`T:${x.path}`)}
          alternatives={x.alternatives}
          warnLines={pv.headlineWarn.find((w) => w.path === x.path)?.lines ?? 0}
          onCommit={(v) => op({ kind: "text", path: x.path, after: v })}
        />
      ))}
    </div>
  );

  const panel = (
    <aside className="svc-edit-panel" data-open={drawer}>
      <div role="tablist" aria-label={KO["edit.panel"]}>
        {(["style", "section", "text"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className="svc-btn svc-btn--text"
          >
            {KO[`edit.tab.${k}`]}
          </button>
        ))}
      </div>
      {tab === "style" ? stylePanel : tab === "section" ? sectionPanel : textPanel}
    </aside>
  );

  const overlay = comparing
    ? null
    : Object.entries(rects).flatMap(([slotId, rs]) => {
        const path = `slots.${slotId}`;
        const x = o.texts.find((t0) => t0.path === path);
        if (!x) return [];
        return rs.slice(0, 1).map((r, i) => (
          <button
            key={`${slotId}-${i}`}
            type="button"
            className="svc-edit-slot"
            data-slot={slotId}
            data-example={x.example}
            aria-label={t("edit.slotA11y", { section: x.sectionNameKo, slot: x.slotLabel })}
            style={{
              left: r.x * scale,
              top: r.y * scale,
              width: r.w * scale,
              height: r.h * scale,
            }}
            onClick={() => focusSlot(path)}
          />
        ));
      });

  const preview = (
    <section className="svc-edit-stage-wrap" aria-label={KO["preview.title"]}>
      <div role="group" aria-label="미리보기 폭">
        {VIEWPORTS.map((v) => (
          <button
            key={v.w}
            type="button"
            className="svc-btn svc-btn--text"
            aria-pressed={vw === v.w}
            onClick={() => setVw(v.w)}
          >
            {KO[v.key]} {v.w}
          </button>
        ))}
      </div>
      {banner ? (
        <p role="status" className="svc-edit-banner">
          {KO[banner]}
        </p>
      ) : null}
      {saver.status === "error" ? (
        <p role="alert" className="svc-edit-banner" data-testid="save-error">
          {KO["edit.saveFailed"]}{" "}
          <button type="button" className="svc-btn svc-btn--text" onClick={saver.retry}>
            {KO["edit.retry"]}
          </button>
        </p>
      ) : null}
      {saver.status === "conflict" ? (
        <p role="alert" className="svc-edit-banner" data-testid="save-conflict">
          {KO["edit.conflict"]}{" "}
          <button
            type="button"
            className="svc-btn svc-btn--text"
            onClick={() => {
              if (!window.confirm(KO["edit.conflict.warn"])) return;
              try {
                window.localStorage.removeItem(backupKey(view.mockupId));
              } catch {
                // 저장소 불가
              }
              window.location.reload();
            }}
          >
            {KO["edit.conflict.reload"]}
          </button>
        </p>
      ) : null}
      {showGate && saver.failed.length > 0 ? (
        <section
          className="svc-edit-banner"
          data-testid="gate-list"
          aria-label={KO["edit.gateList"]}
        >
          <ul>
            {saver.failed.map((f, i) => {
              const id = f.code.replace(/^GATE_FAILED:/, "");
              const key = `edit.gate.${id}` as CopyKey;
              const sec = f.sectionId ? secById.get(f.sectionId) : undefined;
              return (
                <li key={i} data-code={f.code}>
                  {key in KO ? KO[key] : KO["edit.gate.other"]}
                  {f.viewport ? ` · ${f.viewport}` : ""}
                  {sec ? ` · ${sec.nameKo} ` : " "}
                  {id === "G-04" || id === "G-05" ? (
                    <span className="svc-muted">{KO["edit.gate.hint"]}</span>
                  ) : null}
                  {sec ? (
                    <button
                      type="button"
                      className="svc-btn svc-btn--text"
                      onClick={() => scrollTo(sec.id)}
                    >
                      {KO["edit.gate.goto"]}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {harmonyLow && !comparing ? (
        <p role="status" className="svc-edit-banner" data-testid="harmony-low">
          {t("edit.harmonyLow", { rule: pv.harmonyWorst ?? "" })}{" "}
          <button type="button" className="svc-btn svc-btn--text" onClick={revertStyle}>
            {KO["edit.harmonyRevert"]}
          </button>
        </p>
      ) : null}
      <div className="svc-edit-stage" ref={stage}>
        <div
          className="svc-edit-canvas"
          style={{ width: vw * scale, height: height * scale }}
          data-highlight={hl ?? undefined}
        >
          {[0, 1].map((i) => (
            <iframe
              key={i}
              title={KO["preview.title"]}
              sandbox=""
              srcDoc={bufs[i]}
              data-front={i === front}
              data-testid={i === front ? "edit-preview" : undefined}
              onLoad={() => onBufLoad(i)}
              style={{
                width: vw,
                height,
                transform: `scale(${scale})`,
                transformOrigin: "0 0",
                visibility: i === front ? "visible" : "hidden",
              }}
              className="svc-edit-frame"
            />
          ))}
          <div className="svc-edit-overlay">{overlay}</div>
        </div>
      </div>
      <iframe
        ref={measure}
        title="measure"
        aria-hidden="true"
        tabIndex={-1}
        sandbox="allow-same-origin"
        srcDoc={shown.html}
        onLoad={() => void onMeasure()}
        className="svc-edit-measure"
        style={{ width: vw, height: 800 }}
      />
    </section>
  );

  const header = (
    <header className="svc-edit-header">
      <a href={`/g/${view.jobId}`} className="svc-btn svc-btn--text">
        ← {KO["edit.back"]}
      </a>
      <strong>{view.brandName}</strong>
      <SaveLabel
        status={saver.status}
        dirty={saver.dirty}
        n={saver.failed.length}
        onShow={() => setShowGate((x) => !x)}
      />
      {mode !== "touch" ? (
        <button
          type="button"
          className="svc-btn svc-btn--text"
          disabled={!saver.dirty}
          onClick={() => void saver.save("manual")}
        >
          {KO["edit.save"]}
        </button>
      ) : null}
      <span className="svc-badge" aria-label="AI로 생성된 시안">
        {KO["drafts.aiBadge"]}
      </span>
      {mode !== "touch" ? (
        <>
          <button
            type="button"
            className="svc-btn svc-btn--text"
            disabled={!canUndo(model)}
            onClick={doUndo}
            aria-label={KO["edit.undo"]}
          >
            ↶
          </button>
          <button
            type="button"
            className="svc-btn svc-btn--text"
            disabled={!canRedo(model)}
            onClick={doRedo}
            aria-label={KO["edit.redo"]}
          >
            ↷
          </button>
          <button
            type="button"
            className="svc-btn svc-btn--text"
            aria-pressed={comparing}
            onPointerDown={() => mode === "wide" && setComparing(true)}
            onPointerUp={() => mode === "wide" && setComparing(false)}
            onPointerLeave={() => mode === "wide" && setComparing(false)}
            onClick={() => mode !== "wide" && setComparing((c) => !c)}
          >
            {KO["edit.compare"]}
          </button>
        </>
      ) : null}
      {mode === "tablet" ? (
        <button
          type="button"
          className="svc-btn svc-btn--text"
          aria-expanded={drawer}
          onClick={() => setDrawer((d) => !d)}
        >
          {KO["edit.panel"]}
        </button>
      ) : null}
      <button
        type="button"
        className="svc-btn svc-btn--text"
        data-testid="share"
        onClick={() => openModal("share")}
      >
        {KO["edit.share"]}
      </button>
      {mode !== "touch" ? (
        <button
          type="button"
          className="svc-btn svc-btn--primary"
          data-testid="export"
          onClick={() => openModal("export")}
        >
          {KO["edit.export"]}
        </button>
      ) : null}
    </header>
  );

  const modalEl =
    modal === "export" && mode !== "touch" ? (
      <ExportModal
        versionId={saver.versionId}
        status={saver.status}
        dirty={saver.dirty}
        examples={examples}
        save={preExport}
        onClose={() => openModal(null)}
        onFix={() => {
          openModal(null);
          setTab("text");
          setNarrowTab("edit");
          setDrawer(true);
        }}
        onShowProblems={() => {
          openModal(null);
          setShowGate(true);
        }}
        forced={forcedModal?.export}
      />
    ) : modal === "share" ? (
      <ShareModal
        mockupId={view.mockupId}
        save={preShare}
        settled={saver.settled}
        versionId={saver.currentVersion}
        onClose={() => openModal(null)}
        forced={forcedModal?.share}
      />
    ) : null;
  if (mode === "touch")
    return (
      <main className="svc-edit svc-edit--touch" data-screen="S09" data-state={forced}>
        {header}
        {preview}
        <section className="svc-card">
          <p>{KO["edit.mobile"]}</p>
          <button
            type="button"
            className="svc-btn"
            onClick={() => void navigator.clipboard?.writeText(window.location.href)}
          >
            {KO["edit.copyLink"]}
          </button>
        </section>
        {modalEl}
      </main>
    );
  if (mode === "narrow")
    return (
      <main className="svc-edit svc-edit--narrow" data-screen="S09" data-state={forced}>
        {header}
        <div role="tablist">
          {(["preview", "edit"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={narrowTab === k}
              onClick={() => setNarrowTab(k)}
              className="svc-btn svc-btn--text"
            >
              {KO[`edit.tab.${k}`]}
            </button>
          ))}
        </div>
        {narrowTab === "preview" ? preview : panel}
        {modalEl}
      </main>
    );
  return (
    <main className={`svc-edit svc-edit--${mode}`} data-screen="S09" data-state={forced}>
      {header}
      <div className="svc-edit-body">
        {mode === "wide" || drawer ? panel : null}
        {preview}
      </div>
      {modalEl}
    </main>
  );
}

/** 텍스트 슬롯 입력(maxLength, 입력 정지 500ms = 1 op). */
function TextField(props: {
  id: string;
  label: string;
  maxLength: number;
  value: string;
  alternatives: string[];
  /** 0이 아니면 "제목이 길어 {n}줄로 보여요"(T-30, 저장은 막지 않음). */
  warnLines: number;
  onCommit: (v: string) => void;
}) {
  const [v, setV] = useState(props.value);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { onCommit, value } = props;
  useEffect(() => setV(value), [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <>
      <label className="svc-edit-field">
        <span>{props.label}</span>
        <input
          id={props.id}
          type="text"
          value={v}
          maxLength={props.maxLength}
          onChange={(e) => {
            const next = e.target.value;
            setV(next);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => onCommit(next), TEXT_IDLE_MS);
          }}
        />
        <span className="svc-muted">
          {v.length}/{props.maxLength}
        </span>
        {props.warnLines > 0 ? (
          <span className="svc-edit-warn" role="status">
            {t("edit.headlineLong", { n: props.warnLines })}
          </span>
        ) : null}
      </label>
      {props.alternatives.length > 0 ? (
        <div
          className="svc-edit-alts"
          role="group"
          aria-label={`${props.label} ${KO["edit.alternatives"]}`}
        >
          <span className="svc-muted">{KO["edit.alternatives"]}</span>
          {props.alternatives.map((a) => (
            <button
              key={a}
              type="button"
              className="svc-chip"
              aria-pressed={a === v}
              onClick={() => {
                clearTimeout(timer.current);
                setV(a);
                onCommit(a);
              }}
            >
              {a}
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}

/** 헤더 저장 상태(1.8.6). failed는 눌러서 문제 목록을 연다. */
function SaveLabel(p: { status: SaveStatus; dirty: boolean; n: number; onShow: () => void }) {
  if (p.status === "failed" && !p.dirty)
    return (
      <button
        type="button"
        className="svc-btn svc-btn--text"
        data-testid="save-status"
        onClick={p.onShow}
      >
        {t("edit.failedN", { n: p.n })}
      </button>
    );
  const key: CopyKey =
    p.status === "saving" || p.dirty
      ? "edit.saving"
      : p.status === "pending"
        ? "edit.checking"
        : "edit.saved";
  return (
    <span data-testid="save-status" data-status={p.status} className="svc-muted" role="status">
      {KO[key]}
    </span>
  );
}
