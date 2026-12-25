import { describe, expect, it } from "vitest";
import { formatLongformReport, runLongformLocal } from "./longform-local";
import {
  LONGFORM_REWRITE_MIN_VISIBLE,
  type LongformRewriteReport,
} from "../engine/longform-rewrite";

function report(overrides: Partial<LongformRewriteReport> = {}): LongformRewriteReport {
  return {
    visibleChars: 1300,
    eligible: true,
    targetCount: 3,
    changedTargets: 2,
    splitWalls: 4,
    rejectedTargets: 1,
    actionsApplied: 1,
    actionOnlyTargets: 1,
    actionDetails: [],
    fidelityBlocks: 1,
    fidelityReviews: 2,
    targetDetails: [],
    ...overrides,
  };
}

describe("长文定向的本地包装", () => {
  it("报告文案只使用 report 里的真实数字", () => {
    expect(formatLongformReport(report())).toBe(
      "长文定向：可见 1300 字 · 目标段 2/3 · 动作 1（纯动作 1） · 切墙 4 · 保真拦截 1 block / 2 review",
    );
  });

  it("未达门槛时明确说明门槛，不伪装成长文已生效", () => {
    expect(formatLongformReport(report({ visibleChars: 300, eligible: false }))).toBe(
      `长文定向未生效：可见 300 字，需 > ${LONGFORM_REWRITE_MIN_VISIBLE}`,
    );
  });

  it("目标段为 0 时不输出 0/0 这种假进度", () => {
    expect(
      formatLongformReport(
        report({
          targetCount: 0,
          changedTargets: 0,
          actionsApplied: 0,
          actionOnlyTargets: 0,
          splitWalls: 0,
          fidelityBlocks: 0,
          fidelityReviews: 0,
        }),
      ),
    ).toBe("长文定向：可见 1300 字 · 未找到可改模板段");
  });

  it("短稿原样返回，note 如实标注未生效", () => {
    const r = runLongformLocal("这是一段短稿。", { intensity: 0.6 });
    expect(r.text).toBe("这是一段短稿。");
    expect(r.engine).toBe("local");
    expect(r.usedApi).toBe(false);
    expect(r.note).toContain("长文定向未生效");
  });

  it("超过门槛的稿子走长文引擎并返回 RunResult 形状", () => {
    const text = "这是一段用于验证长文定向入口的普通说明文字，不包含任何需要保护的术语。".repeat(
      45,
    );
    const r = runLongformLocal(text, { intensity: 0.6, style: "academic" });
    expect(r.engine).toBe("local");
    expect(r.usedApi).toBe(false);
    expect(r.note).toContain("长文定向");
    expect(r.note).not.toContain("未生效");
    expect(r.before.score).toBeGreaterThanOrEqual(0);
    expect(r.after.score).toBeGreaterThanOrEqual(0);
  });
});
