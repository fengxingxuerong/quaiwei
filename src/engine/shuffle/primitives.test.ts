/**
 * primitives.test.ts —— 机械扰动层原语（shuffle/primitives.ts）的行级补测。
 *
 * 2026-10-05 全面优化验证轮：该文件此前 87.2% 行 / 75.7% 分支，未覆盖 16 行。
 * 本文件按未覆盖行号逐条打点：47（relaxColon 半角分支）、54（relaxQuotes）、
 * 69/75（splitOnConnectors 两组连接词）、202（varyParagraphs 单换行早退）、
 * 208-211（双短段合并）、214-219（长段对拆）。
 *
 * 第 42 行是**死分支**，任何测试都覆盖不到，原因写在 relaxColon 的用例注释里。
 */
import { describe, it, expect } from "vitest";
import {
  relaxColon,
  relaxDunhao,
  relaxEmDash,
  relaxQuotes,
  limitPunctuation,
  splitOnConnectors,
  varyParagraphs,
  injectHalfWidth,
} from "./primitives.ts";

/** 全 0：门限必过、下标必取 0 */
const rng0 = (): number => 0;

describe("relaxEmDash（破折号松弛）：绝不产出句末句号", () => {
  // v0.9.85：破折号是句内标点，原先候选含「。」，会把
  // 「形式灵活的新文体——“杂文”」劈成「形式灵活的新文体。“杂文”」无谓语悬空片段。
  // 21 篇真人语料误伤探针 27 条截断残留里 17 条原文带 ——，见
  // evidence/human-corpus-fidelity-2026-11-07/。
  const src = "形式灵活的新文体——“杂文”，并将之发扬光大";
  it("p=0 原样保留破折号", () => {
    expect(relaxEmDash(src, rng0, 0)).toBe(src);
  });
  it("三个候选分支都不产生「。」", () => {
    for (const r of [() => 0, () => 0.5, () => 0.99]) {
      expect(relaxEmDash(src, r, 1)).not.toContain("。");
    }
  });
  it("中间槽（原「。」）现在给「，」，句子不被劈开", () => {
    expect(relaxEmDash(src, () => 0.5, 1)).toBe("形式灵活的新文体，“杂文”，并将之发扬光大");
  });
  it("书名号内的破折号原样保留（作品名/条款号保真，2026-12-20）", () => {
    const t = "秋石在《追寻历史的真相——毛泽东与鲁迅》一书中认为周海婴所记多处不确";
    for (const r of [() => 0, () => 0.5, () => 0.99]) {
      const out = relaxEmDash(t, r, 1);
      expect(out).toContain("《追寻历史的真相——毛泽东与鲁迅》");
      expect(out).not.toContain("真相，毛泽东");
    }
    // 书名号外的破折号仍照常松弛（p=1 时必改）
    const mixed = "他说——你看《甲——乙》这本书";
    const out = relaxEmDash(mixed, () => 0.5, 1);
    expect(out).toContain("《甲——乙》");
    expect(out).toContain("他说，");
  });
  it("逗号后的破折号松弛不产出双逗号", () => {
    const t = "自己的精神是不会苦的，——因为都能变出合式的态度来。";
    expect(relaxEmDash(t, rng0, 1)).toBe("自己的精神是不会苦的，因为都能变出合式的态度来。");
    expect(relaxEmDash(t, () => 0.5, 1)).not.toContain("，，");
  });
  it("围栏代码块与行内代码内的省略号不参与整篇标点限额替换", () => {
    const t =
      "正文……第一处。第二处……说明。\n\n```text\n写作样本：……\n目标文本：……\n```\n\n行内 `……` 也保留。";
    const out = limitPunctuation(t, "……", 1, "。");
    expect(out).toContain("正文……第一处");
    expect(out).toContain("第二处。说明");
    expect(out).toContain("写作样本：……\n目标文本：……");
    expect(out).toContain("`……`");
  });
  it("破折号超限收口遇到前邻逗号时不产出双逗号", () => {
    expect(limitPunctuation("第一处——说明。第二处，——说明。", "——", 1, "，")).toBe(
      "第一处——说明。第二处，说明。",
    );
  });
  it("省略号超限收口遇到句末问号/叹号时不补句号", () => {
    expect(limitPunctuation("第一处……说明。这社会能和谐吗？……", "……", 1, "。")).toBe(
      "第一处……说明。这社会能和谐吗？",
    );
    expect(limitPunctuation("第一处……说明。真不容易啊！……", "……", 1, "。")).toBe(
      "第一处……说明。真不容易啊！",
    );
  });
  it("书名号内的破折号不占整篇限额，书外第三处照常收口", () => {
    const t = "第一处——说明。《甲——乙》保留了书名内破折号。第二处——说明。";
    expect(limitPunctuation(t, "——", 1, "，")).toBe(
      "第一处——说明。《甲——乙》保留了书名内破折号。第二处，说明。",
    );
  });
});

describe("relaxColon（冒号放松）", () => {
  it("全角冒号：p=1 替换为「，」，p=0 原样", () => {
    expect(relaxColon("他说：继续吧", rng0, 1)).toBe("他说，继续吧");
    expect(relaxColon("他说：继续吧", rng0, 0)).toBe("他说：继续吧");
  });

  // 未覆盖行 47：半角 `:` 的那条 replace 回调（全角那条此前已被覆盖）
  it("半角冒号：CJK:CJK 才替换，两侧不是 CJK 则不动", () => {
    expect(relaxColon("他说:接着干", rng0, 1)).toBe("他说，接着干");
    expect(relaxColon("他说:接着干", rng0, 0)).toBe("他说:接着干");
    expect(relaxColon("key: value", rng0, 1)).toBe("key: value"); // 前置不是 CJK
  });

  // 死分支说明（源码 41-42 行，**不可覆盖**）：
  // replace 回调的 offset 是匹配起点（pre 那个字的下标），所以 `text[offset+1]`
  // 恒等于全角冒号本身，`if (next === '"' …)` 永假；而且正则前瞻 (?=[一-龥])
  // 早就把紧跟引号的情形排除在匹配之外了——两道都不成立，属双重死代码。
  // 这里用引号场景断言「由前瞻兜住、整段不匹配」，是该设计意图目前唯一可观测的面。
  it("引号紧跟冒号的场景由前瞻兜住（源码 41-42 死分支的可观测面）", () => {
    expect(relaxColon("他说：“开始吧”", rng0, 1)).toBe("他说：“开始吧”");
  });

  it("书名号内的全角/半角冒号原样保留，书名号外照常松弛（2026-12-20 语料实测）", () => {
    const t = "张纯如在《蠶絲：錢學森傳》中表明，另有《甲:乙》一书。";
    const out = relaxColon(t, rng0, 1);
    expect(out).toContain("《蠶絲：錢學森傳》");
    expect(out).toContain("《甲:乙》");
    expect(relaxColon("他说：继续吧《甲：乙》", rng0, 1)).toBe("他说，继续吧《甲：乙》");
    expect(relaxColon("他说:继续吧《甲:乙》", rng0, 1)).toBe("他说，继续吧《甲:乙》");
  });
});

describe("relaxQuotes（引号放松）", () => {
  // 未覆盖行 54：`rng() < p ? inner : _m` 这一支
  it("p=1 且门限通过 → 去掉引号只留内文", () => {
    expect(relaxQuotes("他讲“内容在这里”后面", rng0, 1)).toBe("他讲内容在这里后面");
  });

  it("p=0 → 引号原样保留", () => {
    expect(relaxQuotes("他讲“内容在这里”后面", rng0, 0)).toBe("他讲“内容在这里”后面");
  });
});

describe("splitOnConnectors（连接词断句）", () => {
  it("使得是谓语，不能把名词主语切成孤句", () => {
    expect(splitOnConnectors("这套方案使得效率提升明显", rng0, 1)).toBe("这套方案使得效率提升明显");
  });

  it("p=0 → 连接词原样", () => {
    expect(splitOnConnectors("经过讨论这样一来大家就明白了", rng0, 0)).toBe(
      "经过讨论这样一来大家就明白了",
    );
  });

  // 未覆盖行 75：「这样一来/在此基础上/与此同时/正因如此」→ 「。」+ 原词保留
  it("这样一来：断成句但保留连接词本身", () => {
    expect(splitOnConnectors("经过讨论这样一来大家就明白了", rng0, 1)).toBe(
      "经过讨论。这样一来大家就明白了",
    );
  });

  it("与此同时：同样断句且原词保留", () => {
    expect(splitOnConnectors("双方僵持了很久与此同时局面转好", rng0, 1)).toBe(
      "双方僵持了很久。与此同时局面转好",
    );
  });

  it("连接词前是名词性主语时不许断成孤句", () => {
    expect(splitOnConnectors("部分小微商户这样一来调整了当日进货与备货节奏", rng0, 1)).toBe(
      "部分小微商户这样一来调整了当日进货与备货节奏",
    );
  });
});

/**
 * relaxDunhao（顿号放松）的编号守卫
 *
 * 两条守卫、两个版本，都出自真实案例实测：
 * · v0.9.34 枚举守卫：紧邻最后一个顿号的前一段若是**纯编号**（「一、二、三、
 *   四四个季度」），这个顿号是枚举序列标记，换掉出「二以及完善制度体系」畸形。
 * · v0.9.51 法条守卫（续）：C17 判决书「第十条、第八十二条之规定」被换成
 *   「第十条，第八十二条之规定」5/13 seed，A/B 证明与体裁无关（auto/forced-main
 *   均 4/12）⇒ 守卫必须认「第X条」。
 *   ⚠️ 首版写成「prevSeg **是**编号」（全串 ^…$ 锚定）不生效——artifacts/
 *   _probe-dunhao-debug.ts 实测 run 是「人民共和国劳动合同法》第十条、第八十二条
 *   之规定」（书名号长名词也在字符类里），prevSeg 是整条左段。改为只锚 `$`
 *   （左段**以**编号结尾）后才生效：「……》第十条」命中、
 *   「加强制度建设」不命中（普通并列照换，守卫不过宽）。
 *
 * 断言纪律：守卫不能过宽——普通并列必须照换（用 rng0 钉死确定性输出），
 * 否则「为了防误伤把顿号松弛整个废掉」也会让这组测试全绿。
 */
describe("relaxDunhao（顿号放松）：编号守卫", () => {
  it("法条引用「第十条、第八十二条」：200 次不换（v0.9.51 守卫）", () => {
    const law = "根据《中华人民共和国劳动合同法》第十条、第八十二条之规定，用人单位应当承担责任。";
    for (let i = 0; i < 200; i++) {
      expect(relaxDunhao(law, rng0, 1), `第 ${i} 次：法条顿号被换掉`).toBe(law);
    }
  });

  it("阿拉伯数字法条「第10条、第20条」同样不换（第?\\d+条? 分支）", () => {
    const law = "根据《民法典》第10条、第20条之规定，当事人应当遵循诚信原则。";
    expect(relaxDunhao(law, rng0, 1)).toBe(law);
  });

  it("纯编号枚举「一、二、三、四」：不换（v0.9.34 守卫不回归）", () => {
    const t = "全年任务分为一、二、三、四四个阶段推进，每阶段设置明确的验收节点。";
    expect(relaxDunhao(t, rng0, 1)).toBe(t);
  });

  it("守卫不过宽：普通并列「制度建设、能力建设」照换（rng0 确定性输出）", () => {
    // hasConj（「和」在run里）⇒ joint=「，」。若这条变红，说明守卫把正常顿号
    // 松弛整个废掉了——那是另一种缺陷（AI 标点特征不再被治理）。
    expect(relaxDunhao("要加强制度建设、能力建设和作风建设，不断提升治理水平。", rng0, 1)).toBe(
      "要加强制度建设，能力建设和作风建设，不断提升治理水平。",
    );
  });

  it("守卫只锚编号结尾：编号在左段中段（「第十条规定的制度」）不误伤普通并列", () => {
    // 首版失败形态的边界：左段含「第十条」但不以编号结尾 ⇒ 是普通并列，照换。
    // joint=「，」而非「以及」：run 里「建设」的「建」命中 verbish 字符类
    // （推干办做化走抓建拉提打治整修铺）⇒ 走 hasConj||verbish 分支。实测值。
    expect(relaxDunhao("第十条规定的制度、能力建设都需要进一步完善。", rng0, 1)).toBe(
      "第十条规定的制度，能力建设都需要进一步完善。",
    );
  });

  it("共用「的」定语列举不放松：研发流程、发布纪律和责任边界的重新划分", () => {
    const t = "实际上它关系到研发流程、发布纪律和责任边界的重新划分。";
    for (let i = 0; i < 50; i++) {
      expect(relaxDunhao(t, rng0, 1)).toBe(t);
    }
    // 没有共用「的」定语的普通并列仍照常放松
    expect(relaxDunhao("要加强制度建设、能力建设和作风建设。", rng0, 1)).toBe(
      "要加强制度建设，能力建设和作风建设。",
    );
  });

  it("作者名单后接年份：顿号原样（引用格式）", () => {
    const t = "王龔、郭子增（2019）根据对银行业的研究发现。";
    expect(relaxDunhao(t, rng0, 1)).toBe(t);
  });

  it("门限不过（rng≥p）→ 顿号原样", () => {
    const t = "要加强制度建设、能力建设和作风建设，不断提升治理水平。";
    expect(relaxDunhao(t, () => 1, 0.5)).toBe(t);
  });
});

describe("injectHalfWidth（半角逗号反指纹）", () => {
  it("中英混排但汉字仍占多数：一个逗号都不换", () => {
    const t =
      "CRISPR-Cas9编辑CD34细胞后，PCR验证BCL11A增强子，流式检测胎儿血红蛋白，" +
      "测序确认脱靶位点，动物实验观察造血重建，临床评估输血依赖，随访记录不良反应，" +
      "统计比较血红蛋白水平，分析聚合风险，复核血管阻塞危象，整理数据，撰写报告。";
    expect(injectHalfWidth(t, rng0, 1)).toBe(t);
  });
});

describe("varyParagraphs（段落节奏变化）", () => {
  // 未覆盖行 202：含换行但没有空行 ⇒ split(/\n{2,}/) 只得到 1 段 ⇒ 原样返回
  it("单个换行（无空行）：不足两段，原样返回", () => {
    const src = "第一段只有一个换行。\n第二段紧跟其后。";
    expect(varyParagraphs(src, rng0, 1)).toBe(src);
  });

  // 未覆盖行 208-211：双短段合并（<25 字），句末有标点则直接相接
  it("两个短段且首段以句号收尾 → 直接合并、不插连接符", () => {
    expect(varyParagraphs("短句甲乙丙。\n\n短句丁戊己。", rng0, 1)).toBe(
      "短句甲乙丙。短句丁戊己。",
    );
  });

  it("两个短段且首段无句末标点 → 用「，」缝合", () => {
    expect(varyParagraphs("没有句号的短甲\n\n短句丁戊己。", rng0, 1)).toBe(
      "没有句号的短甲，短句丁戊己。",
    );
  });

  it("门限不过（rng≥p）→ 两段原样分开", () => {
    const src = "短句甲乙丙。\n\n短句丁戊己。";
    expect(varyParagraphs(src, () => 1, 0.5)).toBe(src);
  });

  // 未覆盖行 214-219：>180 字长段对拆（句子数 ≥4 才拆）
  it("超 180 字的长段对拆成两段，段数与字数都不丢", () => {
    const sentence = "这是一句长度大约二十字用来验证长段对拆分支的中文句子。"; // 26 字含句号
    const longPara = sentence.repeat(8); // 8 句 ≈ 208 字 > 180，且 8 ≥ 4
    const src = `${longPara}\n\n收尾短段。`;

    const out = varyParagraphs(src, rng0, 1);
    const parts = out.split("\n\n");
    expect(parts).toHaveLength(3); // 长段拆 2 + 收尾短段 1
    // 拆分只换分隔位置，不丢任何字（本用例无首尾空白，trim 无损）
    expect(parts.join("")).toBe(src.replace(/\n\n/g, ""));
    expect(parts[0].length).toBeGreaterThan(0);
    expect(parts[1].length).toBeGreaterThan(0);
  });

  it("长段但句子不足 4 句 → 不拆，原样保留", () => {
    // 3 句、合计 >180 字：进得了 213 行的长度判断，却过不了 215 行的句子数守卫
    const three =
      "这一句话虽然远远超过了一百八十个字的长度限制，但是全段的句子总数只有三句而已，因此并不满足对拆分支所需要的最低句子数要求。".repeat(
        3,
      );
    expect(three.length).toBeGreaterThan(180);
    const src = `${three}\n\n收尾短段。`;
    const out = varyParagraphs(src, rng0, 1);
    expect(out.split("\n\n")).toHaveLength(2); // 长段未被拆开
  });
});
