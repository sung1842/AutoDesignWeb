// pnpm secrets:scan — 추적 파일의 비밀 유출 검사(06장 T-08, 09장 F14, 9.4.9 ⑨). CI는 .gitleaks.toml로 gitleaks를 돌리고,
// gitleaks 바이너리가 없는 로컬은 이 스크립트가 고신뢰 규칙만 돈다(ASM-187). 탐지 1건 이상이면 종료 코드 1.
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
/** gitleaks 기본 규칙 중 오탐이 적은 것(키 형식이 고정된 것). */
const RULES: { id: string; re: RegExp }[] = [
  {
    id: "private-key",
    re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY(?: BLOCK)?-----/,
  },
  { id: "aws-access-key", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  {
    id: "github-token",
    re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/,
  },
  { id: "slack-token", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { id: "slack-webhook", re: /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]{20,}/ },
  { id: "anthropic-key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/ },
  { id: "openai-key", re: /\bsk-(?:proj-)?[A-Za-z0-9]{32,}\b/ },
  { id: "google-api-key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { id: "stripe-key", re: /\b(?:sk|rk)_live_[0-9A-Za-z]{20,}\b/ },
  {
    id: "supabase-service-jwt",
    re: /\beyJhbGciOi[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{40,}\.[A-Za-z0-9_-]{20,}\b/,
  },
  {
    id: "env-secret-assignment",
    re: /^(?:[A-Z0-9_]*(?:SECRET|API_KEY|SERVICE_ROLE_KEY|PASSWORD|TOKEN)[A-Z0-9_]*)\s*=\s*['"]?[A-Za-z0-9+/_\-.]{24,}/m,
  },
];
/** .gitleaks.toml allowlist와 같은 경로·값. */
const ALLOW_PATHS = [
  /^tests\//,
  /^e2e\//,
  /\.test\.ts$/,
  /^docs\//,
  /^\.env\.example$/,
  /^pnpm-lock\.yaml$/,
];
const ALLOW_VALUES = [/local-ok/, /m7-[a-z]+-test-secret-0+/];
const BINARY = /\.(png|jpe?g|webp|gif|woff2?|ttf|otf|ico|pdf|zip|br|gz)$/i;

function main(): number {
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" })
    .split("\0")
    .filter(Boolean)
    .filter((f) => !BINARY.test(f) && !ALLOW_PATHS.some((re) => re.test(f)));
  const hits: string[] = [];
  for (const f of files) {
    const p = resolve(ROOT, f);
    let text: string;
    try {
      if (statSync(p).size > 2_000_000) continue;
      text = readFileSync(p, "utf8");
    } catch {
      continue;
    }
    for (const { id, re } of RULES) {
      const m = re.exec(text);
      if (m && !ALLOW_VALUES.some((a) => a.test(m[0]))) {
        const line = text.slice(0, m.index).split("\n").length;
        hits.push(`${f}:${line} ${id}`);
      }
    }
  }
  for (const h of hits) process.stdout.write(`secrets:scan HIT ${h}\n`);
  process.stdout.write(`secrets:scan: 파일 ${files.length}개, 탐지 ${hits.length}건\n`);
  return hits.length ? 1 : 0;
}

process.exitCode = main();
