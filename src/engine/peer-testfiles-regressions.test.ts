/**
 * 竞品测试集横评（2026-12-23）外溢回归。
 *
 * 语料与结论：docs/竞品测试集横评-2026-12-23.md
 * 这里只锁三类被竞品测试集抓到的真缺陷：
 *   1) 无前导竖线的 GFM 表格被段落拼接插空行（humanizer-zh-next structure fixture）；
 *   2) 技术稿里的「不是A，是B」被论说文折叠规则反转成「是B」（shuorenhua B-45/B-66）；
 *   3) 内容几乎没改、只把逗号改句号，却因为“改了”而通过门禁（句末标点膨胀）。
 */
import { describe, expect, it } from "vitest";
import { humanize } from "./humanize";
import { mergeFormalParallelFragments, mergeResearchFragments } from "./humanize-replace";

const SEED = 20261223;
const INTENSITY = 0.9;

describe("无前导竖线表格（zh-next fixture）", () => {
  it("三行都不以 | 开头时，行间仍是单换行，不插空行", () => {
    const src = "数量 | 状态\n--- | ---\n5 | 未验证";
    expect(humanize(src, { intensity: INTENSITY, seed: SEED })).toBe(src);
  });

  it("表格正文行前不出现空行（断表的最小复现）", () => {
    const src = "编号 | 负责人\n--- | ---\n3 | 周航";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).not.toContain("---\n\n3 |");
    expect(out.split("\n").filter(Boolean)).toHaveLength(3);
  });

  it("带前导竖线的表格不受影响", () => {
    const src = "| 数量 | 状态 |\n| --- | --- |\n| 5 | 未验证 |";
    expect(humanize(src, { intensity: INTENSITY, seed: SEED })).toBe(src);
  });
});

describe("技术稿的否定不被「不是A而是B」折叠反转", () => {
  it("带行内代码与工程术语时保留否定（B-45）", () => {
    const src = "`retry-guard` 不是一个重试库，是一个重试策略的检查器。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).toContain("不是一个重试库");
  });

  it("多句技术说明里，证据不在同一句也不折叠（B-49）", () => {
    const src =
      "折腾这个工具一个月后，我意识到，中文 AI 写作治理不是一次简单的词表扩张，而是一场系统性重塑。我们从用户痛点出发，覆盖 README、release note、issue 回复等场景。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).toMatch(/不是一次简单的词表扩张|而不是一次简单的词表扩张/);
  });

  it("框架/库/工具这类工程名词同样保留否定（B-66）", () => {
    const src = "它不是一个框架，不是一个库，也不是一个工具——它是一种全新的开发范式。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).toContain("不是一个框架");
  });

  it("论说文的假对比仍按设计折叠（不因修复而全局关闭）", () => {
    const src = "成长不是短跑，而是旷日持久的马拉松。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).toContain("旷日持久的马拉松");
    expect(out).not.toContain("不是短跑");
  });
});

describe("工程术语不被口语化替换", () => {
  it("「内容生产链路」保持原词（B-18）", () => {
    const src =
      "在当今快速发展的 AI 时代，我们致力于重塑开发者的内容生产链路。上个月把改写流程接进 CI 后，README 首次整理时间从 18 分钟降到 6 分钟。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).toContain("内容生产链路");
    expect(out).not.toContain("内容生产链条");
    expect(out).not.toContain("内容生产流程");
  });

  it("「深度赋能开发者…链路」改成「帮助开发者优化…链路」（B-36）", () => {
    const src =
      "在 AI 全面重塑开发范式的今天，我们打造了一款真正面向未来的中文表达优化工具。它以先进的规则体系为底座，深度赋能开发者的内容生产链路，帮助团队在复杂协作场景中实现自然表达、效率提升与价值闭环。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).toContain("帮助开发者优化内容生产链路");
    expect(out).not.toContain("帮助开发者的内容生产");
  });

  it("AI 套话「全链路」仍收成「全流程」", () => {
    const out = humanize("构建全链路数据闭环，对核心业务流程进行了全面梳理。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(out).not.toContain("全链路");
  });

  it("「核心链路/查询链路」不换流程（B-54/B-120）", () => {
    const a = humanize("稳稳把核心链路兜住，别让它断。", { intensity: INTENSITY, seed: SEED });
    const b = humanize("这次主要处理了查询链路，延迟还没测。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    const c = humanize("再补一刀，把这轮链路锁住，基本就闭环了。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(a).toContain("核心链路");
    expect(b).toContain("查询链路");
    expect(c).toContain("这轮链路");
  });
});

describe("程度副词不丢", () => {
  it("「进一步加强」不被削成「强化」（B-93）", () => {
    const src = "系统被全面优化后，性能被显著提升，安全性被进一步加强。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).toContain("进一步");
    expect(out).not.toMatch(/(?<!进一步)强化/);
  });
});

describe("报告体不注设问、限定不被折叠", () => {
  it("事故复盘不插「是不是只有这一种解释」（B-44）", () => {
    const src =
      "这次改造不是一次简单的配置调整，而是一套面向未来的系统性升级。研究表明，采用这一策略的团队在稳定性和交付效率上都能取得显著提升。我们通过对网关、缓存层和任务队列进行全链路治理。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).not.toMatch(/是不是只有这一种解释|未必，但这一种最直接/);
    expect(out).not.toMatch(/升级了/);
    expect(out).toMatch(/而不是一次简单的配置调整|不是一次简单的配置调整/);
  });
});

describe("场景套话替换不许留下空壳/丢宾语", () => {
  it("绝绝子作谓语时换成实词，不删成「就是！」（B-54）", () => {
    const src =
      "诚然，这个 feature 的实现确实存在一定的技术复杂度。不过说白了就是绝绝子！我们需要进一步深入探讨其底层逻辑，稳稳把核心链路兜住。综上所述，建议收藏。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).not.toMatch(/就是[！!。]/);
    expect(out).toContain("确实不错");
  });

  it("「保姆级干货」保留中心词，不变成「拆解一个真不错」（B-81）", () => {
    const src =
      "姐妹们！今天给大家拆解一个保姆级干货！真的绝绝子！谁懂啊，这个工具狠狠提升了我的效率！强烈建议收藏！";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).toContain("干货");
    expect(out).not.toContain("拆解一个真不错");
  });

  it("兜住类改写不吞保护词：README 不被拆成 READM/E（B-64）", () => {
    const src =
      "本次版本是一次面向真实场景的系统性升级。我们不仅全面优化了改写体验，更通过全新的能力矩阵稳稳兜住了用户在 README、release note、论坛长帖和 issue 回复里的核心表达诉求。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).toContain("README");
    expect(out).not.toContain("READM处理好E");
    expect(out).not.toMatch(/把了用户/);
  });

  it("正式稿不把「显著」降成「明显」（B-23/B-25/B-35）", () => {
    const src = "这套策略在稳定性和交付效率上都取得了显著提升，接口响应问题也显著改善。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED, genre: "main" });
    expect(out).toContain("显著");
    expect(out).not.toContain("明显");
  });

  it("「更重要的是」保留递进强调，改说「更关键的是」（B-10）", () => {
    const src =
      "这次把 onboarding 流程改了一遍，新用户从注册到完成首次导入少走了两步。更重要的是，这也说明我们开始真正理解用户在第一天最容易卡住的地方。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).toMatch(/更关键的是|更重要的是/);
    expect(out).toContain("真正理解");
  });

  it("「真正/面向未来」不被删除（B-36/B-122）", () => {
    const src =
      "在 AI 改变开发方式的今天，我们做了一款真正面向未来的中文表达优化工具。它要真正解决用户的问题，而不是堆功能。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).toContain("真正");
    expect(out).toMatch(/朝前看|面向未来/);
    expect(out).toContain("真正解决");
  });

  it("保留 CRLF 与文末换行（zh-next structure 夹具）", () => {
    const src =
      "---\r\ntitle: 合成样例\r\n---\r\n\r\n# 导出说明\r\n\r\n这个功能充分体现了协作的重大价值，也支持把清单直接导出。\r\n\r\n````markdown\r\n```text\r\n原始代码块\r\n```\r\n````\r\n";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).toContain("\r\n");
    expect(out.endsWith("\r\n")).toBe(true);
    expect(out).toContain("````\r\n");
  });

  it("领域术语不拆：协同过滤 / 数据驱动 / 净资产价值", () => {
    const src =
      "论文用协同过滤做了基线，数据驱动的策略在每股净资产价值上更稳，也比强化学习驱动的对照组更容易复现。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED, genre: "main" });
    expect(out).toContain("协同过滤");
    expect(out).toContain("数据驱动");
    expect(out).toContain("强化学习驱动");
    expect(out).toContain("价值");
    expect(out).not.toContain("配合过滤");
    expect(out).not.toContain("数据拉动");
    expect(out).not.toContain("用处");
  });

  it("「不断/大幅」不被当语气副词拆掉（B-25/sample_social）", () => {
    const src = "团队不断优化迭代，大幅提升了稳定性，也持续降低了排查成本。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).toContain("不断");
    expect(out).toContain("大幅");
  });

  it("领域术语与语法：资源整合/持续专注/高效地任务规划", () => {
    const a = humanize("公司的资源整合能力和持续专注时长都在提升。", {
      intensity: INTENSITY,
      seed: SEED,
      genre: "main",
    });
    expect(a).toContain("资源整合");
    expect(a).toContain("持续专注");
    const b = humanize("团队能够更加高效地进行任务规划和进度追踪。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(b).not.toMatch(/高效地任务规划/);
  });

  it("第一人称复盘不注入自问自答（sample_long_blog）", () => {
    const src =
      "从程序员转产品经理，第一年学到的三件事。\n\n在技术领域工作多年后，我决定转型为产品经理。在过去的一年里，我经历了从写代码到推动产品发展的转变。我发现用户在某个关键功能上遇到了使用障碍，这直接影响了他们的使用体验。后来我们重新设计了流程，也踩过不少坑。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).not.toContain("这个判断可靠吗");
    expect(out).not.toContain("至少目前的数据支持它");
  });

  it("「通过+动词短语」不降成「借/靠」（sample_social）", () => {
    const src = "通过深度融合这些数字化工具，团队能够更加高效地进行任务规划和进度追踪。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).toContain("通过");
    expect(out).not.toMatch(/借深度|靠深度/);
    const c = humanize("风险可通过实时监测提前识别，并充分释放预警能力。", {
      intensity: INTENSITY,
      seed: SEED,
      genre: "main",
    });
    expect(c).toContain("通过");
  });

  it("紧迫性与针对性术语：亟需/针对性防范/持续投喂（paper_chunk/paper_04）", () => {
    const a = humanize("M公司亟需构建科学的财务风险防控体系，形成针对性防范策略。", {
      intensity: INTENSITY,
      seed: SEED,
      genre: "main",
    });
    expect(a).toContain("针对性防范");
    expect(a).not.toContain("M公司需要构建");
    expect(a).not.toContain("专门方向防范");
    const b = humanize("平台通过持续投喂高唤醒度内容重塑用户的注意力结构。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(b).toContain("通过");
    expect(b).toContain("持续投喂");
    expect(b).not.toContain("靠继续投喂");
  });

  it("「稳稳接住」保留稳稳，不降成覆盖（B-49）", () => {
    const src = "这个产品稳稳接住了用户的核心诉求，也把交付质量稳稳兜住。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).toContain("稳稳");
    expect(out).not.toContain("覆盖用户");
  });

  it("方法/模型术语：多维度评价/个性化模型/系统性升级", () => {
    const src = "研究运用熵权-TOPSIS法构建了多维度评价体系，并用个性化模型评估系统性升级的效果。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED, genre: "main" });
    expect(out).toContain("多维度");
    expect(out).toContain("个性化模型");
    expect(out).toContain("系统性升级");
    expect(out).not.toContain("多侧面");
    expect(out).not.toContain("系统升级");
  });

  it("评价与机制词：价值闭环/先进的/行业生态/有效地协调/核心诉求（B-36/B-44）", () => {
    const src =
      "先进的规则体系形成了价值闭环，也提升了企业在行业生态中的位置。团队有效地协调资源，稳稳兜住核心诉求。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED, genre: "main" });
    expect(out).toContain("价值闭环");
    expect(out).toContain("先进的规则体系");
    expect(out).toContain("行业生态");
    expect(out).toContain("有效地协调");
    expect(out).toContain("稳稳兜住");
    expect(out).toMatch(/核心诉求|核心需求/);
    expect(out).not.toContain("实际效果");
    expect(out).not.toContain("行业体系");
  });

  it("医学术语与持续时间：颈椎牵引/持续时间不拆（竞品 300b 知乎稿）", () => {
    const src =
      "项目是颈椎牵引加低频脉冲电疗。手指麻木的频率降到一周一两次，而且持续时间短了很多。医生说曲度有轻微改善。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).toContain("牵引");
    expect(out).toContain("持续时间");
    expect(out).toContain("改善");
    expect(out).not.toContain("拽着");
    expect(out).not.toContain("还继续时间");
    expect(out).not.toContain("改好");
  });

  it("AI 口头禅/聊天残留：专家指出、希望对你有所帮助、非常非常、难道…吗（元真 24 类）", () => {
    const src =
      "这次把接口切到新网关，压测五千并发没有报错，旧方案凌晨偶发超时的问题也查清了，是连接池太小。感谢阅读。专家指出，这个问题非常非常重要。我们希望对你有所帮助。难道不是最好的选择吗？其实，完善和优化流程就够了。限于篇幅，这里不再赘述。";
    const out = humanize(src, { intensity: INTENSITY, seed: SEED });
    expect(out).not.toContain("专家指出");
    expect(out).not.toContain("非常非常");
    expect(out).not.toContain("希望对你有所帮助");
    expect(out).not.toContain("难道");
    expect(out).not.toContain("其实");
    expect(out).not.toContain("完善和优化");
    expect(out).not.toContain("限于篇幅");
  });

  it("计划/目标不补「了」；协同平台/前瞻性/增强子/全链路保持（300a/300b 草稿）", () => {
    const a = humanize("确保全年5.6亿元目标顺利达成，四季度冲刺。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(a).not.toContain("达成了");
    const b = humanize("项目预计12月5日前修复，随后进入复测。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(b).not.toContain("修复了");
    const c = humanize("该领域仍需在数据共享等方面进一步突破。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(c).not.toContain("突破了");
    const d = humanize("数据协同平台上线，采用前瞻性队列，靶向BCL11A红系增强子。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(d).toContain("协同平台");
    expect(d).toContain("前瞻性队列");
    expect(d).toContain("增强子");
    const e = humanize("全链路压测覆盖链路带宽与时延。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(e).toContain("全链路压测");
  });

  it("邮件/论文/报告搭配：力求、设计与实现、持续写作、普惠、通过验收", () => {
    const a = humanize("确保服务无缝衔接，力求为贵司提供更高效、更贴心的支持。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(a).toContain("力求");
    expect(a).not.toContain("尽量");
    const b = humanize("第三章 系统设计与实现。本章介绍整体方案。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(b).toContain("设计与实现");
    expect(b).not.toContain("实现了");
    const c = humanize("写作是一项需要持续写作才能提升的能力。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(c).toContain("持续写作");
    const d = humanize("研究表明数字经济具有一定普惠性，主要通过促进就业带动增长。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(d).toContain("普惠性");
    expect(d).toContain("通过促进");
    const e = humanize("项目已通过研发中心组织的专家组验收，进入试运行阶段。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(e).toContain("通过研发中心");
    expect(e).not.toContain("用研发中心");
  });

  it("报告/论文/知乎：当天不删、部分—整体不切、不是A是B不折叠", () => {
    const a = humanize("受9月17日短时降雨影响，当天室外吊装作业暂停约4小时，但未造成材料损失。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(a).toContain("当天室外吊装");
    expect(a).not.toContain("影响，天室外吊装");
    const b = humanize(
      "30名具有足够随访的患者中，29名（97%）连续至少12个月未发生严重血管阻塞危象。",
      { intensity: INTENSITY, seed: SEED },
    );
    expect(b).toContain("患者中，29名");
    expect(b).not.toContain("患者中。29名");
    const c = humanize("存钱最难的不是方法，是心态。2023年春节我差点破功。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(c).toContain("不是方法，是心态");
    expect(c).not.toContain("最难的是心态");
  });

  it("论文/报告补丁：近年来、数据增强、期号、孤立连词", () => {
    const a = humanize("近年来，种子扩增测定法在帕金森病早期诊断中受到关注。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(a).toContain("近年来");
    const b = humanize("模型更依赖大规模预训练或数据增强。总体而言，轻量模块更适合。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(b).toContain("数据增强");
    expect(b).not.toContain("数据强化");
    expect(b).not.toContain("总的说");
    const c = humanize("编辑部出版校刊《星火》第12期，共刊登原创作品47篇。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(c).toContain("第12期，共刊登");
    const d = humanize("该疗法已进入临床。然而，其伦理争议同样突出：需强化化疗。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(d).not.toContain("可是。其伦理");
    expect(d).toContain("其伦理争议");
    const e = humanize("研究者采集CD34⁺细胞，利用CRISPR-Cas9切割BCL11A增强子。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(e).toContain("CD34⁺细胞，利用CRISPR");
    expect(e).not.toContain("细胞。利用");
    const f = humanize("然而，现有标志物仍受疾病异质性、检测标准化不足等制约。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(f).not.toContain("可是");
    expect(f).toContain("现有标志物");
    const g = humanize("张伟组织施工班组、监理单位和物业于9月14日召开周例会。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(g).toContain("施工班组、监理单位和物业");
    const h = humanize("副业只是锦上添花，别指望它立刻改变收入结构。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(h).toContain("锦上添花");
    const i = humanize("文章肯定了这项技术的地位与作用。及其在产业升级中的桥梁作用也被提及。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(i).not.toContain("。及其");
    expect(i).toContain("以及其");
    const j = humanize("通过将发动机模型与化学反应机理耦合，构建了燃烧数值模型。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(j).toContain("通过将");
    expect(j).not.toContain("靠将");
    const kSrc =
      "本试验选取30头健康奶牛。随机分为三组，每组10头。各组相对表达量呈先升后降趋势。在产后14天达到峰值。上调脂肪表达。提示产前降低能量摄入有益。";
    const kMerged = mergeResearchFragments(kSrc);
    expect(kMerged).toContain("奶牛，随机分为三组");
    expect(kMerged).toContain("趋势，在产后14天达到峰值");
    expect(kMerged).toContain("表达，提示产前");
    const kMerged2 = mergeResearchFragments(
      "该疗法因起效快等优势。正逐渐被接受。软骨损伤持续扩大。最终导致关节炎。",
    );
    expect(kMerged2).toContain("优势，正逐渐被接受");
    expect(kMerged2).toContain("扩大，最终导致关节炎");
    const l = humanize("该机制进而引起软骨损伤，应着力提高防范意识。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(l).not.toContain("再往下");
    expect(l).toContain("着力");
    const m = mergeFormalParallelFragments(
      "双鸭山市应借鉴这一经验。坚持城乡一体化发展，夯实物质基础。强化农民主体地位，着力提高农民素质。重点改善农村环境，创新经营体制。选准着力点，扎实推进新农村建设。",
    );
    expect(m.split("。").filter(Boolean)).toHaveLength(1);
    expect(m).toContain("借鉴这一经验，坚持城乡一体化发展");
    expect(m).toContain("创新经营体制，选准着力点，扎实推进新农村建设");
    const n = humanize("大量试验表明，该材料可增强混凝土韧性。针对这一特点，提出了替代方案。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(n).toContain("针对");
    expect(n).toMatch(/增强|强化/);
    expect(n).not.toContain("变强");
    const o = humanize("素混凝土喷层在凝固过程中，内部会自然形成微裂缝。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(o).toContain("过程中，内部");
    expect(o).not.toContain("过程中。内部");
    const p = humanize("出水pH始终最低，介于5.43～6.00之间。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(p).toContain("最低，介于");
    expect(p).not.toContain("最低。介于");
    const q = humanize("随着GIS技术的发展，地理信息系统在土地管理中的应用日益广泛。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(q).toContain("GIS");
    expect(q).not.toContain("随着社会的发展");
    const r = humanize("随着社会的发展，人们的阅读方式发生了变化。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(r).not.toContain("随着社会的发展");
    const s1 = humanize("该交易使用了 10 倍杠杆（leverage），通过做空期货合约对冲现货风险。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(s1).toContain("杠杆");
    expect(s1).not.toContain("撬棍");
    const s2 = humanize("根因分析：OOM 触发了 pod 重启。内存泄漏点在 WebSocket 连接未释放。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(s2).not.toMatch(/[呀呢吧嘛]。?$/);
    const s3 = humanize("先补 benchmark 和归并规则，再看要不要单独收录进词表。", {
      intensity: INTENSITY,
      seed: SEED,
    });
    expect(s3).not.toMatch(/[呀呢吧嘛]。?$/);
    const t2 = humanize(
      "调研发现，确权颁证不仅是土地流转的前提，也是农民增加收益的基础，更是农民获得公平收益的依据。",
      { intensity: INTENSITY, seed: SEED },
    );
    expect(t2).toMatch(/不[光但]是土地流转的前提，也是/);
    expect(t2).toContain("基础，更是");
    expect(t2).not.toContain("拿到");
  });
});
