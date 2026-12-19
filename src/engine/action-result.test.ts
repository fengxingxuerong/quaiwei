import { describe, it, expect } from "vitest";
import { condensePlain } from "./plain-writing";
import { candidateReview } from "./candidate-quality";
import { llmOutputIssues } from "../api/llm-output-guard";
import { reviewRelations } from "./meaning";

describe("同一动作的结果与事实归属", () => {
  it("把检查和对应结果放在一起", () => {
    expect(condensePlain("技术组检查了楼道。检查结果显示，照明正常。", 0.6)).toBe(
      "技术组检查了楼道，发现照明正常。",
    );
  });
  it.each([
    "技术组检查了楼道。调查结果显示，照明正常。",
    "我们没有检查了故障的电表。检查结果显示，照明正常。",
    "技术组检查了楼道。\n检查结果显示，照明正常。",
    "“技术组检查了楼道。检查结果显示，照明正常。”",
    "如果技术组检查了楼道。检查结果显示，照明正常。",
    "技术组检查了楼道。检查结果显示，",
  ])("保持边界 %s", (s) => expect(condensePlain(s, 0.6)).toBe(s));
  it.each([
    ["甲组和乙组分别收到 16 份和 24 份。", "乙组和甲组分别收到 16 份和 24 份。", "数字归属"],
    ["东仓、西仓分别存放 3 箱、7 箱。", "西仓、东仓分别存放 3 箱、7 箱。", "数字归属"],
    ["公司尚未收到货款。", "公司已收到货款。", "否定状态"],
    ["材料已经通过审核。", "材料未通过审核。", "否定状态"],
  ])("拒绝事实反转 %s", (a, b, warning) => {
    expect(reviewRelations(a)(b)).toContain(warning);
    expect(candidateReview(a)(b)).toBe("reject");
    expect(llmOutputIssues(a, b)).toContain("fact-conflict:" + warning);
  });
  it("允许保持对象对应的换序和等义改写", () => {
    expect(
      reviewRelations("甲组和乙组分别收到 16 份和 24 份。")("乙组和甲组分别收到 24 份和 16 份。"),
    ).toEqual([]);
    expect(reviewRelations("公司还没有收到货款。")("公司尚未收到货款。")).toEqual([]);
  });
});
