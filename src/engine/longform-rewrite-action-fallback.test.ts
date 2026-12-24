/**
 * 长文动作回退：humanize 产出没过 compare 时，不能把已经通过 compare 的
 * 动作改动一起丢掉。这里用 mock 强制 humanize 返回丢数字的坏稿，验证
 * rewriteLongform 会回退到 action-only，而不是整段放弃。
 */
import { describe, it, expect, vi } from "vitest";

vi.mock("./humanize", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./humanize")>();
  return {
    ...actual,
    humanize: vi.fn(() => "只剩一句。"),
  };
});

import { rewriteLongform } from "./longform-rewrite";

const TEMPLATE =
  "首先，团队紧紧围绕年度目标持续加大投入，不断完善协同机制，取得了显著成效。其次，各项工作进一步深入推进，切实提升了整体效率。综上所述，下一步将继续坚定不移地推进高质量发展。";

const WALL = Array.from(
  { length: 25 },
  (_, i) =>
    `第 ${i + 1} 项记录显示，该模块在 2026 年 3 月完成了第 ${i + 1} 轮验证，参与人数为 ${10 + i} 人，记录编号为 R-${100 + i}，结论与上一轮保持一致。`,
).join("");

const DOC = `# 动作回退测试

## 一、背景

${TEMPLATE}

## 二、事实

${WALL}`;

describe("rewriteLongform action-only fallback", () => {
  it("humanize 丢事实时回退到已过 compare 的动作稿", () => {
    const r = rewriteLongform(DOC, { intensity: 0.8, seed: 20261225 });
    expect(r.report.actionOnlyTargets).toBeGreaterThanOrEqual(1);
    expect(r.report.changedTargets).toBeGreaterThanOrEqual(1);
    expect(r.report.actionsApplied).toBeGreaterThanOrEqual(1);
    expect(r.text).not.toContain("只剩一句");
    expect(r.text).not.toContain("首先，团队");
  });
});
