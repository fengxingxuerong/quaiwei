import { describe, it, expect } from "vitest";
import {
  SYSTEM_PROMPT,
  DETEMPLATE_RULE,
  LONG_FORM_DETEMPLATE_RULE,
  POLICY_TERM_REWRITE_RULE,
  LONG_AGGRESSIVE_REWRITE_RULE,
  PARAGRAPH_DETEMPLATE_FOCUS,
  shouldDetemplate,
  paragraphGuidance,
  pickExemplarBlock,
  personaDirective,
  styleDirective,
  intensityDirective,
} from "./llm-prompts";

describe("书面按体裁注入编辑示例", () => {
  it.each([
    ["academic", "本文考察", "滤材"],
    ["plain", "关于设备调整的通知\n", "关窗"],
    ["plain", "我每天走这条路。", "钥匙"],
    ["plain", "在我看来，", "老店"],
    ["plain", "本季度工作汇总。", "零件"],
  ] as const)("只使用匹配的一类 %s %s", (style, start, term) => {
    const text = start + "上周的材料需要核实。".repeat(12);
    const p = paragraphGuidance(text, style, 0.6);
    expect(p).toContain(term);
    expect(["滤材", "关窗", "钥匙", "老店", "零件"].filter((t) => p.includes(t))).toEqual([term]);
    expect(paragraphGuidance(text, style, 0.2)).toBe("");
    expect(paragraphGuidance(text, "casual", 0.6)).toBe("");
  });
});
describe("SYSTEM_PROMPT 长文保真硬约束", () => {
  it("引语必须逐字保留", () => {
    expect(SYSTEM_PROMPT).toContain("引号内的内容必须逐字保留");
  });

  it("中文数字与量纲不得换算", () => {
    expect(SYSTEM_PROMPT).toContain("中文数字与量纲必须按原文保留");
    expect(SYSTEM_PROMPT).toContain("万千条");
  });
});

/** v0.9.5 P3 范例条件注入：按体裁选范例组（议论默认 / 叙事判体 / 科普启发式 / academic 跳过） */
describe("pickExemplarBlock（范例条件注入）", () => {
  it("议论文默认注入议论组（含短视频篇章范例）", () => {
    const text =
      "数字化转型不仅是技术升级，更是思维变革。企业需要转变观念，也需要全体员工参与。数字化转型既是必然要求，也是必由之路。";
    const block = pickExemplarBlock(text, "casual");
    expect(block).toContain("对照范例");
    expect(block).toContain("篇章级对照");
    expect(block).not.toContain("叙事体对照");
  });

  it("叙事文本注入叙事组（情绪动作化范例）", () => {
    const text =
      "【场景：深夜的便利店】\n林晚推门进来，风铃叮了一声。她拿了罐热咖啡。\n「又是这种天气。」店员头也不抬。";
    const block = pickExemplarBlock(text, "casual");
    expect(block).toContain("叙事体对照");
    expect(block).toContain("李峰");
    expect(block).not.toContain("短视频");
  });

  it("定义性表述注入科普组（直觉类比范例）", () => {
    const text =
      "二维码的工作原理是将信息编码为黑白像素的排列组合。它的核心技术是矩阵式编码。广泛应用于移动支付场景。";
    const block = pickExemplarBlock(text, "casual");
    expect(block).toContain("科普/说明体对照");
    expect(block).toContain("二维码说白了");
  });

  it("academic 文风跳过全部范例（省 token 且避免口语干扰）", () => {
    const text = "本研究提出了一种基于注意力机制的模型架构，实验结果表明方法有效。";
    expect(pickExemplarBlock(text, "academic")).toBe("");
  });
});

describe("personaDirective（人味人格分档，v0.9.5 P4）", () => {
  it("default 不追加任何人格指令（现行范例即该套）", () => {
    expect(personaDirective("default")).toBe("");
    expect(personaDirective(undefined)).toBe("");
  });

  it("netgen：短句导向 + 严禁网络烂梗", () => {
    const d = personaDirective("netgen");
    expect(d).toContain("网络世代");
    expect(d).toContain("严禁网络烂梗");
    expect(d).toContain("绝绝子");
  });

  it("classic：垫词减半 + 沉稳过渡 + 结尾留余韵", () => {
    const d = personaDirective("classic");
    expect(d).toContain("老派文青");
    expect(d).toContain("垫词浓度减半");
    expect(d).toContain("余韵");
    expect(d).toContain('不许用"综上所述"式收束'); // 明确禁用（示例形式出现）
  });
});

// 以下两组补的是 styleDirective/intensityDirective 此前 0 覆盖的 4 行
// （academic 分支、casual 默认分支、轻度档、重度档）。
describe("styleDirective（文风预设指令）", () => {
  it("academic：保留术语与排版规范，但要求删掉总分总与 AI 套话", () => {
    const d = styleDirective("academic");
    expect(d).toContain("学术语体");
    expect(d).toContain("跟随原文排版"); // 中英文空格不许统一增删
    expect(d).toContain("综上所述"); // 要删掉的套话以示例形式出现
    expect(d).toContain("人写的论文");
  });

  it("casual（switch 默认分支）：不追加任何文风指令，口语化战术在主提示词里", () => {
    expect(styleDirective("casual")).toBe("");
  });

  it("plain 与 academic 互斥：平实书面档不含学术措辞", () => {
    const plain = styleDirective("plain");
    expect(plain).toContain("平实书面");
    expect(plain).not.toContain("学术语体");
  });
});

describe("intensityDirective（强度指令随滑块生效）", () => {
  it("intensity < 0.35 → 轻度模式：只处理最刺眼的痕迹、不重构", () => {
    expect(intensityDirective(0)).toContain("轻度模式");
    expect(intensityDirective(0.34)).toContain("轻度模式");
    expect(intensityDirective(0.34)).toContain("保持原句顺序");
  });

  it("intensity ≥ 0.75 → 重度模式：允许打散结构但事实与逻辑关系不变", () => {
    expect(intensityDirective(0.75)).toContain("重度模式");
    expect(intensityDirective(1)).toContain("重度模式");
    expect(intensityDirective(1)).toContain("事实与逻辑关系仍不能变");
  });

  it("中档（0.35 ~ 0.75）不追加强度指令", () => {
    expect(intensityDirective(0.5)).toBe("");
  });
});

describe("DETEMPLATE_RULE / shouldDetemplate（去模板化硬规则）", () => {
  it("规则覆盖排比合并、套话删除、信息完整与篇幅下限", () => {
    expect(DETEMPLATE_RULE).toContain("去模板化硬规则");
    expect(DETEMPLATE_RULE).toContain("首先…其次…最后");
    expect(DETEMPLATE_RULE).toContain("一是…二是…三是");
    expect(DETEMPLATE_RULE).toContain("不得整句删除承载具体对象、举措、评价或数据的分句");
    expect(DETEMPLATE_RULE).toContain("85%");
    expect(DETEMPLATE_RULE).toContain("只输出改写后的正文");
    expect(DETEMPLATE_RULE).toContain("禁止只删其中一两个词留下残句");
    expect(DETEMPLATE_RULE).toContain("空转副词");
    expect(LONG_FORM_DETEMPLATE_RULE).toContain("保证主谓宾完整");
    // 政策固定语规则独立成块，按体裁由 buildSystemPrompt 条件注入
    expect(DETEMPLATE_RULE).not.toContain("以群众需求为导向");
    expect(LONG_FORM_DETEMPLATE_RULE).toContain("必须逐字保留");
    expect(LONG_FORM_DETEMPLATE_RULE).toContain("写在段落里的「一是…二是…」一律按行文排比处理");
    expect(LONG_FORM_DETEMPLATE_RULE).toContain("不再要求保持原段落边界");
    expect(LONG_FORM_DETEMPLATE_RULE).toContain("以保真为准");
    expect(LONG_FORM_DETEMPLATE_RULE).not.toContain("把群众需求放在首位");
    expect(PARAGRAPH_DETEMPLATE_FOCUS).toContain("只改写【待改写段落】");
    expect(PARAGRAPH_DETEMPLATE_FOCUS).toContain("只输出改写后的这一段正文");
    expect(PARAGRAPH_DETEMPLATE_FOCUS).not.toContain("提质增效");
    expect(POLICY_TERM_REWRITE_RULE).toContain("以群众需求为导向");
    expect(POLICY_TERM_REWRITE_RULE).toContain("把群众需求放在首位");
    expect(POLICY_TERM_REWRITE_RULE).toContain("提质增效");
    expect(POLICY_TERM_REWRITE_RULE).toContain("提升服务质量");
    expect(LONG_AGGRESSIVE_REWRITE_RULE).toContain("高强度句式重组");
    expect(LONG_AGGRESSIVE_REWRITE_RULE).toContain("把长句拆开或合并");
    expect(LONG_AGGRESSIVE_REWRITE_RULE).toContain("85%~105%");
    expect(LONG_AGGRESSIVE_REWRITE_RULE).toContain("不得新增原文没有的事实");
    expect(LONG_AGGRESSIVE_REWRITE_RULE).toContain("仍必须整组合并");
    expect(LONG_AGGRESSIVE_REWRITE_RULE).toContain("不得以“数据罗列”为由保留");
    expect(LONG_AGGRESSIVE_REWRITE_RULE).toContain("不要把排比改写成换行编号列表");
  });

  it.each([
    ["plain", 0.6, "字".repeat(150), false, true],
    ["academic", 0.6, "字".repeat(150), false, true],
    ["plain", 0.34, "字".repeat(150), false, false],
    ["plain", 0.6, "字".repeat(149), false, false],
    ["plain", 0.6, "字".repeat(150), true, true],
    ["academic", 0.6, "字".repeat(150), true, true],
    ["plain", 0.6, "这是长文里的短块。", true, true],
    ["plain", 0.34, "这是长文里的短块。", true, false],
    ["casual", 0.6, "字".repeat(150), true, false],
    ["casual", 0.6, "字".repeat(150), false, false],
    ["plain", 0.6, "", false, false],
  ] as const)(
    "shouldDetemplate(%s, %s, len=%s, longForm=%s) = %s",
    (style, intensity, text, longForm, expected) => {
      expect(shouldDetemplate(style, intensity, text, longForm)).toBe(expected);
    },
  );
});
