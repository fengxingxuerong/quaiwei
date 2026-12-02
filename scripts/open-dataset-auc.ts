/**
 * 外部开源数据集检验 aiScore 判别力（只读，产出报告）。
 *
 * 数据集：NLPCC-2025 Task1 / DetectRL-ZH dev.json（GitHub 公开，带人工标签）
 *   来源 https://github.com/NLP2CT/NLPCC-2025-Task1/tree/main/data/dev.json
 *   2800 条：1100 human(label=0) + 1700 machine(label=1)，
 *   machine 由 GPT-4o / GLM-4-flash / Qwen-turbo 生成，领域 ASAP/CNewSum/CSL。
 * 本地副本 artifacts/open-datasets/detectrl-zh-dev.json（gitignore，不入库）。
 *
 * 为什么需要：项目此前只有自建语料 + 自评分 aiScore，缺独立真值。本脚本用公开标注
 * 检验 aiScore 能否分离人写/机写——必须与「真人中位 35、长文分不出」等既有结论对照。
 *
 * 口径：AUC = P(score_machine > score_human)，用 Mann-Whitney U（含 0.5 平局）。
 * 长度分层避免长度混淆（human 中位 457 / machine 中位 615 字）。
 *
 * 用法：npx tsx scripts/open-dataset-auc.ts
 * 报告：evidence/open-dataset-detectrl-2026-11-21/
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aiScore } from "../src/engine/humanize-metrics";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const argOf = (k: string, d?: string) =>
  args
    .find((a) => a.startsWith(`--${k}=`))
    ?.split("=")
    .slice(1)
    .join("=") ?? d;
const DATA = path.join(ROOT, argOf("data", "artifacts/open-datasets/detectrl-zh-dev.json")!);
const OUT = path.join(ROOT, argOf("out", "evidence/open-dataset-detectrl-2026-11-21")!);
fs.mkdirSync(OUT, { recursive: true });

type Item = { text: string; label: number };
const data = JSON.parse(fs.readFileSync(DATA, "utf8")) as Item[];
const visLen = (s: string) => s.replace(/\s/g, "").length;

/** Mann-Whitney U 口径的 AUC，平局记 0.5 */
function auc(scores: number[], labels: number[]): number {
  const pairs = scores.map((s, i) => ({ s, l: labels[i] })).sort((a, b) => a.s - b.s);
  let rankSum = 0; // machine(label=1) 的秩和（1-based，平局取平均秩）
  let i = 0;
  while (i < pairs.length) {
    let j = i;
    while (j + 1 < pairs.length && pairs[j + 1].s === pairs[i].s) j++;
    const avgRank = (i + 1 + j + 1) / 2;
    for (let k = i; k <= j; k++) if (pairs[k].l === 1) rankSum += avgRank;
    i = j + 1;
  }
  const n1 = labels.filter((l) => l === 1).length;
  const n0 = labels.length - n1;
  if (!n1 || !n0) return 0.5;
  return (rankSum - (n1 * (n1 + 1)) / 2) / (n1 * n0);
}

const med = (a: number[]) => {
  const b = [...a].sort((x, y) => x - y);
  return b[Math.floor(b.length / 2)] ?? 0;
};
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

const scored = data.map((it) => {
  const b = aiScore(it.text);
  return {
    label: it.label,
    chars: visLen(it.text),
    score: b.score,
    hits: b.formulaicHits,
    avgLen: b.avgLen,
    burstiness: b.burstiness,
    sents: b.sentenceCount,
  };
});

const scores = scored.map((r) => r.score);
const labels = scored.map((r) => r.label);
const machine = scored.filter((r) => r.label === 1);
const human = scored.filter((r) => r.label === 0);

// 长度分层：用全体长度四分位切档（避免按标签分层造成分布泄漏）
const lens = scored.map((r) => r.chars).sort((a, b) => a - b);
const q1 = lens[Math.floor(lens.length * 0.25)];
const q2 = med(lens);
const q3 = lens[Math.floor(lens.length * 0.75)];
const band = (lo: number, hi: number) => scored.filter((r) => r.chars >= lo && r.chars < hi);

const bands = [
  { name: `短(<${q1})`, rows: band(0, q1) },
  { name: `中短(${q1}-${q2})`, rows: band(q1, q2) },
  { name: `中长(${q2}-${q3})`, rows: band(q2, q3) },
  { name: `长(≥${q3})`, rows: band(q3, Infinity) },
].map((b) => ({
  name: b.name,
  n: b.rows.length,
  human: b.rows.filter((r) => r.label === 0).length,
  machine: b.rows.filter((r) => r.label === 1).length,
  medChars: med(b.rows.map((r) => r.chars)),
  auc: +auc(
    b.rows.map((r) => r.score),
    b.rows.map((r) => r.label),
  ).toFixed(3),
  medScoreHuman: med(b.rows.filter((r) => r.label === 0).map((r) => r.score)),
  medScoreMachine: med(b.rows.filter((r) => r.label === 1).map((r) => r.score)),
}));

/** Pearson 相关；量化「分数是否被长度单向拉扯」 */
const corr = (xs: number[], ys: number[]) => {
  const n = xs.length;
  if (!n) return 0;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
};

/**
 * 体裁代理分层（粗粒度、只用于诊断，不参与评分）。
 *
 * 2026-12-03 归因：长档 AUC 0.398 不是「引擎在长文上判反」，而是两个已知边界叠加——
 *   ① aiScore 命中的是**套话词种数**（每个词最多计 1 次），长文天然稀释
 *      ⇒ corr(chars, score) machine −0.315 / human −0.096，790 字以上 medM 14→8；
 *   ② 长档 human 混编体育财经快讯与寓言故事，machine 是带「标题/正文」的新闻通稿 ⇒ 体裁错配。
 * 分块聚合（400 字块 median/mean/p75）实测修不动（长档 0.38/0.34/0.36）：
 * 机器长文每一块确实少套话 —— 缺的是语篇特征，不是归一化方式。
 */
const GENRE_RULES = [
  {
    name: "official",
    re: /根据《|的决定|通知|公告|会议|记者从|停电|任免|人民政府|条例|办法|关于印发|现将|特此/g,
  },
  { name: "review", re: /让人|味道|口感|店内|服务|体验|这家|影片|美食|食材|环境|装修|价格|推荐/g },
] as const;
const genreOf = (text: string) => {
  const hits = GENRE_RULES.map((g) => ({
    name: g.name as string,
    n: (text.match(g.re) ?? []).length,
  }));
  hits.sort((a, b) => b.n - a.n);
  return hits[0].n >= 2 ? hits[0].name : "other";
};
const withGenre = scored.map((r, i) => ({ ...r, genre: genreOf(data[i].text) }));
const byGenre = ["official", "review", "other"].flatMap((g) =>
  [
    { name: "短", lo: 0, hi: q1 },
    { name: "中短", lo: q1, hi: q2 },
    { name: "中长", lo: q2, hi: q3 },
    { name: "长", lo: q3, hi: Infinity },
  ].map((b) => {
    const sub = withGenre.filter((r) => r.genre === g && r.chars >= b.lo && r.chars < b.hi);
    const h = sub.filter((r) => r.label === 0);
    const m = sub.filter((r) => r.label === 1);
    return {
      genre: g,
      band: b.name,
      n: sub.length,
      human: h.length,
      machine: m.length,
      auc:
        h.length >= 15 && m.length >= 15
          ? +auc(
              sub.map((r) => r.score),
              sub.map((r) => r.label),
            ).toFixed(3)
          : null,
    };
  }),
);
const lengthBias = {
  corrHuman: +corr(
    human.map((r) => r.chars),
    human.map((r) => r.score),
  ).toFixed(3),
  corrMachine: +corr(
    machine.map((r) => r.chars),
    machine.map((r) => r.score),
  ).toFixed(3),
  corrAll: +corr(
    scored.map((r) => r.chars),
    scored.map((r) => r.score),
  ).toFixed(3),
};
/**
 * 数据健全性：DetectRL-ZH 的 human 全部无空行分段（100% 单段），machine 平均 6.75 段。
 * 这是采集/清洗管线的差异，不是写作风格 —— 长档因此**不同管线**混在一起，
 * 该档任何 AUC（含 0.398）都无法归因为判据好坏。见 evidence/diag-prose-features-2026-12-03/。
 */
const singleParaRate = (label: number) => {
  const sub = data.filter((d) => d.label === label);
  const one = sub.filter(
    (d) =>
      d.text
        .split(/\n{2,}/)
        .map((x) => x.trim())
        .filter(Boolean).length <= 1,
  );
  return +(one.length / sub.length).toFixed(3);
};
const dataSanity = {
  humanSingleParaRate: singleParaRate(0),
  machineSingleParaRate: singleParaRate(1),
};
const formatLeaky = dataSanity.humanSingleParaRate > 0.9 || dataSanity.machineSingleParaRate > 0.9;

const longBand = bands[bands.length - 1];
const verdict = formatLeaky
  ? "长档不可归因：两侧排版格式不同（采集管线差异），该档 AUC 既不能证明反向也不能证明无判别力；只有格式可比的档位可用"
  : longBand.auc < 0.5 && lengthBias.corrMachine < -0.2
    ? "长档无判别力：分项 avgLen/burstiness 反向，套话与句数仍正向；节奏项跨集方向不稳，不据此改权重"
    : "长档判别力未跌破随机；仍不可跨体裁/跨长度比较";

/**
 * 分项 AUC：定位长档反向到底出在哪一项。
 *
 * 2026-12-03 实测（dev）：长档 score 0.398，拆开是
 *   hits 0.592（方向对）/ sents 0.756（方向对）/ avgLen 0.202（强反向）/ burstiness 0.388（反向）。
 * ⇒ 套话词表本身在长文上仍有效，是**节奏类分项**把总分拖到随机线以下。
 * 但 avgLen 在自建集方向相反（11-21 已记），给反向权重就是过拟合 ⇒ 只报告，不改公式。
 */
const COMPONENTS = [
  ["score", "总分"],
  ["hits", "套话命中数"],
  ["avgLen", "平均句长"],
  ["burstiness", "句长抖动"],
  ["sents", "句数"],
] as const;
const componentAuc = (rows: typeof scored) =>
  Object.fromEntries(
    COMPONENTS.map(([k, name]) => [
      name,
      +auc(
        rows.map((r) => r[k]),
        rows.map((r) => r.label),
      ).toFixed(3),
    ]),
  );
const byComponent = {
  all: componentAuc(scored),
  long: componentAuc(band(q3, Infinity)),
};

const report = {
  source: "NLPCC-2025 Task1 / DetectRL-ZH dev.json (github.com/NLP2CT/NLPCC-2025-Task1)",
  n: scored.length,
  human: human.length,
  machine: machine.length,
  auc: +auc(scores, labels).toFixed(4),
  medScoreHuman: med(human.map((r) => r.score)),
  medScoreMachine: med(machine.map((r) => r.score)),
  meanScoreHuman: +mean(human.map((r) => r.score)).toFixed(1),
  meanScoreMachine: +mean(machine.map((r) => r.score)).toFixed(1),
  medCharsHuman: med(human.map((r) => r.chars)),
  medCharsMachine: med(machine.map((r) => r.chars)),
  bands,
  lengthBias,
  byGenre,
  byComponent,
  dataSanity,
  verdict,
  thresholdSweep: [20, 27, 35, 45, 55, 65].map((t) => ({
    threshold: t,
    tpr: +(machine.filter((r) => r.score >= t).length / machine.length).toFixed(3),
    fpr: +(human.filter((r) => r.score >= t).length / human.length).toFixed(3),
  })),
};

fs.writeFileSync(path.join(OUT, "auc-report.json"), JSON.stringify(report, null, 2));

console.log("═".repeat(64));
console.log("DetectRL-ZH dev · aiScore 判别力（外部真值）");
console.log("═".repeat(64));
console.log(`样本 ${report.n}（human ${report.human} / machine ${report.machine}）`);
console.log(`总体 AUC = ${report.auc}`);
console.log(`aiScore 中位：human ${report.medScoreHuman} / machine ${report.medScoreMachine}`);
console.log(`字数中位：human ${report.medCharsHuman} / machine ${report.medCharsMachine}`);
console.log("\n长度分层：");
for (const b of bands) {
  console.log(
    `  ${b.name.padEnd(12)} n=${String(b.n).padStart(4)} H/M=${b.human}/${b.machine} ` +
      `AUC=${b.auc} score中位 H${b.medScoreHuman}/M${b.medScoreMachine}`,
  );
}
console.log("\n长度偏置（Pearson，分数 vs 字数）：");
console.log(
  `  human ${lengthBias.corrHuman}  machine ${lengthBias.corrMachine}  全体 ${lengthBias.corrAll}` +
    (lengthBias.corrMachine < -0.2
      ? "  ← 机器分随长度下降；主因见分项 AUC，不是套话词种被稀释"
      : ""),
);
const shown = byGenre.filter((r) => r.auc !== null);
if (shown.length) {
  console.log("\n体裁 × 长度（只列两侧各 ≥15 条的格；体裁为粗代理，仅诊断）：");
  for (const r of shown) {
    console.log(
      `  ${r.genre.padEnd(9)} ${r.band.padEnd(3)} n=${String(r.n).padStart(4)} H/M=${r.human}/${r.machine} AUC=${r.auc}`,
    );
  }
}
console.log("\n分项 AUC（看长档反向出在哪一项；<0.5 = 反向）：");
const comps = Object.keys(byComponent.all);
for (const name of comps) {
  const a = byComponent.all[name];
  const l = byComponent.long[name];
  console.log(
    `  ${name.padEnd(6)} 全档 ${String(a).padEnd(6)} 长档 ${l}${l < 0.5 ? "  ← 反向" : ""}`,
  );
}
console.log(
  `\n数据健全性：human 单段 ${dataSanity.humanSingleParaRate} · machine ${dataSanity.machineSingleParaRate}` +
    (formatLeaky ? "  ← 排版格式不同，长档不可比" : ""),
);
console.log(`\n判定：${verdict}`);
console.log("\n阈值扫描（score≥t 判机器）：");
for (const s of report.thresholdSweep) {
  console.log(`  t=${s.threshold}  TPR=${s.tpr}  FPR=${s.fpr}`);
}
console.log(`\n报告：${path.join(OUT, "auc-report.json")}`);
