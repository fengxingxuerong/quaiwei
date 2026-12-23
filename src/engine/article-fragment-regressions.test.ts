import { describe, it, expect } from "vitest";
import { fragmentCanStand } from "./humanize-vocab";
import { capLongTemplateRepetition } from "./anti-fingerprint";
import { groupLongEnumerations, splitSemicolonClauses, stripAICliches } from "./shuffle/primitives";
import { denominalize } from "./humanize-replace";
import { fragmentFrontCanStand } from "./humanize-primitives";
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
    // 2026-12-21 第二十七轮：oh-story 官方样例切出的比况状语/光杆名词短语残句
    expect(fragmentCanStand("仿佛整个世界都安静了下来。")).toBe(false);
    expect(fragmentCanStand("仿佛被一只无形的手扼住了咽喉。")).toBe(false);
    expect(fragmentCanStand("那些原本准备好的调侃。")).toBe(false);
    // 合法主谓句仍放行
    expect(fragmentCanStand("配置变更可以做到全流程可追溯。")).toBe(true);
    expect(fragmentCanStand("出错概率也会随之增加。")).toBe(true);
    expect(fragmentCanStand("那些原本准备好的调侃让我笑了。")).toBe(true);
  });

  it("整对自问自答被段间空行拆开后仍能去重", () => {
    const out = capLongTemplateRepetition(
      "A。这个判断可靠吗？\n\n至少目前的数据支持它。原因很简单。B。这个判断可靠吗？\n\n至少目前的数据支持它。C。",
    );
    expect((out.match(/至少目前的数据支持它/g) ?? []).length).toBe(1);
    expect(out).not.toMatch(/可靠吗？\s*\n{2,}至少目前/);
  });

  it("句长钳制前线守卫：发言引子与悬空「才能…里」不再被切成残句", () => {
    expect(fragmentFrontCanStand("最后我想说")).toBe(false);
    expect(fragmentFrontCanStand("我想强调")).toBe(false);
    expect(
      fragmentFrontCanStand(
        "只有那些真正把数字化战略上升到企业核心战略层面，并脚踏实地去落地执行的企业，才能在未来十年甚至更长的时间周期里",
      ),
    ).toBe(false);
    // 完整主谓句仍放行
    expect(fragmentFrontCanStand("统一的配置入口可以降低协作成本")).toBe(true);
    // 2026-12-25 第二十五轮：口头提示语不能切成「一句话总结。」独立起手句
    expect(fragmentFrontCanStand("一句话总结")).toBe(false);
    expect(fragmentFrontCanStand("原因很简单")).toBe(false);
    expect(fragmentFrontCanStand("换句话说")).toBe(false);
    // 2026-12-21 第二十七轮：说人话 B-10 的冒号后光杆处所短语
    expect(fragmentFrontCanStand("另外，我还观察到一个细节：同一篇文章里")).toBe(false);
    expect(fragmentFrontCanStand("如果前半段是经历，后半段是判断")).toBe(false);
    expect(fragmentFrontCanStand("如果明天下雨，我们就不去")).toBe(true);
    expect(fragmentFrontCanStand("计划：他明早到城里")).toBe(true);
  });

  it("段末发言引子与条件句不因句长钳制切成残句（O3 回归）", () => {
    const p =
      "最后我想说，数字化转型并不是一蹴而就的简单工程，而是一场需要长期坚持、持续投入、系统推进的深刻变革。只有那些真正把数字化战略上升到企业核心战略层面，并脚踏实地、一步一个脚印去落地执行的企业，才能在未来十年甚至更长的时间周期里，始终立于不败之地，创造出属于自己的辉煌业绩。";
    const out = humanize(p, { intensity: 0.9, enhancementMode: true, seed: 20260826 });
    expect(out).not.toContain("最后我想说。");
    expect(out).not.toMatch(/周期里。\s*始终/);
    expect(out).toContain("最后我想说，");
    expect(out).toContain("始终立于不败之地");
  });

  it("口头提示语后的冒号确定性收成逗号，不因种子残留", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const out = humanize(
        "一句话总结：配置中心的价值在于让每一次变更都有据可查。原因很简单：手工维护配置的成本会迅速上升。",
        { intensity: 0.8, seed, style: "plain" },
      );
      expect(out, `seed=${seed}`).not.toMatch(/(?:一句话总结|原因很简单)[：:]/);
    }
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

describe("第二十四轮：议论文残留套话、黑话名词与自问自答位置", () => {
  it("句首「需要指出的是，」被清掉，不损失后文", () => {
    expect(stripAICliches("需要指出的是，配置治理是继续演进的过程。")).toBe(
      "配置治理是继续演进的过程。",
    );
    expect(stripAICliches("背景已交代清楚。需要指出的是，这件事还没完。")).toBe(
      "背景已交代清楚。这件事还没完。",
    );
  });

  it("「的 + 关键命题/底层逻辑」在论说文软化，书名号内与强度 0 不动", () => {
    const s = "企业数字化转型的关键命题，是理解业务创新的底层逻辑。";
    const out = humanize(s, { intensity: 0.8, seed: 1, style: "plain" });
    expect(out).toContain("关键问题");
    expect(out).toContain("基本逻辑");
    expect(out).not.toContain("关键命题");
    expect(out).not.toContain("底层逻辑");
    // 书名号内的字面不改
    const title = "《关键命题与底层逻辑》这本书值得读。";
    expect(humanize(title, { intensity: 0.8, seed: 1, style: "plain" })).toContain(
      "《关键命题与底层逻辑》",
    );
    // 强度 0 严格返回原文
    expect(humanize(s, { intensity: 0, seed: 1, style: "plain" })).toBe(s);
  });

  it("议论文端到端不再输出表面翻案句、分号后自问自答和残留黑话", () => {
    for (const seed of [1, 2, 3, 20261221]) {
      const out = humanize(ARTICLE, { intensity: 0.8, seed, style: "plain" });
      expect(out, `seed=${seed}`).not.toContain("表面上看");
      expect(out, `seed=${seed}`).not.toMatch(/[；;]\s*(?:为什么呢|这个判断可靠吗|这么说有依据吗)/);
      expect(out, `seed=${seed}`).not.toContain("需要指出的是");
      expect(out, `seed=${seed}`).not.toContain("关键命题");
      expect(out, `seed=${seed}`).not.toContain("底层逻辑");
      expect(out, `seed=${seed}`).not.toContain("打开想象空间");
      expect(out, `seed=${seed}`).not.toContain("价值闭环");
      expect(out, `seed=${seed}`).not.toContain("闭环");
      expect(out, `seed=${seed}`).toContain("前后贯通起来");
      // 共用「的」定语的顿号列表不能因标点松弛丢掉第一项
      if (out.includes("研发流程")) expect(out, `seed=${seed}`).toContain("研发流程、发布纪律");
    }
  });
});

describe("第二十五轮：清除同类检测器仍报的软告警", () => {
  it("「价值闭环」改写成「前后贯通起来」，不再落到「形成闭环」", () => {
    expect(
      humanize("配置中心不是简单的参数存储，而是整个研发体系的价值闭环。", {
        intensity: 0.8,
        seed: 1,
        style: "plain",
      }),
    ).not.toMatch(/闭环/);
  });

  it("洞察路标「真正价值 / 才能真正 / 关键在于」确定性软化，不动其他「真正」与书名号", () => {
    const s =
      "配置中心的真正价值，在于让团队真正能够协作。关键在于先明确问题，再选择工具。真正的问题是口径不一。";
    const out = humanize(s, { intensity: 0.8, seed: 1, style: "plain" });
    expect(out).not.toContain("真正价值");
    expect(out).not.toContain("才能真正");
    expect(out).not.toContain("关键在于");
    expect(out).toContain("实际价值");
    expect(out).toContain("要紧的是");
    // 非目标搭配不误伤
    expect(out).toContain("真正的问题");
    const title = "《关键在于真正价值》这本书值得读。";
    expect(humanize(title, { intensity: 0.8, seed: 1, style: "plain" })).toContain(
      "《关键在于真正价值》",
    );
  });

  it("「进行配置治理的优化」还原为「优化配置治理」，「实现了X的显著提升」还原为动词句", () => {
    expect(denominalize("团队进行配置治理的优化，实现了研发效率的显著提升。")).toBe(
      "团队优化配置治理，显著提升了研发效率。",
    );
    expect(denominalize("改造实现了成本的明显降低。")).toBe("改造明显降低了成本。");
    for (const seed of [1, 2, 3, 20261221]) {
      const out = humanize(ARTICLE, { intensity: 0.8, seed, style: "plain" });
      expect(out, `seed=${seed}`).not.toContain("进行配置治理的优化");
      expect(out, `seed=${seed}`).not.toContain("配置治理的优化");
      expect(out, `seed=${seed}`).not.toContain("研发效率的显著提升");
      expect(out, `seed=${seed}`).not.toContain("研发效率的显著提高");
      expect(out, `seed=${seed}`).toContain("优化配置治理");
    }
  });

  it("五项长顿号列举改成分组列举，不增删条目；书名号内不动", () => {
    expect(
      groupLongEnumerations(
        "配置项的命名规范、变更审批、灰度策略、回滚预案和监控告警，需要长期维护。",
      ),
    ).toBe("配置项的命名规范、变更审批与灰度策略，以及回滚预案和监控告警，需要长期维护。");
    expect(
      groupLongEnumerations("《命名规范、变更审批、灰度策略、回滚预案和监控告警》是一份文件。"),
    ).toBe("《命名规范、变更审批、灰度策略、回滚预案和监控告警》是一份文件。");
    // 三项列举不动
    expect(groupLongEnumerations("命名规范、变更审批和灰度策略需要长期维护。")).toBe(
      "命名规范、变更审批和灰度策略需要长期维护。",
    );
  });

  it("结尾口号句被删掉，但保留前句句号；整篇只有口号时不删空", () => {
    expect(
      stripAICliches("配置中心建设需要长期投入。让我们一起拥抱变化，共同开启高效研发的新篇章。"),
    ).toBe("配置中心建设需要长期投入。");
    expect(stripAICliches("让我们一起拥抱变化，共同开启高效研发的新篇章。")).toBe(
      "让我们一起拥抱变化，共同开启高效研发的新篇章。",
    );
  });

  it("完整并列分句之间的分号拆成句号，列举/引号/承前残句不动", () => {
    expect(
      splitSemicolonClauses(
        "配置变更可以做到全流程可追溯；灰度发布能力为业务稳定性提供了坚实保障。",
      ),
    ).toBe("配置变更可以做到全流程可追溯。灰度发布能力为业务稳定性提供了坚实保障。");
    // 冒号列举、右侧承前连词、单侧过短、问句、引号内一律不动
    const guardCases = [
      "需要三类工具：配置管理；变更审批；灰度发布。",
      "企业需要构建全流程的数字化体系；再者，需要打造闭环的运营机制；需要以数据助力业务增长。",
      "配置变更可以做到全流程可追溯；以及灰度发布能力为业务稳定性提供了坚实保障。",
      "先看结果；灰度发布能力为业务稳定性提供了坚实保障。",
      "你选配置中心；还是选手工维护？",
      "他说：“配置变更可以做到全流程可追溯；灰度发布能力为业务稳定性提供了坚实保障。”",
      "《配置变更可以做到全流程可追溯；灰度发布能力为业务稳定性提供了坚实保障》",
    ];
    for (const s of guardCases) expect(splitSemicolonClauses(s)).toBe(s);
  });

  it("议论文端到端不再含闭环/洞察路标/配置治理名词化/三项顿号/分号长句/口号收尾", () => {
    for (const seed of [1, 2, 3, 20261221]) {
      const out = humanize(ARTICLE, { intensity: 0.8, seed, style: "plain" });
      expect(out, `seed=${seed}`).not.toContain("闭环");
      // 2026-12-24：策略改为「保留真正」——它是确认/程度强调，删掉会改变语义。
      // 这里只锁「真正价值」这类套话路标必须消失。
      expect(out, `seed=${seed}`).not.toContain("真正价值");
      expect(out, `seed=${seed}`).not.toContain("关键在于");
      expect(out, `seed=${seed}`).not.toContain("配置治理的优化");
      expect(out, `seed=${seed}`).not.toContain("让我们一起拥抱变化");
      expect(out, `seed=${seed}`).not.toContain("一句话总结。");
      expect(out, `seed=${seed}`).not.toContain("发挥用处");
      expect(out, `seed=${seed}`).toContain("发挥价值");
      expect(out, `seed=${seed}`).not.toContain("全链路");
      expect(out, `seed=${seed}`).toContain("全流程可追溯");
      expect(out, `seed=${seed}`).not.toMatch(
        /[^，。！？；：、\n]{1,14}、[^，。！？；：、\n]{1,14}、[^，。！？；：、\n]{1,14}/,
      );
      expect(out, `seed=${seed}`).toContain("优化配置治理");
      expect(out, `seed=${seed}`).toContain("前后贯通起来");
    }
  });
});
