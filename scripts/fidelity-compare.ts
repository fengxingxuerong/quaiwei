#!/usr/bin/env tsx
/**
 * 改写前后保真对比（2026-12-25 第 40 轮）。
 *
 * 用法：
 *   npm run compare -- 原稿.md 改稿.md
 *   npm run compare -- 原稿.md 改稿.md --json
 *
 * 退出码：0 干净；1 有阻断或需复核项；2 参数错误。
 */
import fs from "node:fs";
import { compareFidelity, formatFidelityReport } from "../src/engine/fidelity-compare";

const argv = process.argv.slice(2);
const json = argv.includes("--json");
const files = argv.filter((a) => a !== "--json");
if (files.length !== 2) {
  console.error("用法: npm run compare -- <原稿> <改稿> [--json]");
  process.exit(2);
}
const [a, b] = files;
for (const f of [a, b]) {
  if (!fs.existsSync(f)) {
    console.error(`文件不存在：${f}`);
    process.exit(2);
  }
}
const report = compareFidelity(fs.readFileSync(a, "utf8"), fs.readFileSync(b, "utf8"));
if (json) console.log(JSON.stringify(report, null, 2));
else console.log(formatFidelityReport(report));
process.exit(report.ok && report.reviews === 0 ? 0 : 1);