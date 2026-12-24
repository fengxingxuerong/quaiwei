/**
 * 2026-12-25 第 41 轮：长文定向重写回归。
 *
 * 守住四件事：
 *  1) <1200 字不做长文重写；
 *  2) 计划动作只删枚举/收尾路标，引用、示例、代码行不动；
 *  3) 模板段改写必须过 compareFidelity，有 block/review 就整段回退；
 *  4) 墙段只按句末切段，标题/数字/引用不被改。
 */
import { describe, it, expect } from "vitest";
import { rewriteLongform, applyLongPlanActions } from "./longform-rewrite";
import { compareFidelity } from "./fidelity-compare";

const TEMPLATE_PARA =
  "首先，团队紧紧围绕年度目标持续加大投入，不断完善协同机制，取得了显著成效。其次，各项工作进一步深入推进，切实提升了整体效率。综上所述，下一步将继续坚定不移地推进高质量发展。";

/** 没有“首先/其次/一是/综上所述”的模板段：动作层不动，只走 humanize。 */
const PLAIN_TEMPLATE_PARA =
  "团队紧紧围绕年度目标持续加大投入，不断完善协同机制，取得了显著成效。各项工作进一步深入推进，切实提升了整体效率。";

const WALL = Array.from(
  { length: 8 },
  (_, i) =>
    `第 ${i + 1} 项事实记录显示，该模块在 2026 年 3 月完成了第 ${i + 1} 轮验证，参与人数为 ${10 + i} 人，记录编号为 R-${100 + i}，结论与上一轮保持一致。`,
).join("");

const EXTRA = Array.from(
  { length: 14 },
  (_, i) =>
    `补充记录 ${i + 1}：该模块在 2026 年 4 月完成了第 ${i + 1} 次复核，参与人数为 ${20 + i} 人，记录编号为 S-${200 + i}，结论与上一轮保持一致。`,
).join("");

/** 引用块不是「墙段」：切开会破坏 Markdown 引用连续性，必须原样保留。 */
const QUOTE = `> ${Array.from(
  { length: 7 },
  (_, i) => `引用第 ${i + 1} 句说明该结论来自历史记录，编号 Q-${300 + i}。`,
).join("")}`;

/** 四空格缩进代码块同样不能切：插空行会改变代码块语义。 */
const INDENTED_CODE = `    ${Array.from(
  { length: 7 },
  (_, i) => `代码第 ${i + 1} 行说明该步骤的输入参数，编号 C-${400 + i}。`,
).join("")}`;

const DOC = `# 长文重写测试

## 一、背景

${TEMPLATE_PARA}

## 二、事实

${WALL}

${EXTRA}

${QUOTE}

${INDENTED_CODE}

## 三、结论

以上记录均已归档，后续按计划复核。`;

describe("rewriteLongform", () => {
  it("计划动作只删枚举/收尾路标，不改命题", () => {
    expect(applyLongPlanActions("首先，甲；其次，乙；最后，丙。", ["collapse-enumeration"])).toBe(
      "甲；乙；丙。",
    );
    expect(applyLongPlanActions("首先，甲；其次，乙；再次，丙。", ["collapse-enumeration"])).toBe(
      "甲；乙；丙。",
    );
    expect(
      applyLongPlanActions("首先运行 A；其次，再次运行 B；最后收尾。", ["collapse-enumeration"]),
    ).toBe("运行 A；再次运行 B；收尾。");
    expect(
      applyLongPlanActions("首先，甲；其次，乙；再次，丙；最后，丁。", ["collapse-enumeration"], {
        collapseStyle: "connective",
      }),
    ).toBe("甲；同时，乙；此外，丙；最终，丁。");
    expect(
      applyLongPlanActions("首先运行 A；其次，再次运行 B；最后收尾。", ["collapse-enumeration"], {
        collapseStyle: "connective",
      }),
    ).toBe("运行 A；同时，再次运行 B；收尾。");
    expect(applyLongPlanActions("下一步，将继续完善服务。", ["rewrite-closing"])).toBe(
      "接下来，会继续完善服务。",
    );
    expect(applyLongPlanActions("只有这样，才能把事做完。", ["rewrite-closing"])).toBe(
      "这样，才能把事做完。",
    );
    expect(applyLongPlanActions("近年来的变化值得关注。", ["rewrite-opening"])).toBe(
      "近年来的变化值得关注。",
    );
    expect(applyLongPlanActions("首先做 A，最后阶段复盘。", ["collapse-enumeration"])).toBe(
      "做 A，最后阶段复盘。",
    );
    expect(applyLongPlanActions("**触发词：** 一方面……另一方面……", ["collapse-enumeration"])).toBe(
      "**触发词：** 一方面……另一方面……",
    );
    expect(applyLongPlanActions("**词表：** 综上所述、总而言之、下一步", ["rewrite-closing"])).toBe(
      "**词表：** 综上所述、总而言之、下一步",
    );
    expect(
      applyLongPlanActions("说明（综上所述、下一步等套话，不要照抄）", ["rewrite-closing"]),
    ).toBe("说明（综上所述、下一步等套话，不要照抄）");
    expect(applyLongPlanActions("> 首先，甲；其次，乙。", ["collapse-enumeration"])).toBe(
      "> 首先，甲；其次，乙。",
    );
    expect(
      applyLongPlanActions("const text = '首先...其次...最后...';", ["collapse-enumeration"]),
    ).toBe("const text = '首先...其次...最后...';");
    expect(applyLongPlanActions("词汇：套话（首先其次最后）", ["collapse-enumeration"])).toBe(
      "词汇：套话（首先其次最后）",
    );
    expect(
      applyLongPlanActions("其一，短期债务风险上升。\n其二，无息负债更脆弱。", [
        "collapse-enumeration",
      ]),
    ).toBe("短期债务风险上升。\n无息负债更脆弱。");
    expect(applyLongPlanActions("再次打开，再次退出。", ["collapse-enumeration"])).toBe(
      "再次打开，再次退出。",
    );
    expect(applyLongPlanActions("“首先，甲；其次，乙。”", ["collapse-enumeration"])).toBe(
      "“首先，甲；其次，乙。”",
    );
    expect(applyLongPlanActions("原文", [])).toBe("原文");
    expect(applyLongPlanActions("其一，甲；其二，乙。", ["collapse-enumeration"])).toBe("甲；乙。");
    expect(applyLongPlanActions("一方面甲，另一方面乙。", ["collapse-enumeration"])).toBe(
      "甲，乙。",
    );
    expect(applyLongPlanActions("首先甲，然后乙，最后丙。", ["collapse-enumeration"])).toBe(
      "甲，乙，丙。",
    );
    expect(applyLongPlanActions("首先甲，然后乙。", ["collapse-enumeration"])).toBe("甲，乙。");
    expect(
      applyLongPlanActions("它首先来自材料，其次来自说话位置，最后才是语气。", [
        "collapse-enumeration",
      ]),
    ).toBe("它来自材料，也来自说话位置，最后才是语气。");
    expect(
      applyLongPlanActions("- 骨架：硬凑三个层面、首先其次最后、每点「标签：解释」。", [
        "collapse-enumeration",
      ]),
    ).toBe("- 骨架：硬凑三个层面、首先其次最后、每点「标签：解释」。");
    expect(applyLongPlanActions("首先，甲。", ["rewrite-opening"])).toBe("甲。");
    expect(applyLongPlanActions("由此可见，方案可行。", ["rewrite-closing"])).toBe("方案可行。");
  });

  it("短于门槛原样返回", () => {
    const short = "# 标题\n\n这是一段不到一千二百字的短文。";
    const r = rewriteLongform(short, { intensity: 0.8, seed: 1 });
    expect(r.text).toBe(short);
    expect(r.report.eligible).toBe(false);
  });

  it("模板段改写过 compare；墙段按句末切分且不改事实", () => {
    const r = rewriteLongform(DOC, { intensity: 0.8, seed: 20261224 });
    expect(r.report.eligible).toBe(true);
    expect(r.report.changedTargets).toBeGreaterThanOrEqual(1);
    expect(r.report.actionsApplied).toBeGreaterThanOrEqual(1);
    expect(r.report.splitWalls).toBeGreaterThanOrEqual(1);
    expect(compareFidelity(DOC, r.text).blocks).toBe(0);
    expect(r.text).toContain("# 长文重写测试");
    expect(r.text).toContain("2026 年 3 月");
    expect(r.text).toContain("R-100");
    expect(r.text).toContain(QUOTE);
    expect(r.text).toContain(INDENTED_CODE);
  });

  it("没有可执行动作的模板段只走 humanize，动作计数为 0", () => {
    const plainDoc = DOC.replace(TEMPLATE_PARA, PLAIN_TEMPLATE_PARA);
    const r = rewriteLongform(plainDoc, { intensity: 0.8, seed: 20261224 });
    expect(r.report.changedTargets).toBeGreaterThanOrEqual(1);
    expect(r.report.actionsApplied).toBe(0);
  });

  it("关闭 splitWalls 时不切墙段", () => {
    const r = rewriteLongform(DOC, { intensity: 0.8, seed: 20261224, splitWalls: false });
    expect(r.report.splitWalls).toBe(0);
  });

  it("强度 0：整篇原样返回，不剥动作也不切墙", () => {
    const r = rewriteLongform(DOC, { intensity: 0, seed: 20261224 });
    expect(r.text).toBe(DOC);
    expect(r.report.changedTargets).toBe(0);
    expect(r.report.splitWalls).toBe(0);
  });

  it("没有句末标点的长段不硬切", () => {
    const noPunct = `# 长文重写测试

## 一、背景

${"甲".repeat(1300)}

## 二、结论

以上记录均已归档，后续按计划复核。`;
    const r = rewriteLongform(noPunct, { intensity: 0.8, seed: 20261224 });
    expect(r.report.splitWalls).toBe(0);
  });

  it("CRLF 文档保留 Windows 行尾，不混入裸 LF 空行", () => {
    const crlf = DOC.replace(/\n/g, "\r\n");
    const r = rewriteLongform(crlf, { intensity: 0.8, seed: 20261224 });
    expect(r.text).toContain("\r\n\r\n");
    expect(r.text).not.toMatch(/[^\r]\n\n/);
  });
});
