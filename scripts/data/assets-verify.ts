// pnpm assets:verify [--release] — 07장 G6 asset-license-verify(AC-08-23, S-10).
//   종료 코드: 0 pass(전 항목 사람 확인) · 2 temp(개발·verify 모드에서 temp 항목 존재) · 1 fail(구조 오류, release 모드 temp).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type AssetRegistry,
  registryIssues,
  verifyStatus,
} from "../../packages/assets/src/registry.js";
import { licenseFileSet } from "./build-asset-registry.js";

const ROOT = join(import.meta.dirname, "../..");
const reg = JSON.parse(
  readFileSync(join(ROOT, "packages/assets/registry.json"), "utf8"),
) as AssetRegistry;
const issues = registryIssues(reg, licenseFileSet());
if (issues.length > 0) {
  console.error(`asset-license-verify=fail\n${issues.slice(0, 20).join("\n")}`);
  process.exit(1);
}
const release = process.argv.includes("--release");
const r = verifyStatus(reg, { release });
console.log(`asset-license-verify=${r.status} (항목 ${reg.items.length}, temp ${r.temp})`);
process.exit(r.status === "pass" ? 0 : r.status === "temp" ? 2 : 1);
