import { describe, expect, it } from "vitest";
import {
  chooseQualityCandidate,
  isLocalFallbackWorseThanOriginal,
  shouldFallbackOnAiScore,
  shouldFallbackOnDetectScore,
} from "./llm-quality-gate";

describe("LLM 出口代理分闸", () => {
  it("LLM 稿比原文高 5 分以上且本地更低 → 回退", () => {
    expect(shouldFallbackOnAiScore(40, 50, 33)).toBe(true);
    expect(shouldFallbackOnAiScore(0, 6, 0)).toBe(true);
  });

  it("正常波动不回退：+5 以内、或本地并不更低", () => {
    expect(shouldFallbackOnAiScore(40, 45, 38)).toBe(false); // 正好 +5，留给措辞波动
    expect(shouldFallbackOnAiScore(40, 60, 60)).toBe(false); // 本地一样差
    expect(shouldFallbackOnAiScore(40, 60, 65)).toBe(false); // 本地更差
  });

  it("LLM 稿变好时不回退", () => {
    expect(shouldFallbackOnAiScore(50, 30, 35)).toBe(false);
  });
});

describe("LLM 出口检测分闸", () => {
  it("代理分没升、但 detectAI 明显上升且本地更低 → 回退", () => {
    // 真实严格档样本：aiScore 26→25，但 detectAI 58→66，本地 detectAI 46
    expect(shouldFallbackOnDetectScore(58, 66, 46)).toBe(true);
  });

  it("detectAI 正常波动、本地不更低、或 LLM 更好时不回退", () => {
    expect(shouldFallbackOnDetectScore(58, 62, 50)).toBe(false);
    expect(shouldFallbackOnDetectScore(58, 70, 70)).toBe(false);
    expect(shouldFallbackOnDetectScore(58, 70, 75)).toBe(false);
    expect(shouldFallbackOnDetectScore(70, 50, 55)).toBe(false);
  });
});

describe("本地回退稿不能比原文更差", () => {
  it("真实 AMD 标准档：本地代理分 20、detectAI 50，原文 18/40 → 保留原文", () => {
    expect(isLocalFallbackWorseThanOriginal(18, 40, 20, 50)).toBe(true);
  });

  it("本地在两项上都不更差 → 允许回退", () => {
    expect(isLocalFallbackWorseThanOriginal(18, 40, 16, 40)).toBe(false);
    expect(isLocalFallbackWorseThanOriginal(26, 58, 14, 46)).toBe(false);
  });

  it("本地任一项超过原文 5 分 → 不采用本地回退", () => {
    expect(isLocalFallbackWorseThanOriginal(18, 40, 24, 38)).toBe(true);
    expect(isLocalFallbackWorseThanOriginal(18, 40, 16, 46)).toBe(true);
  });
});

describe("原文 / LLM / 本地三候选择优", () => {
  it("本地双指标都更好 → 本地", () => {
    // C22 Markdown：原文 26/54，AMD 20/42，本地 6/19
    expect(
      chooseQualityCandidate({ ai: 26, detect: 54 }, { ai: 20, detect: 42 }, { ai: 6, detect: 19 }),
    ).toBe("local");
    // C2 议论文：原文 24/45，AMD 10/24，本地 14/16
    expect(
      chooseQualityCandidate(
        { ai: 24, detect: 45 },
        { ai: 10, detect: 24 },
        { ai: 14, detect: 16 },
      ),
    ).toBe("local");
  });

  it("AMD 双指标更好 → LLM", () => {
    // C3 技术科普：原文 25/39，AMD 16/32，本地 19/33
    expect(
      chooseQualityCandidate(
        { ai: 25, detect: 39 },
        { ai: 16, detect: 32 },
        { ai: 19, detect: 33 },
      ),
    ).toBe("llm");
  });

  it("本地只领先不到 1 分 → 不来回切", () => {
    // C11 行政通知：AMD 15/41，本地 18/40，综合分只差 0.5
    expect(
      chooseQualityCandidate(
        { ai: 18, detect: 40 },
        { ai: 15, detect: 41 },
        { ai: 18, detect: 40 },
      ),
    ).toBe("llm");
  });

  it("LLM 的 detectAI 可见变差 2 分、本地不差 → 本地", () => {
    // C18 招标规范：原文 8/26，LLM 6/28，本地 8/26
    expect(
      chooseQualityCandidate({ ai: 8, detect: 26 }, { ai: 6, detect: 28 }, { ai: 8, detect: 26 }),
    ).toBe("local");
  });

  it("本地 detectAI 可见变差 2 分、LLM 不差 → LLM", () => {
    expect(
      chooseQualityCandidate({ ai: 8, detect: 26 }, { ai: 8, detect: 26 }, { ai: 6, detect: 28 }),
    ).toBe("llm");
  });

  it("两边都比原文差 → 保留原文", () => {
    expect(
      chooseQualityCandidate(
        { ai: 18, detect: 40 },
        { ai: 32, detect: 50 },
        { ai: 20, detect: 50 },
      ),
    ).toBe("original");
  });

  it("只有一边比原文差 → 用另一边", () => {
    expect(
      chooseQualityCandidate(
        { ai: 40, detect: 40 },
        { ai: 50, detect: 50 },
        { ai: 35, detect: 38 },
      ),
    ).toBe("local");
    expect(
      chooseQualityCandidate(
        { ai: 40, detect: 40 },
        { ai: 35, detect: 38 },
        { ai: 50, detect: 50 },
      ),
    ).toBe("llm");
  });
});
