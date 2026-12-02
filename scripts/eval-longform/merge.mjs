#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i < 0 ? fallback : args[i + 1];
};
const base = path.resolve(arg("--base", "evidence/longform-blindtest-2026-11-27"));
const batchesDir = path.join(base, "batches");
const outDir = path.join(base, "arms-strict");
if (fs.existsSync(outDir)) throw new Error(`输出目录已存在：${outDir}`);
fs.mkdirSync(outDir, { recursive: true });

const batchDirs = fs
  .readdirSync(batchesDir)
  .filter((d) => /^batch-\d+$/.test(d))
  .sort();
const reports = [];
const copied = [];
for (const batch of batchDirs) {
  const reportPath = path.join(batchesDir, batch, "strict-report.json");
  if (!fs.existsSync(reportPath)) throw new Error(`缺报告：${reportPath}`);
  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  reports.push(...(report.reports ?? []).map((r) => ({ ...r, batch })));
  const armDir = path.join(batchesDir, batch, "arms-strict");
  for (const file of fs.readdirSync(armDir).filter((f) => f.endsWith(".humanized.txt"))) {
    fs.copyFileSync(path.join(armDir, file), path.join(outDir, file));
    copied.push(file);
  }
}
const sum = (key) => reports.reduce((a, r) => a + (Number(r[key]) || 0), 0);
const engineCounts = reports.reduce((m, r) => {
  m[r.engine] = (m[r.engine] ?? 0) + 1;
  return m;
}, {});
const merged = {
  schema: "quaiwei/longform-strict-merged@1",
  batches: batchDirs,
  totals: {
    files: reports.length,
    ok: reports.filter((r) => r.engine).length,
    copied: copied.length,
    charsIn: sum("charsIn"),
    charsOut: sum("charsOut"),
    msTotal: sum("ms"),
    engineCounts,
  },
  reports,
};
fs.writeFileSync(
  path.join(base, "strict-report.json"),
  JSON.stringify(merged, null, 2) + "\n",
  "utf8",
);
console.log(JSON.stringify(merged.totals, null, 2));
