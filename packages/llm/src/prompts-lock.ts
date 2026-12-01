// pnpm prompts:lock [--check] — 6.9.3 prompts.lock.json(파일별 SHA-256). 외부 요청 0(ASM-125).
//   기본: 잠금에 없는 새 `@vN` 파일만 추가한다. 잠긴 파일이 바뀌었거나 사라졌으면 쓰지 않고 종료 코드 1(수정 = 새 버전 파일).
//   --check: 비교만(새 파일 미잠금도 실패).
import { writeFileSync } from "node:fs";
import {
  computePromptsLock,
  defaultLockPath,
  diffPromptsLock,
  readPromptsLock,
} from "./prompt-file.js";

try {
  const check = process.argv.includes("--check");
  const now = computePromptsLock();
  const lock = readPromptsLock() ?? { files: {} };
  const probs = diffPromptsLock(lock, now);
  const bad = probs.filter((p) => p.kind !== "unlocked" || check);
  if (bad.length) {
    for (const p of bad) process.stderr.write(`prompts:lock ${p.kind}: ${p.file}\n`);
    process.exitCode = 1;
  } else if (!check) {
    const files = { ...lock.files };
    for (const p of probs) files[p.file] = now.files[p.file] ?? "";
    const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
    writeFileSync(defaultLockPath(), `${JSON.stringify({ files: sorted }, null, 2)}\n`);
    process.stdout.write(
      `prompts:lock: ${probs.length}개 추가, 전체 ${Object.keys(sorted).length}\n`,
    );
  } else process.stdout.write(`prompts:lock --check ok (${Object.keys(now.files).length})\n`);
} catch (e) {
  process.stderr.write(`prompts:lock 실패: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exitCode = 1;
}
