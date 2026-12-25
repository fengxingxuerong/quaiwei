import { describe, expect, it } from "vitest";
import { llmOutputIssues } from "./llm-output-guard.ts";

describe("LLM 客观保真门禁", () => {
  it("纯文本公文标题与中文条目编号必须保留，编号顺序不可颠倒", () => {
    const title = "关于临时调整开放时间的通知";
    const body = "一、按时到场。\n二、依次入场。";
    const doc = title + "\n\n" + body;
    expect(llmOutputIssues(doc, body)).toContain("headings-changed");
    expect(llmOutputIssues(doc, title + "\n按时到场。\n依次入场。")).toContain(
      "step-markers-changed",
    );
    expect(llmOutputIssues(body, "二、依次入场。\n一、按时到场。")).toContain(
      "step-markers-changed",
    );
    expect(llmOutputIssues(doc, "  " + title + "\r\n　一、准时到场。\r\n 二、依次入场。")).toEqual(
      [],
    );
  });

  it("保留括号编号，但不对普通叙述中的顿号和通知一词误报", () => {
    const source = "（一）提交。\n（二）审核。";
    expect(llmOutputIssues(source, "先提交，再审核。")).toContain("step-markers-changed");
    expect(
      llmOutputIssues("我接到了通知，周一、周二开放。", "收到通知后，我知道周一和周二开放。"),
    ).toEqual([]);
    expect(llmOutputIssues("我接到了通知\n今天要开会。", "我接到通知，今天开会。")).toEqual([]);
  });

  it("计划动作不能改写成确定安排，也不能把作为宾语的计划当成情态词", () => {
    const original = "社区计划在下个月增加活动场次。";
    expect(llmOutputIssues(original, "社区下个月将增加活动场次。")).toContain(
      "planned-action-lost",
    );
    expect(llmOutputIssues(original, "社区打算下月增加活动场次。")).toEqual([]);
    expect(llmOutputIssues("中心拟于下月开放。", "中心下月开放。")).toContain(
      "planned-action-lost",
    );
    expect(llmOutputIssues("施工计划已经印发。", "已印发施工方案。")).toEqual([]);
    expect(llmOutputIssues("我们模拟了流程。", "我们对流程进行了模拟。")).toEqual([]);
  });

  it("正常改写不误拦", () => {
    expect(
      llmOutputIssues(
        "这套方案稳定可靠、快速响应、易于维护。",
        "这套方案运行稳定，响应快，维护起来也方便。",
      ),
    ).toEqual([]);
  });

  it("删序数骨架留下残句要拦截，正常表达不误报", () => {
    expect(
      llmOutputIssues(
        "最后，也是最关键的一点，是要保持长期主义的耐心。",
        "最重要的是一点保持长期主义的耐心。",
      ),
    ).toContain("dangling-connective:最...的是一点");
    expect(
      llmOutputIssues(
        "最后，也是最关键的一点，是要保持长期主义的耐心。",
        "最关键的一点，是要保持长期主义的耐心。",
      ),
    ).toEqual([]);
    expect(llmOutputIssues("最重要的是保持耐心。", "最重要的是保持耐心。")).toEqual([]);
  });

  it("「在…的」后直接接动词（缺同时/情况下）要拦截，方位框架不误伤", () => {
    const original = "即便在流动资金周转紧张的情况下，企业仍维持高额现金股利发放规模。";
    const broken = "即便在流动资金周转紧张的筑牢资金链安全防线，企业仍维持高额现金股利发放规模。";
    expect(llmOutputIssues(original, broken)).toContain("dangling-de-verb:在…的+动词");
    expect(
      llmOutputIssues("在市场的推动下，公司扩大了投入。", "在市场的推动下，公司扩大了投入。"),
    ).toEqual([]);
    expect(
      llmOutputIssues("在制度的保障下，项目顺利落地。", "在制度的保障下，项目顺利落地。"),
    ).toEqual([]);
  });

  it("新增原文没有的数字必须拦截", () => {
    expect(
      llmOutputIssues(
        " dependency resolution consumed forty percent of every run. ".trim(),
        "Dependency resolution consumed 40% of every run.",
      ),
    ).toContain("added-numbers:40%");
  });

  it("英文被翻成中文必须拦截", () => {
    expect(
      llmOutputIssues(
        "The build now finishes in nine minutes instead of twenty.",
        "构建现在九分钟就能完成，而不是二十分钟。",
      ),
    ).toContain("language-drift");
  });

  it("直接引语被删或改必须拦截", () => {
    expect(
      llmOutputIssues("作者写道：“这不是工具，而是一面镜子。”", "作者说，工具是一面镜子。"),
    ).toContain("quote-changed");
  });

  it("引号样式变化不算篡改，但引语内容必须原样保留", () => {
    expect(llmOutputIssues('作者写道："保持原意。"', "作者写道：“保持原意。”")).toEqual([]);
    expect(
      llmOutputIssues('他说："上课是副业,打卡是主业。"', "他说：“上课是副业，打卡是主业。”"),
    ).toEqual([]);
    expect(llmOutputIssues('作者写道："保持原意。"', '作者写道："稍微改一下。"')).toContain(
      "quote-changed",
    );
  });

  it("URL 后的句号不属于链接，不能据此误判丢失", () => {
    expect(
      llmOutputIssues("See https://example.com/docs.", "See https://example.com/docs"),
    ).toEqual([]);
    expect(
      llmOutputIssues("See https://example.com/docs.", "See https://example.com/other."),
    ).toContain("lost-url:https://example.com/docs");
  });

  it("大写缩写与技术标识符丢失必须拦截", () => {
    expect(
      llmOutputIssues(
        "本次 API 升级后，QPS 上限为 20，user_id 类型改为 string，torch.compile 仍可用，支持 Wi-Fi 7。",
        "本次升级后，请求频率上限为 20，返回字段类型改为字符串，编译仍可用，支持无线连接。",
      ),
    ).toContain("lost-tech-term:API,QPS,Wi-Fi,torch.compile,user_id");
  });

  it("重复出现的小写技术词丢失也要拦截", () => {
    expect(
      llmOutputIssues(
        "码头前沿装卸 subsystem、堆场作业 subsystem、水平运输 subsystem 共同构成体系。",
        "码头前沿装卸、堆场作业、水平运输共同构成体系。",
      ),
    ).toContain("lost-tech-term:subsystem");
  });

  it("普通英文词与常见连字符词允许被中文改写", () => {
    expect(
      llmOutputIssues(
        "这个方案本身就是 real-time 的，而且在行业里也算 well-known。",
        "这个方案本身就是实时的，而且在行业里也算知名。",
      ),
    ).toEqual([]);
  });

  it("空输出、量纲变化、邮箱丢失、frontmatter 和表格变化必须拦截", () => {
    expect(llmOutputIssues("原文", "   ")).toContain("empty-output");
    expect(llmOutputIssues("耗时 14 小时。", "耗时 14 分钟。")).toContain(
      "changed-units:14小时 → 分钟",
    );
    expect(llmOutputIssues("请联系 dev@example.com。", "请联系开发。")).toContain(
      "lost-email:dev@example.com",
    );
    expect(llmOutputIssues("---\ntitle: 标题\n---\n正文", "正文")).toContain("frontmatter-changed");
    expect(
      llmOutputIssues(
        "| 参数 | 值 |\n| --- | --- |\n| A | 1 |",
        "| 参数 | 值 |\n| --- | --- |\n| A | 2 |",
      ),
    ).toContain("table-rows-changed");
  });

  it("标题、链接、代码块和步骤标记必须保持", () => {
    const original = [
      "# Title",
      "",
      "See [the guide](https://example.com/docs).",
      "",
      "```ts",
      "const value = 1;",
      "```",
      "",
      "1. Save the file.",
      "2. Close the window.",
      "",
      '<span id="status">Ready</span>',
    ].join("\n");
    const rewritten = [
      "Title",
      "",
      "See [the guide](https://example.com/other).",
      "",
      "```ts",
      "const value = 2;",
      "```",
      "",
      "Save the file.",
      "Close the window.",
    ].join("\n");
    const issues = llmOutputIssues(original, rewritten);
    expect(issues).toEqual(
      expect.arrayContaining([
        "headings-changed",
        "link-targets-changed",
        "fenced-code-changed",
        "step-markers-changed",
        "explicit-ids-changed",
      ]),
    );
  });

  it("原文行内代码不能丢，但允许改写稿新增行内代码", () => {
    expect(llmOutputIssues("Use the `/export` endpoint.", "Use the `/export` endpoint.")).toEqual(
      [],
    );
    expect(llmOutputIssues("Use the /export endpoint.", "Use the `/export` endpoint.")).toEqual([]);
    expect(llmOutputIssues("Use the `/export` endpoint.", "Use the endpoint.")).toContain(
      "inline-code-lost",
    );
  });

  it("重复引语、行内代码、链接和邮箱删重必须拦截", () => {
    expect(llmOutputIssues("他说“好的”。他又说“好的”。", "他说“好的”。")).toContain(
      "quote-changed",
    );
    expect(llmOutputIssues("甲 `x`，乙 `x`。", "甲 `x`。")).toContain("inline-code-lost");
    expect(
      llmOutputIssues(
        "参考 https://example.com/a，再次参考 https://example.com/a。",
        "参考 https://example.com/a。",
      ),
    ).toContain("lost-url:https://example.com/a");
    expect(llmOutputIssues("甲 a@b.com，乙 a@b.com。", "甲 a@b.com。")).toContain(
      "lost-email:a@b.com",
    );
  });

  it("重复标题、表格行、代码块和步骤标记删重必须拦截", () => {
    expect(llmOutputIssues("# 标题\n\n# 标题", "# 标题")).toContain("headings-changed");
    expect(llmOutputIssues("| A |\n| A |", "| A |")).toContain("table-rows-changed");
    expect(llmOutputIssues("```ts\nx\n```\n\n```ts\nx\n```", "```ts\nx\n```")).toContain(
      "fenced-code-changed",
    );
    expect(llmOutputIssues("1. 甲\n1. 乙", "1. 甲")).toContain("step-markers-changed");
  });

  it("重复结构全部保留时不误拦", () => {
    const text = "# 标题\n\n# 标题\n\n| A |\n| A |\n\n1. 甲\n1. 乙\n\n甲 `x`，乙 `x`。";
    expect(llmOutputIssues(text, text)).toEqual([]);
  });

  it("严重缩水和大幅增殖必须拦截", () => {
    const original =
      "这是一段足够长的正文，用于验证严重缩水和信息增殖守卫不会被短文本误触发。".repeat(4);
    expect(llmOutputIssues(original, "太短。")).toContain("severe-shrink");
    expect(llmOutputIssues(original, original + "新增内容".repeat(200))).toContain("inflation");
  });

  it("简报、报告等独立首行标题丢失必须拦截，保留标题不误报", () => {
    const brief = "关于社区阅读空间九月运营情况的简报\n\n本月接待读者1280人次。";
    expect(llmOutputIssues(brief, "本月接待读者1280人次。")).toContain("headings-changed");
    expect(llmOutputIssues(brief, brief)).toEqual([]);
    const report = "城东区公共文化服务体系建设调研报告\n\n调研组走访了多个街道。";
    expect(llmOutputIssues(report, "调研组走访了多个街道。")).toContain("headings-changed");
    expect(llmOutputIssues(report, report)).toEqual([]);
    // 单换行的「我接到了通知」不是独立标题，旧测试口径不受影响
    expect(llmOutputIssues("我接到了通知\n今天要开会。", "我接到通知，今天开会。")).toEqual([]);
  });

  it("去模板化过度压缩：仅显式传入下限时拦截 excessive-shrink，默认 40% 口径不变", () => {
    const original = "这是一段足够长的正文，用于验证过度压缩守卫不会被短文本误触发。".repeat(4);
    const compressed = original.slice(0, 58); // 去空白 59/124 ≈ 0.48：落在 40%~50% 之间
    const defaultIssues = llmOutputIssues(original, compressed);
    expect(defaultIssues).not.toContain("excessive-shrink");
    expect(defaultIssues).toContain("truncated-ending"); // 截图式截断由新门禁拦截，不改缩水下限口径
    expect(llmOutputIssues(original, compressed, { minLengthRatio: 0.5 })).toContain(
      "excessive-shrink",
    );
    const kept = original + "。";
    expect(llmOutputIssues(original, kept, { minLengthRatio: 0.5 })).not.toContain(
      "excessive-shrink",
    );
  });

  it("中英空格跟随原文：原文无空格排版时改写不得新增 spacing-added", () => {
    expect(
      llmOutputIssues(
        "本设备支持Wi-Fi 6与蓝牙5.3，售价1999元。",
        "本设备支持 Wi-Fi 6 与蓝牙 5.3，售价 1999 元。",
      ),
    ).toContain("spacing-added");
    expect(
      llmOutputIssues(
        "本设备支持Wi-Fi 6与蓝牙5.3，售价1999元。",
        "本设备支持Wi-Fi 6和蓝牙5.3，售价1999元。",
      ),
    ).toEqual([]);
    // 原文本身带空格排版：交给 restoreMixedSpacing 处理，本守卫不重复报
    expect(
      llmOutputIssues(
        "从 Webpack 迁移到 Vite，共 100 个文件。",
        "从Webpack迁移到Vite，共100个文件。",
      ),
    ).not.toContain("spacing-added");
  });
});

// lynote 负例分类吸收（2026-12-19）：重复/复读
describe("重复句检测（lynote 负例分类）", () => {
  const doc =
    "这是一段关于城市更新的说明文字，内容涉及道路、管网与绿化。施工分三个阶段推进，每个阶段都有明确的时间安排。";
  it("相邻完全相同的句子被拦（铁证级重复）", () => {
    const dup =
      "施工分三个阶段推进，每个阶段都有明确的时间安排。施工分三个阶段推进，每个阶段都有明确的时间安排。";
    expect(llmOutputIssues(doc, dup).some((x) => x.startsWith("repeated-sentence:"))).toBe(true);
  });
  it("相似但不同的句子不拦（排比/主题复现是正常行文）", () => {
    const ok =
      "施工分三个阶段推进，每个阶段都有明确的时间安排。改造分三个层次展开，每个层次都有对应的验收标准。";
    expect(llmOutputIssues(doc, ok)).not.toContain("repeated-sentence");
  });
  it("短句（<8字）重复不拦，避免误伤语气词/标题", () => {
    expect(llmOutputIssues(doc, "好的。好的。" + doc)).toEqual([]);
  });
  it("原文已有的重复（长文反复段落）保留不算退化", () => {
    const unit = "工作人员逐户走访并记录居民意见，整理形成问题清单。";
    const src = unit + unit + unit;
    expect(llmOutputIssues(src, src)).toEqual([]);
  });
});

// 2026-12-19 三轮同稿 LLM 横比吸收：实测残片 = 泄露 </think>、乱码 ⟧、残片重复
describe("LLM 输出完整性守卫（控制符 / 乱码 / 重复残片）", () => {
  const base =
    "人工智能正在深刻地改变着我们的生活方式，同时也带来了新的伦理挑战。我们需要认真思考这一问题。";

  it("改写稿新增聊天模板控制标记必须拦截；原文已有标记或普通 HTML 不误报", () => {
    expect(llmOutputIssues(base, "我爸爸是。</think>" + base)).toContain("control-token:</think>");
    expect(llmOutputIssues(base, base.replace("。", "。<|im_end|>"))).toContain(
      "control-token:<|im_end|>",
    );
    const doc = "示例文本包含 <|im_end|> 标记，用于说明协议格式。";
    expect(llmOutputIssues(doc, doc)).toEqual([]);
    expect(llmOutputIssues("普通段落。", "普通段落<br>继续。")).not.toContain("control-token:<br>");
  });

  it("改写稿新增乱码/异常符号必须拦截（实测 ⟧）；原文已有该符号或正常排版不误报", () => {
    expect(
      llmOutputIssues(
        base,
        "人工智能正在⟧改变着我们的生活方式，同时也带来了新的伦理挑战。我们需要认真思考这一问题。",
      ),
    ).toContain("garbled-symbol:U+27E7");
    expect(llmOutputIssues(base, base.replace("生活方式", "生活\uFFFD方式"))).toContain(
      "garbled-symbol:U+FFFD",
    );
    const math = "原文里的公式符号 ⟧ 必须保留。";
    expect(llmOutputIssues(math, math)).toEqual([]);
    expect(llmOutputIssues("温度是 25℃。", "温度是 25℃。")).toEqual([]);
  });

  it("新增重复残片必须拦截（实测法定条文句末重复、儿童短文重复开头）", () => {
    const legalOrig =
      "本院认为，根据《中华人民共和国劳动合同法》第十条、第八十二条之规定，用人单位自用工之日起超过一个月不满一年未与劳动者订立书面劳动合同的，应当向劳动者每月支付二倍的工资。";
    const legalBad =
      "本院认为，依据《中华人民共和国劳动合同法》第十条、第八十二条，用人单位自用工之日起超过一个月不满一年未与劳动者订立书面劳动合同的，应当向劳动者每月支付劳动合同的，应当向劳动者每月支付二倍的工资。";
    expect(
      llmOutputIssues(legalOrig, legalBad).some((x) => x.startsWith("repeated-fragment:")),
    ).toBe(true);

    const childOrig =
      "我长大后想当一名医生，这样就能治好爸爸的腰疼。爸爸告诉我，不管做什么工作，只要认真，就能做好。";
    const childBad =
      "我长大后想当包裹淋湿。我长大后想当一名医生，这样就能治好爸爸的腰疼。爸爸告诉我，不管做什么工作，只要认真，就能做好。";
    expect(llmOutputIssues(childOrig, childBad)).toContain("repeated-fragment:我长大后想当");
  });

  it("正常改写不误报：原文已有的重复、短词复现、隔得较远的复现都不拦", () => {
    const repeatedInOriginal = "我们需要的是结果，我们需要的是过程，这两样都要抓。";
    const rewritten = "我们需要的是结果，也需要过程，这两样都得抓。";
    expect(
      llmOutputIssues(repeatedInOriginal, rewritten).some((x) =>
        x.startsWith("repeated-fragment:"),
      ),
    ).toBe(false);
    expect(
      llmOutputIssues(
        "团队完成了三阶段工作，并整理了全部资料。",
        "团队完成了三阶段工作，也整理了全部资料。",
      ),
    ).toEqual([]);
    const filler =
      "这是一段用于拉开距离的普通说明文字，内容只涉及日常安排和进度记录，没有任何特殊含义。".repeat(
        2,
      );
    const far = "我们需要把结果做好。" + filler + "我们需要把结果做好。";
    expect(
      llmOutputIssues("我们需要把结果做好。" + filler, far).some((x) =>
        x.startsWith("repeated-fragment:"),
      ),
    ).toBe(false);
  });
});

describe("改写后质量门禁接入 LLM 守卫（v0.9.99）", () => {
  const base = "团队已经完成了本轮测试，覆盖了核心流程和主要边界。接下来会整理结果并安排复核。";

  it("新增 AI 元话语/拒答必须拦截；原文自带同样表述不误报", () => {
    const withMeta = "作为AI，我无法完成这个请求。\n" + base;
    expect(llmOutputIssues(base, withMeta).some((x) => x.startsWith("ai-meta-refusal:"))).toBe(
      true,
    );
    expect(llmOutputIssues(withMeta, withMeta)).toEqual([]);
  });

  it("新增 Markdown 粗体残留必须拦截；原文自带粗体不误报", () => {
    const withBold =
      "团队已经完成了**本轮测试**，覆盖了核心流程和主要边界。接下来会整理结果并安排复核。";
    expect(llmOutputIssues(base, withBold)).toContain("markdown-bold-residue");
    expect(llmOutputIssues(withBold, withBold)).toEqual([]);
  });

  it("结尾悬空标点/疑似截断必须拦截", () => {
    expect(
      llmOutputIssues(base, "团队已经完成了本轮测试，覆盖了核心流程和主要边界。接下来会整理结果，"),
    ).toContain("truncated-ending");
  });

  it("相对原文大幅重写越过回退线必须拦截", () => {
    const orig =
      "第一项工作核对了项目进度和人员安排，并记录了发现的问题。" +
      "第二项工作检查了预算执行和采购流程，并补充了缺失的凭证。" +
      "第三项工作梳理了客户反馈和服务记录，并整理出改进的方向。" +
      "第四项工作评估了系统运行和备份状态，并确认了容量规划。" +
      "第五项工作复核了合同条款和付款节点，并标注了风险提示。" +
      "第六项工作走访了试点地区和合作单位，并形成了调研纪要。" +
      "第七项工作复盘了活动组织和宣传效果，并提出了优化建议。" +
      "第八项工作抽查了文档归档和权限设置，并记录了整改要求。";
    const out =
      "第一项工作核对了项目进度和人员安排，并记录了发现的问题。" +
      "第二项工作检查了预算执行和采购流程，并补充了缺失的凭证。" +
      "第三项工作梳理了客户反馈和服务记录，并整理出改进的方向。" +
      "随后团队集中讨论了后续安排，明确了时间节点和责任人，并同意按计划推进。" +
      "会议还听取了外部专家的意见，对方案中的重点环节进行了补充说明。" +
      "相关材料已经同步给各参与部门，要求在本周内完成确认并反馈结果。" +
      "下一步将根据反馈意见调整细节，择期公布最终版本和具体执行方式。" +
      "最后提醒各环节负责人做好记录，确保整个过程可以追溯和检查。";
    expect(llmOutputIssues(orig, out).some((x) => x.startsWith("over-edited:"))).toBe(true);
  });

  it("短稿正常改写只到预警线、不误拦 over-edited", () => {
    const issues = llmOutputIssues(
      "这套方案稳定可靠、快速响应、易于维护。",
      "这套方案运行稳定，响应快，维护起来也方便。",
    );
    expect(issues.filter((x) => x.startsWith("over-edited:"))).toEqual([]);
  });
});
