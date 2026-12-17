/**
 * P2 长文基准回归脚本。
 *
 * 用法：
 *   npx tsx scripts/long-bench.ts                      # 本地引擎基线（确定性，无需 Key）
 *   npx tsx scripts/long-bench.ts --api --limit 2      # 走更新后的长文定向去模板（需 QUAIWEI_API_KEY/BASE_URL）
 * 可选：--base-url https://... --model DeepSeek-V4.1-Flash --out path.json
 *       --intensity <n> 改写强度（默认 0.6）；--aggressive 开启长文高强度实验开关
 *       --max-calls <n> --max-wait <sec> 单篇调用/等待预算
 *       --dir <目录> 读取外部真实脱敏语料（目录下每个 .txt 作为一篇，id=文件名）
 *
 * 验收指标（v0.9.95 起不只看模板标记与代理分，四项并列）：
 *  - 模板标记总数 / 每千字密度前后对照（templateMarkerStats）
 *  - 「主题：说明」冒号并列句数（colonTopicClauses）——结构性残留，词表标记清零后仍可能剩
 *  - AI 味代理分（detectAI）与语体指数（registerIndex，书面度，不是 AI 味）前后对照
 *  - 目标段落命中/改写覆盖率（buildLongEditPlan + longSelective）
 *  - 数字/术语保真（checkFidelityLocal）、标题保真、守卫修复次数、耗时
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LONG_BENCH_CORPUS, type LongBenchDoc } from "./long-bench-corpus.ts";
import { buildLongEditPlan } from "../src/engine/long-targets.ts";
import { templateMarkerStats } from "../src/engine/long-metrics.ts";
import { detectAI } from "../src/engine/detector.ts";
import { registerIndex } from "../src/engine/register-metrics.ts";
import { checkFidelityLocal, humanize } from "../src/engine/humanize.ts";
import { runHumanize } from "../src/api/llm.ts";
import { DEFAULT_API } from "../src/api/llm-config.ts";

const args = process.argv.slice(2);
const hasFlag = (name: string) => args.includes(`--${name}`);
const argVal = (name: string, dflt = "") => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : dflt;
};
const useApi = hasFlag("api");
const dirArg = argVal("dir", "");
const dirDocs: LongBenchDoc[] = dirArg
  ? fs
      .readdirSync(path.resolve(dirArg))
      .filter((f) => /\.(?:txt|md)$/i.test(f))
      .sort()
      .map((f) => ({
        id: path.basename(f).replace(/\.(?:txt|md)$/i, ""),
        genre: "外部真实语料",
        text: fs.readFileSync(path.resolve(dirArg, f), "utf8").trim(),
      }))
  : [];
const baseDocs = dirDocs.length ? dirDocs : LONG_BENCH_CORPUS;
const idsArg = argVal("ids", "");
const selectedDocs = idsArg
  ? baseDocs.filter((d) =>
      idsArg
        .split(",")
        .map((s) => s.trim())
        .includes(d.id),
    )
  : baseDocs;
const limit = Number(argVal("limit", "0")) || selectedDocs.length;
const outFile = argVal("out", "");
const baseUrl = argVal("base-url", process.env.QUAIWEI_BASE_URL || "");
const model = argVal("model", process.env.QUAIWEI_MODEL || "DeepSeek-V4.1-Flash");
const apiKey = argVal("api-key", process.env.QUAIWEI_API_KEY || "");
const intensity = Number(argVal("intensity", "0.6")) || 0.6;
const aggressive = hasFlag("aggressive");
const maxCallsArg = Number(argVal("max-calls", "8")) || 8;
const maxWaitArg = Number(argVal("max-wait", "300")) || 300;

const visible = (s: string) => s.replace(/\s/g, "").length;
const firstLine = (s: string) => s.trimStart().split(/\r?\n/, 1)[0].trim();

/** 字符级编辑率（Levenshtein 距离 / 较长文本长度），衡量改写幅度。 */
function charEditRate(a: string, b: string): number {
  const n = a.length;
  const m = b.length;
  if (!n && !m) return 0;
  let prev = new Uint16Array(m + 1);
  let cur = new Uint16Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    cur[0] = i;
    for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, cur] = [cur, prev];
  }
  return +((prev[m] / Math.max(n, m)) * 100).toFixed(1);
}

interface Row {
  id: string;
  genre: string;
  chars: number;
  engine: string;
  ms: number;
  markersBefore: number;
  markersAfter: number;
  markerDropPct: number;
  per1kBefore: number;
  per1kAfter: number;
  /** 「主题：说明」冒号并列句数（结构性残留） */
  colonBefore: number;
  colonAfter: number;
  /** 本地 AI 味代理分（同词表启发式，只看前后趋势） */
  proxyBefore: number;
  proxyAfter: number;
  /** 语体指数（书面度，不是 AI 味） */
  registerBefore: number;
  registerAfter: number;
  editRatePct: number;
  targets: number;
  candidates: number;
  selectiveHits: number | null;
  selectiveChanged: number | null;
  fidelityPass: boolean;
  fidelityProblems: string[];
  titleKept: boolean;
  guardRepaired: boolean;
  degrade: string[];
  note: string;
}

async function runDoc(doc: LongBenchDoc): Promise<Row> {
  const plan = buildLongEditPlan(doc.text);
  const before = templateMarkerStats(doc.text);
  const t0 = Date.now();
  let out: string;
  let engine = "local";
  let note = "";
  let degrade: string[] = [];
  let selectiveHits: number | null = null;
  let selectiveChanged: number | null = null;

  if (useApi) {
    if (!baseUrl) throw new Error("--api 需要 --base-url 或 QUAIWEI_BASE_URL");
    if (!apiKey) throw new Error("--api 需要 --api-key 或 QUAIWEI_API_KEY");
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      baseUrl,
      apiKey,
      model,
      deepMode: false,
      style: "plain" as const,
      temperature: 0.9,
      judgeModel: "",
      altModel: "",
      strictFidelity: false,
      aggressiveLongRewrite: aggressive,
      maxWaitSeconds: maxWaitArg,
      maxApiCalls: maxCallsArg,
      requestTimeoutMs: 120000,
    };
    const r = await runHumanize(doc.text, intensity, cfg);
    out = r.text;
    engine = r.engine;
    note = r.note;
    degrade = r.degrade;
    selectiveHits = r.longSelective?.hits ?? null;
    selectiveChanged = r.longSelective?.changed ?? null;
  } else {
    out = humanize(doc.text, { intensity, seed: 20260917 });
  }
  const ms = Date.now() - t0;
  const after = templateMarkerStats(out);
  const fid = checkFidelityLocal(doc.text, out);
  const proxyBefore = detectAI(doc.text).probability;
  const proxyAfter = detectAI(out).probability;
  const registerBefore = registerIndex(doc.text).index;
  const registerAfter = registerIndex(out).index;
  return {
    id: doc.id,
    genre: doc.genre,
    chars: visible(doc.text),
    engine,
    ms,
    markersBefore: before.total,
    markersAfter: after.total,
    markerDropPct:
      before.total > 0 ? Math.round(((before.total - after.total) / before.total) * 100) : 0,
    per1kBefore: before.per1k,
    per1kAfter: after.per1k,
    colonBefore: before.colonTopicClauses,
    colonAfter: after.colonTopicClauses,
    proxyBefore,
    proxyAfter,
    registerBefore,
    registerAfter,
    editRatePct: charEditRate(doc.text, out),
    targets: plan.targets.length,
    candidates: plan.totalCandidates,
    selectiveHits,
    selectiveChanged,
    fidelityPass: fid.pass,
    fidelityProblems: fid.problems,
    titleKept: firstLine(doc.text) === firstLine(out),
    guardRepaired: /保真修复|修复 1 次/.test(note),
    degrade,
    note,
  };
}

async function main() {
  const docs = selectedDocs.slice(0, Math.max(1, limit));
  console.log(
    `长文基准 ${useApi ? "API 定向去模板" : "本地引擎基线"}：${docs.length} 篇${useApi ? ` | 模型 ${model} | 强度 ${intensity} | 实验开关 ${aggressive ? "开" : "关"}` : ""}`,
  );
  const rows: Row[] = [];
  for (const doc of docs) {
    try {
      const row = await runDoc(doc);
      rows.push(row);
      console.log(
        `${row.id} ${row.genre} | ${row.chars}字 ${row.engine} ${(row.ms / 1000).toFixed(1)}s | 模板标记 ${row.markersBefore}→${row.markersAfter}（${row.markerDropPct}%） | 冒号并列 ${row.colonBefore}→${row.colonAfter} | 代理 ${row.proxyBefore}→${row.proxyAfter} | 语体 ${row.registerBefore}→${row.registerAfter} | 编辑率 ${row.editRatePct}% | 目标 ${row.targets}/${row.candidates}${row.selectiveChanged !== null ? ` 改写${row.selectiveChanged}` : ""} | 保真${row.fidelityPass ? "✓" : "✗"} 标题${row.titleKept ? "✓" : "✗"}${row.guardRepaired ? " 修复1次" : ""}`,
      );
    } catch (e: unknown) {
      console.log(`${doc.id} ERROR ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const okRows = rows.filter((r) => r.fidelityPass).length;
  const totalBefore = rows.reduce((s, r) => s + r.markersBefore, 0);
  const totalAfter = rows.reduce((s, r) => s + r.markersAfter, 0);
  const totalHits = rows.reduce((s, r) => s + (r.selectiveHits ?? 0), 0);
  const totalChanged = rows.reduce((s, r) => s + (r.selectiveChanged ?? 0), 0);
  const avg = (get: (r: Row) => number, digits = 1) =>
    rows.length ? +(rows.reduce((s, r) => s + get(r), 0) / rows.length).toFixed(digits) : 0;
  const summary = {
    mode: useApi ? "api" : "local",
    model: useApi ? model : undefined,
    intensity: useApi ? intensity : undefined,
    aggressive: useApi ? aggressive : undefined,
    docs: rows.length,
    markerBefore: totalBefore,
    markerAfter: totalAfter,
    markerDropPct:
      totalBefore > 0 ? Math.round(((totalBefore - totalAfter) / totalBefore) * 100) : 0,
    avgEditRatePct: avg((r) => r.editRatePct),
    markerColonBefore: rows.reduce((s, r) => s + r.colonBefore, 0),
    markerColonAfter: rows.reduce((s, r) => s + r.colonAfter, 0),
    proxyBefore: avg((r) => r.proxyBefore),
    proxyAfter: avg((r) => r.proxyAfter),
    registerBefore: avg((r) => r.registerBefore),
    registerAfter: avg((r) => r.registerAfter),
    selectiveHits: useApi ? totalHits : null,
    selectiveChanged: useApi ? totalChanged : null,
    fidelityPass: okRows,
    titlesKept: rows.filter((r) => r.titleKept).length,
    guardRepaired: rows.filter((r) => r.guardRepaired).length,
    avgMs: rows.length ? Math.round(rows.reduce((s, r) => s + r.ms, 0) / rows.length) : 0,
  };
  console.log("\n汇总：", JSON.stringify(summary));
  if (outFile) {
    fs.writeFileSync(
      path.resolve(outFile),
      JSON.stringify({ generatedAt: new Date().toISOString(), summary, rows }, null, 2),
      "utf8",
    );
    console.log("报告已写入", path.resolve(outFile));
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) await main();
