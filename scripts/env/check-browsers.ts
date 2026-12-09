// pnpm env:check-browsers [--expect-version <x.y.z>] — 06장 AC-06-34(S-02): 방향은 "패키지 버전 → 브라우저 리비전·이미지 태그".
// package.json의 @playwright/test 정확 버전(또는 --expect-version 주입값)이 ① 설치된 playwright-core 버전과 같고
// ② 그 버전 browsers.json의 chromium 리비전 디렉터리가 브라우저 경로에 있고 ③ docker/worker.Dockerfile 베이스 태그 v<버전>과 같으면 0, 아니면 1.
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");

function main(): number {
  const a = process.argv.slice(2);
  const i = a.indexOf("--expect-version");
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
    devDependencies?: Record<string, string>;
  };
  const pinned = pkg.devDependencies?.["@playwright/test"] ?? "";
  const problems: string[] = [];
  if (!/^\d+\.\d+\.\d+$/.test(pinned))
    problems.push(`package.json @playwright/test가 정확 버전이 아님: "${pinned}"`);
  const expect = i >= 0 && a[i + 1] ? (a[i + 1] as string) : pinned;
  // @playwright/test → playwright → playwright-core 순으로 실제 설치본을 찾는다
  const req = createRequire(join(ROOT, "package.json"));
  const testPkg = req.resolve("@playwright/test/package.json");
  const coreDir = dirname(
    createRequire(createRequire(testPkg).resolve("playwright/package.json")).resolve(
      "playwright-core/package.json",
    ),
  );
  const core = JSON.parse(readFileSync(join(coreDir, "package.json"), "utf8")) as {
    version: string;
  };
  if (core.version !== expect)
    problems.push(`설치된 playwright-core ${core.version} ≠ 기대 버전 ${expect}`);
  const rev = (
    JSON.parse(readFileSync(join(coreDir, "browsers.json"), "utf8")) as {
      browsers: { name: string; revision: string }[];
    }
  ).browsers.find((b) => b.name === "chromium")?.revision;
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    join(homedir(), ".cache/ms-playwright"),
    "/opt/pw-browsers",
  ].filter((p): p is string => !!p && p !== "0");
  const found = roots.find((r) => rev && existsSync(join(r, `chromium-${rev}`)));
  if (!found) problems.push(`chromium-${rev ?? "?"} 디렉터리 없음(${roots.join(", ")})`);
  const docker = join(ROOT, "docker/worker.Dockerfile");
  if (existsSync(docker)) {
    const tag = /FROM\s+mcr\.microsoft\.com\/playwright:v(\d+\.\d+\.\d+)/.exec(
      readFileSync(docker, "utf8"),
    )?.[1];
    if (tag !== expect) problems.push(`worker 이미지 태그 v${tag ?? "?"} ≠ v${expect}`);
  }
  for (const p of problems) process.stdout.write(`check-browsers FAIL: ${p}\n`);
  process.stdout.write(
    `check-browsers: @playwright/test ${pinned} · core ${core.version} · chromium-${rev ?? "?"} ${found ?? "-"} → ${problems.length ? "FAIL" : "OK"}\n`,
  );
  return problems.length ? 1 : 0;
}

process.exitCode = main();
