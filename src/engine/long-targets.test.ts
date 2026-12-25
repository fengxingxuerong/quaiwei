import { describe, expect, it } from "vitest";
import {
  AGGRESSIVE_LONG_MIN_VISIBLE_CHARS,
  buildLongEditPlan,
  formatLongPlanBlock,
  isAggressiveLongEligible,
  isHeadingLine,
  isParagraphTargetCandidate,
  joinParagraphBlocks,
  looksLikeOutlineBlock,
  maxLongTargetsFor,
  plannedActionsOf,
  residualTemplateMarkers,
  scoreLongParagraph,
  sectionRoleOf,
  selectLongParagraphTargets,
  shouldRewritePolicyTerms,
  splitParagraphBlocks,
} from "./long-targets.ts";

const DOC = [
  "关于城东区公共文化服务体系建设情况的调研报告",
  "为全面了解城东区公共文化服务体系建设现状，调研组于今年九月走访了全区多个街道和社区。",
  "一、基本情况",
  "近年来，城东区紧紧围绕文化惠民的工作思路，持续加大公共文化设施建设力度，不断完善公共文化服务网络，取得阶段性成效。全区公共文化设施覆盖率达到较高水平，基本形成区、街道、社区三级服务网络。",
  "全区公共图书馆累计接待读者数量稳步增长，借阅图书册次较上年明显提升，群众参与文化活动热情持续增强。",
  "二、存在的主要问题",
  "一是公共文化设施布局不够均衡。部分老旧小区周边文化设施较为缺乏，居民步行可达的文化活动场所比例偏低。二是公共文化服务供给与群众需求匹配度有待提高。活动内容同质化现象较为突出。三是基层文化人才队伍建设亟待加强。专职人员比例偏低。四是数字化服务能力有待提升。线上平台活跃用户不足。",
  "三、下一步工作建议",
  "下一步，城东区将继续坚持以人民为中心的发展思想，不断完善公共文化服务体系，努力让人民群众享有更加充实、更为丰富、更高质量的精神文化生活。各部门将按照统一部署抓好落实。",
].join("\n\n");

describe("long-targets（长文段落级定向去模板选取）", () => {
  it("按空行切段并可逐字还原原文", () => {
    const blocks = splitParagraphBlocks(DOC);
    expect(blocks.length).toBe(9);
    expect(joinParagraphBlocks(blocks)).toBe(DOC);
    expect(splitParagraphBlocks("")).toEqual([{ raw: "", sep: "" }]);
  });

  it("Windows CRLF 空行同样切段，且逐字还原", () => {
    const crlf = "# 标题\r\n\r\n第一段。\r\n\r\n第二段。";
    const blocks = splitParagraphBlocks(crlf);
    expect(blocks.length).toBe(3);
    expect(blocks.map((b) => b.raw)).toEqual(["# 标题", "第一段。", "第二段。"]);
    expect(joinParagraphBlocks(blocks)).toBe(crlf);
  });

  it("小节编号标题与短标题永不入选", () => {
    expect(isHeadingLine("一、基本情况")).toBe(true);
    expect(isHeadingLine("## 二、存在问题")).toBe(true);
    expect(isHeadingLine("这是一个正文句子，不是标题。")).toBe(false);
    expect(isParagraphTargetCandidate("一、基本情况")).toBe(false);
    expect(isParagraphTargetCandidate("关于城东区公共文化服务体系建设情况的调研报告")).toBe(false);
    expect(isParagraphTargetCandidate("```ts\nconst a = 1;\n```")).toBe(false);
    expect(
      isParagraphTargetCandidate(
        "---\nname: demo\ndescription: 一段足够长的描述，带标点，也不该被改写。\n---",
      ),
    ).toBe(false);
    expect(
      looksLikeOutlineBlock("第一章 绪论\n第一节 研究背景和研究意义\n一、 研究背景\n二、 研究意义"),
    ).toBe(true);
    expect(
      looksLikeOutlineBlock("这是一段完整的话，里面有标点。\n第二行也是完整的话，仍然有标点。"),
    ).toBe(false);
  });

  it("评分识别排比骨架与公式化词，数据段得 0 分", () => {
    const [heading, , , formula, data, , parallel, , ending] = splitParagraphBlocks(DOC);
    expect(heading.raw).toContain("调研报告");
    expect(scoreLongParagraph(formula.raw)).toBeGreaterThanOrEqual(4);
    expect(scoreLongParagraph(parallel.raw)).toBeGreaterThanOrEqual(10);
    expect(scoreLongParagraph(ending.raw)).toBeGreaterThanOrEqual(4);
    expect(scoreLongParagraph(data.raw)).toBe(0);
  });

  it("选中三段高模板段落，并带上所属小节标题与前后文", () => {
    const { targets, totalCandidates } = selectLongParagraphTargets(DOC);
    expect(targets.map((t) => t.heading)).toEqual([
      "一、基本情况",
      "二、存在的主要问题",
      "三、下一步工作建议",
    ]);
    expect(totalCandidates).toBeGreaterThanOrEqual(3);
    for (const [i, t] of targets.entries()) {
      expect(t.score).toBeGreaterThanOrEqual(4);
      if (i > 0) expect(t.before.length).toBeGreaterThan(0);
      if (i < targets.length - 1) expect(t.after.length).toBeGreaterThan(0);
    }
    const parallel = targets.find((t) => t.heading.includes("存在的主要问题"))!;
    expect(parallel.text).toContain("一是");
    expect(parallel.after).toContain("三、下一步工作建议");
  });

  it("maxTargets 限制单次改写段落数；纯数据文无目标", () => {
    const limited = selectLongParagraphTargets(DOC, { maxTargets: 1 });
    expect(limited.targets).toHaveLength(1);
    expect(limited.targets[0].heading).toBe("二、存在的主要问题"); // 分数最高
    const clean =
      "调研组走访了多个社区并记录居民意见。\n\n工作人员逐项核对材料，确认各项数据准确。";
    expect(selectLongParagraphTargets(clean).targets).toEqual([]);
  });

  it("技术/短段落稿保持 0 目标：长文定向的跨文体边界（2026-12-25）", () => {
    // 社区/复盘类短段落：唯一高分来自“正文最后”的实义“最后”，不应越过阈值。
    const literalFinal = [
      "邀请一直在正文最后。前两期是欢迎回复，第三期换成那个问句，位置没动。",
      "第四期也放在原处，我没另外发邮件催大家回复。我把这些记下来，是想留个底。",
      "四期用的书不全一样，所以现在只能说表里记的是这四期实际收到的回信。",
    ].join("\n\n");
    expect(selectLongParagraphTargets(literalFinal).targets).toEqual([]);

    // 技术参考/README 类：没有模板排比，整篇原样。
    const technical = Array.from(
      { length: 40 },
      () => "接口返回 JSON。调用方先鉴权，再按字段解析，失败时读取错误码。",
    ).join("\n\n");
    expect(selectLongParagraphTargets(technical).targets).toEqual([]);
  });

  it("超长文按篇幅放宽目标段上限，避免只改前 4 段", () => {
    expect(maxLongTargetsFor(DOC)).toBe(4);
    const huge = Array.from({ length: 4 }, () => DOC).join("\n\n");
    expect(huge.replace(/\s/g, "").length).toBeGreaterThan(1600);
    expect(maxLongTargetsFor(huge)).toBeGreaterThan(4);
    const selected = selectLongParagraphTargets(huge);
    expect(selected.targets.length).toBe(maxLongTargetsFor(huge));
  });

  it("目标上限按可见字数分档：1600 内 4、2000 内 5、2600 内 6、3400 内 7、以上 8", () => {
    expect(maxLongTargetsFor("字".repeat(1600))).toBe(4);
    expect(maxLongTargetsFor("字".repeat(1601))).toBe(5);
    expect(maxLongTargetsFor("字".repeat(2000))).toBe(5);
    expect(maxLongTargetsFor("字".repeat(2001))).toBe(6);
    expect(maxLongTargetsFor("字".repeat(2055))).toBe(6);
    expect(maxLongTargetsFor("字".repeat(2600))).toBe(6);
    expect(maxLongTargetsFor("字".repeat(2601))).toBe(7);
    expect(maxLongTargetsFor("字".repeat(3400))).toBe(7);
    expect(maxLongTargetsFor("字".repeat(3401))).toBe(8);
  });

  it("识别改写后残留的模板表达（用于触发定向返修）", () => {
    const orig = "一是布局不均。二是供给不足。下一步，将继续完善服务。";
    expect(residualTemplateMarkers(orig, "一是布局不均，二是供给不足。")).toEqual([
      "一是/二是/三是/四是排比",
    ]);
    expect(residualTemplateMarkers(orig, "布局仍不均衡，供给与需求不匹配，服务还需改进。")).toEqual(
      [],
    );
    expect(
      residualTemplateMarkers("近年来，紧紧围绕目标持续加大投入。", "围绕目标加大投入，见到效果。"),
    ).toEqual([]);
    // 原文「取得了阶段性成效」带时态助词「了」，改写后常被规范成「取得阶段性成效」——
    // 返修检测必须两种写法都识别，否则会漏掉该模板残留。
    expect(
      residualTemplateMarkers(
        "近年来，城东区持续投入，取得了阶段性成效。",
        "城东区加大投入，取得阶段性成效。",
      ),
    ).toEqual(["取得…成效"]);
    expect(scoreLongParagraph("城东区持续投入，取得了阶段性成效。")).toBeGreaterThan(0);
    // 政策固定语纳入改写目标：改写稿仍保留原词时进入残留返修清单，换成具体说法则不残留
    expect(
      residualTemplateMarkers(
        "下一步，将继续坚持以人民为中心，推动高质量发展。",
        "城东区坚持以人民为中心，推动高质量发展。",
      ),
    ).toEqual(["以人民为中心", "高质量发展"]);
    expect(
      residualTemplateMarkers(
        "下一步，将继续坚持以人民为中心，推动高质量发展。",
        "城东区把群众需求放在首位，推动公共文化服务提质增效。",
      ),
    ).toEqual([]);
  });

  it("序数排比换成「主题：说明」冒号并列仍算残留（词表标记清零不等于骨架消失）", () => {
    const original =
      "一是布局不够均衡，部分老旧小区设施缺乏。二是供给匹配度不高，问卷满意度偏低。三是人才亟待加强，专职比例偏低。四是数字化能力不足，线上活跃用户少。";
    // 2026-12-17 v12 输出形态：把「一是/二是…」改成四句「主题：说明」
    const colonParallel =
      "布局不够均衡：部分老旧小区设施缺乏，步行可达场所比例偏低。供给匹配度不高：问卷显示满意度偏低，活动内容同质化。人才亟待加强：专职比例偏低，部分岗位由兼职承担。数字化能力不足：线上活跃用户少，体验区覆盖有限。";
    expect(residualTemplateMarkers(original, colonParallel)).toEqual(["冒号并列（主题：说明）"]);
    // 确实合并成不对称的连贯陈述则无残留
    expect(
      residualTemplateMarkers(
        original,
        "部分老旧小区周边缺少活动场所，居民步行可达比例偏低；问卷满意度也不高，活动内容同质化。基层岗位专职比例偏低，线上平台活跃用户更少。",
      ),
    ).toEqual([]);
    // 原段没有成组枚举时，单一冒号属正常用法，不误伤
    expect(residualTemplateMarkers("他说：明天再来。", "他表示：次日再来。")).toEqual([]);
  });

  it("政策固定语改写按体裁门控：平实公文启用，学术/严谨或口语体裁保留术语", () => {
    expect(shouldRewritePolicyTerms("plain", "关于城东区公共文化服务体系建设情况的调研报告")).toBe(
      true,
    );
    expect(shouldRewritePolicyTerms("plain", "城东区推动公共文化服务高质量发展。".repeat(10))).toBe(
      true,
    );
    expect(
      shouldRewritePolicyTerms("academic", "关于城东区公共文化服务体系建设情况的调研报告"),
    ).toBe(false);
    expect(shouldRewritePolicyTerms("casual", "关于城东区公共文化服务体系建设情况的调研报告")).toBe(
      false,
    );
    expect(
      shouldRewritePolicyTerms("plain", "本文提出了一种评估方法，实验结果表明该方法有效。"),
    ).toBe(false);
    expect(
      residualTemplateMarkers(
        "下一步，将继续坚持以人民为中心，推动高质量发展。",
        "城东区坚持以人民为中心，推动高质量发展。",
        { rewritePolicyTerms: false },
      ),
    ).toEqual([]);
  });

  it("aggressive 模式篇幅门槛：仅可见字 >1600（不计空白）的长文启用", () => {
    expect(AGGRESSIVE_LONG_MIN_VISIBLE_CHARS).toBe(1600);
    expect(isAggressiveLongEligible("字".repeat(1600))).toBe(false);
    expect(isAggressiveLongEligible("字".repeat(1601))).toBe(true);
    expect(isAggressiveLongEligible("  " + "字 ".repeat(1600) + "\n\n")).toBe(false);
    expect(isAggressiveLongEligible("  " + "字 ".repeat(1601) + "\n\n")).toBe(true);
  });

  it("跨组排比换皮也识别为残留：一是…改写成首先…或反过来都要触发返修", () => {
    expect(
      residualTemplateMarkers(
        "一是规划衔接不够紧密。二是资金投入渠道单一。三是人才引育机制不完善。",
        "首先，规划衔接不够紧密。其次，资金投入渠道单一。",
      ),
    ).toEqual(["首先/其次/最后排比"]);
    expect(
      residualTemplateMarkers(
        "首先，规划衔接不够紧密。其次，资金投入渠道单一。",
        "一是规划衔接不够紧密，二是资金投入渠道单一。",
      ),
    ).toEqual(["一是/二是/三是/四是排比"]);
    expect(
      residualTemplateMarkers(
        "一是规划衔接不够紧密。二是资金投入渠道单一。",
        "一方面规划衔接不够紧密，另一方面资金投入渠道单一。",
      ),
    ).toEqual(["一方面/另一方面"]);
  });

  it("P1 全局计划：识别小节角色、段落动作并生成模型计划块", () => {
    expect(sectionRoleOf("一、基本情况")).toBe("basic");
    expect(sectionRoleOf("二、存在的主要问题")).toBe("problem");
    expect(sectionRoleOf("三、下一步工作建议")).toBe("suggestion");
    expect(plannedActionsOf("一是布局不均。二是供给不足。")).toContain("collapse-enumeration");
    expect(plannedActionsOf("不仅布局不均，与此同时供给也不足。")).not.toContain(
      "collapse-enumeration",
    );
    expect(plannedActionsOf("下一步，将继续完善服务。")).toContain("rewrite-closing");

    const plan = buildLongEditPlan(DOC);
    expect(plan.title).toBe("关于城东区公共文化服务体系建设情况的调研报告");
    expect(plan.sections.map((s) => s.role)).toEqual(["basic", "problem", "suggestion"]);
    expect(plan.targets).toHaveLength(3);
    const parallel = plan.targets.find((t) => t.role === "problem")!;
    expect(parallel.actions).toContain("collapse-enumeration");
    const block = formatLongPlanBlock(plan, parallel);
    expect(block).toContain("【全文改造计划 · 仅供理解，绝不输出】");
    expect(block).toContain("关于城东区公共文化服务体系建设情况的调研报告");
    expect(block).toContain("二、存在的主要问题（存在问题）");
    expect(block).toContain("并列排比合并");
    expect(block).toContain("不得跨小节移动事实");
  });
});
