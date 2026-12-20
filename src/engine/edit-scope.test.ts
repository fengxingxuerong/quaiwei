import { describe, expect, it } from "vitest";
import { editScopeViolations, formatEditScopeReport } from "./edit-scope";

const S1 = "第一句说明项目背景和主要目标，并交代了时间安排。";
const S2 = "第二句列出测试范围和验收标准，供团队逐项核对。";
const S3 = "第三句记录发现的问题和修改建议，方便后续复查。";
const S4 = "第四句汇总本轮结论和下一步计划，并同步给相关人员。";
const SRC = S1 + S2 + S3 + S4;

describe("编辑范围契约 editScopeViolations（对标 shuorenhua）", () => {
  it("structural：不限制结构，删句/并句/重排都不报", () => {
    expect(editScopeViolations(SRC, S4 + S2 + S1, "structural")).toEqual([]);
  });

  it("bounded / in-place：点状换词、句内改写不误报", () => {
    const out = S1.replace("主要目标", "核心目标") + S2 + S3 + S4.replace("下一步计划", "后续安排");
    expect(editScopeViolations(SRC, out, "bounded")).toEqual([]);
    expect(editScopeViolations(SRC, out, "in-place")).toEqual([]);
  });

  it("bounded 捕获整句删除", () => {
    const v = editScopeViolations(SRC, S1 + S3 + S4, "bounded");
    expect(v.some((x) => x.code === "sentence-deleted")).toBe(true);
  });

  it("bounded 捕获并句（相邻两句映射到同一输出句）", () => {
    const merged = S2.replace("。", "，") + S3;
    const out = S1 + merged + S4;
    const v = editScopeViolations(SRC, out, "bounded");
    expect(v.some((x) => x.code === "sentence-merged")).toBe(true);
  });

  it("bounded 捕获句序重排", () => {
    const out = S1 + S3 + S2 + S4;
    const v = editScopeViolations(SRC, out, "bounded");
    expect(v.some((x) => x.code === "sentence-reordered")).toBe(true);
  });

  it("bounded 允许拆长句；in-place 不允许句界变化", () => {
    const split = "第一句说明项目背景和主要目标。并交代了时间安排。" + S2 + S3 + S4;
    expect(editScopeViolations(SRC, split, "bounded")).toEqual([]);
    const inPlace = editScopeViolations(SRC, split, "in-place");
    expect(inPlace.some((x) => x.code === "sentence-boundary-changed")).toBe(true);
  });

  it("段落数变化：bounded / in-place 都报", () => {
    const out = SRC.replace("时间安排。", "时间安排。\n\n");
    expect(
      editScopeViolations(SRC, out, "bounded").some((x) => x.code === "paragraph-count-changed"),
    ).toBe(true);
    expect(
      editScopeViolations(SRC, out, "in-place").some((x) => x.code === "paragraph-count-changed"),
    ).toBe(true);
  });

  it("原文本身复沓/排比时不误报并句", () => {
    const repeated = "团队逐项核对了所有测试记录，并整理形成问题清单。";
    const src = repeated + repeated;
    // 输出只保留一份内容（两原句高度相似，按复沓豁免）
    expect(
      editScopeViolations(src, repeated, "bounded").some((x) => x.code === "sentence-merged"),
    ).toBe(false);
  });

  it("同文与重复句不误报重排（对齐需单调，不贪心命中开头副本）", () => {
    const dup = S1 + S2 + S1 + S3;
    expect(editScopeViolations(dup, dup, "bounded")).toEqual([]);
    const edited = dup.replace(S3, S3.replace("复查", "复核"));
    expect(editScopeViolations(dup, edited, "bounded")).toEqual([]);
    expect(editScopeViolations(dup, edited, "in-place")).toEqual([]);
  });

  it("段落整段互换：极短段落没有句子锚点也能抓住 paragraph-reordered", () => {
    const src = "第一段很短。\n\n第二段也短。\n\n第三段更短。";
    const swapped = "第三段更短。\n\n第二段也短。\n\n第一段很短。";
    const v = editScopeViolations(src, swapped, "bounded");
    expect(v.some((x) => x.code === "paragraph-reordered")).toBe(true);
    const edited = "第一段挺短。\n\n第二段也短。\n\n第三段更短。";
    expect(
      editScopeViolations(src, edited, "bounded").some((x) => x.code === "paragraph-reordered"),
    ).toBe(false);
  });

  it("极短句不作锚点，不误报删除", () => {
    expect(editScopeViolations("好的。收到。", "好的。", "bounded")).toEqual([]);
  });

  it("空输出按整句删除处理；空原文不报", () => {
    expect(
      editScopeViolations(SRC, "   ", "bounded").some((x) => x.code === "sentence-deleted"),
    ).toBe(true);
    expect(editScopeViolations("   ", "   ", "bounded")).toEqual([]);
  });

  it("报告摘要可读", () => {
    expect(
      formatEditScopeReport({ scope: "structural", enforced: false, ok: true, violations: [] }),
    ).toContain("structural");
    expect(
      formatEditScopeReport({
        scope: "bounded",
        enforced: true,
        ok: false,
        violations: [{ code: "sentence-merged", message: "x" }],
        fallback: "preserve",
      }),
    ).toContain("sentence-merged");
  });
});
