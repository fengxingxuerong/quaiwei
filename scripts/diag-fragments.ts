/**
 * diag-fragments.ts —— 数「切句切出来的无主残句」（v0.9.94 片段守卫的验收工具）
 *
 * ## 为什么要单独一个脚本
 *
 * SCORECARD 的「已知失败」里记着 12/21 篇真人长文被碎句化，但那个指标量的是
 * `collapseIssues`（句号密度），**不区分**「切成两句但都成立」和「切成残句」。
 * 2026-12-03 CLI 实跑撞到的「更能够在激烈的市场竞争中立于不败之地。」属于后者：
 * 句号多了、句子短了、评分好看了，但那半句不成立。
 *
 * 本脚本量的是**产出里以承接性副词/光杆谓语开头的句子**——这类句子在切点层
 * 本该被 fragmentCanStand 否决，出现即说明判据漏网。
 *
 * ## 口径
 *
 * 语料：`artifacts/human-corpus/*.txt`（21 篇真人）+ `artifacts/ai-corpus-long/*.txt`（32 篇 AI）
 * 配置：humanize(text, { intensity: 0.6, seed: 20260905, style: "plain" })——与 CLI 默认同源
 * 判据：
 *   fragModal  = 副词（可连用）+ 情态助动词开头（「更能…」「也将…」「还应当…」）
 *   fragVerb   = 光杆谓语开头（成为/使得/标志着…，PREDICATE_ONLY_START 同口径）
 * 局限：只数形态，不判语义。「也行。」「就是这样。」这类合法的短句也会被 fragModal 计入，
 *       所以**看的是前后差值，不是绝对值**。
 *
 * 复现：`npx tsx scripts/diag-fragments.ts`
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { humanize } from "../src/engine/humanize";
import { splitSentences } from "../src/engine/humanize-text";
import { aiScore } from "../src/engine/humanize-metrics";

const FRAG_MODAL =
  /^(?:也|还|更|又|就|才|则|仍|都|并|同时|进一步){1,3}(?:能够|能|会|将|要|应|应当|应该|必须|需要|可以|得)/;
/**
 * 光杆谓语开头。**刻意比守卫里的 PREDICATE_ONLY_START 更严**：
 * 那条要拦「成为/标志着」，允许 `代表着?` `构成了?` 这类可省体标记的写法；
 * 但用来**计数**时会误伤原文里的「代表作有《…》」「构成原核细胞的…」——
 * 实测 3 条 fragVerb 全是这种假阳性（都不是引擎切出来的）。
 * 计数口径必须只认**不可能自带主语**的完整词形，且带体标记的必须带。
 */
const FRAG_VERB =
  /^(?:成为|使得|导致|意味着|证明|表明|标志着|代表着|构成了|组成了|形成了|从而|进而|方能|才能|便是|即是|依然是|仍然是)/;

type Row = { file: string; set: string; sents: number; fragModal: number; fragVerb: number };

function scan(dir: string, set: string): Row[] {
  const rows: Row[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".txt")).sort()) {
    const raw = readFileSync(join(dir, f), "utf8");
    if (!raw.trim()) continue;
    const out = humanize(raw, { intensity: 0.6, seed: 20260905, style: "plain" });
    const sents = splitSentences(out);
    rows.push({
      file: f,
      set,
      sents: sents.length,
      fragModal: sents.filter((s) => FRAG_MODAL.test(s)).length,
      fragVerb: sents.filter((s) => FRAG_VERB.test(s)).length,
    });
  }
  return rows;
}

const rows = [
  ...scan(join(process.cwd(), "artifacts", "human-corpus"), "human"),
  ...scan(join(process.cwd(), "artifacts", "ai-corpus-long"), "ai"),
];

const sum = (k: keyof Pick<Row, "sents" | "fragModal" | "fragVerb">, set?: string) =>
  rows.filter((r) => !set || r.set === set).reduce((a, r) => a + r[k], 0);

for (const set of ["human", "ai"] as const) {
  console.log(
    `${set === "human" ? "真人 21 篇" : "AI 32 篇"}：句 ${sum("sents", set)}｜` +
      `fragModal ${sum("fragModal", set)}｜fragVerb ${sum("fragVerb", set)}`,
  );
  const worst = rows
    .filter((r) => r.set === set && r.fragModal + r.fragVerb > 0)
    .sort((a, b) => b.fragModal + b.fragVerb - (a.fragModal + a.fragVerb))
    .slice(0, 3);
  for (const w of worst) console.log(`  ${w.file}  modal ${w.fragModal} / verb ${w.fragVerb}`);
}
console.log(
  `合计：句 ${sum("sents")}｜fragModal ${sum("fragModal")}｜fragVerb ${sum("fragVerb")}`,
);
void aiScore; // 保留导入位：需要时可加分数列
