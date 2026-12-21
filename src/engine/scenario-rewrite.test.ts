/**
 * 第二十八轮：说人话 real-samples 场景样本（营销腔 / 接住体 / 发布稿套话）
 * 的确定性收口与残句守卫回归锁。
 */
import { describe, it, expect, afterEach } from "vitest";
import { humanize } from "./humanize.ts";
import { relaxLe } from "./humanize-replace.ts";
import { fragmentFrontCanStand } from "./humanize-primitives.ts";
import {
  countScenarioTells,
  hasDenseScenarioSlop,
  rewriteScenarioSlop,
} from "./scenario-rewrite.ts";
import { setProtectedTerms, clearProtectedTerms } from "./term-protect.ts";

const OPTS = { intensity: 0.8, seed: 1, style: "plain" as const };

afterEach(() => clearProtectedTerms());

describe("场景触发：高置信标记才触发，不误伤普通商务/议论文", () => {
  it("小红书营销腔触发并清理，引号与代码块内不动", () => {
    const s = "姐妹们！刚发现一个绝绝子的 AI 写作工具！强烈建议收藏！划重点——避坑指南在评论区！";
    expect(hasDenseScenarioSlop(s)).toBe(true);
    const out = rewriteScenarioSlop(s, true);
    expect(out).not.toContain("姐妹们");
    expect(out).not.toContain("绝绝子");
    expect(out).not.toContain("强烈建议收藏");
    expect(out).not.toMatch(/[—-]+$/m);
    expect(out).toContain("刚发现一个 AI 写作工具");
    const quoted = "她说“姐妹们绝绝子”，然后发了 `绝绝子` 这个词。";
    expect(rewriteScenarioSlop(quoted, true)).toBe(quoted);
  });

  it("单个普通商务词（赋能/价值闭环/打造）不触发场景改写", () => {
    const s = "值得注意的是，基于大数据，技术赋能传统产业已成为趋势。团队需对齐心智，沉淀经验。";
    expect(countScenarioTells(s)).toBeLessThan(2);
    expect(hasDenseScenarioSlop(s)).toBe(false);
    expect(rewriteScenarioSlop(s)).toBe(s);
    const business =
      "它以规则体系为底座，帮助团队实现自然表达、效率提升与价值闭环。我们需要进一步深入探讨其底层逻辑。";
    expect(hasDenseScenarioSlop(business)).toBe(false);
  });
});

describe("场景改写规则：接住体 / 经典 AI 开头 / 发布稿套话", () => {
  it("客服接住体收口，不出现重复「有问题再反馈」", () => {
    const s =
      "感谢你非常宝贵的反馈！你这个问题问到了项目体验的核心。我们已经充分接住了这个场景，也会在后续版本中持续优化相关能力。如果你愿意，我可以先帮你梳理一遍。欢迎随时反馈！希望这对您有帮助！";
    const out = rewriteScenarioSlop(s, true);
    expect(out).toContain("谢谢反馈。");
    expect(out).toContain("这个问题抓到了项目体验的关键。");
    expect(out).toContain("这个情况我们已经了解");
    expect(out).toContain("需要的话，我也可以");
    expect(out).toContain("有问题随时说。");
    expect(out).not.toContain("希望这对您有帮助");
    expect((out.match(/有问题/g) ?? []).length).toBeLessThanOrEqual(1);
  });

  it("经典 AI 开头/收口清理，且不产生「背后背后」重复", () => {
    const s =
      "好问题！这个问题我掰开揉碎讲清楚。先说结论：这篇文章直接封神。本文深入探讨其背后鲜为人知的底层逻辑，为读者揭示核心奥秘。让我们一起踏上这段充满惊喜的探索之旅！";
    const out = rewriteScenarioSlop(s, true);
    expect(out).not.toContain("好问题");
    expect(out).not.toContain("掰开揉碎");
    expect(out).not.toContain("先说结论");
    expect(out).not.toContain("封神");
    expect(out).not.toContain("核心奥秘");
    expect(out).not.toContain("背后背后");
    expect(out).not.toContain("探索之旅");
    expect(out).toContain("下面开始探索。");
  });

  it("发布稿套话收口：保留数字、版本号与 feat 前缀", () => {
    const s =
      "feat: 全面优化缓存架构，打造面向未来的系统性升级，实现降本增效的完美闭环，效率可提升 3-5 倍。感谢每一位贡献者的不懈努力！";
    const out = rewriteScenarioSlop(s, true);
    expect(out).toContain("feat:");
    expect(out).not.toContain("全面优化");
    expect(out).not.toContain("打造");
    expect(out).not.toContain("面向未来的系统性升级");
    expect(out).not.toContain("完美闭环");
    expect(out).not.toContain("不懈努力");
    expect(out).toContain("3-5 倍");
  });

  it("内置/自定义保护术语不被场景规则改写", () => {
    const s =
      "得益于这套方法论闭环，团队沉淀了数据闭环。感谢你非常宝贵的反馈！你这个问题问到了核心，稳稳接住用户需求。";
    expect(rewriteScenarioSlop(s, true)).toContain("方法论闭环");
    expect(rewriteScenarioSlop(s, true)).toContain("数据闭环");
    setProtectedTerms(["赋能场景"]);
    const t = "面向未来，我们打造赋能场景。感谢你非常宝贵的反馈！稳稳接住需求。";
    const out = rewriteScenarioSlop(t, true);
    expect(out).toContain("赋能场景");
  });
});

describe("残句与句末「了」守卫（第二十八轮实测）", () => {
  it("时间状语 / 认知引子 / 不但分句不能独立成句", () => {
    expect(fragmentFrontCanStand("在 AI 改变开发方式的今天")).toBe(false);
    expect(fragmentFrontCanStand("我最近越来越觉得")).toBe(false);
    expect(fragmentFrontCanStand("我们不但改进了改写体验")).toBe(false);
    expect(fragmentFrontCanStand("无论你是来提问、提意见，还是单纯想说句话")).toBe(false);
    expect(fragmentFrontCanStand("我最近越来越觉得，长文改写最难的地方")).toBe(false);
  });

  it("名词句末不补「了」：是一次升级 / 3-5 倍提升", () => {
    const rng = () => 0;
    expect(relaxLe("本次提交是一次升级。", rng, 1)).toBe("本次提交是一次升级。");
    expect(relaxLe("交付效率可得到 3-5 倍提升。", rng, 1)).toBe("交付效率可得到 3-5 倍提升。");
    // 正常动词路径不受影响
    expect(relaxLe("团队提升了交付效率。", rng, 1)).toBe("团队提升了交付效率。");
  });

  it("端到端：在…今天 不切残句；并列宾语顿号不被标点松弛/句长钳制切碎", () => {
    const s =
      "在 AI 全面重塑开发范式的今天，我们打造了一款真正面向未来的中文表达优化工具。它以先进的规则体系为底座，深度赋能开发者的内容生产链路，帮助团队在复杂协作场景中实现自然表达、效率提升与价值闭环。";
    const out = humanize(s, OPTS);
    expect(out).not.toMatch(/今天[。！？]/);
    expect(out).not.toContain("自然表达。");
    expect(out).toContain("效率");
    expect(out).toMatch(/自然表达[、，]效率/);
  });

  it("端到端：长文里「觉得」「最难的地方」不再切残句", () => {
    const s =
      "我最近越来越觉得，长文改写最难的地方，不是把套话删掉，而是判断哪些句子其实承担了节奏。";
    const out = humanize(s, OPTS);
    expect(out).not.toMatch(/觉得[。！？]/);
    expect(out).not.toMatch(/最难的地方[。！？]/);
  });

  it("端到端：小红书面板整篇不被回滚，不残留尾部破折号", () => {
    const s =
      "姐妹们！刚发现一个绝绝子的 AI 写作工具！真的提升了我的效率！以前写一篇 release note 要半小时，现在 3 分钟搞定！划重点——避坑指南在评论区！";
    const out = humanize(s, OPTS);
    expect(out).not.toContain("姐妹们");
    expect(out).not.toContain("绝绝子");
    expect(out).not.toMatch(/—$/m);
    expect(out).toContain("刚发现一个 AI 写作工具");
  });
});
