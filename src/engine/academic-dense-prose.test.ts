/**
 * 2026-12-24 第 32 轮：humanize-zh 18k 全量扫描后的长句保护回归。
 *
 * 全量 18k 里句数增长 >2 的样本从 490 降到 4；核心是两条：
 * ① 短学术摘要不再只靠「本文/研究表明」，而是按学术动作密度识别；
 * ② 平均句长 ≥38 的正式长句默认保句界，且不注入自问自答。
 *
 * 这里的样本取自真实 18k 语料（去掉学科专名），只锁行为，不锁具体改写词。
 */
import { describe, it, expect } from "vitest";
import { humanize } from "./humanize";
import { isAcademicAbstractLike, classifyGenre, splitSentencesLight } from "./classify-genre";

const ABSTRACT = `爱国主义作为崇高的道德情感，既是基本的道德准则，也是每个公民应有的良好品质。20世纪90年代以来，伴随苏联解体、意识形态转变以及社会主义道德体系的崩塌，整个俄罗斯思想界陷入躁动不安，公民道德教育尤以价值迷惘、思想紊乱和意义失落最为突出。在摆脱思想道德困境，并不断叩问和探寻“我是谁”“我从哪里来”“我要到哪里去”的过程中，俄罗斯深刻审视、穷究并把握爱国主义在公民道德教育中应有的地位与作用，将弘扬爱国主义视为重建美好精神家园的思想保障和不竭动力，作为引领公民道德教育的永恒主题。高校是公民道德教育的重要阵地，加上俄罗斯高校对爱国主义的积极倡导与践行，爱国主义不断上升，已成为推动俄罗斯高校公民道德教育健康发展的核心内容。`;

const SHORT_TECHNICAL = `大孤山选矿厂在中碎工序之前，采用悬臂自振筛进行预先筛分，有效减轻了中碎机的负荷，并使中碎机排矿口缩小到标准范围，进而改善了后续作业指标，降低了细碎机的给矿量，年创效益超过80万元。`;

const DIALOGUE = `【场景：一家创业公司的会议室，周一上午的项目周会】

张总（项目经理）：大家早上好，今天我们来开本周的项目周会。值得注意的是，下周就是产品 V2.0 正式上线的时间节点，因此今天的议题主要围绕上线前的最后一轮准备工作展开。综上所述，希望各位同事能够逐一汇报各自负责模块的当前进度，并提前暴露可能存在的风险点。`;

const sentenceEnds = (s: string) => (s.match(/[。！？]/g) ?? []).length;

describe("学术长句默认保句界（18k 全量回归）", () => {
  it("学术摘要不被逗号切碎，也不注入自问自答", () => {
    const out = humanize(ABSTRACT, { intensity: 0.8, seed: 20261224 });
    expect(sentenceEnds(out)).toBeLessThanOrEqual(sentenceEnds(ABSTRACT));
    expect(out).not.toMatch(/是不是只有|这么说有依据|未必，但/);
  });

  it("单句技术摘要不被拆成四句", () => {
    const out = humanize(SHORT_TECHNICAL, { intensity: 0.8, seed: 20261224 });
    expect(sentenceEnds(out)).toBeLessThanOrEqual(sentenceEnds(SHORT_TECHNICAL));
  });

  it("对话/剧本不因「建议/作用」等词误判成学术稿", () => {
    expect(isAcademicAbstractLike(DIALOGUE)).toBe(false);
  });

  it("空文本走分类器空分支，不抛错", () => {
    expect(classifyGenre("").genre).toBe("main");
    expect(splitSentencesLight("")).toEqual([]);
  });

  it("带小标题的复盘稿默认保句界，且不产出「理解升级/系统性升级了」", () => {
    const review = `# 改版复盘

3 月 4 日，测试版向 27 名用户开放，其中 19 人完成了创建项目的任务，8 人在搜索入口处离开。

从按钮到流程，从页面到认知，这次改版带来的并非只是局部优化，更是一次系统性升级。团队在 3 月 11 日把「工作台」改名为「项目」。`;
    const out = humanize(review, { intensity: 0.8, seed: 20261224 });
    expect(sentenceEnds(out)).toBeLessThanOrEqual(sentenceEnds(review));
    expect(out).not.toMatch(/理解升级|系统性升级了/);
    expect(out).toContain("27 名用户");
  });
});
