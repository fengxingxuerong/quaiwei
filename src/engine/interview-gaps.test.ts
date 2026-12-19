import { describe, expect, it } from "vitest";
import { detectInterviewGaps } from "./interview-gaps";
import { isLowYieldRisk } from "./low-yield";

/**
 * 这类判据最容易犯的错是「词表宽泛 → 真人稿被当成缺材料」。
 * 所以测试里反向用例（不该报）比正向用例更重要。
 */
describe("detectInterviewGaps · 该报的", () => {
  it("无锚点的空泛评价 → 报缺口，问题引用原句", () => {
    const text = "这套方案运行高效，体验出色，为客户提供有力保障。";
    const r = detectInterviewGaps(text);
    // 同一句只出一个问题（问太多作者会烦），所以是 ≥1 不是 ≥2
    expect(r.gaps.length).toBeGreaterThanOrEqual(1);
    expect(r.shouldInterview).toBe(true);
    for (const g of r.gaps) {
      expect(g.quote.length).toBeLessThanOrEqual(61);
      expect(text).toContain(g.quote.replace(/…$/, ""));
      expect(g.question.length).toBeGreaterThan(8);
    }
  });

  it("幅度词却没有数字 → unquantified-change", () => {
    const r = detectInterviewGaps("改造之后效率显著提升，成本大幅下降。");
    expect(r.gaps.some((g) => g.kind === "unquantified-change" && g.signal === "显著")).toBe(true);
  });

  it("无主体的「有助于」→ missing-actor", () => {
    const r = detectInterviewGaps("这套流程有助于减少重复沟通，提升协同效率。");
    expect(r.gaps.some((g) => g.kind === "missing-actor")).toBe(true);
  });

  it("套路结尾 → stock-closer", () => {
    const r = detectInterviewGaps("综上所述，未来可期，让我们共同拭目以待。");
    expect(r.gaps.some((g) => g.kind === "stock-closer")).toBe(true);
  });

  it("问题不问语气 / 受众 / 格式（这些能自己推断）", () => {
    const r = detectInterviewGaps("随着行业的发展，这套方案意义重大，效果良好。");
    const all = r.gaps.map((g) => g.question).join(" ");
    expect(all).not.toMatch(/语气|受众|读者是谁|格式|排版|字体/);
  });
});

describe("detectInterviewGaps · 不该报的（防误伤）", () => {
  it("有数字锚点的评价 → 不报", () => {
    const text = "改造后响应时间从 800 毫秒降到 120 毫秒，体验显著提升。";
    const r = detectInterviewGaps(text);
    expect(r.gaps.some((g) => g.kind === "unquantified-change")).toBe(false);
  });

  it("有引号专名的评价 → 不报", () => {
    const r = detectInterviewGaps("上线「秒批」功能后，用户体验出色。");
    expect(r.gaps.some((g) => g.kind === "vague-evaluation")).toBe(false);
  });

  it("点名了主体的「有助于」→ 不报 missing-actor", () => {
    const r = detectInterviewGaps("我们团队做的这套流程有助于减少重复沟通。");
    expect(r.gaps.some((g) => g.kind === "missing-actor")).toBe(false);
  });

  it("有主体但有数字时，所有类型都不报", () => {
    const r = detectInterviewGaps("我们的系统 2026 年上线 3 个模块，效果良好。");
    expect(r.gaps).toEqual([]);
    expect(r.shouldInterview).toBe(false);
  });

  it("纯口语短句不触发泛化开头", () => {
    const r = detectInterviewGaps("那天我在楼下遇到老张，聊了大概十分钟。");
    expect(r.gaps).toEqual([]);
  });
});

describe("detectInterviewGaps · 判定与边界", () => {
  it("shouldChange 直接复用 isLowYieldRisk，不新增阈值", () => {
    const text = "改造之后效率显著提升，成本大幅下降，为客户提供有力保障。";
    expect(detectInterviewGaps(text).shouldChange).toBe(!isLowYieldRisk(text));
  });

  it("只命中 1 类但属低收益稿 → 仍建议访谈（套话稀薄，改写救不了）", () => {
    const text = "效果良好，下次再说吧。";
    expect(isLowYieldRisk(text)).toBe(true);
    const r = detectInterviewGaps(text);
    expect(r.gaps.length).toBe(1);
    expect(r.shouldInterview).toBe(true);
    expect(r.shouldChange).toBe(false);
  });

  it("问题最多 5 条", () => {
    const text = [
      "随着行业的发展，这个方向值得关注。",
      "改造后效率显著提升，成本大幅下降。",
      "这套方案运行高效，体验出色，意义重大。",
      "综上所述，未来可期，让我们共同拭目以待。",
      "这一机制有助于减少沟通，提升协同效率。",
      "事实上，问题并不复杂。",
    ].join(" ");
    const r = detectInterviewGaps(text);
    expect(r.gaps.length).toBeLessThanOrEqual(5);
  });

  it("同一句只出一个问题，不反复追问", () => {
    const r = detectInterviewGaps("综上所述，未来可期，让我们共同拭目以待，效果良好。");
    const quotes = r.gaps.map((g) => g.quote);
    expect(new Set(quotes).size).toBe(quotes.length);
  });

  it("确定性：同输入同输出", () => {
    const t = "随着行业发展，这套方案意义重大，有助于提升效率。";
    expect(detectInterviewGaps(t)).toEqual(detectInterviewGaps(t));
  });

  it("note 明写不替作者回答、不承诺过检测器", () => {
    const r = detectInterviewGaps("意义重大，效果良好。");
    expect(r.note).toContain("不替作者回答");
    expect(r.note).toContain("检测器");
  });
});
