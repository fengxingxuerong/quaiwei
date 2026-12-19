import { describe, it, expect } from "vitest";
import {
  compareLongform,
  formatLongformDelta,
  formatLongformMetrics,
  longformMetrics,
  LONGFORM_MIN_VISIBLE_CHARS,
} from "./longform-check";

const LONG = [
  "一、总体情况",
  "本季度，公司围绕重点任务，坚持高位推动，一是强化顶层设计，持续完善工作机制，二是聚焦关键环节，不断完善制度体系，三是压实工作责任，确保各项部署落地见效。",
  "同时，在快速迭代的行业背景下，团队通过系统性的实践，进一步赋能了组织协同。",
  "综上所述，这一系列举措不仅提升了交付效率，更标志着研发体系迈入了新的阶段。",
].join("\n\n");

const SLIM = "一、总体情况\n\n本季度公司抓了几件重点工作，设计、机制和责任的安排都落了地。";

describe("longformMetrics（离线长文体检）", () => {
  it("给出四项主指标、段落数与目标段定位", () => {
    const m = longformMetrics(LONG);
    expect(m.templateMarkers).toBeGreaterThan(0);
    expect(m.templateBreakdown.length).toBeGreaterThan(0);
    expect(m.templatePer1k).toBeGreaterThan(0);
    expect(m.colonTopicClauses).toBe(0);
    expect(m.proxyScore).toBeGreaterThanOrEqual(0);
    expect(m.proxyScore).toBeLessThanOrEqual(100);
    expect(m.registerIndex).toBeGreaterThanOrEqual(0);
    expect(m.registerIndex).toBeLessThanOrEqual(100);
    expect(typeof m.registerLabel).toBe("string");
    expect(m.paragraphs).toBe(4);
    expect(m.visibleChars).toBe(LONG.replace(/\s+/g, "").length);
    expect(m.longformEligible).toBe(m.visibleChars > LONGFORM_MIN_VISIBLE_CHARS);
    expect(m.targets.length).toBeGreaterThan(0);
    const t = m.targets[0];
    expect(t.paragraph).toBeGreaterThanOrEqual(1);
    expect(t.paragraph).toBeLessThanOrEqual(m.paragraphs);
    expect(t.score).toBeGreaterThan(0);
    expect(t.preview.length).toBeLessThanOrEqual(49);
    expect(m.targets.length).toBe(m.targetCount);
  });

  it("academic 文风下政策固定语不计入模板标记，同一把尺子可被显式覆盖", () => {
    const doc = "一是强化顶层设计。二是推动高质量发展。";
    const plain = longformMetrics(doc, { style: "plain" });
    const academic = longformMetrics(doc, { style: "academic" });
    expect(plain.templateBreakdown.some((b) => b.marker === "高质量发展")).toBe(true);
    expect(academic.templateBreakdown.some((b) => b.marker === "高质量发展")).toBe(false);
    expect(academic.templateMarkers).toBeLessThan(plain.templateMarkers);
    // 显式覆盖：以原文的判定为准
    const forced = longformMetrics(doc, { style: "academic", rewritePolicyTerms: true });
    expect(forced.templateMarkers).toBe(plain.templateMarkers);
  });

  it("compareLongform 的 delta = after - before，五项顺序固定", () => {
    const b = longformMetrics(LONG);
    const a = longformMetrics(SLIM, { rewritePolicyTerms: true });
    const d = compareLongform(b, a);
    expect(d.map((x) => x.metric)).toEqual([
      "templateMarkers",
      "colonTopicClauses",
      "proxyScore",
      "registerIndex",
      "visibleChars",
    ]);
    for (const row of d) expect(row.delta).toBeCloseTo(row.after - row.before, 1);
    expect(d[0].direction).toBe("lower-better");
    expect(d[2].direction).toBe("neutral");
    expect(d[0].delta).toBeLessThan(0);
  });

  it("format 输出去重并带边界说明；无目标段时不报错", () => {
    const m = longformMetrics(LONG);
    const text = formatLongformMetrics(m);
    expect(text).toContain("模板标记");
    expect(text).toContain("检测分");
    expect(text).toContain("目标段");
    const none = formatLongformMetrics(longformMetrics("今天天气不错，我们去公园散步。"));
    expect(none).toContain("没有达到阈值");
    const deltaText = formatLongformDelta(
      compareLongform(longformMetrics(LONG), longformMetrics(SLIM, { rewritePolicyTerms: true })),
    );
    expect(deltaText).toContain("→");
  });
});
