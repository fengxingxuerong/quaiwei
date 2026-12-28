import { describe, expect, it } from "vitest";
import { diagnoseBeforeRewrite, formatDiagnosis } from "./preflight-diagnosis.ts";

describe("diagnoseBeforeRewrite", () => {
  it("干净短文：代理分低、模板为 0，建议先别改", () => {
    const d = diagnoseBeforeRewrite(
      "今天开了三个会，最后一个拖到六点半。回家路上买了半斤草莓，挺甜。",
    );
    expect(d.score).toBeLessThan(10);
    expect(d.template.total).toBe(0);
    expect(d.action.id).toBe("skip");
    expect(d.examples).toEqual([]);
  });

  it("AI 套话稿：命中模板/标点，给出例子和标准以上动作", () => {
    const d = diagnoseBeforeRewrite(
      "值得注意的是，随着人工智能技术的发展，企业数字化转型已成为大势所趋。首先，要赋能组织协同；其次，要打造闭环；综上所述，只有这样才能实现高质量发展。",
    );
    expect(d.score).toBeGreaterThanOrEqual(18);
    expect(d.template.total).toBeGreaterThan(0);
    expect(d.punctuation.semicolon).toBeGreaterThan(0);
    expect(d.examples.length).toBeGreaterThan(0);
    expect(["standard", "deep"]).toContain(d.action.id);
    expect(d.signals.some((s) => s.key === "template" && s.level !== "ok")).toBe(true);
  });

  it("空输入不崩，格式含代理分和建议", () => {
    const d = diagnoseBeforeRewrite("");
    expect(d.score).toBe(0);
    expect(formatDiagnosis(d, "空稿")).toContain("改前诊断 · 空稿");
    expect(formatDiagnosis(d, "空稿")).toContain("建议：先别改");
    expect(d.caveat).toContain("不等于 AI 检测结果");
  });

  it("长文段落过少时结构信号给出 watch", () => {
    const d = diagnoseBeforeRewrite(`${"这是一段很长的说明文字，".repeat(120)}`);
    expect(d.structure.paragraphs).toBe(1);
    expect(d.signals.find((s) => s.key === "structure")?.level).toBe("watch");
  });

  it("模板句本身也能举例；重复句只记一次，最多 3 条", () => {
    const one = "首先，把门关上。";
    const d = diagnoseBeforeRewrite(`${one}${one}其次，把灯关掉。最后，锁门。`);
    expect(d.examples.length).toBeGreaterThan(0);
    expect(d.examples[0].reason).toContain("模板标记");
    expect(new Set(d.examples.map((e) => e.sentence)).size).toBe(d.examples.length);
  });

  it("长文有 4 段以上时结构信号不再报警", () => {
    const para = "这是一段很长的说明文字。".repeat(50);
    const d = diagnoseBeforeRewrite(`${para}\n\n${para}\n\n${para}\n\n${para}`);
    expect(d.structure.paragraphs).toBe(4);
    expect(d.signals.find((s) => s.key === "structure")?.level).toBe("ok");
  });

  it("标点处于 8–12/千字时给 watch，而不是 risk", () => {
    const body = `${"这是一段正常说明文字".repeat(9)}；结尾。`;
    const d = diagnoseBeforeRewrite(body);
    expect(d.punctuation.per1k).toBeGreaterThanOrEqual(8);
    expect(d.punctuation.per1k).toBeLessThan(12);
    expect(d.signals.find((s) => s.key === "punct")?.level).toBe("watch");
  });
});
