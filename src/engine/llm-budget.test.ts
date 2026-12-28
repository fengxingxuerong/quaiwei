import { describe, expect, it } from "vitest";
import { planLlmBudget } from "./llm-budget";

describe("llm-budget", () => {
  it("快速：单轮 1 次 90 秒，不开严格保真", () => {
    const b = planLlmBudget("fast");
    expect(b.deepMode).toBe(false);
    expect(b.strictFidelity).toBe(false);
    expect(b.maxApiCalls).toBe(1);
    expect(b.maxWaitSeconds).toBe(90);
    expect(b.summary).toContain("≤1");
  });

  it("标准：单轮 + 严格保真，最多 4 次", () => {
    const b = planLlmBudget("standard");
    expect(b.deepMode).toBe(false);
    expect(b.strictFidelity).toBe(true);
    expect(b.maxApiCalls).toBe(4);
    expect(b.maxWaitSeconds).toBe(150);
  });

  it("严格：深度闭环 + 严格保真，20 次封顶", () => {
    const b = planLlmBudget("strict");
    expect(b.deepMode).toBe(true);
    expect(b.strictFidelity).toBe(true);
    expect(b.maxApiCalls).toBe(20);
    expect(b.maxWaitSeconds).toBe(300);
    expect(b.reason).toContain("不保证");
  });
});
