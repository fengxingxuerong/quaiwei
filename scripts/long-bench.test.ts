import { describe, expect, it } from "vitest";
import { LONG_BENCH_CORPUS } from "./long-bench-corpus.ts";
import { buildLongEditPlan } from "../src/engine/long-targets.ts";
import { templateMarkerStats } from "../src/engine/long-metrics.ts";

const visible = (s: string) => s.replace(/\s/g, "").length;

describe("P2 长文基准集（12 篇合成语料）", () => {
  it("规模 10~20 篇、id 唯一、体裁覆盖调研/总结/方案/通知/论文/公众号/简报/复盘/产品/政策", () => {
    expect(LONG_BENCH_CORPUS.length).toBeGreaterThanOrEqual(10);
    expect(LONG_BENCH_CORPUS.length).toBeLessThanOrEqual(20);
    expect(new Set(LONG_BENCH_CORPUS.map((d) => d.id)).size).toBe(LONG_BENCH_CORPUS.length);
    expect(new Set(LONG_BENCH_CORPUS.map((d) => d.genre)).size).toBeGreaterThanOrEqual(8);
    for (const need of ["调研报告", "工作总结", "工作方案", "通知", "论文引言", "公众号长文"]) {
      expect(LONG_BENCH_CORPUS.some((d) => d.genre === need)).toBe(true);
    }
  });

  it("每篇 800~3000 可见字，有标题、有模板标记、能选出至少 1 个改造目标", () => {
    for (const doc of LONG_BENCH_CORPUS) {
      const chars = visible(doc.text);
      expect(chars, `${doc.id} 字数 ${chars} 应 ≥800`).toBeGreaterThanOrEqual(800);
      expect(chars, `${doc.id} 字数 ${chars} 应 ≤3000`).toBeLessThanOrEqual(3000);
      expect(doc.text.trim().split(/\r?\n/, 1)[0].length, `${doc.id} 缺首行标题`).toBeGreaterThan(
        4,
      );
      expect(templateMarkerStats(doc.text).total, `${doc.id} 缺模板标记`).toBeGreaterThanOrEqual(3);
      const plan = buildLongEditPlan(doc.text);
      expect(plan.targets.length, `${doc.id} 未选出改造目标`).toBeGreaterThanOrEqual(1);
    }
    const plans = LONG_BENCH_CORPUS.map((d) => buildLongEditPlan(d.text));
    expect(plans.filter((p) => p.sections.length > 0).length).toBeGreaterThanOrEqual(8);
    expect(plans.reduce((s, p) => s + p.sections.length, 0)).toBeGreaterThanOrEqual(20);
    // 至少 4 篇超过长文阈值（1200 字），确保真正覆盖长文分块/定向改写路径
    expect(LONG_BENCH_CORPUS.filter((d) => visible(d.text) > 1200).length).toBeGreaterThanOrEqual(
      4,
    );
  });

  it("基准集整体模板标记充足（避免用干净文本刷分），并含新增会议纪要/新闻稿体裁", () => {
    const total = LONG_BENCH_CORPUS.reduce((s, d) => s + templateMarkerStats(d.text).total, 0);
    expect(total).toBeGreaterThanOrEqual(100);
    for (const genre of ["会议纪要", "新闻稿"]) {
      expect(LONG_BENCH_CORPUS.some((d) => d.genre === genre)).toBe(true);
    }
  });
});
