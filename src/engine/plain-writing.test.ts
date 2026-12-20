import { afterEach, describe, expect, it } from "vitest";
import { humanize, fragmentCanStand } from "./humanize";
import { relaxDunhao } from "./shuffle/primitives";
import { relaxLe } from "./humanize-replace";
import { fragmentFrontCanStand } from "./humanize-primitives";
import { explainChanges } from "./explain";
import { condensePlain, outsideProtected } from "./plain-writing";
import { collapseIssues } from "./humanize-metrics";
import { humanizeBestOf } from "./humanize-bestof";
import { clearProtectedTerms, setProtectedTerms } from "./term-protect";

afterEach(() => clearProtectedTerms());

describe("否定和统计表述", () => {
  it.each(["纸的质量也没有增加。", "厂房产能尚未提高。", "去年以来，成本并未降低。"])(
    "否定条件下不补完成态 %s",
    (input) => {
      expect(relaxLe(input, () => 0, 1)).toBe(input);
    },
  );
  it("同句其他分句的否定不影响已完成的谓语", () => {
    expect(relaxLe("客流没有增加，收入增加。", () => 0, 1)).toBe("客流没有增加，收入增加了。");
  });
  it("否定/让步句里的「已经完成」不补「了」", () => {
    const input = "审阅完成不代表迁移已经完成。";
    expect(relaxLe(input, () => 0, 1)).toBe(input);
  });
  it("统计学的显著不能替换为明显", () => {
    for (const seed of [2, 17, 31, 71, 109]) {
      expect(
        humanize("研究未发现组间存在显著差异。", { seed, intensity: 0.9, style: "academic" }),
      ).toContain("显著差异");
    }
  });
});

describe("切句与并列关系", () => {
  it.each([
    "为更好地了解使用情况",
    "为进一步探究两组的差异",
    "店主接着又说",
    "负责人随后解释说",
    "我们采用了分组比较的方式",
  ])("保留目的、引语和方法的引导部分 %s", (front) => {
    expect(fragmentFrontCanStand(front)).toBe(false);
  });
  it.each([
    "通知里还提到",
    "临走时她才想起来",
    "三、如维修未能按期完成",
    "二、如因天气原因无法开放",
  ])("引述内容与条件不能单独断开 %s", (front) => {
    expect(fragmentFrontCanStand(front)).toBe(false);
  });
  it.each(["为此", "为考察这一关系", "为核实相关材料"])("不把目的短语单独成句 %s", (front) => {
    expect(fragmentFrontCanStand(front)).toBe(false);
  });
  it("「以及」前的并列项不重复添加连接词", () => {
    const input = "还取决于桌子有多高、椅子有多宽，以及上面放着什么。";
    expect(relaxDunhao(input, () => 0, 1)).toBe(input);
  });
  it("因果判断的结论与前提保持连贯", () => {
    expect(fragmentCanStand("不能据此推断因果关系")).toBe(false);
  });
});

describe("共用主语的分句", () => {
  it("动作与紧接的见闻不拆分", () =>
    expect(fragmentCanStand("正好看见树上有一只小鸟")).toBe(false));
  it("方法和分析动作合在一起", () =>
    expect(condensePlain("本研究采用了分组比较的方式，分析了答题情况。", 0.6)).toBe(
      "本研究通过分组比较分析了答题情况。",
    ));
  it.each([
    "需要在下周提交材料",
    "可随时联系服务中心",
    "能够准确识别不同的图形",
    "能和同事解释原因",
    "并通过现场讨论确定方案",
    "对两种材料进行了比较",
    "可为社区提供支持",
    "可以选择下周寄回",
    "确认本月的交付时间",
    "确认本次工作重点为资料整理、文件归档及设备清点",
  ])("不把后半句独立成句 %s", (clause) => {
    expect(fragmentCanStand(clause)).toBe(false);
  });
  it.each([
    "可我还是想试一次",
    "可是时间已经不够了",
    "能源价格在今年有所回落",
    "需要说明的是，样本量仍然很小",
  ])("不误拦转折、名词和提示 %s", (clause) => {
    expect(fragmentCanStand(clause)).toBe(true);
  });
  it.each(["二层、三层连廊完成施工。", "第2组、第3组成员今天到岗。", "请在6月、7月核对库存。"])(
    "同类编号保留顿号 %s",
    (input) => {
      for (const draw of [0, 0.5, 0.9]) expect(relaxDunhao(input, () => draw, 1)).toBe(input);
    },
  );
  it("前置谓语后面的并列宾语保留顿号", () => {
    const input = "交通治理需要社区、学校和家长共同参与。";
    expect(relaxDunhao(input, () => 0, 1)).toBe(input);
  });
});
const edit = (text: string, intensity = 0.6, seed = 2) =>
  humanize(text, { style: "plain", seed, intensity });
describe("工作稿的直接表达", () => {
  it.each([
    ["明天我们将对采购清单进行核对。", "将核对采购清单"],
    ["仓库对上周退回的包裹进行了逐一检查。", "逐一检查了上周退回的包裹"],
    ["教研组就期末试卷的评分标准展开了讨论。", "讨论了期末试卷的评分标准"],
    ["我们对图书馆借阅记录进行了统计。", "统计了图书馆借阅记录"],
    ["您可以通过扫描门口的二维码来查询场次。", "可以扫描门口的二维码查询场次"],
    ["本次座谈的主要目的是为了听取学生意见。", "主要目的是听取学生意见"],
    ["截至目前为止，累计运出 12 箱。", "截至目前，"],
    ["出发推迟的主要原因是由于大雾。", "主要原因是大雾"],
    ["在填写申请表的过程中，请注明收件地址。", "填写申请表时，"],
  ])("缩短冗余但保留内容 %s", (input, part) => {
    expect(edit(input)).toContain(part);
  });
  it("主语以团队结尾时可以精简，词表不破坏介词搭配", () => {
    expect(edit("运营团队对退款申请进行了逐一核对。")).toBe("运营团队逐一核对了退款申请。");
    for (const seed of [1, 3, 7, 42]) {
      expect(edit("通过对需求进行深入分析，我们找到了原因。", 0.9, seed)).toMatch(
        /^通过深入分析需求，/,
      );
    }
  });

  it("零强度不改，低档不做动宾换序", () => {
    const s = "项目组对所有设备进行了逐项检查。";
    expect(edit(s, 0)).toBe(s);
    expect(edit(s, 0.3)).toContain("对所有设备进行了");
    expect(edit(s, 0.6)).toContain("逐项检查了所有设备");
  });
  it("否定、标题、原话、代码和指定术语不被精简", () => {
    setProtectedTerms(["对原始数据进行分析"]);
    for (const t of [
      "检查员并未对原始单据进行核对。",
      "我们将对原始数据进行分析。",
      "请看《主要目的是为了什么》一书。",
      "主持人说：“截至目前为止，我没有收到答复。”",
      "项目名称是“订单分析系统”。请勿修改表头。",
      "这次谈话的目的不是为了推卸责任。",
      "请原样保留 `截至目前为止` 这个字段。",
    ]) {
      expect(edit(t, 1)).toBe(t);
    }
  });
  it("平实与学术文风保留研究来源、支撑类别与程度", () => {
    const t =
      "关于睡眠时长的研究表明，两者存在关联。资料为后续研究提供了重要支撑。实地调查发挥着不可替代的作用。";
    for (const style of ["plain", "academic"] as const) {
      const result = humanize(t, { style, intensity: 1, seed: 13 });
      expect(result).toContain("研究表明");
      expect(result).toContain("重要支撑");
      expect(result).toContain("不可替代");
      expect(result).not.toMatch(/顶用|撑了腰|兜了底|这事儿|聊到/);
    }
  });
  it("不在引出数据和紧接动作的地方强行断开", () => {
    for (const seed of [2, 17, 31, 71, 109]) {
      const r = humanizeBestOf(
        "从调查结果中可以看出，受访者中有 31 人选择了步行。我们将对余下的记录进行核对，并在下周公布结果。",
        { seed, intensity: 0.9, candidates: 8, style: "plain" },
      );
      expect(r.text).not.toMatch(/(?:看出|显示|表明)。|。并?在下周/);
      expect(r.text).toContain("31");
    }
  });
  it("列举不会凭空加口头过渡语", () => {
    for (const seed of [1, 17, 37, 71, 101]) {
      const t = edit(
        "首先，我们要确定会议日期。其次，需要统计人数。最后，办公室会发出通知。",
        0.9,
        seed,
      );
      expect(t).not.toMatch(/^(?:再者|同时|其次|接着)|先说一个|最后说一句|收个尾/);
    }
  });
});

describe("改写边界", () => {
  it.each([
    "她刚刚校对完稿件进行了检查。",
    "我们没有对库存差异进行核对。",
    "请勿对报销材料进行分类。",
    "请对《管理条例》进行核对。",
    "他反对这份申请进行复核。",
    "我就这个月的业绩在会上展开了讨论。",
    "各组将先对数据进行整理、分类和统计。",
    "用户不能通过输入手机号来查询别人的订单。",
    "我们需要对材料是否齐全进行检查。",
    "请对订单进行检查并记录结果。",
    "我们同意就这份提案进行讨论。",
    "对照组进行了统计。",
  ])("避免孤立替换 %s", (input) => {
    expect(condensePlain(input, 0.9)).toBe(input);
    expect(edit(input, 1)).toBe(input);
  });
  it("标出能精确复现的精简，手改后不冒充确定归因", () => {
    const input = "我们对清单进行了核对。";
    expect(explainChanges(input, "我们核对了清单。")).toMatchObject([
      { kind: "condense", certain: true },
    ]);
    expect(explainChanges(input, "我们检查了清单。").some((x) => x.kind === "condense")).toBe(
      false,
    );
  });
  it("仅放行已知尾词，不放过删掉实义谓语", () => {
    expect(collapseIssues("截至目前为止，已登记。", "截至目前，已登记。")).toEqual([]);
    expect(collapseIssues("做好场馆的日常维护工作。", "做好场馆的日常维护。")).toEqual([]);
    expect(collapseIssues("截至目前完成复核。", "截至目前。")).not.toEqual([]);
    expect(collapseIssues("做好场馆的日常维护工作需三人。", "做好场馆的日常维护。")).not.toEqual(
      [],
    );
  });
  it("相邻或重叠的保护区不影响其他分句", () => {
    setProtectedTerms(["采购清单", "清单复核"]);
    const b = "截至目前为止，需对采购清单复核结果进行检查。主要目的是为了确保准确。";
    expect(condensePlain(b, 0.9)).toBe(
      "截至目前，需对采购清单复核结果进行检查。主要目的是确保准确。",
    );
    expect(outsideProtected("《截至目前为止》", () => "_")).toBe("《截至目前为止》");
  });
  it("强度与时态有区别，保留原本已经明确的完成状态", () => {
    expect(condensePlain("我们将对仓库进行检查。", 0.6)).toBe("我们将检查仓库。");
    expect(condensePlain("我们对仓库进行了检查。", 0.6)).toBe("我们检查了仓库。");
    expect(condensePlain("要做好机房的日常维护工作。", 0.6)).toContain("工作");
    expect(condensePlain("要做好机房的日常维护工作。", 0.9)).toBe("要做好机房的日常维护。");
  });
});

describe("正式函件和报告的语气", () => {
  it.each([
    "李教授：\n\n您好！我是您的学生。\n\n请您帮助解决这项问题。期待您的回复。",
    "陈女士您好：\n我们随信附上最终解决方案。烦请查收。",
    "主题：请协助确认发货时间\n\n计划下周解决缺货问题，感谢支持。",
    "客户服务专项整改情况汇报\n\n目前已落实整改要求，现附上解决方案。",
    "摘要：本轮测试采用时延优化方案，研究表明，这一方法不仅能缩短等待时间，还能减少排队人数。",
  ])("不会因冒号或短句在书面稿里加口语 %s", (text) => {
    for (const seed of [1, 2, 7, 17, 31, 109, 321]) {
      const out = humanize(text, { seed, intensity: 0.9, style: "plain", genre: "dialogue" });
      expect(out).not.toMatch(/搞定|调好|办妥|不光|[呢吧呀嘛呗哦哈][。！？]/);
    }
  });
  it.each([
    "11月20日早晨7点半",
    "本周（10月14日—10月18日）",
    "2024年3月12日上午9时35分",
    "3月12日上午9时30分",
    "2024年12月24日凌晨",
  ])("时间短语不单独成句 %s", (time) => {
    const input = time + "，工作人员排查设备故障，并在现场完整记录了检修结果。";
    for (const seed of [2, 17, 109]) expect(edit(input, 0.9, seed)).not.toContain(time + "。");
  });
  it("列举要求保留编号，来信中的条件不能和主句分开", () => {
    const t =
      "尊敬的客服人员：\n您好！\n我提出以下要求：一、核对材料；二、说明原因；三、退回差额；四、告知处理结果。如问题仍得不到解决，我会继续联系贵处。";
    for (const seed of [2, 17, 109]) {
      const o = edit(t, 0.9, seed);
      expect(o).toMatch(/一、.*二、.*三、.*四、/s);
      expect(o).toContain("如问题仍得不到解决，");
    }
  });
});
