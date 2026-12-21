import { describe, it, expect } from "vitest";
import { fragmentCanStand } from "./humanize-vocab";
import { capLongTemplateRepetition } from "./anti-fingerprint";
import { humanize } from "./humanize";

/**
 * 2026-12-21 第二十三轮回归：689 字议论文探针暴露的两类问题。
 * ① 节奏切句把承前谓语/名词化短语切成无主残句；
 * ② 自问自答整对被结构层拆成两段后，旧模板正则不认空白，第二处漏删触发 repetition 门禁回退。
 */
const ARTICLE = `# 为什么团队需要重构配置中心

在当今快速发展的数字化时代，配置管理已经成为企业数字化转型的关键命题。配置中心不仅是一个技术组件，更是赋能业务创新的底层逻辑。它不是简单的参数存储，而是整个研发体系的价值闭环。值得注意的是，团队进行配置治理的优化，实现了研发效率的显著提升。首先，统一配置入口能够降低协作成本；其次，配置变更可以做到全链路可追溯；最后，灰度发布能力为业务稳定性提供了坚实保障。

从行业实践来看，越来越多团队开始建设统一的配置治理平台。表面上看，这是一次工具升级，实际上它关系到研发流程、发布纪律和责任边界的重新划分。一句话总结：配置中心的真正价值，不在于把参数集中管理，而在于让每一次变更都有据可查。原因很简单：当系统规模扩大之后，手工维护配置的成本会迅速上升，出错概率也会随之增加。

需要指出的是，配置治理并不是一次性的项目，而是持续演进的过程。配置项的命名规范、变更审批、灰度策略、回滚预案和监控告警，需要长期维护。与此同时，团队还要建立清晰的权责边界，避免把所有配置都交给同一个平台仲裁。某种程度上，配置中心更像是一面镜子，照出团队真实的协作方式。

当然，这并不意味着所有团队都需要从零自建。对于规模较小的团队，可以先从统一命名和变更记录做起，再逐步引入灰度发布和自动化校验。关键在于先明确问题，再选择工具；先建立纪律，再讨论自动化。只有这样，配置中心才能真正发挥价值，而不是成为新的负担。

综上所述，配置中心建设是一项需要长期投入的系统工程，将为企业的未来发展打开想象空间，为数字化转型奠定坚实基础。让我们一起拥抱变化，共同开启高效研发的新篇章。`;

describe("第二十三轮：议论文碎句与整对模板跨段去重", () => {
  it("残句守卫拦截承前谓语/名词化短语，不把它们切成独立句", () => {
    expect(fragmentCanStand("发布纪律和责任边界的重新划分。")).toBe(false);
    expect(fragmentCanStand("照出团队真实的协作方式。")).toBe(false);
    expect(fragmentCanStand("避免把所有配置都交给同一个平台仲裁。")).toBe(false);
    expect(fragmentCanStand("将为企业的未来发展打开想象空间，为数字化转型奠定坚实基础。")).toBe(
      false,
    );
    // 合法主谓句仍放行
    expect(fragmentCanStand("配置变更可以做到全流程可追溯。")).toBe(true);
    expect(fragmentCanStand("出错概率也会随之增加。")).toBe(true);
  });

  it("整对自问自答被段间空行拆开后仍能去重", () => {
    const out = capLongTemplateRepetition(
      "A。这个判断可靠吗？\n\n至少目前的数据支持它。原因很简单。B。这个判断可靠吗？\n\n至少目前的数据支持它。C。",
    );
    expect((out.match(/至少目前的数据支持它/g) ?? []).length).toBe(1);
    expect(out).not.toMatch(/可靠吗？\s*\n{2,}至少目前/);
  });

  it("689 字议论文：多个种子不再切出四类已知残句", () => {
    const bad = [
      "研发流程。发布纪律和责任边界的重新划分。",
      "一面镜子。照出团队真实的协作方式。",
      "权责边界。避免把所有配置都交给同一个平台仲裁。",
      "系统工程。将为企业的未来发展打开想象空间",
    ];
    for (const seed of [1, 2, 3]) {
      for (const intensity of [0.6, 0.8]) {
        const out = humanize(ARTICLE, { intensity, seed, style: "plain" });
        for (const b of bad) expect(out, `seed=${seed} intensity=${intensity}`).not.toContain(b);
        // 段尾不残留分号（结构层拆段后由清尾统一改句号）
        for (const p of out.split(/\n{2,}/)) {
          expect(p.trim().endsWith("；"), `seed=${seed} intensity=${intensity}`).toBe(false);
        }
      }
    }
  });

  it("689 字议论文 seed=20261221 强度 0.8：整对模板只留 1 处且不触发 repetition 回退", () => {
    let gate: { action?: string; degeneration?: { code?: string }[] } | undefined;
    const out = humanize(ARTICLE, {
      intensity: 0.8,
      seed: 20261221,
      style: "plain",
      onRewriteGate: (g) => {
        gate = g as typeof gate;
      },
    });
    expect(gate?.action).toBe("pass");
    expect(gate?.degeneration?.some((d) => d.code === "repetition")).toBeFalsy();
    expect((out.match(/至少目前的数据支持它/g) ?? []).length).toBeLessThanOrEqual(1);
    expect(out.length).not.toBe(ARTICLE.length);
    expect(out).toContain("关系到研发流程");
    expect(out).not.toContain("研发流程。发布纪律");
  });
});
