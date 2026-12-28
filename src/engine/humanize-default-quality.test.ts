import { describe, expect, it } from "vitest";
import { humanize } from "./humanize.ts";
import {
  replaceWithDevelopment,
  replaceVocab,
  softenPassive,
  relaxIntensifierVerb,
} from "./humanize-replace.ts";
import { fragmentCanStand } from "./humanize-vocab.ts";
import { fragmentFrontCanStand } from "./humanize-primitives.ts";
import { classifyGenre } from "./classify-genre.ts";
import { replaceGuardedFormulaicDerivs } from "./shuffle/structure.ts";
import { resegmentParagraphsAggressive } from "./shuffle/structure.ts";
import { aiScore } from "./humanize-metrics.ts";
import { fixOrphanConnectiveLeads } from "./anti-fingerprint.ts";

/**
 * 默认档（0.6 / plain）的用户路径回归。
 *
 * 2026-10-22 在浏览器里点「示例」→「去味」后读产出，抓到四类问题：
 *   · 28/40 种子把「随着人工智能技术的快速发展」整段删掉，只剩「AI 写作工具应运而生。」；
 *   · 「有效地」抽到「真的」→「还真的降低了运营成本」9/40，书面稿里冒出聊天腔；
 *   · 「推动」抽到「拉动」→「拉动可持续发展」12/40，搭配不成立；
 *   · 「实现」抽到「达成」→「达成更高质量的发展」14/40，搭配不成立。
 *
 * 这些问题都不是单点偶发，所以用多种子钉住，而不是只测一个 seed。
 */
describe("默认档 0.6 / plain 的用户可见质量（2026-10-22）", () => {
  const SAMPLE = `值得注意的是，随着人工智能技术的快速发展，AI 写作工具应运而生。
综上所述，数字化办公不仅极大地提升了工作效率，而且有效地降低了运营成本。
然而，技术的变革也带来了一系列值得关注的挑战。与此同时，如何平衡创新与风险，成为至关重要的课题。
从长远来看，建立完善的监管体系，推动可持续发展，具有十分重要的意义。
因此，我们需要在实践中逐步优化相关流程，进而实现更高质量的发展。`;

  const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

  it("「随着…发展」改写成保留主语的短句，不整段删掉实义内容", () => {
    for (const seed of SEEDS) {
      const out = humanize(SAMPLE, { intensity: 0.6, seed, style: "plain" });
      expect(out, `seed=${seed}\n${out}`).toContain("人工智能技术");
      expect(out, `seed=${seed}\n${out}`).toContain("快速发展");
      expect(out, `seed=${seed}\n${out}`).not.toContain("现在AI");
    }
  });

  it("默认档不产出搭配/语体病句（拉动可持续、还真的、达成发展）", () => {
    for (const seed of SEEDS) {
      const out = humanize(SAMPLE, { intensity: 0.6, seed, style: "plain" });
      expect(out, `seed=${seed}\n${out}`).not.toContain("拉动可持续");
      expect(out, `seed=${seed}\n${out}`).not.toContain("还真的");
      expect(out, `seed=${seed}\n${out}`).not.toMatch(/达成[^。！？\n]{0,12}发展/);
      expect(out, `seed=${seed}\n${out}`).not.toMatch(/落地[^。！？\n]{0,12}发展/);
    }
  });

  it("光杆连接词不会被切成独立句（所以。我们需要…）", () => {
    // seed 52 在修复前稳定产出「所以。我们需要…」。
    for (const seed of [...SEEDS, 52]) {
      const out = humanize(SAMPLE, { intensity: 0.6, seed, style: "plain" });
      expect(out, `seed=${seed}\n${out}`).not.toMatch(
        /(?:^|\n)(?:所以|于是|因此|可是|不过|然而|而且|并且|但是|而是|接着|进一步|再往下)。/,
      );
    }
    expect(fragmentFrontCanStand("所以")).toBe(false);
    expect(fragmentFrontCanStand("因此")).toBe(false);
    expect(fragmentFrontCanStand("还有")).toBe(false);
    expect(fragmentFrontCanStand("首先是制度建设方面")).toBe(false);
  });

  it("学术摘要不在「提出/将/发现当」处切出无主残句", () => {
    const ACADEMIC = `本文针对低资源场景下的命名实体识别任务，提出了一种基于对抗训练的半监督方法。该方法通过引入梯度反转层，将领域对抗损失与任务损失进行联合优化，从而增强了模型在不同领域之间的迁移能力。我们在三个公开数据集上进行了充分的实验，实验结果表明，所提方法相较于基线模型在 F1 值上平均提升了 3.2 个百分点。进一步的消融实验验证了各个组件的有效性。此外，本文还探讨了标注数据量与模型性能之间的关系，发现当标注样本少于 500 条时，对抗训练带来的增益尤为显著。`;
    for (const seed of SEEDS) {
      const out = humanize(ACADEMIC, { intensity: 0.6, seed, style: "plain" });
      expect(out, `seed=${seed}\n${out}`).not.toMatch(/。\s*提出/);
      expect(out, `seed=${seed}\n${out}`).not.toMatch(/。\s*将[^。]{0,20}联合优化/);
      expect(out, `seed=${seed}\n${out}`).not.toMatch(/。\s*发现当/);
      expect(out, `seed=${seed}\n${out}`).not.toMatch(/(?:^|\n)还有。/);
    }
    expect(fragmentCanStand("提出了一种基于对抗训练的半监督方法")).toBe(false);
    expect(fragmentCanStand("将领域对抗损失与任务损失进行联合优化")).toBe(false);
    expect(fragmentCanStand("发现当标注样本少于 500 条时")).toBe(false);
    expect(fragmentCanStand("有效提高了团队的整体专业素养")).toBe(false);
  });

  it("事实密集段不被结构重排（数字与指标的绑定关系不变）", () => {
    // realcase C16：structure 层曾把 32.68/21.4%/4.27/15.8% 重排成错误配对。
    const PROSPECTUS = `受益于下游新能源汽车行业的持续高景气，公司主营业务收入实现较快增长。2025 年度，公司实现营业收入 32.68 亿元，同比增长 21.4%；实现归属于母公司股东的净利润 4.27 亿元，同比增长 15.8%。报告期末，公司应收账款账面价值为 6.92 亿元，占当期营业收入的比例为 21.18%，存在一定的坏账风险。综上所述，公司所处行业竞争日趋激烈，若未来主要产品价格出现大幅波动，将对公司的经营业绩产生不利影响。`;
    for (const intensity of [0.6, 0.9]) {
      for (const seed of [1, 42, 20261015]) {
        const out = humanize(PROSPECTUS, { intensity, seed, style: "plain" });
        const at = (n: string) => out.indexOf(n);
        expect(at("32.68"), `i=${intensity} seed=${seed}\n${out}`).toBeLessThan(at("21.4"));
        expect(at("21.4"), `i=${intensity} seed=${seed}\n${out}`).toBeLessThan(at("4.27"));
        expect(at("4.27"), `i=${intensity} seed=${seed}\n${out}`).toBeLessThan(at("15.8"));
        expect(at("6.92"), `i=${intensity} seed=${seed}\n${out}`).toBeLessThan(at("21.18"));
        expect(out, `i=${intensity} seed=${seed}\n${out}`).not.toContain("做到营业收入");
        expect(out, `i=${intensity} seed=${seed}\n${out}`).not.toContain("做到较快增长");
        expect(out, `i=${intensity} seed=${seed}\n${out}`).not.toContain("一天天");
        expect(out, `i=${intensity} seed=${seed}\n${out}`).not.toMatch(
          /受益于[^。]{0,30}。\s*公司/,
        );
        expect(out, `i=${intensity} seed=${seed}\n${out}`).not.toMatch(/若[^。]{0,30}。\s*将/);
      }
    }
  });

  it("科普/议论文的承前短语不被切开（充分说明/面对/以…姿态/对外/而无需）", () => {
    const cases: [string, RegExp][] = [
      ["这些应用充分说明，人工智能不但是工具，更是推进社会公平的重要力量。", /说明。\s*人工智能/],
      ["面对这一历史性的变革，我们既不能盲目乐观，也不必过度悲观。", /变革。\s*我们/],
      ["让我们以开放而审慎的姿态，迎接这个充满无限可能的智能时代。", /姿态。\s*迎接/],
      ["分布式存储将多个存储节点组织成一个整体，对外提供统一的服务接口。", /整体。\s*对外/],
      ["只需简单地增加新的节点即可，而无需对现有系统进行大规模改造。", /即可。\s*而/],
      ["与传统的集中式存储不同，分布式存储靠网络连接将多个节点组织成整体。", /不同。\s*分布式/],
      ["系统会将每一份数据复制成多个副本，分别存放在不同的节点之上。", /副本。\s*分别/],
      ["这些算法通过精巧的设计，在保证一致性的同时，尽可能地提升系统可用性。", /设计。\s*在保证/],
      [
        "分布式存储技术凭借其高可靠、高扩展和低成本的特点，已经成为现代基础设施的重要基石。",
        /特点。\s*已经成为/,
      ],
      ["技术在更多领域发挥关键作用，为数字经济的蓬勃发展提供坚实支撑。", /作用。\s*为/],
    ];
    for (const seed of SEEDS) {
      for (const [text, bad] of cases) {
        const out = humanize(text, { intensity: 0.6, seed, style: "plain" });
        expect(out, `seed=${seed}\n${out}`).not.toMatch(bad);
      }
    }
  });

  it("正式语体的段落合并不插聊天桥接（懂吧/你别说）", () => {
    const text =
      "第一段第一句说明背景和现状，内容足够长以便触发结构层合并。第一段第二句补充原因和影响，长度也够。第一段第三句给出结论。\n\n" +
      "第二段第一句承接上文，继续展开具体做法与落地路径。第二段第二句补充执行细节，长度同样满足条件。第二段第三句收束本段。";
    const formal = resegmentParagraphsAggressive(text, () => 0, 0.9, undefined, true);
    expect(formal).not.toMatch(/懂吧|是这个理|你别说|哈哈|嗯，对/);
    // 对照组：非正式体仍然保留桥接（证明门控只关正式体，不是把功能删了）
    const casual = resegmentParagraphsAggressive(text, () => 0, 0.9, undefined, false);
    expect(casual).toMatch(/是这个理|懂吧|你别说|哈哈|嗯，对/);
  });

  it("真实案例的标签/从句不被切成残句（C3/C5/C15）", () => {
    const TECH = `Transformer 架构自 2017 年提出以来，已经成为自然语言处理领域的事实标准。其核心创新在于引入了 Self-Attention 机制。以 BERT 为例，该模型通过在大规模语料上进行 Masked Language Model 预训练，明显提升了下游任务的表现。需要指出的是，并非所有算子都能被 graph capture 正确捕获。`;
    const NEWS = `本报讯（记者 李明）10 月 12 日，蓝海科技在其总部召开新品发布会，正式对外发布了新一代工业机器人产品线。该产品线包含三个型号，分别面向电子制造、汽车零部件以及新能源三大行业场景。`;
    const QA = `问：企业未取得排污许可证即排放污染物，应当承担何种法律责任？答：依据《排污许可管理条例》第三十三条的规定，未取得排污许可证排放污染物的，由生态环境主管部门责令改正或者限制生产、停产整治。`;
    for (const seed of SEEDS) {
      const tech = humanize(TECH, { intensity: 0.6, seed, style: "plain" });
      expect(tech, `seed=${seed}\n${tech}`).not.toContain("需要指出的是。");
      const news = humanize(NEWS, { intensity: 0.6, seed, style: "plain" });
      expect(news, `seed=${seed}\n${news}`).not.toMatch(/日。\s*蓝海/);
      expect(news, `seed=${seed}\n${news}`).not.toMatch(/分别面向[^。]{0,12}。\s*(?:汽车|新能源)/);
      const qa = humanize(QA, { intensity: 0.6, seed, style: "plain" });
      expect(qa, `seed=${seed}\n${qa}`).not.toMatch(/污染物。\s*应当/);
    }
  });

  it("判决书的承前谓语与条件从句不被切碎（C17）", () => {
    const VERDICT = `上诉人北京某科技有限公司因与被上诉人李某劳动争议一案，不服北京市海淀区人民法院（2025）海0105民初12345号民事判决，向本院提起上诉。本院于二〇二六年三月十八日立案后，依法组成合议庭进行了审理。本案现已审理终结。本院认为，根据《中华人民共和国劳动合同法》第十条、第八十二条之规定，用人单位自用工之日起超过一个月不满一年未与劳动者订立书面劳动合同的，应当向劳动者每月支付二倍的工资。`;
    for (const seed of SEEDS) {
      const out = humanize(VERDICT, { intensity: 0.6, seed, style: "plain" });
      expect(out, `seed=${seed}\n${out}`).not.toMatch(/一案。\s*不服/);
      expect(out, `seed=${seed}\n${out}`).not.toMatch(/判决。\s*向本院/);
      expect(out, `seed=${seed}\n${out}`).not.toMatch(/的。\s*应当/);
      expect(out, `seed=${seed}\n${out}`).not.toMatch(/立案后。\s*依法/);
      expect(out, `seed=${seed}\n${out}`).not.toMatch(/上诉请求。\s*撤销/);
    }
    expect(fragmentCanStand("能一下子抱起我")).toBe(false);
    expect(fragmentCanStand("向长期以来关心和支持大会发展的各级领导和社会各界人士")).toBe(false);
    expect(fragmentCanStand("以 BERT 为例")).toBe(false);
    expect(fragmentFrontCanStand("值此 2026 世界制造业大会召开之际")).toBe(false);
    expect(fragmentFrontCanStand("回顾过去五年")).toBe(false);
  });

  it("致辞/儿童作文的承前谓语不被切碎（C19/C20）", () => {
    const KID = `我的爸爸是一名快递员。他每天早上六点钟就出门了，晚上很晚才回家。爸爸的手很粗糙，但是他的力气很大，能一下子抱起我。`;
    const SPEECH = `尊敬的各位领导、各位来宾，同志们、朋友们：大家上午好！值此 2026 世界制造业大会召开之际，我们欢聚一堂，共同见证这一重要时刻。首先，我谨代表本次大会的主办方，向长期以来关心和支持大会发展的各级领导和社会各界人士，表示衷心的感谢和热烈的欢迎！`;
    for (const seed of SEEDS) {
      const kid = humanize(KID, { intensity: 0.6, seed, style: "plain" });
      expect(kid, `seed=${seed}\n${kid}`).not.toMatch(/很大。\s*能/);
      const speech = humanize(SPEECH, { intensity: 0.6, seed, style: "plain" });
      expect(speech, `seed=${seed}\n${speech}`).not.toMatch(/之际。\s*我们/);
      expect(speech, `seed=${seed}\n${speech}`).not.toMatch(/主办方。\s*向/);
      expect(speech, `seed=${seed}\n${speech}`).not.toMatch(/人士。\s*表示/);
      expect(speech, `seed=${seed}\n${speech}`).not.toMatch(/合作。\s*互利/);
      expect(speech, `seed=${seed}\n${speech}`).not.toMatch(/共进。\s*共同/);
      expect(speech, `seed=${seed}\n${speech}`).not.toMatch(/欢聚一堂。\s*共同/);
      expect(speech, `seed=${seed}\n${speech}`).not.toMatch(/过去五年。\s*大会/);
      expect(speech, `seed=${seed}\n${speech}`).not.toMatch(/理念。\s*与各位/);
    }
  });

  it("真实案例的高风险语义不漂移（C14 持续 / C15 法律列举）", () => {
    const finance =
      "报告期内，公司实现营业收入 48.62 亿元，较上年同期增长 12.7%。与此同时，公司持续加大研发投入，报告期研发费用合计 3.87 亿元。";
    const legal =
      "问：企业未取得排污许可证即排放污染物，应当承担何种法律责任？答：依据《排污许可管理条例》第三十三条的规定，未取得排污许可证排放污染物的，由生态环境主管部门责令改正或者限制生产、停产整治，并处二十万元以上一百万元以下的罚款；情节严重的，报经有批准权的人民政府批准，责令停业、关闭。需要说明的是，该条第二款同时明确，建设单位未依法提交建设项目环境影响报告书即擅自开工建设的，依照《中华人民共和国环境影响评价法》第三十一条的规定予以处罚。";
    for (const seed of [...SEEDS, 20261015]) {
      for (const intensity of [0.9, 1]) {
        const money = humanize(finance, { intensity, seed, style: "plain" });
        // 「持续加大」在书面语境统一降为搭配自然的「继续加大」（不再产出病句「连续加大」）
        expect(money, `seed=${seed} i=${intensity}\n${money}`).toMatch(/持续|继续/);
        expect(money).not.toMatch(/一贯|始终|一直/);
        const law = humanize(legal, { intensity, seed, style: "plain" });
        expect(law, `seed=${seed} i=${intensity}\n${law}`).toContain("停业、关闭");
        expect(law).not.toContain("停业以及关闭");
        expect(law).toContain("问：");
        expect(law).toContain("答：");
        expect(law).not.toContain("关闭呢");
      }
    }
  });

  it("操作说明的条件从句、业绩快报的比较/比率半句不被切开（C13/C14）", () => {
    const MANUAL = `按照以下步骤完成设备的首次配置：第一步，长按机身右侧的电源键 3 秒，直至指示灯呈蓝色常亮状态。第二步，打开手机端的「智联」App，点击首页右下角的【添加设备】按钮，允许应用获取蓝牙权限。第四步，等待约 20 秒，界面提示绑定成功即可开始使用。需要注意的是，若指示灯转为红色闪烁，请同时按住音量键与电源键 8 秒以恢复出厂设置，该操作不会清除云端数据。`;
    const FINANCE = `报告期内，公司实现营业收入 48.62 亿元，较上年同期增长 12.7%；归属于上市公司股东的净利润 5.34 亿元，同比增长 8.9%。报告期末，公司总资产达到 126.75 亿元，较上年末上升 6.3%。分业务板块来看，智能制造业务营收占比为 58.4%，同比提高 3.2 个百分点；工业软件业务首次突破 10 亿元关口。`;
    for (const seed of SEEDS) {
      const manual = humanize(MANUAL, { intensity: 0.6, seed, style: "plain" });
      expect(manual, `seed=${seed}\n${manual}`).not.toMatch(/闪烁。\s*请/);
      expect(manual, `seed=${seed}\n${manual}`).not.toMatch(/呢[。！？]/);
      expect(manual, `seed=${seed}\n${manual}`).not.toMatch(/秒。\s*直至/);
      const finance = humanize(FINANCE, { intensity: 0.6, seed, style: "plain" });
      expect(finance, `seed=${seed}\n${finance}`).not.toMatch(/亿元。\s*较上年末/);
      expect(finance, `seed=${seed}\n${finance}`).not.toMatch(/58\.4%。\s*同比提高/);
      expect(finance, `seed=${seed}\n${finance}`).not.toMatch(/来看。\s*智能/);
    }
    expect(classifyGenre(MANUAL).genre).not.toBe("dialogue");
  });
});

describe("replaceWithDevelopment：保留内容而不是删除整条状语", () => {
  it("去掉「随着」和「的」，保留「X + 发展」", () => {
    const out = replaceWithDevelopment(
      "随着人工智能技术的快速发展，AI 写作工具应运而生。",
      () => 0,
      1,
    );
    expect(out).toBe("人工智能技术快速发展，AI 写作工具应运而生。");
  });

  it("「不断」形态不被误删", () => {
    const out = replaceWithDevelopment("随着信息技术的不断发展，数字化阅读逐渐普及。", () => 0, 1);
    expect(out).toBe("信息技术不断发展，数字化阅读逐渐普及。");
  });

  it("句末没有逗号时补句号，不产生「，。」", () => {
    const out = replaceWithDevelopment("随着时代的发展。", () => 0, 1);
    expect(out).toBe("时代发展。");
  });

  it("文本以「随着…发展」结尾（无标点）不补逗号", () => {
    expect(replaceWithDevelopment("随着时代的发展", () => 0, 1)).toBe("时代发展");
  });

  it("后接代词主语时保持原样（既有悬空代词守卫）", () => {
    const src = "随着人工智能技术的不断发展，其在各个领域的应用越来越广泛。";
    expect(replaceWithDevelopment(src, () => 0, 1)).toBe(src);
  });

  it("并列谓语「不断发展和普及」整段保留，不拆出「不断发展，和普及，」病句", () => {
    const out = replaceWithDevelopment(
      "随着人工智能技术的不断发展和普及，教育领域正在经历深刻的变革。",
      () => 0,
      1,
    );
    expect(out).toBe("人工智能技术不断发展和普及，教育领域正在经历深刻的变革。");
  });

  it("并列谓语「发展与应用」同样不被截断", () => {
    const out = replaceWithDevelopment(
      "随着数字技术的发展与应用，教学方式发生了变化。",
      () => 0,
      1,
    );
    expect(out).toBe("数字技术发展与应用，教学方式发生了变化。");
  });
});

describe("relaxIntensifierVerb：程度副词+动词的两条分支", () => {
  it("命中概率 → 去程度副词", () => {
    expect(relaxIntensifierVerb("非常提升效率", () => 0, 1)).toBe("提升效率");
  });
  it("未命中概率 → 原样", () => {
    expect(relaxIntensifierVerb("非常提升效率", () => 1, 0.5)).toBe("非常提升效率");
  });
});

describe("replaceVocab：搭配守卫", () => {
  const last = () => 0.999;

  it("推动 + 非经济宾语不得用「拉动」", () => {
    const out = replaceVocab("推动可持续发展", last, 1, "plain", true);
    expect(out).not.toContain("拉动");
    expect(out).toContain("推进");
  });

  it("推动 + 经济宾语仍允许「拉动」", () => {
    expect(replaceVocab("推动经济增长", last, 1, "plain", true)).toContain("拉动");
  });

  it("有效地不再产出「真的」", () => {
    const out = replaceVocab("有效地降低了运营成本", last, 1, "plain", false);
    expect(out).not.toContain("真的");
  });

  it("实现不再产出「达成」", () => {
    const out = replaceVocab("实现更高质量的发展", last, 1, "plain", false);
    expect(out).not.toContain("达成");
  });

  it("实现 + 指标/成果宾语保留原词，不产出「做到营业收入」", () => {
    for (const text of [
      "实现营业收入 32.68 亿元",
      "实现较快增长",
      "实现归属于母公司股东的净利润",
      "实现流程自动化",
    ]) {
      const out = replaceVocab(text, last, 1, "plain", false);
      expect(out, text).not.toContain("做到");
      expect(out, text).toContain("实现");
    }
  });

  it("生态不再被改成「这块地盘」（专名/机构名不可口语化）", () => {
    const out = replaceVocab("由生态环境主管部门责令改正", last, 1, "plain", true);
    expect(out).toContain("生态");
    expect(out).not.toContain("这块地盘");
  });

  it("系统性风险/基石/统筹推进不被改成语义错误的口语替身", () => {
    // 结构性衍生词替换必须放过固定术语
    for (const text of ["系统性风险不容忽视。", "要防范系统性问题和系统性隐患。"]) {
      const out = replaceGuardedFormulaicDerivs(text);
      expect(out, text).toContain("系统性");
      expect(out, text).not.toContain("完整体系");
    }
    // 词表替换同样不能动固定术语
    expect(replaceVocab("防范系统性风险", last, 1, "plain", true)).not.toContain("整套");
    expect(replaceVocab("持续完善", last, 1, "plain", true)).not.toContain("一直");
    expect(replaceVocab("创新驱动发展", last, 1, "plain", true)).not.toContain("推着");
    expect(replaceVocab("提升系统可用性", last, 1, "plain", false)).not.toContain("拔高");
    // 基石 → 正式体用「根基」
    const base = replaceVocab("重要基石", last, 1, "plain", true);
    expect(base).toContain("根基");
    expect(base).not.toMatch(/底子|地基/);
    expect(replaceVocab("重要基石", last, 1, "plain", false)).toContain("根基");
    // 统筹推进 → 不能再出「一并处理推进」
    const coord = replaceVocab("统筹推进各项任务", last, 1, "plain", true);
    expect(coord).not.toContain("一并处理");
  });

  it("正式语体的被动改写使用正式变体", () => {
    const formal = softenPassive("受到广泛关注", last, 1, true);
    expect(formal).not.toMatch(/大家|盯着看|挺受/);
    expect(formal).toMatch(/广受关注|备受关注/);
    expect(softenPassive("得到广泛认可", last, 1, true)).not.toMatch(/大家|口碑|叫好/);
  });
});

describe("产品文案：承前分句不被切成无主残句（2026-10-22 C21）", () => {
  const SAMPLE = `本产品基于先进的分布式架构设计，能够为用户提供高效、稳定、安全的数据处理能力。
一方面，系统采用了多层次的缓存机制，大幅降低了请求延迟；另一方面，通过智能调度算法，实现了资源的动态分配与优化配置。
此外，平台还提供了丰富的开放接口，便于开发者进行二次集成。无论是中小型团队还是大型企业，都可以借助该平台显著提升自己的研发效率。
总的说来，该产品致力于为用户创造长期价值，助力企业实现数字化转型。`;

  const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

  it("程度副词 + 动词不当句首（不再产出「。大幅降低了请求延迟」）", () => {
    for (const seed of SEEDS) {
      const out = humanize(SAMPLE, { intensity: 0.9, style: "plain", seed });
      expect(out, `seed=${seed}\n${out}`).not.toMatch(
        /[。；]\s*(?:大幅|显著|明显)(?:降低|提高|提升|减少|增加)/,
      );
    }
  });

  it("便于 / 助力 开头的分句挂回前句", () => {
    for (const seed of SEEDS) {
      const out = humanize(SAMPLE, { intensity: 0.9, style: "plain", seed });
      expect(out, `seed=${seed}\n${out}`).not.toMatch(/[。]\s*便于/);
      expect(out, `seed=${seed}\n${out}`).not.toMatch(/[。]\s*助力/);
    }
  });

  it("守卫单元级：fragmentCanStand 直接否掉这些开头", () => {
    expect(fragmentCanStand("大幅降低了请求延迟")).toBe(false);
    expect(fragmentCanStand("便于开发者进行二次集成")).toBe(false);
    expect(fragmentCanStand("助力企业实现数字化转型")).toBe(false);
    // 反例：自带主语的合法句仍要放行，别把守卫做成"一律不切"
    expect(fragmentCanStand("团队大幅降低了成本")).toBe(true);
    expect(fragmentCanStand("这个功能便于上手")).toBe(true);
  });

  it("相对改善门禁的同款样本仍达 50% 阈值（防止守卫把分数改成退步）", () => {
    const before = aiScore(SAMPLE).score;
    const out = humanize(SAMPLE, { intensity: 0.9, style: "plain", seed: 20260826 });
    const after = aiScore(out).score;
    expect((before - after) / before).toBeGreaterThanOrEqual(0.5);
  });
});

describe("关联词与构词：替换后仍须成对、不得砍头（2026-10-22）", () => {
  const SAMPLE = `综上所述，数字化办公不仅极大地提升了工作效率，而且有效地降低了运营成本。`;
  const PAIR = `一方面，系统采用了多层次的缓存机制，大幅降低了请求延迟；另一方面，通过智能调度算法，实现了资源的动态分配与优化配置。`;
  const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

  it("「不仅」不换成正反问语气的「岂止」（破坏 不仅…而且 配对）", () => {
    for (const seed of SEEDS) {
      for (const style of ["plain", "casual"] as const) {
        const out = humanize(SAMPLE, { intensity: 0.9, style, seed });
        expect(out, `seed=${seed} style=${style}\n${out}`).not.toContain("岂止");
      }
    }
  });

  it("「另一方面」的替身与「一边/这头」成对，不出递进侧「再一头」", () => {
    for (const seed of SEEDS) {
      for (const style of ["plain", "casual"] as const) {
        const out = humanize(PAIR, { intensity: 0.9, style, seed });
        expect(out, `seed=${seed} style=${style}\n${out}`).not.toContain("再一头");
        expect(out, `seed=${seed} style=${style}\n${out}`).not.toContain("从另一头");
      }
    }
  });

  it("孤立连接词守卫不得砍掉合法构词的前半", () => {
    // 这四条是实测被砍过的（产品文案 40 种子 24 次「另外，」→「外，」）
    const keep = [
      "另外，平台还提供了开放接口。",
      "并非所有算子都支持。",
      "但愿如此。",
      "另有一些细节。",
      "并且，这还没完。",
    ];
    for (const text of keep) {
      expect(fixOrphanConnectiveLeads(text), text).toBe(text);
    }
    // 反向对照：真·孤立连接词仍要删（守卫不是"一律不删"）
    expect(fixOrphanConnectiveLeads("而我们需要先定标准。")).toBe("我们需要先定标准。");
  });
});
