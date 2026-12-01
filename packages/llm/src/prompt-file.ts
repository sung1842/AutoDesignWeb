// 06장 6.9.3 프롬프트 버전 관리: `packages/llm/prompts/<role>@v<N>.md` 프런트매터 검증·`{{var}}` 템플릿·prompts.lock.json(ASM-125).
// promptSha256 = 파일 바이트 전체의 SHA-256(prompts.lock과 llm_calls.prompt_sha256이 같은 값).
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { z } from "zod";
import { LLM_ROLES, LlmError, promptVersionId, type LlmRole } from "./gateway.js";

export const PromptMetaSchema = z
  .object({
    id: z.enum(LLM_ROLES),
    version: z.number().int().positive(),
    role: z.enum(LLM_ROLES),
    output_schema: z.string().min(1),
    variables: z.array(z.string().regex(/^[a-z][a-z0-9_]*$/)),
    changelog: z.string().min(1),
    approved_report: z.string().min(1).nullable(),
  })
  .strict()
  .refine((m) => m.id === m.role, { message: "id와 role이 다르다" });
export type PromptMeta = z.infer<typeof PromptMetaSchema>;

export interface PromptFile {
  file: string;
  meta: PromptMeta;
  body: string;
  sha256: string;
}

const FILE_RE = /^([a-z_]+)@v([1-9]\d*)\.md$/;
const FM_RE = /^---\n([\s\S]*?)\n---\n/;
const VAR_RE = /\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/g;

function pkgRoot(): string {
  let d = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(d, "package.json"))) d = dirname(d);
  return d;
}
export const defaultPromptsDir = (): string => join(pkgRoot(), "prompts");
export const defaultLockPath = (): string => join(pkgRoot(), "prompts.lock.json");

const sha = (b: Buffer | string): string => createHash("sha256").update(b).digest("hex");

/** 본문의 `{{var}}` 이름(중복 제거, 등장 순). */
export function templateVars(body: string): string[] {
  return [...new Set([...body.matchAll(VAR_RE)].map((m) => m[1] ?? ""))];
}

/** 파일 텍스트 → 프런트매터·본문. 파일명(`<role>@v<N>.md`)과 id·version이 다르거나 선언 변수 ≠ 본문 변수면 오류. */
export function parsePromptFile(file: string, text: string): PromptFile {
  const fn = FILE_RE.exec(file);
  if (!fn) throw new LlmError("E_PROMPT", `프롬프트 파일명 형식 오류: ${file}`);
  const fm = FM_RE.exec(text);
  if (!fm) throw new LlmError("E_PROMPT", `${file}: 프런트매터 없음`);
  const r = PromptMetaSchema.safeParse(parse(fm[1] ?? ""));
  if (!r.success) throw new LlmError("E_PROMPT", `${file}: 프런트매터 오류 ${r.error.message}`);
  const meta = r.data;
  if (meta.id !== fn[1] || meta.version !== Number(fn[2]))
    throw new LlmError("E_PROMPT", `${file}: 파일명과 id·version 불일치`);
  const body = text.slice(fm[0].length);
  const used = templateVars(body).sort();
  const declared = [...new Set(meta.variables)].sort();
  if (used.join(",") !== declared.join(","))
    throw new LlmError(
      "E_PROMPT",
      `${file}: variables 선언(${declared.join(",")}) ≠ 본문(${used.join(",")})`,
    );
  return { file, meta, body, sha256: sha(text) };
}

export function loadPrompt(role: LlmRole, version: number, dir = defaultPromptsDir()): PromptFile {
  const file = `${promptVersionId(role, version)}.md`;
  const p = join(dir, file);
  if (!existsSync(p)) throw new LlmError("E_PROMPT", `프롬프트 파일 없음: ${file}`);
  return parsePromptFile(file, readFileSync(p, "utf8"));
}

/** 사용자 데이터 이스케이프(6.9.3): JSON.stringify 후 `<`·`>`·`&`를 유니코드 이스케이프로. */
export const escapeData = (v: unknown): string =>
  JSON.stringify(v).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");

/** `{{var}}` 치환만. 미정의(본문에 있는데 값 없음)·미사용(값이 있는데 본문에 없음) 변수는 오류(6.9.3). */
export function renderPrompt(p: PromptFile, vars: Record<string, string>): string {
  const used = new Set(templateVars(p.body));
  const missing = [...used].filter((k) => !(k in vars));
  const unused = Object.keys(vars).filter((k) => !used.has(k));
  if (missing.length || unused.length)
    throw new LlmError(
      "E_PROMPT",
      `${p.file}: 미정의 변수 [${missing.join(",")}], 미사용 변수 [${unused.join(",")}]`,
    );
  return p.body.replace(VAR_RE, (_m, k: string) => vars[k] ?? "");
}

export type PromptsLock = { files: Record<string, string> };

/** 디렉터리의 모든 프롬프트 파일을 검증하고 파일별 SHA-256을 만든다. */
export function computePromptsLock(dir = defaultPromptsDir()): PromptsLock {
  const files: Record<string, string> = {};
  for (const f of readdirSync(dir)
    .filter((x) => x.endsWith(".md"))
    .sort())
    files[f] = parsePromptFile(f, readFileSync(join(dir, f), "utf8")).sha256;
  return { files };
}

export interface LockProblem {
  file: string;
  kind: "changed" | "missing_file" | "unlocked";
}
/** 잠금과 비교: 잠긴 파일 변경·삭제는 위반, 잠금에 없는 새 파일은 unlocked(갱신 필요). */
export function diffPromptsLock(lock: PromptsLock, now: PromptsLock): LockProblem[] {
  const out: LockProblem[] = [];
  for (const [f, h] of Object.entries(lock.files)) {
    const cur = now.files[f];
    if (cur === undefined) out.push({ file: f, kind: "missing_file" });
    else if (cur !== h) out.push({ file: f, kind: "changed" });
  }
  for (const f of Object.keys(now.files))
    if (!(f in lock.files)) out.push({ file: f, kind: "unlocked" });
  return out;
}

export function readPromptsLock(path = defaultLockPath()): PromptsLock | null {
  if (!existsSync(path)) return null;
  const j = JSON.parse(readFileSync(path, "utf8")) as { files?: Record<string, string> };
  return { files: j.files ?? {} };
}
