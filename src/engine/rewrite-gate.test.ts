import { describe, it, expect } from "vitest";
import {
  changeRateGate,
  changeRateThresholds,
  degenerationIssues,
  formatRewriteGate,
  rewriteGate,
} from "./rewrite-gate";
import { humanize } from "./humanize";
import { humanizeBestOf } from "./humanize-bestof";
import type { RewriteGateReport } from "./rewrite-gate";

/** 生成互不相同的句子，避免重复字符让 LCS 出现歧义 */
function distinctSentence(index: number, len = 10): string {
  return String.fromCharCode(0x4e00 + index).repeat(len) + "。";
}

function joined(from: number, count: number, len = 10): string {
  return Array.from({ length: count }, (_, i) => distinctSentence(from + i, len)).join("");
}

describe("改动率预算（对标 im-not-ai 阈值曲线）", () => {
  it("≤150 字用 55/75，150~400 线性回落，>400 用 30/50", () => {
    expect(changeRateThresholds(80)).toEqual({ warningAt: 55, rollbackAt: 75 });
    expect(changeRateThresholds(150)).toEqual({ warningAt: 55, rollbackAt: 75 });
    expect(changeRateThresholds(400)).toEqual({ warningAt: 30, rollbackAt: 50 });
    expect(changeRateThresholds(1000)).toEqual({ warningAt: 30, rollbackAt: 50 });
    // 中点单调递减且不越界
    const mid = changeRateThresholds(275);
    expect(mid.warningAt).toBeGreaterThanOrEqual(30);
    expect(mid.warningAt).toBeLessThanOrEqual(55);
    expect(mid.rollbackAt).toBeGreaterThanOrEqual(50);
    expect(mid.rollbackAt).toBeLessThanOrEqual(75);
    expect(mid.rollbackAt).toBeGreaterThan(mid.warningAt);
  });

  it("原文与改写稿相同：rate=0、状态 low", () => {
    const src = joined(0, 10);
    const g = changeRateGate(src, src);
    expect(g.rate).toBe(0);
    expect(g.status).toBe("low");
    expect(g.reason).toContain("几乎未改动");
  });

  it("短稿改 6/10 句：过 55% 预警线但未到 75% 回退线", () => {
    const src = joined(0, 10);
    const out = joined(100, 6) + joined(6, 4);
    const g = changeRateGate(src, out);
    expect(g.rate).toBeGreaterThanOrEqual(50);
    expect(g.rate).toBeLessThan(75);
    expect(g.status).toBe("warn");
  });

  it("短稿改 9/10 句：越过 75% 回退线", () => {
    const src = joined(0, 10);
    const out = joined(100, 9) + joined(9, 1);
    const g = changeRateGate(src, out);
    expect(g.rate).toBeGreaterThanOrEqual(75);
    expect(g.status).toBe("rollback");
  });

  it("长稿改 35%：进入 30% 预警；改 60%：回退", () => {
    const src = joined(0, 40); // 440 字，走 >400 字的 30/50 档
    const warnOut = joined(200, 14) + joined(14, 26);
    const warn = changeRateGate(src, warnOut);
    expect(warn.status).toBe("warn");

    const badOut = joined(300, 24) + joined(24, 16);
    const bad = changeRateGate(src, badOut);
    expect(bad.status).toBe("rollback");
  });

  it("空文本不报错", () => {
    const g = changeRateGate("", "");
    expect(g.rate).toBe(0);
    expect(g.status).toBe("ok");
  });
});

describe("退化检查", () => {
  const base = "这是一段普通的中文说明文字，内容没有异常。";

  it("空输出：阻断", () => {
    const issues = degenerationIssues(base, "   ");
    expect(issues.some((i) => i.code === "empty-output" && i.severity === "blocking")).toBe(true);
  });

  it("新增 AI 拒答/元话语：阻断；原文自带同样句子不误报", () => {
    const meta = base + "作为一个AI，我无法完成这个请求。";
    expect(
      degenerationIssues(base, meta).some(
        (i) => i.code === "ai-meta-or-refusal" && i.severity === "blocking",
      ),
    ).toBe(true);
    // 原文本来就有这句话且原样保留 → 不新增、不判罪
    const src = `${meta}`;
    expect(degenerationIssues(src, src).some((i) => i.code === "ai-meta-or-refusal")).toBe(false);
  });

  it("新增输出脚手架说明：阻断", () => {
    const out = "改写说明：调整了句式。\n" + base;
    expect(degenerationIssues(base, out).some((i) => i.code === "ai-meta-or-refusal")).toBe(true);
  });

  it("新增括号省略占位符与 TODO 标记：阻断；原文自带不误报（对标 oh-story）", () => {
    const omitted = base.replace("内容没有异常。", "内容没有异常（此处省略）。");
    expect(
      degenerationIssues(base, omitted).some(
        (i) => i.code === "ai-meta-or-refusal" && i.severity === "blocking",
      ),
    ).toBe(true);
    const todo = base + "\nTODO 补充结论。";
    expect(degenerationIssues(base, todo).some((i) => i.code === "ai-meta-or-refusal")).toBe(true);
    // 原文本来就带占位说明且原样保留 → 不新增、不判罪
    expect(degenerationIssues(omitted, omitted).some((i) => i.code === "ai-meta-or-refusal")).toBe(
      false,
    );
  });

  it("新增作者元声明头注：阻断；原文自带不误报（对标 oh-story）", () => {
    const authored = "作者有话说：求收藏求追读。\n" + base;
    expect(degenerationIssues(base, authored).some((i) => i.code === "ai-meta-or-refusal")).toBe(
      true,
    );
    expect(
      degenerationIssues(authored, authored).some((i) => i.code === "ai-meta-or-refusal"),
    ).toBe(false);
  });

  it("新增英文模型开场/拒答：阻断；原文自带不误报（对标 oh-story）", () => {
    const withPrefix = "Certainly! Here's the revised text:\n" + base;
    expect(
      degenerationIssues(base, withPrefix).some(
        (i) => i.code === "ai-meta-or-refusal" && i.severity === "blocking",
      ),
    ).toBe(true);
    const refusal = base + "\nAs an AI language model, I cannot rewrite this request.";
    expect(degenerationIssues(base, refusal).some((i) => i.code === "ai-meta-or-refusal")).toBe(
      true,
    );
    // 原文自带英文模型开场且原样保留 → 不新增、不判罪
    expect(
      degenerationIssues(withPrefix, withPrefix).some((i) => i.code === "ai-meta-or-refusal"),
    ).toBe(false);
    // 普通英文句子（非模型开场）不误报
    expect(
      degenerationIssues(base, base + "\nThe team reviewed the report and fixed the issue.").some(
        (i) => i.code === "ai-meta-or-refusal",
      ),
    ).toBe(false);
  });

  it("新增 Markdown 粗体残留：阻断", () => {
    const out = "这是一段**普通的中文说明文字**，内容没有异常。";
    expect(degenerationIssues(base, out).some((i) => i.code === "markdown-bold-residue")).toBe(
      true,
    );
    // 原文自带粗体，未新增 → 不报
    const src = "这是一段**普通**的中文说明文字。";
    expect(degenerationIssues(src, src).some((i) => i.code === "markdown-bold-residue")).toBe(
      false,
    );
  });

  it("重复整句：阻断；原文已有重复不误报", () => {
    const sentence = "这是一段比较长的中文句子用于重复检测。";
    const src = `开头。${sentence}`;
    const out = `开头。${sentence}${sentence}`;
    const issues = degenerationIssues(src, out);
    expect(issues.some((i) => i.code === "repetition" && i.severity === "blocking")).toBe(true);
    expect(degenerationIssues(out, out).some((i) => i.code === "repetition")).toBe(false);
  });

  it("短语循环复读：阻断；单字重叠（哈哈哈哈）不误报", () => {
    const src = "他笑着说了一句普通的话。";
    const loop = "他笑着说了一句普通的话，好的好的好的。";
    expect(degenerationIssues(src, loop).some((i) => i.code === "repetition")).toBe(true);
    const laugh = "他笑着说了一句普通的话，哈哈哈哈哈哈哈。";
    expect(degenerationIssues(src, laugh).some((i) => i.code === "repetition")).toBe(false);
  });

  it("结尾悬空标点或丢失句末标点且缩短：阻断", () => {
    const src = "第一句话说明背景。第二句话给出结论，并且补了一句完整收尾。";
    const dangling = "第一句话说明背景。第二句话给出结论，";
    expect(degenerationIssues(src, dangling).some((i) => i.code === "truncation")).toBe(true);
    const cut = "第一句话说明背景。第二句话给出结论";
    expect(degenerationIssues(src, cut).some((i) => i.code === "truncation")).toBe(true);
    // 正常保留句末标点不报
    expect(
      degenerationIssues(src, "第一句话说明背景。第二句话给出结论。").some(
        (i) => i.code === "truncation",
      ),
    ).toBe(false);
  });

  it("语言漂移：整段变英文阻断；新增少量英文词只预警", () => {
    const src = "这是一段中文正文，讲述产品设计的来龙去脉，内容足够长以触发语言漂移检查。";
    const english =
      "This is an English paragraph describing the product design background and decisions.";
    expect(
      degenerationIssues(src, english).some(
        (i) => i.code === "language-drift" && i.severity === "blocking",
      ),
    ).toBe(true);

    const mixed = "这是一段中文正文，讲述 cat dog fox 的来龙去脉，内容足够长以触发语言漂移检查。";
    const issues = degenerationIssues(src, mixed);
    expect(issues.some((i) => i.code === "language-drift" && i.severity === "warning")).toBe(true);
  });

  it("正常中文改写不报任何退化项", () => {
    expect(degenerationIssues(base, "这段中文说明很普通，内容没有异常。")).toEqual([]);
  });
});

describe("综合门禁 rewriteGate", () => {
  it("普通通过 / 退化回退 / 预警复核", () => {
    const src = joined(0, 10);
    const ok = rewriteGate(src, src);
    expect(ok.action).toBe("pass");

    const withMeta = rewriteGate(src, src + "作为AI，我无法完成。");
    expect(withMeta.action).toBe("rollback");
    expect(withMeta.reasons.length).toBeGreaterThan(0);

    const out = joined(100, 6) + joined(6, 4);
    const warn = rewriteGate(src, out);
    expect(warn.action).toBe("review");
    expect(formatRewriteGate(ok)).toContain("改动率 0%");
    expect(formatRewriteGate(warn)).toContain("需复核");
  });
});

describe("引擎接入", () => {
  const text =
    "值得注意的是，随着人工智能技术的不断发展，越来越多的企业开始关注数字化转型。综上所述，数字化转型不仅是技术的升级，更是组织能力的全面提升。";

  it("humanize 默认触发 onRewriteGate 回调，正常稿通过", () => {
    let report: RewriteGateReport | undefined;
    const out = humanize(text, { intensity: 0.6, seed: 42, onRewriteGate: (g) => (report = g) });
    expect(report).toBeDefined();
    expect(report!.action).toBe("pass");
    expect(out.length).toBeGreaterThan(0);
  });

  it("rewriteGate:false 关闭门禁时不回调", () => {
    let called = false;
    const out = humanize(text, {
      intensity: 0.6,
      seed: 42,
      rewriteGate: false,
      onRewriteGate: () => {
        called = true;
      },
    });
    expect(called).toBe(false);
    expect(out.length).toBeGreaterThan(0);
  });

  it("改写稿越过回退线时 humanize 整篇回退原文（真实触发门禁）", () => {
    // 短稿 100% 套话，0.9 档未门禁产出改动率 100% → 触发回退
    const cliche = "值得注意的是，综上所述，毋庸置疑。";
    const ungated = humanize(cliche, { intensity: 0.9, seed: 42, rewriteGate: false });
    expect(ungated).not.toBe(cliche);

    let report: RewriteGateReport | undefined;
    const gated = humanize(cliche, {
      intensity: 0.9,
      seed: 42,
      onRewriteGate: (g) => (report = g),
    });
    expect(gated).toBe(cliche);
    expect(report?.action).toBe("rollback");
    expect(report?.change.status).toBe("rollback");
  });

  it("humanizeBestOf 返回 gate 并只对中选稿回调一次", () => {
    let calls = 0;
    const r = humanizeBestOf(text, {
      seed: 7,
      candidates: 3,
      onRewriteGate: () => {
        calls++;
      },
    });
    expect(r.gate).toBeDefined();
    expect(r.gate.action).not.toBe("rollback");
    expect(calls).toBe(1);
  });

  it("humanizeBestOf 空输入保留原文并返回门禁报告", () => {
    const r = humanizeBestOf("   ", { seed: 1, candidates: 1 });
    expect(r.keptOriginal).toBe(true);
    expect(r.gate.action).toBe("pass");
  });
});

describe("标点膨胀只在正式稿拦截（2026-12-24）", () => {
  const src = "本次评审认为，方案总体可行，风险基本可控，后续按计划推进。";
  const out = "本次评审认为。方案总体可行。风险基本可控。后续按计划推进。";

  it("documentLike=true：内容几乎未改、句末标点 1→4 → rollback", () => {
    const gate = rewriteGate(src, out, { documentLike: true });
    expect(gate.action).toBe("rollback");
    expect(gate.degeneration.some((i) => i.code === "punctuation-inflation")).toBe(true);
  });

  it("纯标点切碎：内容字符完全一致、句末标点净增 → v0.9.115 起全局回退", () => {
    const gate = rewriteGate(src, out);
    expect(gate.action).toBe("rollback");
    expect(gate.degeneration.some((i) => i.code === "punctuation-inflation")).toBe(true);
  });

  it("长文容差：200 句只多 3 个句号不整篇回退（6.5 万字论文场景）", () => {
    const longSrc = "内容保持不变，继续推进此项工作。".repeat(200);
    const longOut = longSrc.replace(/，/g, (_m: string, i: number) => (i < 3 ? "。" : _m));
    const gate = rewriteGate(longSrc, longOut, { documentLike: true });
    expect(gate.degeneration.some((i) => i.code === "punctuation-inflation")).toBe(false);
  });

  it("allowPurePunctuationSplit=true 保留历史逃生口（sentenceBoundary=legacy）", () => {
    const gate = rewriteGate(src, out, { allowPurePunctuationSplit: true });
    expect(gate.degeneration.some((i) => i.code === "punctuation-inflation")).toBe(false);
  });

  it("force 强改档：同样的低改动切句不再回退（长文强改场景）", () => {
    const gate = rewriteGate(src, out, { documentLike: true, force: true });
    expect(gate.action).not.toBe("rollback");
    expect(gate.degeneration.some((i) => i.code === "punctuation-inflation")).toBe(false);
  });
});
