/**
 * 2026-12-19 外部热门项目语料（shuorenhua / Humanizer-zh / sgaofen / lieflat）
 * 实测暴露缺陷的源码级回归测试。
 */
import { describe, it, expect } from "vitest";
import { humanize } from "./humanize.ts";
import { classifyGenre } from "./classify-genre.ts";
import { fragmentCanStand } from "./humanize-vocab.ts";
import { fragmentFrontCanStand } from "./humanize-primitives.ts";
import { isProtectedTerm } from "./term-protect.ts";
import { relaxDunhao, limitPunctuation } from "./shuffle/primitives.ts";
import { dropLeadingConnectives } from "./humanize-replace.ts";
import { fixOrphanConnectiveLeads } from "./anti-fingerprint.ts";
import {
  resegmentParagraphsAggressive,
  injectSelfQA,
  capParticleSentenceDensity,
} from "./shuffle/structure.ts";
import { splitSentences } from "./detector.ts";
import { isLowYieldRisk } from "./low-yield.ts";
import { mathSpans } from "./text-shield.ts";

const OPTS = { intensity: 0.6, style: "plain" as const, seed: 20261127, skipLowRisk: true };
const OPTS_FORCE = { ...OPTS };

describe("外部语料回归：围栏/括号/标点保真", () => {
  it("单块围栏代码无空行也不被标点松弛改写", () => {
    const code =
      "```js\nconst cfg = { a: 1, b: 2 };\n// 注意，这里保留中文逗号\nconst x = 1, y = 2;\n```";
    const out = humanize(code, { intensity: 1, style: "plain", seed: 42 });
    expect(out).toContain("// 注意，这里保留中文逗号");
    expect(out).toContain("const x = 1, y = 2;");
  });

  it("ASCII 括号内的逗号不成为切句点", () => {
    const s = "研究共回收有效问卷412份(覆盖三个教学班，回收率86.7%)，并抽取其中58名学生进行访谈。";
    for (const opts of [OPTS, OPTS_FORCE]) {
      const out = humanize(s, opts);
      expect(out).toContain("(覆盖三个教学班，回收率86.7%)");
      expect(out).not.toContain("(覆盖三个教学班。");
    }
  });

  it("行首/句后不残留半角逗号，日期开头不被吃掉", () => {
    const s = "2019年2月，演员在直播中被问及论文检索问题。";
    for (const opts of [OPTS, OPTS_FORCE]) {
      const out = humanize(s, opts);
      expect(out).not.toMatch(/(^|。|！|？)\s*,/);
      expect(out).toContain("2019年2月");
    }
  });
});

describe("外部语料回归：体裁误判", () => {
  it("单句冒号不会被判成对话体", () => {
    const s = "本研究以某高校课程为个案，考察实际使用状况：研究发现，适度使用者成绩更高。";
    expect(classifyGenre(s).genre).not.toBe("dialogue");
  });

  it("80 字左右短备忘不被判成叙事体", () => {
    const s =
      "备忘：本周完成接口联调与回归测试，剩余风险是第三方回调延迟。请各组在下周一前确认负责人并回复排期。";
    expect(classifyGenre(s).genre).not.toBe("narrative");
  });

  it("「旨在」不会因「在」被当成场景介词而误判叙事", () => {
    const s = "本次修订旨在明确接口鉴权流程与异常处理规范，适用于所有内部服务。";
    expect(classifyGenre(s).genre).not.toBe("narrative");
  });
});

describe("外部语料回归：术语与搭配保护", () => {
  it("受保护技术/商业术语不会被生硬替换", () => {
    expect(isProtectedTerm("搜索引擎", 0, 4)).toBe(true);
    expect(isProtectedTerm("首次通过率", 2, 7)).toBe(true);
    expect(isProtectedTerm("融合行为", 0, 4)).toBe(true);
    expect(isProtectedTerm("沉淀资金", 0, 4)).toBe(true);
    expect(isProtectedTerm("政策实施", 0, 4)).toBe(true);
  });

  it("闭环不再被替换为「完整回路」", () => {
    const s = "系统形成数据采集、模型训练与反馈优化的数据闭环，并在业务闭环中持续验证。";
    for (const opts of [OPTS, OPTS_FORCE]) {
      const out = humanize(s, opts);
      expect(out).not.toContain("完整回路");
      expect(out).toContain("闭环");
    }
  });

  it("「更多关注」等书面搭配不被降级成「留意」", () => {
    const s = "评价应更多关注课堂讨论、过程记录与口头答辩。";
    for (const opts of [OPTS, OPTS_FORCE]) {
      const out = humanize(s, opts);
      expect(out).toContain("关注");
      expect(out).not.toContain("留意");
    }
  });

  it("技术/渠道语境下「通过」不误改为「用」", () => {
    const s = "该方案通过率提升明显，并通过线下应急通道提交材料。";
    for (const opts of [OPTS, OPTS_FORCE]) {
      const out = humanize(s, opts);
      expect(out).toContain("通过率");
      expect(out).toContain("通过线下应急通道");
      expect(out).not.toContain("用线下");
    }
  });
});

describe("外部语料回归：残句守卫", () => {
  it("front 守卫拦截新增悬空短语", () => {
    expect(fragmentFrontCanStand("对本次延迟给大家带来的不便")).toBe(false);
    expect(fragmentFrontCanStand("2. 对因延迟产生的个人资金占用")).toBe(false);
    expect(fragmentFrontCanStand("调查由北京师范大学教育经济研究中心研究员李明")).toBe(false);
    expect(fragmentFrontCanStand("学术诚信的红线")).toBe(false);
    expect(fragmentFrontCanStand("为落实集团信息化建设要求")).toBe(false);
    expect(fragmentFrontCanStand("截至2022年9月底")).toBe(false);
    expect(fragmentFrontCanStand("比如注意力分散")).toBe(false);
  });

  it("back 守卫拦截新增无主/承接残句", () => {
    expect(fragmentCanStand("而应通过“分层任务设计”等方式")).toBe(false);
    expect(fragmentCanStand("则已经越过底线。")).toBe(false);
    expect(fragmentCanStand("甚至伤害真实的人。")).toBe(false);
    expect(fragmentCanStand("属于合理辅助；让AI继续处理。")).toBe(false);
    expect(fragmentCanStand("反映出红包活动对商户端基础设施建设的溢出效应。")).toBe(false);
    expect(fragmentCanStand("并注明使用范围，属于合理辅助。")).toBe(false);
    expect(fragmentCanStand("扩大优质公共教育资源供给，并强化精准支持。")).toBe(false);
    expect(fragmentCanStand("探讨面向大规模在线开放课程的学习分析系统之设计与实现。")).toBe(false);
    expect(fragmentCanStand("提供应急联系方式。")).toBe(false);
    expect(fragmentCanStand("至2025年1月24日前提交。")).toBe(false);
    expect(fragmentCanStand("深度思考能力下降等问题。")).toBe(false);
    expect(fragmentCanStand("比原方案高出 1.2GB。")).toBe(false);
  });

  it("合法句子不被误伤", () => {
    expect(fragmentCanStand("研究发现，78.6%的学生曾使用ChatGPT辅助完成作业。")).toBe(true);
    expect(fragmentFrontCanStand("本次会议由张总主持")).toBe(true);
    expect(fragmentFrontCanStand("财务部于10月8日启动系统升级工作")).toBe(true);
  });

  it("外部真实句端到端不再被切碎", () => {
    const cases: Array<[string, string]> = [
      [
        "对本次延迟给大家带来的不便，我们深表歉意，感谢各位同事的理解与配合。",
        "对本次延迟给大家带来的不便，我们深表歉意",
      ],
      [
        "用AI帮助梳理提纲、修改语病、寻找反例，并注明使用范围，属于合理辅助；让AI凭空编造参考文献，则已经越过底线。",
        "属于合理辅助",
      ],
      [
        "截至2022年9月底，深圳市累计开立数字人民币对公钱包超过40万个，其中约12%的新增开立发生在本轮活动期间，反映出红包活动对商户端基础设施建设的溢出效应。",
        "反映出红包活动",
      ],
      [
        "学术诚信的红线，不能简单划在“是否使用AI”这一点上，应划在“是否冒充自己的知识成果”上。",
        "学术诚信的红线，不能简单划在",
      ],
    ];
    for (const [input, mustKeep] of cases) {
      for (const opts of [OPTS, OPTS_FORCE]) {
        const out = humanize(input, opts);
        expect(out).toContain(mustKeep);
      }
    }
  });
});

describe("外部语料回归：第二轮错换与语体守卫（2026-12-20）", () => {
  it("「提升明显」不被换成「提高明显」", () => {
    const s =
      "先拿 README 和 release note 各跑了两条样本。README 那条提升明显，release note 还差一点。";
    for (const opts of [OPTS, OPTS_FORCE]) {
      const out = humanize(s, opts);
      expect(out).toContain("提升明显");
      expect(out).not.toContain("提高明显");
    }
  });

  it("「通过 57/61」不被换成「靠 57/61」", () => {
    const s = "SNF 误杀 0/50、SF 通过 57/61，达发布门槛。";
    for (const opts of [OPTS, OPTS_FORCE]) {
      const out = humanize(s, opts);
      expect(out).toContain("通过 57/61");
      expect(out).not.toContain("靠 57/61");
    }
  });

  it("正式稿的口语连接词替身被拦下", () => {
    const s =
      "因为导入过程不走 binlog，所以主从延迟指标会失真。因此，我们记录这段时间的延迟。此外，如果表上有外键约束，要先关闭检查。而且表越大，导入越慢。";
    const out = humanize(s, OPTS);
    expect(out).not.toContain("再说");
    expect(out).not.toContain("这样一来");
    expect(out).not.toMatch(/。还(?![有是])/);
  });

  it("正式说明/学术语境保留「旨在」", () => {
    const s = "本次修订旨在明确接口鉴权流程与异常处理规范，适用于所有内部服务。";
    const out = humanize(s, OPTS);
    expect(out).toContain("旨在");
    expect(out).not.toContain("打算");
  });

  it("「价值闭环」「底层逻辑」「能力矩阵」「系统性升级/重塑」不再产出搭配病句", () => {
    const s =
      "它以规则体系为底座，帮助团队实现自然表达、效率提升与价值闭环。我们需要进一步深入探讨其底层逻辑，并梳理智能化能力矩阵。这次改造不是简单的配置调整，而是一套系统性升级，也是一场系统性重塑。";
    for (const opts of [OPTS, OPTS_FORCE]) {
      const out = humanize(s, opts);
      expect(out).toContain("价值闭环");
      expect(out).not.toContain("用处闭环");
      expect(out).not.toContain("底层道理");
      expect(out).not.toContain("能力排布");
      expect(out).not.toContain("完整体系升级");
      expect(out).not.toContain("完整体系重塑");
    }
  });

  it("顿号并列定语「应试型、学科型向多样化、素养型转变」保持顿号", () => {
    const s = "“双减”推进了家庭教育支出由应试型、学科型向多样化、素养型转变，但教育焦虑尚未消除。";
    expect(relaxDunhao(s, () => 0, 1)).toBe(s);
    const out = humanize(s, OPTS);
    expect(out).toContain("多样化、素养型转变");
  });

  it("承前谓语「影响 iOS 14 以下的设备」不单独成句", () => {
    expect(fragmentCanStand("影响 iOS 14 以下的设备。")).toBe(false);
    const s = "这次升级引入了一个已知的兼容性问题，影响 iOS 14 以下的设备。";
    const out = humanize(s, OPTS);
    expect(out).toContain("兼容性问题，影响 iOS 14 以下的设备");
  });
});

describe("外部语料回归：第二轮语体与断句（2026-12-20）", () => {
  it("书信称呼/落款冒号不算台词，正式邮件不判对话", () => {
    const mail =
      "尊敬的陈教授：\n\n您好！\n\n我是2023级博士生李明。按照学院安排，我的开题报告应于2025年1月10日前提交。目前实验数据尚不完整，需要补充三组重复实验。因此，我恳请您批准延期两周。\n\n此致\n敬礼！\n\n学生：李明\n2024年12月28日";
    const g = classifyGenre(mail);
    expect(g.genre).toBe("main");
    expect(g.features.dlgColonRatio).toBe(0);
  });

  it("近阈值单冒号 + 单个短句不再把评论判成 dialogue（essay_16）", () => {
    const essay =
      "周一上午八点，浙江某县实验小学的语文教师林晓芸打开了工作群，群公告里躺着五条待办。这并非孤例。中国教育科学研究院2023年发布的一项调查显示，超过七成教师认为非教学性事务侵占了备课时间。这些负担的根源并不完全在学校，许多台账来自教育局以外的部门。";
    const g = classifyGenre(essay);
    expect(g.genre).not.toBe("dialogue");
    const out = humanize(
      "周一上午八点，浙江某县实验小学的语文教师林晓芸打开了工作群，群公告里躺着五条待办：“请于今日中午前完成台账拍照上传”。她算过一笔账：上学期十九周，各类表格共计一百一十七项。这并非孤例。中国教育科学研究院2023年发布的一项调查显示，超过七成教师认为非教学性事务侵占了备课时间。",
      OPTS,
    );
    expect(out).not.toMatch(/[嘛呢吧呀][。！？]/);
  });

  it("「部分小微商户因此调整」不被换成「所以调整」", () => {
    const s =
      "活动期间样本商户日均资金到账时间平均提前约14小时，部分小微商户因此调整了当日进货与备货节奏。";
    for (const opts of [OPTS, OPTS_FORCE]) {
      const out = humanize(s, opts);
      expect(out).toContain("因此调整");
      expect(out).not.toContain("商户所以调整");
    }
  });

  it("「并提供应急联系方式」不切出无主残句", () => {
    expect(fragmentCanStand("并提供应急联系方式。")).toBe(false);
    expect(fragmentCanStand("并配合您检查房屋设施。")).toBe(false);
    const s = "今后如遇类似情况，我们将通过企业微信和企业内网同步公告，并提供应急联系方式。";
    const out = humanize(s, OPTS);
    expect(out).not.toContain("。提供应急联系方式");
    expect(out).not.toMatch(/公告。并?提供应急联系方式/);
    const s2 = "退租前，我会结清相关费用，并配合您检查房屋设施。";
    const out2 = humanize(s2, OPTS);
    expect(out2).not.toContain("。并配合");
    expect(out2).not.toContain("。配合");
  });

  it("「名词 + 括号补充」不被句号截成残片", () => {
    expect(fragmentFrontCanStand("活动高峰期（8月下旬的十天里）")).toBe(false);
    const s =
      "例如在抽样的320户商户中，约68%的商户将数字人民币设为独立收款通道；活动高峰期（8月下旬的十天里），数字人民币交易笔数占比平均达到7.4%。";
    const out = humanize(s, OPTS);
    expect(out).not.toContain("）。数字人民币");
  });

  it("「而不是A、B」并列谓语不拆成「而不是A。B」", () => {
    const s =
      "同时应把课堂教学质量、学生成长实效作为评价教师的核心指标，而不是台账是否齐全、打卡是否连续。";
    const out = humanize(s, OPTS);
    expect(out).not.toMatch(/而不是[^。]*。打卡是否连续/);
    expect(out).toContain("而不是台账是否齐全、打卡是否连续");
  });
});

describe("第三轮新外部热门项目语料回归（essay-humanizer / human-writing / academic-humanizer）", () => {
  it("长条目三项顿号列举不被分段放松成逗号", () => {
    const s = "新增三条动作级禁令，三项以上同构排比、给抽象名词配具体动词的抒情借喻、动词名词化。";
    expect(relaxDunhao(s, () => 0, 1)).toBe(s);
    const s2 = "新增模型偏爱抒情词清单（安放、抵达、微光、褶皱等）与检查。";
    expect(relaxDunhao(s2, () => 0, 1)).toBe(s2);
  });

  it("essay-humanizer 工科摘要：不误切却/并/同时，数字与单位逐项保真", () => {
    const s =
      "随着电子封装技术向高密度方向迅猛发展，评估焊点在复杂力学环境下的可靠性已成为重要抓手。本文依托Patran软件构建了叠层焊点三维有限元分析模型，系统探究随机振动条件下叠层焊点的固有频率、振型及频率响应规律，据此提取应力应变分布与应变功率谱密度响应曲线，并结合功率谱和雨流计数法算得振动疲劳寿命，同时考察了焊盘直径与焊点最大径向直径的影响。值得注意的是，仿真结果揭示：当叠层焊点高0.5 mm、焊盘直径0.3 mm、焊点径向最大直径0.4mm时，其随机振动疲劳寿命为3 132h。一方面，焊盘直径由0.2mm增至0.35 mm，疲劳寿命随之递增；另一方面，焊点最大径向直径由0.4 mm增至0.55 mm，寿命却呈递减趋势。由此可见，合理匹配结构尺寸是延长焊点寿命的关键。";
    for (const opts of [OPTS, OPTS_FORCE]) {
      const out = humanize(s, opts);
      expect(out).not.toMatch(/固有频率。振型|规律。据此|曲线。并|影响。同时/);
      expect(out).toContain("固有频率、振型及频率响应规律，据此提取");
      for (const token of [
        "Patran",
        "0.5 mm",
        "0.3 mm",
        "0.4mm",
        "3 132h",
        "0.2mm",
        "0.35 mm",
        "0.4 mm",
        "0.55 mm",
      ]) {
        expect(out).toContain(token);
      }
      expect(out).not.toContain("发力点");
    }
  });

  it("essay-humanizer 城市公共空间：不产出「这话没法反驳」「意思就是说。」，不拆「在某种程度上」状语", () => {
    const s =
      "在城市存量更新加速推进与商业运营收益诉求日益高涨的趋势下，许多原本免费开放的市民广场与滨水步道正经历着隐蔽的功能重塑。不可否认的是，引入精品外摆与潮流市集等业态，在某种程度上而言确实通过提升空间运维资金自给率的方式实现了对于老旧街区物理风貌的快速焕新。换言之，当供路人歇脚的免费长椅被消费座位成片取代、近七成核心区域划入付费围挡，空间的公共属性便已悄然让渡于商业逻辑。这种倾向不仅抬高了民众日常休憩的隐性门槛，而且稀释了街头自由交往的活力，更割裂了不同群体的城市共处体验。";
    for (const opts of [OPTS, OPTS_FORCE]) {
      const out = humanize(s, opts);
      expect(out).not.toContain("这话没法反驳");
      expect(out).not.toContain("意思就是说");
      expect(out).not.toMatch(/围挡。空间/);
      expect(out).not.toMatch(/业态。在某种程度上/);
      expect(out).not.toContain("一天天");
      expect(out).not.toContain("渐渐");
      expect(out).toContain("越来越高涨");
      expect(out).toMatch(/换句话说|也就是说/);
    }
  });

  it("essay-humanizer 异世界设定：不产出「另一边」「讲法」，不把「换个角度看」切成独句", () => {
    const s =
      "随着奇幻与异世界设定的不断演进，人类文明呈点状分布的世界观已成为雇佣兵与冒险者叙事的重要依托。在这类图景中，大城市是大点，小村落是小点，彼此依靠相对安全的道路相连，并借助强者与城防工事自保；普通平民一旦踏出受庇护的据点便难逃一死，故而催生了专司据点外危险任务的雇佣兵与冒险者群体。值得注意的是，据点外的危险程度必须拿捏得恰如其分：一方面，若外部环境极端恶劣至出城即死，本土便无从孕育雇佣兵，即便偶有现身，亦多是高级地图冒险者前来补给招募；另一方面，倘若人类文明已连成一片面，强盛帝国核心区治安稳定，雇佣兵便无用武之地，顶多承接替公爵夫人抓小三之类的琐碎差事，即便存在冒险者公会总部，核心任务仍集中在边远地带。由此可见，恰到好处的危险梯度正是冒险者生态得以维系的根基。";
    for (const opts of [OPTS, OPTS_FORCE]) {
      const out = humanize(s, opts);
      expect(out).not.toContain("另一边");
      expect(out).not.toContain("讲法");
      expect(out).not.toMatch(/换个角度看。倘若/);
      expect(out).not.toMatch(/。彼此依靠|。故而/);
      expect(out).toContain("叙事的重要依托");
      expect(out).toContain("换个角度看，倘若");
    }
  });

  it("引号与行内代码里的句式示例（「不是……而是……」/`不只……还……`）逐字保留", () => {
    const s =
      "「不是……而是……」等句式清单升级为动作级定义。「不只……还……」从硬禁令降为语境判断。规则说明里以 `不是……而是……` 和 `不只……还……` 作为反例。";
    for (const opts of [OPTS, OPTS_FORCE]) {
      const out = humanize(s, opts);
      expect(out).toContain("「不是……而是……」");
      expect(out).toContain("「不只……还……」");
      expect(out).toContain("`不是……而是……`");
      expect(out).toContain("`不只……还……`");
    }
  });

  it("human-writing 规则稿：纯引语列举/偏正名词短语不成句，括号里的省略号不被整篇限额误改", () => {
    expect(fragmentCanStand("「判断从正面下，不借翻案抬价」「长短句自己会呼吸」。")).toBe(false);
    expect(fragmentFrontCanStand("知乎和论坛里真正耐读的长文")).toBe(false);
    expect(limitPunctuation("甲……乙（以为……其实、从来……无关）丙……", "……", 1, "。")).toBe(
      "甲……乙（以为……其实、从来……无关）丙。",
    );
    const s =
      "新增两段原创示范，「判断从正面下，不借翻案抬价」「长短句自己会呼吸」。绝对禁词中的闭环、打法、想象空间、不丢降为语境判断词。新增警告层，翻案腔变形族（以为……其实、回头才发现、不是A，是B、从来都与……无关、跨句表面／看似等）、三连以上同构排比。修复翻案句正则的三类漏检，跨句「。而是」、换字「倒不如／毋宁」，均判失败。";
    for (const opts of [OPTS, OPTS_FORCE]) {
      const out = humanize(s, opts);
      expect(out).not.toMatch(/原创示范。「判断/);
      expect(out).not.toContain("以为。其实");
      expect(out).not.toContain("从来都与。无关");
      expect(out).not.toContain("干法");
      expect(out).not.toContain("玩法");
      expect(out).toContain("原创示范");
      expect(out).toContain("打法");
      expect(out).toContain("示范");
    }
  });

  it("human-writing 自然成稿：不把「示范/叙事/打法」错换成「表率/讲法/干法」", () => {
    const s =
      "后半部分按文体给出示范，不要把示范里的经历拿去冒充事实。营销打法不是靠话术，而是靠记得住人。";
    for (const opts of [OPTS, OPTS_FORCE]) {
      const out = humanize(s, opts);
      expect(out).not.toContain("表率");
      expect(out).not.toContain("带头");
      expect(out).not.toContain("干法");
      expect(out).not.toContain("玩法");
      expect(out).toContain("示范");
    }
  });

  it("新残句守卫：据此/故而/同时/顶多/在某种程度上/并写明/纯引语", () => {
    expect(fragmentCanStand("据此提取应力应变分布与应变功率谱密度响应曲线。")).toBe(false);
    expect(fragmentCanStand("故而催生了专司危险任务的雇佣兵群体。")).toBe(false);
    expect(fragmentCanStand("同时考察了焊盘直径的影响。")).toBe(false);
    expect(fragmentCanStand("顶多承接琐碎差事。")).toBe(false);
    expect(fragmentCanStand("在某种程度上而言确实通过提升效率实现了目标。")).toBe(false);
    expect(fragmentCanStand("并写明替代动作（判断从正面下，先给判断再给依据）。")).toBe(false);
    expect(fragmentCanStand("三项以上同构排比、给抽象名词配具体动词的抒情借喻、动词名词化。")).toBe(
      false,
    );
    expect(
      fragmentFrontCanStand(
        "也就是说，当供路人歇脚的免费长椅被消费座位成片取代、近七成核心区域划入付费围挡",
      ),
    ).toBe(false);
  });

  it("essay_03 残留收口：「A是B，C是D」并列判断与「即便…亦/仍…」让步复句不腰斩", () => {
    const s =
      "在这类图景中，大城市是大点，小村落是小点，彼此依靠相对安全的道路相连，并借助强者与城防工事自保；普通平民一旦踏出受庇护的据点便难逃一死，故而催生了专司据点外危险任务的雇佣兵与冒险者群体。值得注意的是，据点外的危险程度必须拿捏得恰如其分：一方面，若外部环境极端恶劣至出城即死，本土便无从孕育雇佣兵，即便偶有现身，亦多是高级地图冒险者前来补给招募；另一方面，倘若人类文明已连成一片面，强盛帝国核心区治安稳定，雇佣兵便无用武之地，顶多承接替公爵夫人抓小三之类的琐碎差事，即便存在冒险者公会总部，核心任务仍集中在边远地带。";
    for (const opts of [OPTS, OPTS_FORCE]) {
      const out = humanize(s, opts);
      expect(out).not.toMatch(/大城市是大点。小村落/);
      expect(out).not.toMatch(/雇佣兵。即便偶有现身/);
      expect(out).not.toMatch(/琐碎差事。即便存在/);
    }
  });

  it("规则稿警告列举顿号保留，编号式修订条目不自动拆段", () => {
    const s = "新增统计层，句长变异系数过低警告、连词密度过高警告（阈值依据研究）。";
    expect(relaxDunhao(s, () => 0, 1)).toBe(s);
    const t =
      "第五遍新增「翻案腔变形对照表」，列出七类外衣。新增三项检查。绝对禁词降为语境判断词。\n\n新增模型偏爱抒情词清单。";
    expect(resegmentParagraphsAggressive(t, () => 0, 0.6, [3, 1], true)).toBe(t);
    const t2 =
      "修复翻案句正则的三类漏检，均判失败。新增警告层，翻案腔变形族列入检查。新增统计层，句长变异系数警告。误伤修复，硬化规则不再触发。\n\n新增模型偏爱抒情词清单。";
    expect(resegmentParagraphsAggressive(t2, () => 0, 0.6, [4, 1], true)).toBe(t2);
  });

  it("正式体裁「众所周知」整块删除并压平时代开场，不泄漏口语替身", () => {
    // 2026-12-20 第五轮：C2 实测「众所周知，」→「人们普遍知道，」虽躲过
    // 口语替身，但仍是机械开场；直接删掉后「在这个…的时代里」会暴露成句首，
    // 由 stripEraOpeners 压成「如今，」。锁：无原套话、无书面译词、无口语替身。
    const s =
      "众所周知，在这个瞬息万变的时代里，焦虑似乎成了当代人的标配。然而，真正的成长从来不是一蹴而就的。";
    for (let seed = 1; seed <= 8; seed++) {
      const out = humanize(s, { intensity: 0.6, seed, genre: "main" });
      expect(out).not.toContain("众所周知");
      expect(out).not.toContain("人们普遍知道");
      expect(out).not.toContain("在这个瞬息万变的时代");
      expect(out).toMatch(/如今，焦虑/);
      expect(out).not.toMatch(/大家都知道|谁都知道|明眼人都清楚/);
    }
  });

  it("报告体名词化固定搭配还原：实现稳健/较快增长、进行联合优化", () => {
    const texts = [
      ["综合来看，各项核心指标均实现稳健增长。", /各项核心指标均保持稳健增长/, "实现稳健增长"],
      [
        "受益于下游需求高景气，公司主营业务收入实现较快增长。",
        /主营业务收入保持较快增长/,
        "实现较快增长",
      ],
      [
        "将领域对抗损失与任务损失进行联合优化，从而增强迁移能力。",
        /任务损失联合优化/,
        "进行联合优化",
      ],
    ] as const;
    for (const [input, want, banned] of texts) {
      const out = humanize(input, OPTS);
      expect(out).toMatch(want);
      expect(out).not.toContain(banned);
    }
  });

  it("工作总结黑话「能力建设」改为可落地的「能力培养」", () => {
    const out = humanize("其次是能力建设方面，累计组织内部技术分享会十二场。", {
      intensity: 0.6,
      seed: 20261127,
      genre: "main",
    });
    expect(out).toContain("能力培养");
    expect(out).not.toContain("能力建设");
  });
});

describe("全项目黑盒实测（2026-12-20）：真实效果缺陷回归", () => {
  it("「持续投入/探索/关注/增长/跟进/学习」不再生成「连续+动词」搭配病句", () => {
    const inputs = [
      "企业需要持续投入研发资源。",
      "团队持续探索新的业务模式。",
      "公司持续关注客户体验。",
      "过去三年营收持续增长。",
      "这项工作需要持续跟进。",
      "我们要持续学习新知识。",
    ];
    for (const s of inputs) {
      for (const style of ["plain", "casual"] as const) {
        for (const seed of [1, 7, 20261127]) {
          const out = humanize(s, { intensity: 0.6, style, seed });
          expect(out, `${style}/${seed}: ${out}`).not.toMatch(
            /连续(?:投入|探索|关注|增长|跟进|学习)/,
          );
          if (style === "plain") expect(out).toContain("继续");
        }
      }
      // 学术体保留「持续」原词
      const acad = humanize(s, { intensity: 0.6, style: "academic", seed: 7 });
      expect(acad).toContain("持续");
    }
    // 状态形容词不换成「继续高温」
    const hot = humanize("近期本市持续高温，请做好防暑降温。", {
      intensity: 0.6,
      style: "plain",
      seed: 7,
    });
    expect(hot).toContain("持续高温");
  });

  it("「与此同时」只用「同时」，不再产出指代悬空的「这期间」", () => {
    const s = "与此同时，我们也清醒地认识到工作中仍然存在一些不足。";
    for (let seed = 1; seed <= 12; seed++) {
      const out = humanize(s, { intensity: 0.6, style: "plain", seed });
      expect(out).not.toContain("这期间");
      expect(out).toContain("我们也清醒地认识到工作中仍然存在一些不足");
    }
    expect(humanize(s, { intensity: 0.6, style: "plain", seed: 1 })).toContain("同时");
  });

  it("YAML frontmatter 的 title/date 冒号不把 Markdown 说明文判成对话体", () => {
    const md = [
      "---",
      "title: 接入改造说明",
      "date: 2026-10-18",
      "---",
      "",
      "本次改造要点如下：",
      "",
      "- 首先，需要说明的是，接口层做了全面重构。",
      "- 其次，需要说明的是，监控指标已经补齐。",
      "",
      "总的来说，本次改造风险可控。",
    ].join("\n");
    expect(classifyGenre(md).genre).not.toBe("dialogue");
    for (let seed = 1; seed <= 8; seed++) {
      const out = humanize(md, { intensity: 0.6, style: "plain", seed });
      expect(out, `seed=${seed}\n${out}`).toContain("全面重构");
      expect(out).not.toContain("全重构");
      expect(out).not.toContain("重构嘛");
      expect(out).toContain("title: 接入改造说明");
      expect(out).toContain("date: 2026-10-18");
    }
  });

  it("行政通知：称呼冒号与第X条条款句读不被切开（句数不变）", () => {
    const s =
      "各区县工业和信息化主管部门，各有关单位：现将《合肥市智能制造成熟度评估实施细则》印发给你们，请结合实际认真贯彻落实。第一条　本细则适用于本市行政区域内规模以上制造业企业的智能制造成熟度评估工作。第二条　评估工作应当遵循自愿申报、分级认定、动态管理的原则，评估结果有效期为三年。第三条　市经济和信息化局负责统筹协调，委托第三方机构组建专家库，每批次随机抽取不少于七名专家。第四条　申报单位需提交近三个会计年度的财务审计报告、不少于五个智能化改造场景的说明材料。第五条　本细则自印发之日起三十日后施行，原合经信〔2024〕36 号文件同时废止。";
    const baseline = splitSentences(s).length;
    for (const opts of [OPTS, OPTS_FORCE]) {
      for (let seed = 1; seed <= 8; seed++) {
        const out = humanize(s, { ...opts, seed });
        expect(out, `seed=${seed}\n${out}`).toContain("各有关单位：现将");
        expect(out).not.toContain("各有关单位。");
        for (const k of ["第一条", "第二条", "第三条", "第四条", "第五条"]) {
          expect(out).toContain(k);
        }
        expect(splitSentences(out).length, `seed=${seed}`).toBe(baseline);
      }
    }
  });

  it("判决书：事实和理由：保持冒号，判项句界不被切分", () => {
    const s =
      "某科技公司上诉请求：撤销一审判决，依法改判驳回李某的全部诉讼请求。事实和理由：双方签订的劳动合同约定李某担任算法工程师，试用期为三个月。李某辩称，其在职期间存在加班事实，公司未足额支付加班工资。本院认为，根据《中华人民共和国劳动合同法》第十条、第八十二条之规定，用人单位自用工之日起超过一个月不满一年未与劳动者订立书面劳动合同的，应当向劳动者每月支付二倍的工资。";
    const baseline = splitSentences(s).length;
    for (let seed = 1; seed <= 8; seed++) {
      const out = humanize(s, { ...OPTS_FORCE, seed });
      expect(out, `seed=${seed}\n${out}`).toContain("事实和理由：双方");
      expect(out).not.toContain("事实和理由，");
      expect(out).toContain("试用期为三个月。");
      expect(splitSentences(out).length).toBe(baseline);
    }
  });

  it("操作步骤：第二步内的连续动作不被拆成无编号碎句", () => {
    const s =
      "按照以下步骤完成设备的首次配置：第一步，长按机身右侧的电源键 3 秒，直至指示灯呈蓝色常亮状态。第二步，打开手机端的「智联」App，点击首页右下角的【添加设备】按钮，允许应用获取蓝牙权限。第三步，在可用设备列表中选择「X200-XXXXX」，输入家庭 Wi-Fi 密码后点击【确定】。需要注意的是，若指示灯转为红色闪烁，请同时按住音量键与电源键 8 秒以恢复出厂设置。该操作不会清除云端数据。";
    const baseline = splitSentences(s).length;
    for (let seed = 1; seed <= 8; seed++) {
      const out = humanize(s, { ...OPTS_FORCE, seed });
      expect(out, `seed=${seed}\n${out}`).toContain("第二步，打开手机端的「智联」App，点击首页");
      expect(out).not.toContain("App。点击");
      expect(out).toContain("恢复出厂设置。该操作不会清除云端数据");
      expect(splitSentences(out).length).toBe(baseline);
    }
  });

  it("产品文案：「标准版…，Pro版…，均提供」并列收束不被腰斩", () => {
    const s = "售价方面，标准版定价4999元，Pro版定价6499元，均提供两年质保服务。";
    for (let seed = 1; seed <= 8; seed++) {
      const out = humanize(s, { ...OPTS_FORCE, seed });
      expect(out, `seed=${seed}\n${out}`).not.toMatch(/4999\s*元。\s*Pro/);
      expect(out).toContain("均提供两年质保服务");
    }
  });

  it("「怕包裹淋湿」目的从句不独立成句，作文不出现「怕包裹淋湿。」碎句", () => {
    expect(fragmentCanStand("怕包裹淋湿。")).toBe(false);
    const s =
      "有一次下大雨，爸爸的裤子全湿透了，还笑着把雨衣里的快递小心翼翼地拿出来，怕包裹淋湿。我长大后想当一名医生，这样就能治好爸爸的腰疼。";
    for (let seed = 1; seed <= 8; seed++) {
      const out = humanize(s, { ...OPTS_FORCE, seed });
      expect(out, `seed=${seed}\n${out}`).not.toContain("。怕包裹淋湿");
    }
  });

  it("学术摘要：正式体不产出「还有，本文还…」「特别/格外明显」", () => {
    const s =
      "本文针对低资源场景下的命名实体识别任务，提出了一种基于对抗训练的半监督方法。此外，本文还探讨了标注数据量与模型性能之间的关系，发现对抗训练带来的增益尤为显著。我们在三个公开数据集上进行了充分的实验，实验结果表明，所提方法相较于基线模型在 F1 值上平均提高了 3.2 个百分点。";
    for (let seed = 1; seed <= 12; seed++) {
      const out = humanize(s, { intensity: 0.6, style: "plain", seed, genre: "main" });
      expect(out, `seed=${seed}\n${out}`).not.toContain("还有，本文还");
      expect(out).not.toMatch(/特别明显|格外明显|分外明显/);
      // 句子边界保留：不把「实验，实验结果表明」劈成两句
      expect(out).toContain("进行了充分的实验，实验结果表明");
    }
  });

  it("残句守卫长尾：无主谓语/状语/并列残片不可独立成句", () => {
    const fragments = [
      "可能熟悉这个行业。",
      "敢下判断。",
      "做了点什么。",
      "哪条材料最关键。",
      "通常只是表面现象。",
      "会先处理优先级最高的问题。",
      "解释完之后再说。",
      "采用分层架构的方法。",
      "认知边界（包括感知与推理）、",
      "确保异常问题两小时内响应。",
      "不过情况仍然复杂。",
      "禁止追问时的六百字短答明确为要点。",
      "深度思考能力下降等问题。",
      "风险防控机制。",
      "不服一审判决。",
      "向长期以来关心支持我们的各界人士，表示衷心的感谢", // 切点判定时已剥句末标点
      "以BERT为例",
      "与各位携手共进。",
      "就能解决这个问题。",
      "对于系统性知识建构具有重要作用。",
      "共设车站二十一座。",
      "串联高铁站与中央商务区。",
      "将地表沉降控制在三毫米以内。",
      "发现当标注样本少于五百条时。",
    ];
    for (const f of fragments) {
      expect(fragmentCanStand(f), f).toBe(false);
    }
    // 自带主语/可独立成句的对照仍放行
    expect(fragmentCanStand("我们采用分层架构设计系统。")).toBe(true);
    expect(fragmentCanStand("这种方案通常只是过渡。")).toBe(true);
  });

  it("自问自答语义门控：纯事实句后不硬塞追问，可追问句仍保留装置", () => {
    const plainFactual = [
      "数字化转型能够提高企业的运营效率。",
      "数字化工具可以降低沟通成本。",
      "更多企业开始采用在线协作平台。",
      "员工需要适应新的工作流程。",
      "管理层也要调整考核方式。",
      "这些变化并非一朝一夕能够完成。",
    ];
    const injected = injectSelfQA(plainFactual, () => 0.5, 0.9, "plain", undefined, true);
    expect(injected).toHaveLength(plainFactual.length);
    const claim = [
      "数字化转型能够提高企业的运营效率。",
      "数字化工具可以降低沟通成本。",
      "更多企业开始采用在线协作平台。",
      "真正的难点在于组织能力的同步升级。",
      "管理层也要调整考核方式。",
      "这些变化并非一朝一夕能够完成。",
    ];
    const withQA = injectSelfQA(claim, () => 0.5, 0.9, "plain", undefined, true);
    expect(withQA.length).toBe(claim.length + 1);
    // 端到端：事实陈述稿在高强度下不被注入无前后论证关系的模板追问
    const s =
      "随着人工智能技术的快速发展，越来越多的企业开始关注数字化转型。首先，数字化转型能够有效提升企业的运营效率。其次，它可以帮助企业降低成本并优化资源配置。此外，数字化转型还能够增强企业的市场竞争力。最后，我们应该认识到，数字化转型是一个长期的过程，需要企业持续投入和不断探索。综上所述，数字化转型对于企业的可持续发展具有重要意义。";
    for (const style of ["plain", "casual"] as const) {
      for (let seed = 1; seed <= 10; seed++) {
        const out = humanize(s, { intensity: 0.9, style, seed, enhancementMode: true });
        expect(out, `${style}/${seed}\n${out}`).not.toContain("是不是只有这一种解释");
        expect(out, `${style}/${seed}\n${out}`).not.toMatch(/[？?]/);
      }
    }
  });

  it("第六轮优化：翻案句收成正面陈述、时代开场压平、枚举脚手架删除后不悬空", () => {
    const s =
      "众所周知，在这个瞬息万变的时代里，焦虑似乎成了当代人的标配。首先，我们要建立清晰的认识体系；其次，要把目标拆解成小单元；最后，也是最关键的一点，是要保持耐心。归结起来，成长不是一场百米冲刺，而是一场旷日持久的马拉松。真正的成长从来不是一蹴而就的。";
    for (let seed = 1; seed <= 12; seed++) {
      const out = humanize(s, { intensity: 0.6, style: "plain", seed, genre: "main" });
      expect(out, `seed=${seed}\n${out}`).not.toMatch(/不是[^。！？]{1,30}而是/);
      expect(out, `seed=${seed}\n${out}`).not.toContain("从来不是");
      expect(out, `seed=${seed}\n${out}`).not.toContain("在这个瞬息万变的时代");
      expect(out, `seed=${seed}\n${out}`).not.toMatch(/(^|[。！？])首先[，,]/);
      expect(out, `seed=${seed}\n${out}`).not.toContain("也是最关键");
      expect(out, `seed=${seed}\n${out}`).toContain("最关键的一点，是要保持耐心");
      expect(out, `seed=${seed}\n${out}`).toContain("成长是一场旷日持久的马拉松");
      // 不再靠「是B，而非A」倒装过关：否定假对比和连接词骨架都应消失。
      expect(out, `seed=${seed}\n${out}`).not.toMatch(/而非|而是/);
      // 「百米」是数量事实，只能保留在句尾「而不是」里，不能被删掉。
      expect(out, `seed=${seed}\n${out}`).toContain("百米");
    }
    // 跨段/带 Markdown 前缀的枚举脚手架同样清理
    const md =
      "本次说明：\n\n首先，升级了初始化流程。\n\n```js\nconst a = 1;\n```\n\n其次，调整了重试策略。\n- 最后，补充了监控指标。";
    const outMd = humanize(md, { intensity: 0.6, style: "plain", seed: 7, genre: "main" });
    expect(outMd).toContain("升级了初始化流程");
    expect(outMd).toContain("调整了重试策略");
    expect(outMd).toContain("- 补充了监控指标");
    expect(outMd).not.toMatch(/首先，|其次，|最后，/);
    expect(outMd).toContain("const a = 1;");
  });

  it("第五轮优化：产品并列谓语不切出「支持 100%…」无主残句", () => {
    expect(fragmentCanStand("支持 100% sRGB 色域覆盖。")).toBe(false);
    expect(fragmentCanStand("支持率超过九成。")).toBe(true);
    const s =
      "X200 智能会议终端搭载了 8 核处理器与 12GB 内存，能够在 0.3 秒内完成唤醒响应。机身采用航空级铝合金材质，整机重量仅为 1.28 千克，厚度 15.6 毫米。屏幕方面，该产品配备了一块 14 英寸 2.8K 分辨率的触控屏，支持 100% sRGB 色域覆盖。";
    for (let seed = 1; seed <= 12; seed++) {
      const out = humanize(s, { intensity: 0.6, style: "plain", seed, genre: "main" });
      expect(out, `seed=${seed}\n${out}`).toContain("触控屏，支持 100% sRGB 色域覆盖");
      expect(out, `seed=${seed}\n${out}`).not.toContain("触控屏。支持 100%");
      expect(out, `seed=${seed}\n${out}`).toContain("航空级铝合金材质");
      expect(out, `seed=${seed}\n${out}`).toContain("整机重量仅为 1.28 千克");
    }
  });

  it("第五轮优化：对话体里引号外叙述按叙事处理，不切碎、不加「呢/嘛」", () => {
    const story =
      "雨下了一整夜，林夏坐在窗边，手里捧着一杯早就凉透的茶。\n\n“你真的决定了吗？”电话那头的声音有些迟疑，“那边可不比这边。”\n\n她笑了笑，没有立刻回答。窗外的梧桐叶被雨打得一颤一颤，路灯的光在积水里碎成一片一片。\n\n“决定了。”她说，“有些事不做，会后悔一辈子。”\n\n挂了电话，她终于站起来，把凉茶倒进水池。那一刻，她忽然觉得，原来害怕和勇敢从来不是两种东西。";
    for (let seed = 1; seed <= 12; seed++) {
      for (const opts of [
        { intensity: 0.6, style: "plain" as const, seed },
        { intensity: 0.9, style: "casual" as const, seed, enhancementMode: true },
      ]) {
        const out = humanize(story, opts);
        expect(out, `seed=${seed}\n${out}`).toContain("林夏坐在窗边，手里捧着");
        expect(out, `seed=${seed}\n${out}`).toContain("她忽然觉得，原来害怕和勇敢从来不是两种东西");
        expect(out, `seed=${seed}\n${out}`).not.toMatch(/水池[呢嘛呀]|觉得。原来|东西[呢嘛呀]/);
      }
    }
  });

  it("第五轮优化：招股书「存在一定的坏账风险」不切成无主残句", () => {
    expect(fragmentCanStand("存在一定的坏账风险。")).toBe(false);
    expect(fragmentCanStand("存在多项风险。")).toBe(false);
    const s =
      "报告期末，公司应收账款账面价值为 6.92 亿元，占当期营业收入的比例为 21.18%，存在一定的坏账风险。";
    for (let seed = 1; seed <= 12; seed++) {
      const out = humanize(s, { intensity: 0.6, style: "plain", seed, genre: "main" });
      expect(out, `seed=${seed}\n${out}`).toContain("21.18%，存在一定的坏账风险");
      expect(out, `seed=${seed}\n${out}`).not.toContain("21.18%。存在一定的坏账风险");
    }
  });

  it("语义走样修复：产品方法论/确实是红利/延迟满足不被拆开替换", () => {
    // 真人博客逐句对照可见的三处走样（evidence/peer-corpus-bench-2026-12-20/REPORT.md）：
    //   产品方法论→产品办法、确实是红利→确实是实惠（同段又冒出甜头）、延迟满足→延迟对上
    // 三条都是固定搭配/术语被逐字替换拆开，机器判据（数字/URL/专名）抓不到。
    const cases = [
      {
        s: "我学到的东西大部分都不是产品方法论里写的那些。",
        keep: "产品方法论",
        bad: ["产品办法", "产品路子", "产品门道"],
      },
      {
        s: "工程师背景确实是红利，但用错方向就是陷阱。红利在于我能大致判断成本。",
        keep: "红利",
        bad: ["实惠", "甜头"],
      },
      {
        s: "我用了很久才接受这种延迟满足，也慢慢找到新的判断标准。",
        keep: "延迟满足",
        bad: ["延迟对上"],
      },
      {
        s: "他决定改变自己的心态，学会感恩与满足。",
        keep: "满足",
        bad: ["对上"],
      },
      {
        s: "真正的格局不仅仅体现在职场的成功上，更体现在如何对待他人上。",
        keep: "体现在",
        bad: ["透出在", "显出在", "看得出来在"],
      },
    ];
    for (const { s, keep, bad } of cases) {
      for (let seed = 1; seed <= 12; seed++) {
        const out = humanize(s, { intensity: 0.9, style: "plain", seed });
        expect(out, `seed=${seed} 保留「${keep}」\n${out}`).toContain(keep);
        for (const w of bad) {
          expect(out, `seed=${seed} 不应出现「${w}」\n${out}`).not.toContain(w);
        }
      }
    }
  });

  it("第五轮优化：低收益门控遇到明确套话签名不再原样跳过", () => {
    // 旧行为：短稿书面标记密度低 → 即使含「值得一提的是」也原样退回。
    const product =
      "X200 智能会议终端搭载了 8 核处理器与 12GB 内存，能够在 0.3 秒内完成唤醒响应。值得一提的是，屏幕方面，该产品配备了一块 14 英寸 2.8K 分辨率的触控屏，支持 100% sRGB 色域覆盖。";
    expect(isLowYieldRisk(product)).toBe(false);
    const speech =
      "尊敬的各位来宾：大家上午好！首先，我谨代表主办方向各位表示欢迎。回顾过去五年，大会见证了中国制造的快速发展。展望未来，我们将继续推动开放合作。最后，预祝本次大会取得圆满成功！";
    expect(isLowYieldRisk(speech)).toBe(false);
    // 真正的人写口语样本仍然原样跳过，不扩大改动面
    const humanText =
      "我家楼下那家早餐店开了快十年了。老板娘记得我不吃香菜，每次都是提前给我挑出来。有次我出差一个月没去，回来她问我：上哪儿发财去了？这店能开十年，靠的不是什么营销打法，就是记得住人。";
    expect(isLowYieldRisk(humanText)).toBe(true);
  });
});

describe("竞品 18 例二次扫描：并计划不落句首、三项顿号不破坏", () => {
  it("「并计划」不被切到新句句首", () => {
    expect(fragmentCanStand("并计划在周五配置调整，测试尚未完成。")).toBe(false);
    for (const intensity of [0.3, 0.6, 0.9]) {
      for (let seed = 0; seed < 10; seed++) {
        const out = humanize(
          "我们正在对系统进行全面测试，并计划在周五进行配置调整。测试尚未完成。",
          { intensity, seed },
        );
        expect(out, `${intensity}/${seed}: ${out}`).not.toMatch(/。\s*并计划/);
      }
    }
  });

  it("A、B和C 三项列举的顿号不被改成逗号", () => {
    const src = "它新增导出、搜索和批量重命名。";
    expect(relaxDunhao(src, () => 0, 1)).toBe(src);
    expect(humanize(src, { intensity: 0.9, seed: 20261220 })).not.toContain("导出，搜索");
  });

  it("句首连词接「或稍后」时不被单独删成残句", () => {
    const src = "大马士革以其生产的优质纸张长期闻名于欧洲。与此同时或稍后，埃及也建立了造纸业。";
    expect(dropLeadingConnectives(src, () => 0, 1)).toContain("。与此同时或稍后，埃及");
    // 正常句首过渡词（后接逗号）仍按原逻辑删除
    expect(dropLeadingConnectives("第一句。与此同时，埃及也建立了造纸业。", () => 0, 1)).toBe(
      "第一句。埃及也建立了造纸业。",
    );
  });

  it("围栏代码块内的短句不被残句合并改标点", () => {
    const block = "```text\n保留原有主张强度、证据边界、负结果和引用。只给修改稿。\n……\n```";
    expect(fixOrphanConnectiveLeads(block)).toBe(block);
  });

  it("句尾剥「是啊」时前邻逗号改句号不产出双句号", () => {
    const s = "让朋友豁然开朗，是啊。我们每个人为名利奔忙，难得开心。";
    expect(capParticleSentenceDensity(s, 0)).toBe(
      "让朋友豁然开朗。我们每个人为名利奔忙，难得开心。",
    );
  });

  it("全类型压测：句子不以并/并且/而且/以及/或开头（或许/或者除外）", () => {
    for (const s of [
      "这可能意味着设定边界，寻找方法来缓解压力，并找到您可以依靠的人。",
      "这可能意味着设定边界，寻找方法来缓解压力，并给予适当的建议和支持。",
      "针对学生、老年人等群体的优惠票制，以及基于社会福利政策的免费乘车措施，在许多国家制度化。",
    ]) {
      for (let seed = 0; seed < 10; seed++) {
        const out = humanize(s, { intensity: 0.6, seed });
        expect(out, `seed=${seed}: ${out}`).not.toMatch(
          /[。！？]\s*(?:并|并且|而且|以及|或)(?!，)/,
        );
      }
    }
  });

  it("多阶段全文收口不改写围栏代码块（语气词/破折号/搭配/增强模式换行）", () => {
    const blocks = [
      "```text\n第一段第一句。呵。。诶诶。。对哦。。\n原文：气息——像是旧书。\n产出：借在大规模语料上拔高了下游表现。\n针对性示例。\n```",
      "```bash\n# 3. 与基线对比 / 复核归档\npython compare.py \\\n  report.json \\\n  baseline.json\n```",
    ];
    const doc = [
      "正文第一段说点事情。",
      "",
      blocks[0],
      "",
      "正文第二段还有一处——破折号，以及另一处——破折号，另外——第三处。",
      "",
      blocks[1],
    ].join("\n");
    const cfgs = [
      { intensity: 0.6, style: "plain" as const, seed: 20261220 },
      { intensity: 0.9, style: "casual" as const, seed: 0 },
      { intensity: 0.9, style: "plain" as const, seed: 20261220, enhancementMode: true },
    ];
    for (const cfg of cfgs) {
      const out = humanize(doc, cfg);
      for (const block of blocks) {
        expect(out, `${cfg.style}/${cfg.intensity}: ${out}`).toContain(block);
      }
    }
  });

  it("整篇收口不改写 YAML frontmatter（破折号/词表均不生效）", () => {
    const fm = [
      "---",
      "name: demo-skill",
      "description_zh: 趣AI味 QuAiWei（简体中文去 AI 味）——本地离线引擎，纳入矩阵。",
      "description_en: Remove AI-sounding Chinese prose — offline deterministic engine.",
      "---",
    ].join("\n");
    const doc = `${fm}\n\n正文第一处——破折号，另外——第二处，还有——第三处破折号需要收口。\n`;
    for (const cfg of [
      { intensity: 0.6, style: "plain" as const, seed: 20261220 },
      { intensity: 0.9, style: "plain" as const, seed: 20261220, enhancementMode: true },
    ]) {
      const out = humanize(doc, cfg);
      expect(out.startsWith(fm), `${cfg.intensity}: ${out.slice(0, 220)}`).toBe(true);
    }
  });

  it("Markdown 边界形态：引用内围栏、缩进代码块、BOM frontmatter、CRLF 统一行尾", () => {
    const cfgs = [
      { intensity: 0.6, style: "plain" as const, seed: 20261220 },
      { intensity: 0.9, style: "plain" as const, seed: 20261220, enhancementMode: true },
      { intensity: 0.9, style: "casual" as const, seed: 0 },
    ];
    const quoteBlock = "> ```js\n> const x = a ?? b; // 此外，气息——旧书\n> ```\n> 引用正文。";
    const quoteDoc = `正文第一段——破折号一，另外——破折号二。\n\n${quoteBlock}`;
    const indentedBlock =
      "    # 此外，需要说明的是\n    const x = a ?? b; // 气息——像是旧书\n    这是一行中文注释——带破折号，针对性很强。";
    const indentDoc = `正文第一段——破折号一，另外——破折号二。\n\n${indentedBlock}\n\n结尾正文。`;
    const fm = "---\ntitle: 项目——周报\ndescription: 此外——说明——测试\n---";
    const bomDoc = `\uFEFF${fm}\n\n正文——第一处，另外——第二处。`;
    const crlfDoc =
      "---\r\ntitle: 项目——周报\r\n---\r\n\r\n正文——第一处，另外——第二处。\r\n\r\n~~~js\r\nconst x = a ?? b; // 气息——像旧书\r\n~~~";
    const comment =
      "<!-- 注释：此外，需要说明的是，气息——像是旧书。\n\n第二行——别动，针对性示例。 -->";
    const commentDoc = `正文第一段——破折号一，另外——破折号二。\n\n${comment}\n\n结尾正文。`;
    for (const cfg of cfgs) {
      const qOut = humanize(quoteDoc, cfg);
      expect(qOut, `${cfg.style}/${cfg.intensity}: ${qOut}`).toContain(quoteBlock);
      const iOut = humanize(indentDoc, cfg);
      expect(iOut, `${cfg.style}/${cfg.intensity}: ${iOut}`).toContain(indentedBlock);
      const cmOut = humanize(commentDoc, cfg);
      expect(cmOut, `${cfg.style}/${cfg.intensity}: ${cmOut}`).toContain(comment);
      const bOut = humanize(bomDoc, cfg);
      expect(
        bOut.startsWith(`\uFEFF${fm}`),
        `${cfg.style}/${cfg.intensity}: ${bOut.slice(0, 120)}`,
      ).toBe(true);
      const cOut = humanize(crlfDoc, cfg);
      // 2026-12-24：保留输入换行风格（structure 夹具要求 frontmatter/代码块字节级一致）。
      expect(cOut.includes("\r\n"), `${cfg.style}/${cfg.intensity}`).toBe(true);
      expect(cOut).not.toMatch(/[^\r]\n/);
      expect(cOut).toContain("---\r\ntitle: 项目——周报\r\n---");
      expect(cOut).toContain("~~~js\r\nconst x = a ?? b; // 气息——像旧书\r\n~~~");
    }
  });

  it("LaTeX / Markdown 数学公式与引用保护：\\text{中文}、多行环境、括号公式、引用空格与货币不误判", () => {
    const cfgs = [
      { intensity: 0.6, style: "plain" as const, seed: 20261220 },
      { intensity: 0.9, style: "plain" as const, seed: 20261220, enhancementMode: true },
      { intensity: 0.9, style: "academic" as const, seed: 0 },
      {
        intensity: 0.8,
        style: "plain" as const,
        seed: 20261220,
        sentenceBoundary: "preserve" as const,
      },
    ];
    const inline =
      "实验表明 $\\text{此外，需要说明的是，气息——像是旧书，针对性很强}$ 这一项应当保留。";
    const inlineMath = "$\\text{此外，需要说明的是，气息——像是旧书，针对性很强}$";
    const displayMath = "$$\n\\text{此外，需要说明的是，气息——像是旧书} + x_i = 1\n$$";
    const displayDoc = `公式如下：\n\n${displayMath}\n\n此外，正文需要改写——内容说明。`;
    const envBlock = "\\begin{equation}\n\\text{此外，气息——旧书} = x_i\n\\end{equation}";
    const envDoc = `由 ${envBlock} 可知结论，此外正文说明。`;
    const bracketMath = "\\[\\text{此外，气息——旧书} + x_i = 1\\]";
    const bareLatex = "\\text{此外，需要说明的是，气息——像是旧书}";
    const citation = "[@smith2020; @lee2021]";
    const citationDoc = `已有研究指出了该问题 ${citation}，并给出证据 [1-3]。此外，参见文献 [4,5]。`;
    const currency = "这本书价格是 $5 and $10 之间的差别，另外预算 $100 左右，此外还有——说明。";
    const nestedMath = "\\begin{equation}\n\\(x\\) $y$ \\text{此外}\n\\end{equation}";
    const quotedMath = "他说“公式 $x_i = 1$ 很重要”，此外——正文说明。";
    expect(mathSpans("").length).toBe(0);
    expect(mathSpans(currency).length).toBe(0);
    expect(mathSpans("$5$").length).toBe(0);
    expect(mathSpans("$5-6$").length).toBe(0);
    expect(mathSpans("$x$").length).toBe(1);
    expect(mathSpans(inlineMath).length).toBe(1);
    expect(mathSpans(displayMath).length).toBe(1);
    expect(mathSpans(envBlock).length).toBe(1);
    expect(mathSpans(bareLatex).length).toBe(1);
    expect(mathSpans(nestedMath).length).toBe(1);
    expect(mathSpans(quotedMath).length).toBe(1);
    for (const cfg of cfgs) {
      const tag = `${cfg.style}/${cfg.intensity}/${cfg.sentenceBoundary ?? "normal"}`;
      const iOut = humanize(inline, cfg);
      expect(iOut, `${tag}: ${iOut}`).toContain(inlineMath);
      const dOut = humanize(displayDoc, cfg);
      expect(dOut, `${tag}: ${dOut}`).toContain(displayMath);
      const eOut = humanize(envDoc, cfg);
      expect(eOut, `${tag}: ${eOut}`).toContain(envBlock);
      expect(eOut, `${tag}: ${eOut}`).not.toContain("\\begin{equation}\n\n");
      const bOut = humanize(`正文——说明一，另外——说明二。\n\n${bracketMath}`, cfg);
      expect(bOut, `${tag}: ${bOut}`).toContain(bracketMath);
      const lOut = humanize(`公式中的中文说明 ${bareLatex} 不应被改写。`, cfg);
      expect(lOut, `${tag}: ${lOut}`).toContain(bareLatex);
      const citeOut = humanize(citationDoc, cfg);
      expect(citeOut, `${tag}: ${citeOut}`).toContain(citation);
      const nOut = humanize(nestedMath, cfg);
      expect(nOut, `${tag}: ${nOut}`).toContain(nestedMath);
      const qmOut = humanize(quotedMath, cfg);
      expect(qmOut, `${tag}: ${qmOut}`).toContain("“公式 $x_i = 1$ 很重要”");
      const cOut = humanize(currency, cfg);
      expect(cOut, `${tag}: ${cOut}`).toContain("$5 and $10");
    }
  });

  it("书名号内的冒号（全角/半角）不被 relaxColon 改写（2026-12-20 真人语料实测）", () => {
    const title = "《蠶絲：錢學森傳》";
    const halfTitle = "《甲:乙》";
    const s = `张纯如在${title}中表明，经查阅档案，相关记录保存在第3卷第12页，另有${halfTitle}可供参考。`;
    const cfgs = [
      { intensity: 0.6, style: "plain" as const, seed: 20261220 },
      { intensity: 0.9, style: "plain" as const, seed: 20261220, enhancementMode: true },
      { intensity: 0.9, style: "academic" as const, seed: 0 },
    ];
    for (const cfg of cfgs) {
      for (let seed = 1; seed <= 8; seed++) {
        const out = humanize(s, { ...cfg, seed });
        expect(out, `${cfg.style}/${cfg.intensity}/seed=${seed}: ${out}`).toContain(title);
        expect(out, `${cfg.style}/${cfg.intensity}/seed=${seed}: ${out}`).toContain(halfTitle);
      }
    }
  });
});
