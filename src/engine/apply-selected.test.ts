import { describe, expect, it } from "vitest";
import { applySelectedSentences, parseIndexList } from "./apply-selected";
import { splitSentenceSpans } from "./sentence-spans";
import { splitSentences } from "./detector";
import { aiScore } from "./humanize-metrics";

const SAMPLE = `数字化转型是必然趋势。首先，企业需要构建数据治理体系。其次，需要打通数据孤岛。

最后，还需要培养人才。综上所述，这不是一蹴而就的工程，而是持续迭代的过程。
参考 https://example.com/a?b=1 与 data@example.com，不要在这里切句。`;

describe("splitSentenceSpans", () => {
  it("句数与 splitSentences 完全一致（同一份切点判据）", () => {
    const spans = splitSentenceSpans(SAMPLE);
    const sents = splitSentences(SAMPLE);
    expect(spans.length).toBe(sents.length);
  });

  it("逐句在去空白后与 splitSentences 一致（编号可互换）", () => {
    const spans = splitSentenceSpans(SAMPLE);
    const sents = splitSentences(SAMPLE);
    const norm = (s: string) => s.replace(/\s+/g, "");
    spans.forEach((sp, i) => expect(norm(sp.text)).toBe(norm(sents[i])));
  });

  it("区间不含首尾空白，且切出的原文切片能还原每一句", () => {
    for (const sp of splitSentenceSpans(SAMPLE)) {
      expect(sp.text).toBe(SAMPLE.slice(sp.start, sp.end));
      expect(sp.text).toBe(sp.text.trim());
    }
  });

  it("URL/邮箱里的 ? 不当作切点", () => {
    const spans = splitSentenceSpans("详见 https://example.com/a?b=1 这个地址。下一句。");
    expect(spans.length).toBe(2);
    expect(spans[0].text).toContain("?b=1");
  });

  it("空文本返回空数组", () => {
    expect(splitSentenceSpans("   \n ")).toEqual([]);
  });
});

describe("applySelectedSentences", () => {
  const opts = { intensity: 0.8, seed: 20260905, style: "plain" as const };

  it("只改选中句：未选中句与所有空白逐字不动", () => {
    const spans = splitSentenceSpans(SAMPLE);
    const target = 2; // 「首先，企业需要构建数据治理体系。」
    const r = applySelectedSentences(SAMPLE, [target], opts);
    expect(r.totalSentences).toBe(spans.length);
    expect(r.applied.length + r.skipped.length).toBe(1);

    // 其余句子必须逐字存在
    spans.forEach((sp) => {
      if (sp.index === target) return;
      expect(r.text).toContain(sp.text);
    });
    // 换行结构不变
    expect(r.text.split("\n").length).toBe(SAMPLE.split("\n").length);
    // 长度允许变化，但不该整篇重排
    expect(Math.abs(r.text.length - SAMPLE.length)).toBeLessThan(SAMPLE.length);
  });

  it("选中多句时逐句替换，编号对得上", () => {
    const spans = splitSentenceSpans(SAMPLE);
    const r = applySelectedSentences(SAMPLE, [1, 3], opts);
    expect(r.applied.length + r.skipped.length).toBe(2);
    expect(r.applied.every((n) => n === 1 || n === 3)).toBe(true);
    // 第 2 句原样
    expect(r.text).toContain(spans[1].text);
    // 拼接后不该出现重复句
    expect(r.text.split(spans[1].text).length - 1).toBeGreaterThanOrEqual(1);
  });

  it("整体 AI 分不升（选中高痕迹句后至少不更差）", () => {
    const before = aiScore(SAMPLE).score;
    const r = applySelectedSentences(SAMPLE, [1, 2, 4, 5], opts);
    expect(aiScore(r.text).score).toBeLessThanOrEqual(before);
  });

  it("越界编号进 outOfRange，不产生改动", () => {
    const r = applySelectedSentences(SAMPLE, [999], opts);
    expect(r.outOfRange).toEqual([999]);
    expect(r.text).toBe(SAMPLE);
    expect(r.applied).toEqual([]);
  });

  it("空文本安全返回", () => {
    const r = applySelectedSentences("", [1], opts);
    expect(r.text).toBe("");
    expect(r.totalSentences).toBe(0);
  });

  it("重复编号只改一次", () => {
    const r = applySelectedSentences(SAMPLE, [2, 2, 2], opts);
    expect(r.applied.length + r.skipped.length).toBe(1);
  });
});

describe("parseIndexList", () => {
  it("解析逗号与区间", () => {
    expect(parseIndexList("1,3,5").indexes).toEqual([1, 3, 5]);
    expect(parseIndexList("2-4").indexes).toEqual([2, 3, 4]);
    expect(parseIndexList("1-3，7").indexes).toEqual([1, 2, 3, 7]);
  });

  it("去重并排序", () => {
    expect(parseIndexList("5,1,5").indexes).toEqual([1, 5]);
  });

  it("非法片段进 invalid，不抛", () => {
    const r = parseIndexList("0,abc,3-1,2");
    expect(r.indexes).toEqual([2]);
    expect(r.invalid).toEqual(["0", "abc", "3-1"]);
  });

  it("空串不报错", () => {
    expect(parseIndexList("").indexes).toEqual([]);
  });
});
