/**
 * huorengan-cases.test.ts —— fendouai/huorengan 中文 SF/SNF 精度夹具。
 *
 * 语料：huorengan/evals/fixtures.json 的中文 SF（应改）与 SNF（不该改）各取前 12 条。
 * 这不是逐条判官，而是**方向性棘轮**：
 *   · SF 至少 8/12 有实际改动，防止“为了保真全部透传”；
 *   · SNF 最多 3/12 被改，防止把技术状态/说明文也拿去改写；
 *   · 两组都不允许 aiScore 反升。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { humanize } from "./humanize.ts";
import { aiScore } from "./humanize-metrics.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const cases: Array<{ id: string; kind: "sf" | "snf"; text: string }> = JSON.parse(
  fs.readFileSync(path.join(here, "fixtures/huorengan-cases.json"), "utf8"),
);

describe("huorengan 中文 SF/SNF 精度夹具", () => {
  it("SF 至少 8/12 有改动；SNF 最多 3/12 被改；两组 aiScore 不反升", () => {
    let sfChanged = 0;
    let snfChanged = 0;
    for (const c of cases) {
      const out = humanize(c.text, { intensity: 0.8, seed: 20261224 });
      if (out !== c.text) {
        if (c.kind === "sf") sfChanged++;
        else snfChanged++;
      }
      expect(aiScore(out).score, `${c.id} aiScore 反升`).toBeLessThanOrEqual(aiScore(c.text).score);
    }
    expect(sfChanged, `SF 命中 ${sfChanged}/12`).toBeGreaterThanOrEqual(8);
    expect(snfChanged, `SNF 误改 ${snfChanged}/12`).toBeLessThanOrEqual(3);
  });
});
