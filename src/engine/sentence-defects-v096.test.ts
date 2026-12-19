/**
 * sentence-defects-v096.test.ts —— v0.9.96 真实样本断句病句与生硬替换回归
 *
 * 来源：2026-12-17 用 MCP/CLI 对四类真实稿实测（AI 味汇报 / 真人日记 / 学术摘要 / 议论文），
 * 默认 0.6 档出现以下切句残句与搭配病句：
 *   · 「在团队协作的过程中。各部门……」
 *   · 「最后，我们从精细化运营入手。不停助力一线业务团队……」
 *   · 「再者。」「……企业能够促进经验共享。打破部门之间的信息壁垒。」
 *   · 「……发挥更加重要的作用。为经济社会的发展注入源源不断的动力。」
 *   · 「其次，通过优化流程。订单履约周期……」「……连续完善服务体系。」
 *   · 「企业能够助经验共享。」「产品阵型」
 */
import { describe, it, expect } from "vitest";
import { humanize } from "./humanize";
import { fragmentFrontCanStand } from "./humanize-primitives";
import { fragmentCanStand } from "./humanize-vocab";

const OPTS = { intensity: 0.6, style: "plain" as const, seed: 20260905 };

describe("v0.9.96 断句守卫：状语/介词短语不能切成独立残句", () => {
  it("fragmentFrontCanStand 拒绝新增的引导语残句", () => {
    expect(fragmentFrontCanStand("值得注意的是，在团队协作的过程中")).toBe(false);
    expect(fragmentFrontCanStand("最后，我们以精细化运营为突破口")).toBe(false);
    expect(fragmentFrontCanStand("最后，我们以精细化运营为抓手")).toBe(false);
    expect(fragmentFrontCanStand("最后，我们从精细化运营入手")).toBe(false);
    expect(fragmentFrontCanStand("其次，通过优化流程")).toBe(false);
    expect(fragmentFrontCanStand("总的来看，下一步我们将继续围绕高质量发展这一主线")).toBe(false);
    expect(fragmentFrontCanStand("在客户服务领域，再者")).toBe(false);
  });

  it("fragmentCanStand 拒绝新增的无主残句", () => {
    expect(fragmentCanStand("打破部门之间的信息壁垒。")).toBe(false);
    expect(fragmentCanStand("累计服务客户1280家。")).toBe(false);
    expect(fragmentCanStand("为经济社会的发展注入源源不断的动力。")).toBe(false);
    expect(fragmentCanStand("保证各项指标稳步达成，为行业生态的持续繁荣贡献更大力量。")).toBe(
      false,
    );
  });

  it("真人语料整句改写后不再出现「的过程中。」「为抓手。」「入手。」", () => {
    const a1 = humanize(
      "值得注意的是，在团队协作的过程中，各部门之间的沟通效率得到了有效提升。",
      OPTS,
    );
    expect(a1).not.toContain("的过程中。");
    expect(a1).toContain("在团队协作的过程中，各部门");

    const a2 = humanize(
      "最后，我们以精细化运营为抓手，不断赋能一线业务团队，形成了可复制、可推广的经验做法。",
      OPTS,
    );
    expect(a2).not.toMatch(/为(?:抓手|突破口)。/);
    expect(a2).not.toMatch(/入手。/);

    const a3 = humanize(
      "综上所述，下一步我们将继续围绕高质量发展这一主线，进一步强化技术底座建设，确保各项指标稳步达成，为行业生态的持续繁荣贡献更大力量。",
      OPTS,
    );
    expect(a3).not.toContain("主线。");
    expect(a3).not.toContain("建设。保证");
  });

  it("议论文/汇报体新增守卫：通过…、为…注入、打破…、累计…、再者", () => {
    const b2 = humanize("其次，通过优化流程，订单履约周期由4.2天缩短至2.8天。", OPTS);
    expect(b2).not.toContain("通过优化流程。");
    expect(b2).toContain("4.2");

    const d3 = humanize(
      "此外，在内部管理层面，通过构建知识库与智能检索系统，企业能够促进经验共享，打破部门之间的信息壁垒。",
      OPTS,
    );
    expect(d3).not.toContain("共享。打破");

    const d4 = humanize(
      "未来，随着技术的持续演进，人工智能必将在更多领域发挥更加重要的作用，为经济社会的发展注入源源不断的动力。",
      OPTS,
    );
    expect(d4).not.toContain("作用。为");

    const b1 = humanize("首先，我们持续完善服务体系，累计服务客户1280家。", OPTS);
    expect(b1).not.toContain("体系。累计");
    expect(b1).toContain("1280");

    const enumText = humanize(
      "首先，企业需要加大研发投入，持续提升技术水平。其次，企业需要重视数据治理，建立完善的管理体系。此外，企业需要培养复合型人才，为长远发展打好基础。",
      OPTS,
    );
    expect(enumText).not.toMatch(/再者。|同时。|此外。/);
  });
});

describe("v0.9.96 生硬替换搭配修复", () => {
  it("持续 + 趋势动词保持「持续」，不产出「连续完善 / 连续优化」", () => {
    const a = humanize("接下来，我们将持续完善服务体系，持续优化业务流程。", OPTS);
    expect(a).not.toContain("连续完善");
    expect(a).not.toContain("连续优化");
    expect(a).toContain("持续完善");
  });

  it("促进 不再换成单字「助」或「帮着推」", () => {
    const out = humanize("通过构建知识库，企业能够促进经验共享。", OPTS);
    expect(out).not.toContain("助经验");
    expect(out).not.toContain("帮着推");
    expect(out).toContain("促进");
  });

  it("稳步达成 保持「稳步」，不产出「一步步达成」", () => {
    const out = humanize("确保各项指标稳步达成。", OPTS);
    expect(out).not.toContain("一步步达成");
    expect(out).toContain("稳步达成");
  });

  it("产品矩阵 统一落到「产品组合」，不产出「产品阵型 / 产品排布」", () => {
    const out = humanize("公司持续完善产品矩阵。", OPTS);
    expect(out).toContain("产品组合");
    expect(out).not.toContain("阵型");
  });

  it("数据闭环 等术语不拆成「完整回路」", () => {
    const out = humanize("构建全链路数据闭环，对核心业务流程进行了全面梳理。", OPTS);
    expect(out).not.toContain("完整回路");
    expect(out).toContain("闭环");
  });
});
