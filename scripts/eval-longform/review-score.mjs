#!/usr/bin/env node
/**
 * review-score.mjs —— 真人盲审 CSV 统计器（review-packet.mjs 的配套缺口）
 *
 * 为什么需要：review-packet.mjs 生成盲审包 + 空白 CSV + answer-key，但没有人写
 * 「填完怎么算」——工具链断在最后一步。本脚本补上：读 ≥1 名真人填好的 CSV，
 * 按 answer-key 把 blinded A/B 还原成 原文/改写，算：
 *   1) B(改写稿) 被判「更自然」「更忠实」的比例 + 精确二项 p；
 *   2) 评审间一致率（两两逐题比对）；
 *   3) 人工确认新增率（新增内容指向改写稿的题占比）；
 *   4) 按 group 分层（ai-long / ai-detectrl / human-control）。
 *
 * ⚠️ 纪律：本脚本**不产生任何真人数据**。它只统计真人填好的 CSV。
 *   没有 CSV 就报错退出，绝不拿 LLM 评委、aiScore 或占位值冒充真人票。
 *
 * CSV 约定（review-template.csv）：
 *   blindCode,natural,faithful,added,notes
 *   natural / faithful 取值：A | B | 平（大小写不敏感，也接受 tie/持平）
 *   added 取值：无 | A | B | 两者（也接受 none/both）
 *
 * 用法：
 *   node scripts/eval-longform/review-score.mjs \
 *     --base evidence/human-review-2026-12-02 \
 *     --reviews reviewer1.csv,reviewer2.csv \
 *     --out evidence/human-review-2026-12-02/report.json
 */
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i < 0 ? fallback : args[i + 1];
};
const base = path.resolve(arg("--base", "evidence/human-review-2026-12-02"));
const reviewsArg = arg("--reviews", "");
const out = path.resolve(arg("--out", path.join(base, "report.json")));

if (!reviewsArg) {
  console.error("❌ 需要 --reviews reviewer1.csv[,reviewer2.csv,...]：真人填好的 CSV 路径");
  console.error("   没有真人票就不会有统计——本脚本不伪造数据。");
  process.exit(2);
}

const key = JSON.parse(fs.readFileSync(path.join(base, "answer-key.json"), "utf8"));
const byCode = new Map(key.map((r) => [r.blindCode, r]));

/** 把 blinded 选项还原成 which: original | rewritten | tie */
function normalizePick(raw, aIsOriginal) {
  const s = String(raw ?? "").trim().toLowerCase();
  let letter;
  if (s === "a" || s === "甲") letter = "A";
  else if (s === "b" || s === "乙") letter = "B";
  else if (["平", "tie", "持平"].includes(s)) return "tie";
  else return null;
  const isA = letter === "A";
  return isA === aIsOriginal ? "original" : "rewritten";
}

function normalizeAdded(raw, aIsOriginal) {
  const s = String(raw ?? "").trim().toLowerCase();
  if (["无", "none", "n", ""].includes(s)) return "none";
  if (["两者", "both", "b"].includes(s)) return "both";
  if (s === "a" || s === "甲") return aIsOriginal ? "original" : "rewritten";
  if (s === "b" || s === "乙") return aIsOriginal ? "rewritten" : "original";
  return null;
}

function parseCsv(file) {
  const text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const head = lines.shift().split(",").map((s) => s.trim().toLowerCase());
  const idx = (name) => head.indexOf(name);
  const iCode = idx("blindcode");
  const iNat = idx("natural");
  const iFaith = idx("faithful");
  const iAdded = idx("added");
  if (iCode < 0 || iNat < 0 || iFaith < 0 || iAdded < 0)
    throw new Error(`${file}: CSV 表头需含 blindCode,natural,faithful,added`);
  const rows = [];
  for (const line of lines) {
    const c = line.split(",").map((s) => s.trim());
    const meta = byCode.get(c[iCode]);
    if (!meta) continue; // 备注行/空行跳过
    rows.push({
      blindCode: c[iCode],
      id: meta.id,
      group: meta.group,
      natural: normalizePick(c[iNat], meta.aIsOriginal),
      faithful: normalizePick(c[iFaith], meta.aIsOriginal),
      added: normalizeAdded(c[iAdded], meta.aIsOriginal),
    });
  }
  return rows;
}

function binomTwoSided(k, n, p = 0.5) {
  if (n === 0) return 1;
  const logC = (n_, k_) => {
    let s = 0;
    for (let i = 1; i <= k_; i++) s += Math.log(n_ - i + 1) - Math.log(i);
    return s;
  };
  const pmf = (i) => Math.exp(logC(n, i) + i * Math.log(p) + (n - i) * Math.log(1 - p));
  const obs = pmf(k);
  let s = 0;
  for (let i = 0; i <= n; i++) if (pmf(i) <= obs * (1 + 1e-9)) s += pmf(i);
  return Math.min(1, s);
}

const files = reviewsArg.split(",").map((s) => s.trim()).filter(Boolean);
const reviewers = files.map((f) => ({ file: f, rows: parseCsv(path.resolve(f)) }));
for (const r of reviewers) {
  if (!r.rows.length) throw new Error(`${r.file}: 没有解析到任何有效票（CSV 还是空的？）`);
}

// 一致性：两两评审逐题比对 natural / faithful 的 which
let agreePairs = 0;
let totalPairs = 0;
for (let i = 0; i < reviewers.length; i++)
  for (let j = i + 1; j < reviewers.length; j++) {
    const a = new Map(reviewers[i].rows.map((r) => [r.blindCode, r]));
    for (const b of reviewers[j].rows) {
      const x = a.get(b.blindCode);
      if (!x) continue;
      totalPairs++;
      if (x.natural === b.natural && x.faithful === b.faithful) agreePairs++;
    }
  }

/** 主指标：把「改写被选中」当赢，平票不计入分母 */
function tally(field, rows, group) {
  const rs = rows.filter((r) => (!group || r.group === group) && r[field] !== null && r[field] !== "tie");
  const win = rs.filter((r) => r[field] === "rewritten").length;
  const n = rs.length;
  return {
    n,
    rewrittenWins: win,
    rate: n ? Number((win / n).toFixed(4)) : null,
    p: n ? Number(binomTwoSided(win, n).toExponential(3)) : null,
  };
}

const allRows = reviewers.flatMap((r) => r.rows);
const groups = [...new Set(allRows.map((r) => r.group))];
const addedRows = allRows.filter((r) => r.added !== null);
const summary = {
  reviewers: reviewers.map((r) => ({ file: r.file, votes: r.rows.length })),
  totalVotes: allRows.length,
  interReviewerAgreement: totalPairs ? Number((agreePairs / totalPairs).toFixed(4)) : null,
  natural: tally("natural", allRows),
  faithful: tally("faithful", allRows),
  addedByRewritten: {
    n: addedRows.length,
    count: addedRows.filter((r) => r.added === "rewritten" || r.added === "both").length,
  },
  byGroup: Object.fromEntries(
    groups.map((g) => [
      g,
      {
        natural: tally("natural", allRows, g),
        faithful: tally("faithful", allRows, g),
        addedByRewritten: {
          n: allRows.filter((r) => r.group === g && r.added !== null).length,
          count: allRows.filter(
            (r) => r.group === g && (r.added === "rewritten" || r.added === "both"),
          ).length,
        },
      },
    ]),
  ),
  caveats: [
    "真人评审样本与评审人数见 reviewers；单人单轮不构成结论。",
    "human-control 组是真人稿，若改写被判更自然即误伤信号，应单独看。",
    "本统计不含过检率：项目没有官方检测器真值，也不承诺通过任何检测器。",
  ],
};

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(summary, null, 2) + "\n", "utf8");

const pct = (t) => (t.rate === null ? "—" : `${(t.rate * 100).toFixed(1)}%`);
console.log("═".repeat(64));
console.log("真人盲审统计（数据全部来自填入的 CSV，无模拟票）");
console.log("═".repeat(64));
console.log(`评审 ${reviewers.length} 人 / 有效票 ${allRows.length}`);
console.log(`评审间一致率：${summary.interReviewerAgreement === null ? "—" : pct({ rate: summary.interReviewerAgreement })}`);
console.log(`改写稿更自然：${summary.natural.rewrittenWins}/${summary.natural.n} = ${pct(summary.natural)}  p=${summary.natural.p}`);
console.log(`改写稿更忠实：${summary.faithful.rewrittenWins}/${summary.faithful.n} = ${pct(summary.faithful)}  p=${summary.faithful.p}`);
console.log(`改写稿被判新增内容：${summary.addedByRewritten.count}/${summary.addedByRewritten.n}`);
for (const g of groups) {
  const s = summary.byGroup[g];
  console.log(`  ${g.padEnd(16)} 自然 ${pct(s.natural)} · 忠实 ${pct(s.faithful)} · 新增 ${s.addedByRewritten.count}/${s.addedByRewritten.n}`);
}
console.log(`\n报告：${out}`);
