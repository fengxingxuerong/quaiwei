/**
 * 长文 action-only 盲评（真实 LLM 判官，A/B 随机顺序）。
 *
 * 目的：验证“humanize 失败时回退到已过 compare 的动作稿”是否真的不伤文风/事实，
 * 而不是只看单元测试。默认只评 `mode:"action-only"` 的目标段；原文与动作稿
 * 以 A/B 随机顺序送给判官，判官不知道哪边是原文。
 *
 * 用法：
 *   $env:AMD_API_KEY="..."
 *   npx tsx scripts/eval-longform-action-only.ts --out evidence/longform-action-blind-20261225
 *   npx tsx scripts/eval-longform-action-only.ts --source "D:/.../paper.txt" --models DeepSeek-V4.1-Flash,Qwen3.8-27B
 *   npx tsx scripts/eval-longform-action-only.ts --collapse-style connective
 *
 * 注意：脚本只读取 Key 环境变量，不写入仓库；输出只保留 hash/长度/投票，不落原文。
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { rewriteLongform } from "../src/engine/longform-rewrite";

interface Args {
  sources: string[];
  out: string;
  baseUrl: string;
  keyEnv: string;
  models: string[];
  seed: number;
  maxPairs: number;
  delayMs: number;
  bothOrders: boolean;
  collapseStyle: "delete" | "connective";
}

interface Pair {
  id: string;
  file: string;
  blockIndex: number;
  before: string;
  after: string;
  beforeHash: string;
  afterHash: string;
  visibleChars: number;
}

interface Vote {
  pairId: string;
  model: string;
  order: "original-first" | "action-first";
  human: "original" | "action-only" | "tie";
  fidelity: "original" | "action-only" | "tie";
  breaks: "none" | "minor" | "major";
  reason: string;
  raw?: string;
  error?: string;
}

interface ParsedVote {
  human: "A" | "B" | "tie";
  fidelity: "A" | "B" | "tie";
  breaks: "none" | "minor" | "major";
  reason: string;
}

const DEFAULT_SOURCES = [
  "D:/projects/_peerrepos-20261223/humanize-cn/test/paper.txt",
  "D:/projects/_peerrepos-20261223/humanize-cn/test/轻资产运营模式下M公司财务风险管理研究（最新版完整版）.txt",
];

function parseArgs(argv: string[]): Args {
  const sources: string[] = [];
  let out = "evidence/longform-action-blind-20261225";
  let baseUrl = "https://developer.amd.com.cn/radeon/api/v1";
  let keyEnv = "AMD_API_KEY";
  let models = "DeepSeek-V4.1-Flash,Qwen3.8-27B";
  let seed = 20261225;
  let maxPairs = 0;
  let delayMs = 16000;
  let bothOrders = false;
  let collapseStyle: "delete" | "connective" = "delete";
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i] ?? "";
    if (a === "--source") sources.push(next());
    else if (a === "--out") out = next();
    else if (a === "--base-url") baseUrl = next();
    else if (a === "--key-env") keyEnv = next();
    else if (a === "--models") models = next();
    else if (a === "--seed") seed = Number(next()) || seed;
    else if (a === "--max-pairs") maxPairs = Number(next()) || 0;
    else if (a === "--delay-ms") delayMs = Math.max(0, Number(next()) || 0);
    else if (a === "--both-orders") bothOrders = true;
    else if (a === "--collapse-style") {
      const v = next();
      if (v !== "delete" && v !== "connective") {
        throw new Error(`--collapse-style 只能是 delete 或 connective，收到：${v}`);
      }
      collapseStyle = v;
    }
  }
  return {
    sources: sources.length ? sources : DEFAULT_SOURCES,
    out: path.resolve(out),
    baseUrl,
    keyEnv,
    models: models
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    seed,
    maxPairs,
    delayMs,
    bothOrders,
    collapseStyle,
  };
}

function sha(s: string): string {
  return createHash("sha256").update(s).digest("hex").slice(0, 12);
}

function orderOf(pair: Pair, model: string, salt: number): "original-first" | "action-first" {
  const n = Number.parseInt(sha(`${pair.id}|${model}|${salt}`).slice(0, 4), 16);
  return n % 2 === 0 ? "original-first" : "action-first";
}

const SYSTEM = [
  "你是中文写作评审，只评文风与事实，不看哪边更长。",
  "下面 A/B 两段内容基本对应，其中一段只做了删套话/轻微承接的调整。",
  "请分别判断：",
  "1) human：哪段更像真人写的，不用套话、不空泛；",
  "2) fidelity：哪段的事实、数字、条件、逻辑更完整；",
  "3) breaks：调整是否造成指代不清/语义断裂（none/minor/major）。",
  "human 与 fidelity 只能是 A、B、tie；不要因为更长或更完整就默认选它。",
  '只输出 JSON：{"human":"A|B|tie","fidelity":"A|B|tie","breaks":"none|minor|major","reason":"不超过40字"}',
].join("\n");

async function callJudge(args: Args, key: string, model: string, user: string): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 180_000);
  try {
    const res = await fetch(`${args.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: user },
        ],
        temperature: 0,
        max_tokens: 1024,
      }),
      signal: ctrl.signal,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 160)}`);
    const data = JSON.parse(text) as {
      choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
    };
    // 推理型模型（Qwen3.8-Flash-Next/GLM-5.3-Flash）可能把正文塞进
    // reasoning_content，content 为空；两者取其一，避免把有效票记成空响应。
    const message = data.choices?.[0]?.message;
    const content = message?.content || message?.reasoning_content || "";
    if (!content) throw new Error("空响应");
    return content;
  } finally {
    clearTimeout(timer);
  }
}

function parseVote(content: string): ParsedVote {
  const m = content.match(/\{[\s\S]*\}/);
  if (!m) throw new Error(`判官未返回 JSON：${content.slice(0, 120)}`);
  const p = JSON.parse(m[0]) as {
    human?: string;
    fidelity?: string;
    breaks?: string;
    reason?: string;
  };
  const pick = (v: string | undefined): "A" | "B" | "tie" => {
    const s = (v ?? "").trim().toLowerCase();
    if (s === "a") return "A";
    if (s === "b") return "B";
    return "tie";
  };
  const breaks = (p.breaks ?? "none").toLowerCase();
  return {
    human: pick(p.human),
    fidelity: pick(p.fidelity),
    breaks: (["none", "minor", "major"].includes(breaks) ? breaks : "major") as
      "none" | "minor" | "major",
    reason: (p.reason ?? "").slice(0, 80),
  };
}

function resolveSide(
  side: "A" | "B" | "tie",
  order: "original-first" | "action-first",
): "original" | "action-only" | "tie" {
  if (side === "tie") return "tie";
  const originalSide = order === "original-first" ? "A" : "B";
  return side === originalSide ? "original" : "action-only";
}

function collectPairs(args: Args): Pair[] {
  const pairs: Pair[] = [];
  for (const source of args.sources) {
    if (!fs.existsSync(source)) throw new Error(`源文件不存在：${source}`);
    const text = fs.readFileSync(source, "utf8");
    const result = rewriteLongform(
      text,
      args.seed > 0
        ? { seed: args.seed, collapseStyle: args.collapseStyle }
        : { collapseStyle: args.collapseStyle },
    );
    for (const target of result.report.targetDetails) {
      if (target.mode !== "action-only") continue;
      pairs.push({
        id: `${path.basename(source)}#${target.blockIndex}`,
        file: path.basename(source),
        blockIndex: target.blockIndex,
        before: target.before,
        after: target.after,
        beforeHash: sha(target.before),
        afterHash: sha(target.after),
        visibleChars: target.before.replace(/\s+/g, "").length,
      });
    }
  }
  return args.maxPairs > 0 ? pairs.slice(0, args.maxPairs) : pairs;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const key = process.env[args.keyEnv]?.trim();
  if (!key) throw new Error(`缺少环境变量 ${args.keyEnv}`);
  const pairs = collectPairs(args);
  if (!pairs.length) throw new Error("没有 action-only 目标段；先跑 audit:longform 检查");

  const votes: Vote[] = [];
  for (const model of args.models) {
    for (const pair of pairs) {
      const orders: Array<"original-first" | "action-first"> = args.bothOrders
        ? ["original-first", "action-first"]
        : [orderOf(pair, model, args.seed)];
      for (const order of orders) {
        const original = pair.before;
        const action = pair.after;
        const a = order === "original-first" ? original : action;
        const b = order === "original-first" ? action : original;
        const user = `[A]\n${a}\n\n[B]\n${b}\n\n[样本]\n${pair.file} / block ${pair.blockIndex} / ${pair.visibleChars} 可见字`;
        let lastError = "";
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const content = await callJudge(args, key, model, user);
            const parsed = parseVote(content);
            votes.push({
              pairId: pair.id,
              model,
              order,
              human: resolveSide(parsed.human, order),
              fidelity: resolveSide(parsed.fidelity, order),
              breaks: parsed.breaks,
              reason: parsed.reason,
              raw: content.slice(0, 500),
            });
            lastError = "";
            break;
          } catch (err) {
            lastError = err instanceof Error ? err.message : String(err);
            if (attempt < 2) {
              const retry = lastError.match(/retry in (\d+) seconds?/i);
              const waitMs = /429|rate limit/i.test(lastError)
                ? Math.max(45_000, retry ? Number(retry[1]) * 1000 : 0)
                : 1500;
              await new Promise((r) => setTimeout(r, waitMs));
            }
          }
        }
        if (lastError) {
          votes.push({
            pairId: pair.id,
            model,
            order,
            human: "tie",
            fidelity: "tie",
            breaks: "major",
            reason: "判官调用失败",
            error: lastError,
          });
        }
        if (args.delayMs) await new Promise((r) => setTimeout(r, args.delayMs));
      }
    }
  }

  const byModel: Record<string, unknown> = {};
  for (const model of args.models) {
    const rows = votes.filter((v) => v.model === model && !v.error);
    const count = (keyName: "human" | "fidelity") => {
      const out = { original: 0, "action-only": 0, tie: 0 };
      for (const r of rows) out[r[keyName]]++;
      return out;
    };
    const breaks = { none: 0, minor: 0, major: 0 };
    for (const r of rows) breaks[r.breaks]++;
    const consistency = { actionBoth: 0, originalBoth: 0, split: 0, tieBoth: 0, incomplete: 0 };
    if (args.bothOrders) {
      for (const pair of pairs) {
        const pairRows = rows.filter((r) => r.pairId === pair.id);
        if (pairRows.length < 2) {
          consistency.incomplete++;
          continue;
        }
        const [x, y] = pairRows;
        if (x.human === "action-only" && y.human === "action-only") consistency.actionBoth++;
        else if (x.human === "original" && y.human === "original") consistency.originalBoth++;
        else if (x.human === "tie" && y.human === "tie") consistency.tieBoth++;
        else consistency.split++;
      }
    }
    byModel[model] = {
      valid: rows.length,
      errors: votes.filter((v) => v.model === model && v.error).length,
      errorVotes: votes
        .filter((v) => v.model === model && v.error)
        .map((v) => ({ pairId: v.pairId, error: v.error })),
      human: count("human"),
      fidelity: count("fidelity"),
      breaks,
      consistency,
      votes: rows,
    };
  }
  const summary = {
    generatedAt: new Date().toISOString(),
    baseUrl: args.baseUrl,
    models: args.models,
    seed: args.seed,
    bothOrders: args.bothOrders,
    collapseStyle: args.collapseStyle,
    pairs: pairs.map((p) => ({
      id: p.id,
      file: p.file,
      blockIndex: p.blockIndex,
      beforeHash: p.beforeHash,
      afterHash: p.afterHash,
      visibleChars: p.visibleChars,
    })),
    byModel,
  };
  fs.mkdirSync(args.out, { recursive: true });
  fs.writeFileSync(path.join(args.out, "results.json"), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(`样本 ${pairs.length} 段；判官 ${args.models.join(", ")}`);
  for (const model of args.models) {
    const m = byModel[model] as {
      valid: number;
      errors: number;
      errorVotes: Array<{ pairId: string; error?: string }>;
      human: Record<string, number>;
      fidelity: Record<string, number>;
      breaks: Record<string, number>;
      consistency: Record<string, number>;
    };
    console.log(
      `${model}: valid=${m.valid} errors=${m.errors} human=${JSON.stringify(m.human)} fidelity=${JSON.stringify(
        m.fidelity,
      )} breaks=${JSON.stringify(m.breaks)} consistency=${JSON.stringify(m.consistency)}`,
    );
    if (m.errorVotes.length) {
      console.log(`  首个错误：${m.errorVotes[0]?.pairId} ${m.errorVotes[0]?.error ?? ""}`);
    }
  }
  console.log(`报告：${path.join(args.out, "results.json")}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
