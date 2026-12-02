import fs from "node:fs";
import path from "node:path";
import { runHumanize } from "../../src/api/llm.ts";
import { DEFAULT_API } from "../../src/api/llm-config.ts";

const base = path.resolve("evidence/longform-blindtest-2026-11-27");
const outDir = path.join(base, "arms-strict-current");
interface ReportRow {
  file: string;
  engine: string;
}
interface Job extends ReportRow {
  id: string;
}
interface ReprocessRecord {
  id: string;
  oldEngine: string;
  newEngine: string;
  ms: number;
  note: string;
  degrade: string[];
}
const report = JSON.parse(fs.readFileSync(path.join(base, "strict-report.json"), "utf8")) as {
  reports: ReportRow[];
};
const llmFixIds = new Set([
  "AI-DR-15",
  "AI-LONG-gov-600",
  "AI-LONG-wiki-1200-x4",
  "AI-LONG-wiki-2400-v3",
  "AI-LONG-wiki-4800",
  "AI-LONG-wiki-2400-v5",
]);
const jobs: Job[] = report.reports
  .map((r) => ({ ...r, id: r.file.replace(/\.txt$/, "") }))
  .filter((r) => r.engine === "local" || llmFixIds.has(r.id));
if (fs.existsSync(outDir)) throw new Error(`输出目录已存在：${outDir}`);
fs.mkdirSync(outDir, { recursive: true });

const apiCfg = {
  ...DEFAULT_API,
  enabled: true,
  apiKey: process.env.QUAIWEI_API_KEY ?? "",
  baseUrl: "https://discovery-api.intern-ai.org.cn/v1",
  model: "deepseek-v4.1-flash-1017",
  disableThinking: true,
  strictFidelity: true,
  deepMode: false,
};
const localCfg = { ...DEFAULT_API, enabled: false, strictFidelity: true };
const records: ReprocessRecord[] = [];
let cursor = 0;
async function worker() {
  while (cursor < jobs.length) {
    const job = jobs[cursor++];
    const original = fs.readFileSync(path.join(base, "corpus", `${job.id}.txt`), "utf8");
    const started = Date.now();
    const result = await runHumanize(original, 0.7, job.engine === "local" ? localCfg : apiCfg);
    fs.writeFileSync(path.join(outDir, `${job.id}.humanized.txt`), result.text + "\n", "utf8");
    records.push({
      id: job.id,
      oldEngine: job.engine,
      newEngine: result.engine,
      ms: Date.now() - started,
      note: result.note,
      degrade: result.degrade,
    });
    console.log(job.id, job.engine, "->", result.engine, Date.now() - started);
  }
}
await Promise.all(Array.from({ length: 2 }, worker));
fs.writeFileSync(
  path.join(base, "reprocess-current-report.json"),
  JSON.stringify({ jobs: jobs.length, records }, null, 2) + "\n",
  "utf8",
);
