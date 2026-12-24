/**
 * 长文“语义承接”原型预筛（不接引擎、不改默认行为）。
 *
 * 对 action-only 目标段调用一次 LLM 做“保留事实的承接增强”，先用
 * compareFidelity 筛掉丢数字/引用/条件的候选，再和“全删稿”“原文”做盲评。
 *
 * 用法：
 *   $env:AMD_API_KEY="..."
 *   npx tsx scripts/eval-longform-semantic-merge.ts --max-pairs 3 \
 *     --rewrite-model DeepSeek-V4.1-Flash --judge-models Qwen3.8-Flash-Next \
 *     --both-orders --delay-ms 4000
 *
 * 输出只保留 hash/长度/投票/理由，不落原文；这是机器预筛，不替代人工盲评。
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { rewriteLongform } from "../src/engine/longform-rewrite";
import { compareFidelity } from "../src/engine/fidelity-compare";

interface Args {
  sources: string[];
  out: string;
  baseUrl: string;
  keyEnv: string;
  rewriteModel: string;
  judgeModels: string[];
  seed: number;
  maxPairs: number;
  delayMs: number;
  bothOrders: boolean;
}

interface Target {
  id: string;
  file: string;
  blockIndex: number;
  before: string;
  deleteText: string;
}

interface Candidate {
  id: string;
  file: string;
  blockIndex: number;
  beforeHash: string;
  deleteHash: string;
  candidateHash: string;
  beforeChars: number;
  deleteChars: number;
  candidateChars: number;
  status: "accepted" | "fallback";
  reason: string;
  issues: Array<{ code: string; severity: string; message: string }>;
  candidate: string;
}

interface Vote {
  pairId: string;
  comparison: "candidate-vs-delete" | "candidate-vs-original";
  model: string;
  order: "candidate-first" | "other-first";
  human: "candidate" | "other" | "tie";
  fidelity: "candidate" | "other" | "tie";
  breaks: "none" | "minor" | "major";
  reason: string;
  error?: string;
}

const DEFAULT_SOURCES = [
  "D:/projects/_peerrepos-20261223/humanize-cn/test/paper.txt",
  "D:/projects/_peerrepos-20261223/humanize-cn/test/轻资产运营模式下M公司财务风险管理研究（最新版完整版）.txt",
];

function parseArgs(argv: string[]): Args {
  const sources: string[] = [];
  let out = "evidence/longform-semantic-merge-20261225";
  let baseUrl = "https://developer.amd.com.cn/radeon/api/v1";
  let keyEnv = "AMD_API_KEY";
  let rewriteModel = "DeepSeek-V4.1-Flash";
  let judgeModels = "Qwen3.8-Flash-Next";
  let seed = 20261225;
  let maxPairs = 3;
  let delayMs = 4000;
  let bothOrders = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i] ?? "";
    if (a === "--source") sources.push(next());
    else if (a === "--out") out = next();
    else if (a === "--base-url") baseUrl = next();
    else if (a === "--key-env") keyEnv = next();
    else if (a === "--rewrite-model") rewriteModel = next();
    else if (a === "--judge-models") judgeModels = next();
    else if (a === "--seed") seed = Number(next()) || seed;
    else if (a === "--max-pairs") maxPairs = Number(next()) || 0;
    else if (a === "--delay-ms") delayMs = Math.max(0, Number(next()) || 0);
    else if (a === "--both-orders") bothOrders = true;
  }
  return {
    sources: sources.length ? sources : DEFAULT_SOURCES,
    out: path.resolve(out),
    baseUrl,
    keyEnv,
    rewriteModel,
    judgeModels: judgeModels
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    seed,
    maxPairs,
    delayMs,
    bothOrders,
  };
}

function sha(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 12);
}

function orderOf(
  id: string,
  comparison: string,
  model: string,
  salt: number,
): "candidate-first" | "other-first" {
  const n = Number.parseInt(sha(`${id}|${comparison}|${model}|${salt}`).slice(0, 4), 16);
  return n % 2 === 0 ? "candidate-first" : "other-first";
}

function collect(args: Args): Target[] {
  const targets: Target[] = [];
  for (const source of args.sources) {
    if (!fs.existsSync(source)) throw new Error(`源文件不存在：${source}`);
    const text = fs.readFileSync(source, "utf8");
    const result = rewriteLongform(text, { seed: args.seed });
    const file = path.basename(source);
    for (const t of result.report.targetDetails) {
      if (t.mode !== "action-only") continue;
      targets.push({
        id: `${file}#${t.blockIndex}`,
        file,
        blockIndex: t.blockIndex,
        before: t.before,
        deleteText: t.after,
      });
    }
  }
  // 优先短段，先用小样本预筛，避免一上来烧 10k 字长段。
  targets.sort((a, b) => a.before.replace(/\s+/g, "").length - b.before.replace(/\s+/g, "").length);
  return args.maxPairs > 0 ? targets.slice(0, args.maxPairs) : targets;
}

const REWRITE_SYSTEM = [
  "你是中文长文编辑。只做承接增强，不重写内容。",
  "输入是一段原文，以及一段已经删掉枚举路标的“安全稿”。",
  "任务：把成组枚举（首先/其次/再次/最后、一是/二是/三是、其一/其二）改成有主次的自然衔接；可以合并短句、调整连接词，但必须：",
  "1. 保留所有事实、数字、日期、条件、术语、引用、限定词和程度词；",
  "2. 不增加原文没有的信息，不得新增原文没有的因果/转折/递进连接词（如“因此/由于/然而/但是/不仅/而且”）；",
  "3. 不改变因果、转折、并列关系；如果无法只改枚举路标就保持安全稿原样；",
  "4. 保持学术/报告体，不要口语化，不要加“我们/你”；",
  "5. 只输出改写后的整段，不要标题、解释或 Markdown 代码围栏。",
].join("\n");

const JUDGE_SYSTEM = [
  "你是中文写作评审，只评文风与事实，不看哪边更长。",
  "下面 A/B 两段内容基本对应，其中一段做了改写。",
  "请分别判断：",
  "1) human：哪段更像真人写的，不用套话、不空泛；",
  "2) fidelity：哪段的事实、数字、条件、逻辑更完整；",
  "3) breaks：改写是否造成指代不清/语义断裂（none/minor/major）。",
  "human 与 fidelity 只能是 A、B、tie；不要因为更长或更完整就默认选它。",
  '只输出 JSON：{"human":"A|B|tie","fidelity":"A|B|tie","breaks":"none|minor|major","reason":"不超过40字"}',
].join("\n");

async function call(
  args: Args,
  key: string,
  model: string,
  system: string,
  user: string,
  maxTokens: number,
): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 180_000);
  try {
    const res = await fetch(`${args.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature: 0,
        max_tokens: maxTokens,
      }),
      signal: ctrl.signal,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 160)}`);
    const data = JSON.parse(text) as {
      choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
    };
    const msg = data.choices?.[0]?.message;
    const content = msg?.content || msg?.reasoning_content || "";
    if (!content) throw new Error("空响应");
    return content;
  } finally {
    clearTimeout(timer);
  }
}

function cleanRewrite(raw: string): string {
  let text = raw.trim();
  const fence = text.match(/```(?:markdown|md|text)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  return text.replace(/^["“]|["”]$/g, "").trim();
}

function parseJudge(content: string): {
  human: "A" | "B" | "tie";
  fidelity: "A" | "B" | "tie";
  breaks: "none" | "minor" | "major";
  reason: string;
} {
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
  order: "candidate-first" | "other-first",
): "candidate" | "other" | "tie" {
  if (side === "tie") return "tie";
  const candidateSide = order === "candidate-first" ? "A" : "B";
  return side === candidateSide ? "candidate" : "other";
}

async function makeCandidate(args: Args, key: string, target: Target): Promise<Candidate> {
  const prompt = [
    "[原文]",
    target.before,
    "",
    "[安全稿（已删枚举路标）]",
    target.deleteText,
    "",
    "请输出承接增强稿：",
  ].join("\n");
  const raw = await call(args, key, args.rewriteModel, REWRITE_SYSTEM, prompt, 8192);
  const candidate = cleanRewrite(raw);
  const beforeChars = target.before.replace(/\s+/g, "").length;
  const candidateChars = candidate.replace(/\s+/g, "").length;
  const ratio = candidateChars / Math.max(1, beforeChars);
  const base = {
    id: target.id,
    file: target.file,
    blockIndex: target.blockIndex,
    beforeHash: sha(target.before),
    deleteHash: sha(target.deleteText),
    candidateHash: sha(candidate),
    beforeChars,
    deleteChars: target.deleteText.replace(/\s+/g, "").length,
    candidateChars,
    candidate,
  };
  if (ratio < 0.7 || ratio > 1.3) {
    return { ...base, status: "fallback", reason: `长度异常 (${ratio.toFixed(2)}x)`, issues: [] };
  }
  const cmp = compareFidelity(target.before, candidate);
  if (cmp.blocks || cmp.reviews) {
    return {
      ...base,
      status: "fallback",
      reason: `compare block=${cmp.blocks} review=${cmp.reviews}`,
      issues: cmp.issues.map((i) => ({ code: i.code, severity: i.severity, message: i.message })),
    };
  }
  return { ...base, status: "accepted", reason: "compare pass", issues: [] };
}

async function judgePair(
  args: Args,
  key: string,
  model: string,
  candidate: Candidate,
  comparison: "candidate-vs-delete" | "candidate-vs-original",
  other: string,
): Promise<Vote[]> {
  const orders: Array<"candidate-first" | "other-first"> = args.bothOrders
    ? ["candidate-first", "other-first"]
    : [orderOf(candidate.id, comparison, model, args.seed)];
  const votes: Vote[] = [];
  for (const order of orders) {
    const a = order === "candidate-first" ? candidate.candidate : other;
    const b = order === "candidate-first" ? other : candidate.candidate;
    const user = `[A]\n${a}\n\n[B]\n${b}\n\n[样本]\n${candidate.id} / ${comparison}`;
    let lastError = "";
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const content = await call(args, key, model, JUDGE_SYSTEM, user, 1024);
        const parsed = parseJudge(content);
        votes.push({
          pairId: candidate.id,
          comparison,
          model,
          order,
          human: resolveSide(parsed.human, order),
          fidelity: resolveSide(parsed.fidelity, order),
          breaks: parsed.breaks,
          reason: parsed.reason,
        });
        lastError = "";
        break;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        if (attempt < 2)
          await new Promise((r) =>
            setTimeout(r, /429|rate limit/i.test(lastError) ? 45_000 : 1500),
          );
      }
    }
    if (lastError) {
      votes.push({
        pairId: candidate.id,
        comparison,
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
  return votes;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const key = process.env[args.keyEnv]?.trim();
  if (!key) throw new Error(`缺少环境变量 ${args.keyEnv}`);
  const targets = collect(args);
  if (!targets.length) throw new Error("没有 action-only 目标段");
  const candidates: Candidate[] = [];
  for (const target of targets) {
    const c = await makeCandidate(args, key, target);
    candidates.push(c);
    console.log(`${c.id}: ${c.status} (${c.reason}) ${c.beforeChars}→${c.candidateChars}`);
    if (args.delayMs) await new Promise((r) => setTimeout(r, args.delayMs));
  }
  const accepted = candidates.filter((c) => c.status === "accepted");
  if (!accepted.length) {
    fs.mkdirSync(args.out, { recursive: true });
    fs.writeFileSync(
      path.join(args.out, "results.json"),
      `${JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          args,
          candidates: candidates.map((c) => ({
            id: c.id,
            file: c.file,
            blockIndex: c.blockIndex,
            beforeHash: c.beforeHash,
            deleteHash: c.deleteHash,
            candidateHash: c.candidateHash,
            beforeChars: c.beforeChars,
            deleteChars: c.deleteChars,
            candidateChars: c.candidateChars,
            status: c.status,
            reason: c.reason,
            issues: c.issues,
          })),
          votes: [],
        },
        null,
        2,
      )}\n`,
    );
    console.log(`没有候选通过 compare；报告：${path.join(args.out, "results.json")}`);
    return;
  }

  const targetById = new Map(targets.map((t) => [t.id, t]));
  const votes: Vote[] = [];
  for (const model of args.judgeModels) {
    for (const c of accepted) {
      const target = targetById.get(c.id);
      if (!target) continue;
      votes.push(
        ...(await judgePair(args, key, model, c, "candidate-vs-delete", target.deleteText)),
      );
      votes.push(...(await judgePair(args, key, model, c, "candidate-vs-original", target.before)));
    }
  }

  const summary = (comparison: string, model: string) => {
    const rows = votes.filter((v) => v.comparison === comparison && v.model === model && !v.error);
    const count = (k: "human" | "fidelity") => {
      const out = { candidate: 0, other: 0, tie: 0 };
      for (const r of rows) out[r[k]]++;
      return out;
    };
    const breaks = { none: 0, minor: 0, major: 0 };
    for (const r of rows) breaks[r.breaks]++;
    return { valid: rows.length, human: count("human"), fidelity: count("fidelity"), breaks };
  };

  const publicCandidates = candidates.map((c) => ({
    id: c.id,
    file: c.file,
    blockIndex: c.blockIndex,
    beforeHash: c.beforeHash,
    deleteHash: c.deleteHash,
    candidateHash: c.candidateHash,
    beforeChars: c.beforeChars,
    deleteChars: c.deleteChars,
    candidateChars: c.candidateChars,
    status: c.status,
    reason: c.reason,
    issues: c.issues,
  }));

  fs.mkdirSync(args.out, { recursive: true });
  fs.writeFileSync(
    path.join(args.out, "results.json"),
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        args,
        candidates: publicCandidates,
        byComparison: Object.fromEntries(
          args.judgeModels.flatMap((model) =>
            ["candidate-vs-delete", "candidate-vs-original"].map((comparison) => [
              `${model}|${comparison}`,
              summary(comparison, model),
            ]),
          ),
        ),
        votes,
      },
      null,
      2,
    )}\n`,
  );
  for (const model of args.judgeModels) {
    for (const comparison of ["candidate-vs-delete", "candidate-vs-original"] as const) {
      const s = summary(comparison, model);
      console.log(
        `${model} ${comparison}: valid=${s.valid} human=${JSON.stringify(s.human)} fidelity=${JSON.stringify(s.fidelity)} breaks=${JSON.stringify(s.breaks)}`,
      );
    }
  }
  console.log(`报告：${path.join(args.out, "results.json")}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
