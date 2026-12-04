import { describe, expect, it } from "vitest";
import {
  createBoundaryLedger,
  cutSentenceAt,
  recordBoundaryCut,
  sameSentenceBoundaries,
  sentenceBoundarySignature,
  summarizeBoundaryCuts,
} from "./sentence-boundary";

describe("sentence-boundary · 切点提交", () => {
  it("默认消费原逗号、补句号并 trim 两侧", () => {
    const ledger = createBoundaryLedger();
    const [front, back] = cutSentenceAt("  前半句 ， 后半句  ", 6, {
      reason: "global-rhythm",
      ledger,
      sentenceIndex: 2,
    });
    expect(front).toBe("前半句。");
    expect(back).toBe("后半句");
    expect(ledger.cuts).toEqual([{ reason: "global-rhythm", cutIndex: 6, sentenceIndex: 2 }]);
  });

  it("trim=false 保留旧 clamp 路径的原始空白", () => {
    const [front, back] = cutSentenceAt("前半句 ， 后半句", 4, {
      reason: "avg-length",
      trim: false,
    });
    expect(front).toBe("前半句 。");
    expect(back).toBe(" 后半句");
  });

  it("未提供 sentenceIndex 时记 -1；无 ledger 时不分配记录", () => {
    const [front] = cutSentenceAt("前半句，后半句", 3, { reason: "long-sentence" });
    expect(front).toBe("前半句。");
    const ledger = createBoundaryLedger();
    recordBoundaryCut(undefined, { reason: "connector", cutIndex: 1, sentenceIndex: -1 });
    expect(ledger.cuts).toHaveLength(0);
  });
});

describe("sentence-boundary · 句界签名", () => {
  it("换词与句末标点字形替换不算增删句界", () => {
    expect(sameSentenceBoundaries("原文第一句。第二句！", "改词后的第一句。第二句？")).toBe(true);
    expect(sentenceBoundarySignature("一句；两句。末句")).toEqual({
      terminators: 2,
      trailingUnterminated: true,
    });
  });

  it("识别新增、删除句界和末尾无标点状态", () => {
    expect(sameSentenceBoundaries("一句，后句。", "一句。后句。")).toBe(false);
    expect(sameSentenceBoundaries("一句。两句。", "一句，两句。")).toBe(false);
    expect(sameSentenceBoundaries("一句。", "一句")).toBe(false);
  });
});

describe("sentence-boundary · 原因汇总", () => {
  it("按原因计数并保留总切点数", () => {
    const ledger = createBoundaryLedger();
    recordBoundaryCut(ledger, { reason: "connector", cutIndex: 0, sentenceIndex: 0 });
    recordBoundaryCut(ledger, { reason: "global-rhythm", cutIndex: 1, sentenceIndex: 0 });
    recordBoundaryCut(ledger, { reason: "global-rhythm", cutIndex: 2, sentenceIndex: 1 });
    recordBoundaryCut(ledger, { reason: "avg-length", cutIndex: 3, sentenceIndex: 2 });
    ledger.rejectedStages = ["vocab", "vocab"];
    expect(summarizeBoundaryCuts(ledger)).toEqual({
      totalCuts: 4,
      byReason: {
        connector: 1,
        "global-rhythm": 2,
        "avg-length": 1,
      },
      rejectedStages: ["vocab"],
    });
  });
});
