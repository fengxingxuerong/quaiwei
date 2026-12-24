/**
 * humanize-zh-abstracts.test.ts —— 新竞品 XiangJinyu/humanize-zh 的真实学术摘要语料回归。
 *
 * 语料来源：Hugging Face `XiangJinYu/Qwen3.5-9B-Humanize-Dataset` 的 `v15_sft_18k.jsonl`，
 * 取前 100 条中的每 5 条 1 条（20 条，覆盖工学/理学/医学/农学等）。`input` 是 AI 改写稿，
 * `output` 是 CSL 人类摘要；这里只钉 AI 改写稿 → 引擎产出的保真与语体底线。
 *
 * 2026-12-24 实测抓到的两个真缺陷：
 *   1. 「…积极作用。及其在构建…」——「及其」被句号切成句首，已由 repairOrphanConjunctions 并回；
 *   2. 「通过将 BOOST 与 CHEMKIN 耦合」被换成「靠将…」——介词后接「将/把/对/在」时禁止口语替身。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { humanize } from "./humanize.ts";
import { aiScore, checkFidelityLocal } from "./humanize-metrics.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const cases: Array<{ id: string; discipline: string; text: string }> = JSON.parse(
  fs.readFileSync(path.join(here, "fixtures/humanize-zh-abstracts.json"), "utf8"),
);

const SEED = 20261224;
const INTENSITY = 0.8;
const termSet = (s: string) =>
  new Set(s.match(/[A-Za-z][A-Za-z0-9\-.]{1,}|[0-9]+(?:\.[0-9]+)?%?/g) ?? []);

describe("humanize-zh 学术摘要语料（XiangJinyu/Qwen3.5-9B-Humanize-Dataset）", () => {
  it("20 条：保真通过、英文术语/数字不丢、aiScore 不升", () => {
    let changed = 0;
    for (const c of cases) {
      const out = humanize(c.text, { intensity: INTENSITY, seed: SEED });
      if (out !== c.text) changed++;
      const fid = checkFidelityLocal(c.text, out);
      expect(fid.problems, `${c.id} 保真失败：${fid.problems.join("；")}`).toEqual([]);
      const before = termSet(c.text);
      const after = termSet(out);
      const missing = [...before].filter((t) => !after.has(t));
      expect(missing, `${c.id} 丢了术语/数字：${missing.join(",")}`).toEqual([]);
      expect(out, `${c.id} 出现句首「及其」`).not.toMatch(/[。！？]及其/);
      expect(aiScore(out).score, `${c.id} aiScore 反升`).toBeLessThanOrEqual(aiScore(c.text).score);
      const ends = (s: string) => (s.match(/[。！？]/g) ?? []).length;
      expect(ends(out), `${c.id} 科研稿句界被拆多`).toBeLessThanOrEqual(ends(c.text) + 1);
    }
    // 20 条里至少 12 条应有实际改动，防止“为了保真全部透传”让测试假绿。
    expect(changed).toBeGreaterThanOrEqual(12);
  });
});
