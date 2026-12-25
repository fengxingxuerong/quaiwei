import { describe, it, expect } from "vitest";
import { formatSentenceReview, sentenceReview } from "./sentence-review";

const ORIG = "第一句保持不变。团队完成了验收工作。我们于3月5日提交了报告。";
const DRAFT = "第一句保持不变。团队完成了全面验收工作。我们3月5日提交了报告。";

describe("sentenceReview（逐句审阅共享入口）", () => {
  it("按句对齐，编号从 1 开始，标出改动、风险与三类标签", () => {
    const r = sentenceReview(ORIG, DRAFT);
    expect(r.total).toBeGreaterThanOrEqual(1);
    expect(r.groups.map((g) => g.index)).toEqual(r.groups.map((_, i) => i + 1));
    expect(r.changed).toBe(r.groups.filter((g) => g.changed).length);
    expect(r.changed).toBeGreaterThanOrEqual(1);
    expect(r.warningsTotal).toBe(r.groups.reduce((s, g) => s + g.warnings.length, 0));
    expect(r.labelCounts.equivalent + r.labelCounts.guess + r.labelCounts.delete).toBe(r.total);
    expect(r.restored).toEqual([]);
    expect(r.composedText).toBe(DRAFT);
    for (const g of r.groups) {
      expect(g.changed).toBe(g.original !== g.proposed);
      expect(Array.isArray(g.warnings)).toBe(true);
      expect(["等义", "猜测", "删除"]).toContain(g.label);
      expect(g.labelReason).toBeTruthy();
    }
    const text = formatSentenceReview(r);
    expect(text).toContain("逐句审阅：共");
    expect(text).toContain("等义");
    expect(text).toContain("组合稿");
  });

  it("删除标删除、数字变化标猜测、无风险标等义", () => {
    const deleted = sentenceReview("第一句保留。第二句删掉。", "第一句保留。");
    expect(deleted.groups.some((g) => g.label === "删除")).toBe(true);

    const guessed = sentenceReview("甲组完成 16 件。", "甲组完成 18 件。");
    expect(guessed.groups[0].label).toBe("猜测");
    expect(guessed.groups[0].labelReason).toContain("数值");

    const same = sentenceReview("我们于3月5日提交了报告。", "我们3月5日提交了报告。");
    expect(same.groups[0].label).toBe("等义");
  });

  it("restore 指定组保留原文；全选 restore 复现原文", () => {
    const first = sentenceReview(ORIG, DRAFT);
    const all = first.groups.map((g) => g.index);
    const r = sentenceReview(ORIG, DRAFT, all);
    expect(r.composedText).toBe(ORIG);
    expect(r.restored).toEqual(all);
    // 去重并排序
    const dup = sentenceReview(ORIG, DRAFT, [2, 2, 1]);
    expect(dup.restored).toEqual([1, 2]);
  });

  it("restore 编号越界或非整数 → RangeError（不静默忽略）", () => {
    expect(() => sentenceReview(ORIG, DRAFT, [0])).toThrow(RangeError);
    expect(() => sentenceReview(ORIG, DRAFT, [999])).toThrow("越界");
    expect(() => sentenceReview(ORIG, DRAFT, [1.5])).toThrow(RangeError);
  });

  it("超过 maxGroups 时文本版截断并提示看 structuredContent", () => {
    const r = sentenceReview(ORIG, DRAFT);
    const text = formatSentenceReview(r, 1);
    if (r.groups.length > 1) expect(text).toContain("未列出");
  });
});
