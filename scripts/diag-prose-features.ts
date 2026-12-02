/**
 * 语篇级特征可行性实验（只读，不改引擎）。
 *
 * 背景：长档（≥742 字）AUC 0.398，分项归因是节奏项反向（avgLen 0.202 / burstiness 0.388），
 * 套话词种在长档只剩 0.592 —— 词表型指标在长文上确实不够用。
 * 本实验回答：**不用分词、不联网、纯字符串统计的「语篇特征」里，有没有能在长档站住的信号。**
 *
 * 筛选纪律（防过拟合）：
 *   一刀切看长档 AUC 会挑出偶然项。要求同时满足
 *     ① 长档 AUC ≥ 0.60（方向正确且明显）
 *     ② 短档 + 中短档都不反向（AUC ≥ 0.50）—— 跨长度档稳定
 *   两个条件缺一不入选；只入选「方向稳定」的特征，不调权重、不拼模型。
 *
 * 用法：npx tsx scripts/diag-prose-features.ts
 * 产出：evidence/diag-prose-features-2026-12-03/features.json
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.join(ROOT, "artifacts/open-datasets/detectrl-zh-dev.json");
const OUT = path.join(ROOT, "evidence/diag-prose-features-2026-12-03");
fs.mkdirSync(OUT, { recursive: true });

type Item = { text: string; label: number };
const data = JSON.parse(fs.readFileSync(DATA, "utf8")) as Item[];
const vis = (s: string) => s.replace(/\s/g, "");

function auc(scores: number[], labels: number[]): number {
  const pairs = scores.map((s, i) => ({ s, l: labels[i] })).sort((a, b) => a.s - b.s);
  let rankSum = 0;
  let i = 0;
  while (i < pairs.length) {
    let j = i;
    while (j + 1 < pairs.length && pairs[j + 1].s === pairs[i].s) j++;
    const avg = (i + 1 + j + 1) / 2;
    for (let k = i; k <= j; k++) if (pairs[k].l === 1) rankSum += avg;
    i = j + 1;
  }
  const n1 = labels.filter((l) => l === 1).length;
  const n0 = labels.length - n1;
  if (!n1 || !n0) return 0.5;
  return (rankSum - (n1 * (n1 + 1)) / 2) / (n1 * n0);
}
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const cv = (a: number[]) => {
  if (a.length < 2) return 0;
  const m = mean(a);
  const sd = Math.sqrt(mean(a.map((x) => (x - m) ** 2)));
  return m ? sd / m : 0;
};

/** 12 个纯字符串语篇特征；全部确定性、零依赖 */
function features(raw: string) {
  const text = vis(raw);
  const n = Math.max(1, text.length);
  const paras = raw
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const sents = text.split(/(?<=[。！？!?])/).filter((s) => s.trim());
  const han = text.match(/[\u4e00-\u9fa5]/g) ?? [];
  const per1k = (c: number) => (c / n) * 1000;

  // 段落 / 句子的长度结构
  const paraLens = paras.map((p) => vis(p).length);
  const sentLens = sents.map((s) => vis(s).length);

  // 重复二元组（汉字 bigram）占比：AI 长文信息密度低时重复更高
  const bg = new Map<string, number>();
  for (let i = 0; i + 1 < han.length; i++) {
    const k = han[i] + han[i + 1];
    bg.set(k, (bg.get(k) ?? 0) + 1);
  }
  let dup = 0;
  let total = 0;
  for (const c of bg.values()) {
    total += c;
    if (c > 1) dup += c - 1;
  }

  // 段落首句是否以连接词开头（"首先/其次/此外/因此/总之"…）
  const connRe =
    /^(首先|其次|再次|此外|另外|因此|所以|然而|但是|总之|综上|总而言之|值得注意的是|需要指出的是|与此同时|在此基础上)/;
  const connStarts = paras.filter((p) => connRe.test(p)).length;

  return {
    chars: n,
    // 1 段落长度变异系数：AI 段落更均匀 ⇒ 更小
    paraCv: cv(paraLens),
    // 2 句长变异系数
    sentCv: cv(sentLens),
    // 3 段落平均句数
    sentPerPara: paras.length ? sents.length / paras.length : 0,
    // 4 平均段落字数
    paraLenMean: mean(paraLens),
    // 5 冒号+分号密度（结构化罗列）
    colonPer1k: per1k((text.match(/[：:；;]/g) ?? []).length),
    // 6 破折号/括号密度（解释插入）
    dashPer1k: per1k((text.match(/[——（）()]/g) ?? []).length),
    // 7 数字密度
    digitPer1k: per1k((text.match(/\d/g) ?? []).length),
    // 8 汉字字种比（不同字 / 总字）：AI 长文用词重复更多 ⇒ 更低
    charTypeRatio: han.length ? new Set(han).size / han.length : 0,
    // 9 重复 bigram 占比
    dupBigramRate: total ? dup / total : 0,
    // 10 连接词开头段落占比
    connStartRatio: paras.length ? connStarts / paras.length : 0,
    // 11 引号密度（引语/对话）
    quotePer1k: per1k((text.match(/[“”"「」『』]/g) ?? []).length),
    // 12 列表标记密度（"1." "（1）" "·" "一、"）
    listPer1k: per1k(
      (text.match(/(^|\n)\s*(?:\d+[.、)]|[（(]\d+[)）]|[·•]|[一二三四五六七八九十]、)/g) ?? [])
        .length,
    ),
  };
}

const rows = data.map((it) => ({ label: it.label, ...features(it.text) }));
type FeatureKey = Exclude<keyof (typeof rows)[number], "chars" | "label">;
const keys = (Object.keys(rows[0]) as (keyof (typeof rows)[number])[]).filter(
  (k): k is FeatureKey => k !== "chars" && k !== "label",
);
const lens = rows.map((r) => r.chars).sort((a, b) => a - b);
const q = (p: number) => lens[Math.min(lens.length - 1, Math.floor(lens.length * p))];
const bandOf = (r: (typeof rows)[number]) =>
  r.chars < q(0.25) ? "短" : r.chars < q(0.5) ? "中短" : r.chars < q(0.75) ? "中长" : "长";
const bands = ["短", "中短", "中长", "长"] as const;

/**
 * 数据健全性检查（这一轮最重要的发现）。
 * DetectRL-ZH 里 human 文本 100% 无空行分段、machine 平均 6.75 段 —— 段落结构是**采集格式差异**，
 * 不是写作风格。任何依赖 `\n{2,}` 的特征都会拿到假的高 AUC（实测 paraCv 长档 0.996 ≈ 完美分离）。
 * 这里显式标注，避免把「数据集字段差异」当成「AI 特征」。
 */
const PARA_DEPENDENT = new Set(["paraCv", "connStartRatio", "sentPerPara", "paraLenMean"]);
const singleParaRate = (label: number) => {
  const sub = data.filter((d) => d.label === label);
  const one = sub.filter(
    (d) =>
      d.text
        .split(/\n{2,}/)
        .map((x) => x.trim())
        .filter(Boolean).length <= 1,
  );
  return one.length / sub.length;
};
const sanity = {
  humanSingleParaRate: +singleParaRate(0).toFixed(3),
  machineSingleParaRate: +singleParaRate(1).toFixed(3),
};
const paraLeaky = sanity.humanSingleParaRate > 0.9 || sanity.machineSingleParaRate > 0.9;

type TableRow = { feature: string; leaky: boolean; stable: boolean } & Record<
  string,
  number | string | boolean
>;

const table: TableRow[] = keys.map((k) => {
  const byBand: Record<string, number> = {};
  for (const b of bands) {
    const sub = rows.filter((r) => bandOf(r) === b);
    byBand[b] = +auc(
      sub.map((r) => r[k] as number),
      sub.map((r) => r.label),
    ).toFixed(3);
  }
  const leaky = PARA_DEPENDENT.has(k) && paraLeaky;
  const crossOk = byBand["短"] >= 0.5 && byBand["中短"] >= 0.5;
  const stable = !leaky && byBand["长"] >= 0.6 && crossOk;
  return { feature: k, ...byBand, leaky, stable };
});

table.sort((a, b) => Number(b["长"]) - Number(a["长"]));
console.log("语篇特征单特征 AUC（>0.5 = 机器更高；长档 ≥0.6 且短/中短均 ≥0.5 才算跨档稳定）\n");
console.log("feature".padEnd(16) + bands.map((b) => b.padStart(8)).join("") + "   note  stable");
for (const t of table) {
  console.log(
    t.feature.padEnd(16) +
      bands.map((b) => String(t[b]).padStart(8)).join("") +
      `   ${t.leaky ? "格式泄漏" : "   -   "}  ${t.stable ? "✅" : ""}`,
  );
}
const picked = table.filter((t) => t.stable);
console.log(
  `\n数据健全性：human 单段占比 ${sanity.humanSingleParaRate} · machine ${sanity.machineSingleParaRate}` +
    (paraLeaky ? "  ⇒ 段落结构属采集格式差异，依赖空行的特征判为泄漏" : ""),
);
console.log(
  `跨档稳定（已剔除泄漏项）：${picked.length ? picked.map((p) => p.feature).join(", ") : "0 个"}`,
);

fs.writeFileSync(
  path.join(OUT, "features.json"),
  JSON.stringify(
    {
      n: rows.length,
      sanity,
      paraLeaky,
      bands: { q25: q(0.25), q50: q(0.5), q75: q(0.75) },
      table,
    },
    null,
    2,
  ),
  "utf8",
);
console.log(`\n报告：${path.join(OUT, "features.json")}`);
