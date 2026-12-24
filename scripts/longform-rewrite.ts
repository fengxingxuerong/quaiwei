#!/usr/bin/env tsx
/**
 * 长文定向重写（2026-12-25 第 41 轮）。
 *
 * 用法：
 *   npm run longform -- 原稿.md
 *   npm run longform -- 原稿.md --out 改稿.md
 *   npm run longform -- 原稿.md --json
 *
 * 默认只改 >1200 可见字的长文：模板段逐段过 compare，墙段按句末切分。
 * 退出码：0 完成（含未达门槛原样输出）；2 参数/文件错误。
 */
import fs from "node:fs";
import { rewriteLongform } from "../src/engine/longform-rewrite";

const argv = process.argv.slice(2);
const json = argv.includes("--json");
const noSplit = argv.includes("--no-split");
const force = argv.includes("--force");
const outIdx = argv.indexOf("--out");
const out = outIdx >= 0 ? argv[outIdx + 1] : undefined;
const intensityIdx = argv.indexOf("--intensity");
const intensity = intensityIdx >= 0 ? Number(argv[intensityIdx + 1]) : 0.8;
const seedIdx = argv.indexOf("--seed");
const seed = seedIdx >= 0 ? Number(argv[seedIdx + 1]) : 20261224;
const collapseIdx = argv.indexOf("--collapse-style");
const collapseStyle = collapseIdx >= 0 ? argv[collapseIdx + 1] : "delete";

const skip = new Set<number>();
for (const i of [outIdx, intensityIdx, seedIdx, collapseIdx]) {
  if (i >= 0) {
    skip.add(i);
    skip.add(i + 1);
  }
}
const files = argv.filter((a, i) => !a.startsWith("--") && !skip.has(i));

if (
  files.length !== 1 ||
  !Number.isFinite(intensity) ||
  !Number.isFinite(seed) ||
  (collapseStyle !== "delete" && collapseStyle !== "connective")
) {
  console.error(
    "用法: npm run longform -- <原稿> [--out 改稿] [--json] [--no-split] [--force] [--intensity 0.8] [--seed 20261224] [--collapse-style delete|connective]",
  );
  process.exit(2);
}
const input = files[0];
if (!fs.existsSync(input)) {
  console.error(`文件不存在：${input}`);
  process.exit(2);
}

const source = fs.readFileSync(input, "utf8");
const result = rewriteLongform(source, {
  intensity,
  seed,
  force,
  splitWalls: !noSplit,
  collapseStyle: collapseStyle as "delete" | "connective",
});

if (json) {
  console.log(JSON.stringify(result, null, 2));
} else if (out) {
  fs.writeFileSync(out, result.text, "utf8");
  console.error(
    `已写入 ${out} · 可见 ${result.report.visibleChars} 字 · 目标段 ${result.report.changedTargets}/${result.report.targetCount} · 动作 ${result.report.actionsApplied}（纯动作 ${result.report.actionOnlyTargets}） · 切墙 ${result.report.splitWalls} · fidelity block ${result.report.fidelityBlocks}`,
  );
} else {
  process.stdout.write(result.text);
  console.error(
    `可见 ${result.report.visibleChars} 字 · 目标段 ${result.report.changedTargets}/${result.report.targetCount} · 动作 ${result.report.actionsApplied}（纯动作 ${result.report.actionOnlyTargets}） · 切墙 ${result.report.splitWalls} · fidelity block ${result.report.fidelityBlocks}`,
  );
}
