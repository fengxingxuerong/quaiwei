import fs from "node:fs";
import path from "node:path";
import { enforceLlmOutputGuard, runHumanize } from "../../src/api/llm.ts";
import { DEFAULT_API } from "../../src/api/llm-config.ts";

const base = path.resolve("evidence/longform-blindtest-2026-11-27");
const outDir = path.join(base, "arms-strict-repaired");
const ids = [
  "AI-LONG-mkt-2400",
  "AI-LONG-wiki-2400-v2",
  "AI-LONG-wiki-600",
  "H-02",
  "H-03",
  "H-06",
];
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
interface RepairRecord {
  id: string;
  source: string;
  ms: number;
  guardedIssues: string[];
  initialIssues: string[];
  repaired: boolean;
  repairError: string | null;
}
const records: RepairRecord[] = [];
let cursor = 0;
async function worker() {
  while (cursor < ids.length) {
    const id = ids[cursor++];
    const original = fs.readFileSync(path.join(base, "corpus", `${id}.txt`), "utf8");
    const candidate = fs.readFileSync(
      path.join(base, "arms-strict-final", `${id}.humanized.txt`),
      "utf8",
    );
    const started = Date.now();
    const guarded = await enforceLlmOutputGuard(original, candidate, apiCfg, 0.7);
    let text = guarded.text;
    let source = guarded.repaired ? "llm-repaired" : "llm";
    if (guarded.issues.length || text.trim() === original.trim()) {
      const local = await runHumanize(original, 0.7, localCfg);
      text = local.text;
      source = "local-conservative";
    }
    fs.writeFileSync(path.join(outDir, `${id}.humanized.txt`), text + "\n", "utf8");
    records.push({
      id,
      source,
      ms: Date.now() - started,
      guardedIssues: guarded.issues,
      initialIssues: guarded.initialIssues,
      repaired: guarded.repaired,
      repairError: guarded.repairError ?? null,
    });
    console.log(id, source, guarded.issues, guarded.repairError ?? "");
  }
}
await Promise.all(Array.from({ length: 2 }, () => worker()));
fs.writeFileSync(
  path.join(base, "repair-residual-report.json"),
  JSON.stringify({ ids, records }, null, 2) + "\n",
  "utf8",
);
