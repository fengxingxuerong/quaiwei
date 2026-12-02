/**
 * 反证实验：分段聚合 aiScore 修不动长文跨文比较（只读，不改引擎）。
 *
 * 问题：DetectRL-ZH 长档（≥742 字）AUC 0.398，低于随机。
 * 假设：aiScore 的套话命中是**词种数**（每词最多计 1 次），长文把它稀释了
 *      ⇒ 切成小块再聚合，应当能把长档拉回 0.5 以上。
 * 结论（2026-12-03）：**假设不成立**。400 字块三种聚合实测长档
 *      median 0.38 / mean 0.34 / p75 0.36，与整篇 0.398 无实质差别。
 *      真正反向的是节奏类分项（avgLen 0.202、burstiness 0.388），而套话项长档仍有 0.592。
 *      ⇒ 缺的是语篇特征，不是归一化方式；分块只会把噪声块平均掉，不会造出信号。
 *
 * 用法：npx tsx scripts/diag-chunked-auc.ts --block=400 --agg=median|mean|p75
 * 产出：evidence/diag-longband-2026-12-03/chunked-<block>-<agg>.json
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aiScore } from "../src/engine/humanize-metrics";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEV = path.join(ROOT, "artifacts/open-datasets/detectrl-zh-dev.json");
const TEST = path.join(ROOT, "artifacts/open-datasets/detectrl-zh-test_with_label.json");

const args = process.argv.slice(2);
const argOf = (k: string, d: number) => Number(args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d);
const aggOf = args.find((a) => a.startsWith("--agg="))?.split("=")[1] ?? "median";
const BLOCK = argOf("block", 400);

type Item = { text: string; label: number | string };
const visLen = (s: string) => s.replace(/\s/g, "").length;
const med = (a: number[]) => {
  if (!a.length) return 0;
  const b = [...a].sort((x, y) => x - y);
  return b[Math.floor(b.length / 2)];
};

/** 按句边界切块；单句超长则整句成块 */
function chunks(text: string, size: number): string[] {
  const sents = text.split(/(?<=[。！？!?；;\n])/).filter((s) => s.trim());
  const out: string[] = [];
  let buf = "";
  for (const s of sents) {
    if (buf && visLen(buf) + visLen(s) > size) {
      out.push(buf);
      buf = s;
    } else buf += s;
  }
  if (buf.trim()) out.push(buf);
  return out.length ? out : [text];
}

function aggScore(text: string): number {
  if (visLen(text) <= BLOCK) return aiScore(text).score;
  const sc = chunks(text, BLOCK).map((c) => aiScore(c).score);
  if (aggOf === "mean") return sc.reduce((a, b) => a + b, 0) / sc.length;
  if (aggOf === "p75") {
    const b = [...sc].sort((x, y) => x - y);
    return b[Math.min(b.length - 1, Math.floor(b.length * 0.75))];
  }
  return med(sc);
}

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

function report(file: string, name: string) {
  const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Item[];
  const data = raw.map((x) => ({ text: x.text, label: Number(x.label) }));
  const rows = data.map((d) => ({ label: d.label, chars: visLen(d.text), score: aggScore(d.text) }));
  const lens = rows.map((r) => r.chars).sort((a, b) => a - b);
  const q = (p: number) => lens[Math.min(lens.length - 1, Math.floor(lens.length * p))];
  const bands = [
    ["短", 0, q(0.25)],
    ["中短", q(0.25), q(0.5)],
    ["中长", q(0.5), q(0.75)],
    ["长", q(0.75), Infinity],
  ] as const;
  const out = bands.map(([bn, lo, hi]) => {
    const sub = rows.filter((r) => r.chars >= lo && r.chars < hi);
    const h = sub.filter((r) => r.label === 0).map((r) => r.score);
    const m = sub.filter((r) => r.label === 1).map((r) => r.score);
    return {
      band: bn,
      n: sub.length,
      auc: +auc(sub.map((r) => r.score), sub.map((r) => r.label)).toFixed(3),
      medH: med(h),
      medM: med(m),
    };
  });
  const all = +auc(rows.map((r) => r.score), rows.map((r) => r.label)).toFixed(4);
  console.log(
    `${name} block=${BLOCK} agg=${aggOf} | 总 AUC ${all} | ` +
      out.map((b) => `${b.band} ${b.auc}(h${b.medH}/m${b.medM})`).join(" · "),
  );
  return { all, bands: out };
}

const dev = report(DEV, "DEV ");
let test: ReturnType<typeof report> | null = null;
if (fs.existsSync(TEST)) {
  // test 集为 gitignore 的本地副本，可能是下载不完整/截断 —— 坏文件不该让整轮诊断崩掉
  try {
    test = report(TEST, "TEST");
  } catch (e) {
    console.log(`TEST 集读取失败（跳过）：${(e as Error).message.split("\n")[0]}`);
  }
}
fs.writeFileSync(
  path.join(ROOT, "evidence/diag-longband-2026-12-03", `chunked-${BLOCK}-${aggOf}.json`),
  JSON.stringify({ block: BLOCK, agg: aggOf, dev, test }, null, 2),
  "utf8",
);
