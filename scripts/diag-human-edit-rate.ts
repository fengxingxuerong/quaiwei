/**
 * 「真人文本被改了多少」：量化引擎在**本来不需要改**的稿子上有多克制。
 *
 * 为什么要单独测：同类项目的硬指标是「正常文本误改 0」（shuorenhua 用 65 条待改善 +
 * 58 条正常文本做基准）。本仓此前只有「事实/格式保真 0 失败」——那只证明没改坏，
 * 不证明没乱改。这个脚本补另一半：**逐句改动的比例与类型**。
 *
 * 口径（可复现，不依赖人工判断）：
 *   - 语料：artifacts/human-corpus/*.txt（21 篇中文维基正文，17.5 万字，真人写）
 *   - 配置：默认 CLI 同款（intensity 0.6 / plain / seed 20260905 / --force-low-risk 关掉跳过）
 *   - 逐句比对：切句口径与 sentence-spans 一致；一句被改了字就算「动过」
 *   - 输出：改动句占比、按幅度分层、逐篇明细
 *
 * 用法：npx tsx scripts/diag-human-edit-rate.ts [--intensity=0.6] [--force]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { humanize } from "../src/engine/humanize";
import { splitSentenceSpans } from "../src/engine/sentence-spans";
import { isLowYieldRisk } from "../src/engine/low-yield";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIR = path.join(ROOT, "artifacts/human-corpus");
const outArg = process.argv.find((a) => a.startsWith("--out="))?.split("=")[1];
const OUT = outArg ? path.resolve(outArg) : path.join(ROOT, "evidence/diag-human-edit-2026-12-03");
const intensity = Number(
  process.argv.find((a) => a.startsWith("--intensity="))?.split("=")[1] ?? 0.6,
);
const gateArg = process.argv.find((a) => a.startsWith("--gate="))?.split("=")[1];
const gate = gateArg === undefined ? null : Number(gateArg);
if (gate !== null && (!Number.isFinite(gate) || gate < 0 || gate > 100)) {
  console.error(`✗ --gate 只接受 0~100 的数字，收到 "${gateArg}"`);
  process.exit(2);
}

fs.mkdirSync(OUT, { recursive: true });
if (!fs.existsSync(DIR)) {
  console.error(`✗ 找不到语料目录：${DIR}`);
  process.exit(2);
}
const files = fs
  .readdirSync(DIR)
  .filter((f) => f.endsWith(".txt"))
  .sort();

const rows: Array<Record<string, unknown>> = [];
let totalSents = 0;
let survived = 0;
let skippedFiles = 0;

for (const f of files) {
  const raw = fs.readFileSync(path.join(DIR, f), "utf8");
  if (!raw.trim()) continue;
  const lowYield = isLowYieldRisk(raw); // CLI 默认会跳过这类稿（--force-low-risk 才改）
  if (lowYield) skippedFiles++;
  const out = humanize(raw, { intensity, seed: 20260905, style: "plain" });
  const before = splitSentenceSpans(raw);
  const after = splitSentenceSpans(out);

  // 原句是否在产出中逐字存活（去空白后整句包含）。被拆句/换词都算没保住。
  const hay = out.replace(/\s/g, "");
  const kept = before.filter((sp) => hay.includes(sp.text.replace(/\s/g, ""))).length;
  totalSents += before.length;
  survived += kept;

  rows.push({
    file: f,
    chars: raw.length,
    sentencesBefore: before.length,
    sentencesAfter: after.length,
    keptSentences: kept,
    keptPct: +(kept / Math.max(1, before.length)).toFixed(3),
    charsAfter: out.length,
    lowYield,
  });
  console.log(
    `${f.padEnd(28)} 句 ${String(before.length).padStart(4)}→${String(after.length).padStart(4)} ` +
      `原句存活 ${String(kept).padStart(4)}（${((kept / Math.max(1, before.length)) * 100).toFixed(1)}%）` +
      ` 字数 ${raw.length}→${out.length}` +
      (lowYield ? "  [默认会被跳过]" : ""),
  );
}

const pct = (n: number) => ((n / Math.max(1, totalSents)) * 100).toFixed(1) + "%";
const editedPct = ((totalSents - survived) / Math.max(1, totalSents)) * 100;
console.log("\n" + "─".repeat(64));
console.log(`${files.length} 篇真人文本 · 强度 ${intensity} · 指标=原句在产出中逐字存活的比例`);
console.log(
  `总句数 ${totalSents}｜存活 ${survived}（${pct(survived)}）｜被动过 ${pct(totalSents - survived)}`,
);
console.log(`默认 skipLowRisk 会跳过 ${skippedFiles}/${files.length} 篇（判据 formalPer1k≤8）`);
if (gate !== null) {
  const ok = editedPct <= gate;
  console.log(
    `${ok ? "✅" : "✗"} 真人误改门禁：${editedPct.toFixed(1)}% ${ok ? "≤" : ">"} ${gate}%`,
  );
  if (!ok) process.exitCode = 1;
}
const worst = [...rows].sort((a, b) => Number(a.keptPct) - Number(b.keptPct)).slice(0, 3);
console.log(
  `改动最激进：${worst.map((r) => `${r.file}(${(Number(r.keptPct) * 100).toFixed(0)}%存活)`).join(" · ")}`,
);

fs.writeFileSync(
  path.join(OUT, `edit-rate-${intensity}.json`),
  JSON.stringify(
    { intensity, seed: 20260905, totalSents, survived, editedPct, gate, skippedFiles, rows },
    null,
    2,
  ),
  "utf8",
);
console.log(`\n报告：${path.join(OUT, `edit-rate-${intensity}.json`)}`);
