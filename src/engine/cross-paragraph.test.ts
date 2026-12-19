import { describe, expect, it } from "vitest";
import { candidateReview } from "./candidate-quality";
import { explicitConflicts, reviewRelations } from "./meaning";
import { llmOutputIssues } from "../api/llm-output-guard";
import cases from "../../evidence/context-2026-12-18/before.json";

describe("跨段核对", () => {
  it.each(cases)("拦截 $id", ({ input, bad }) => {
    expect(candidateReview(input)(bad)).toBe("reject");
    expect(llmOutputIssues(input, bad)).toContainEqual(expect.stringMatching(/^fact-conflict:/));
    expect(reviewRelations(input)(bad).length).toBeGreaterThan(0);
  });
  it.each([
    [
      "双方分别为甲方和乙方。\n前者付费，后者交货。",
      "双方分别为乙方和甲方。\n前者交货，后者付费。",
    ],
    ["临时停电。\n因此，演出延后一天。", "临时停电。\r\n\r\n所以演出延后一天。"],
    ["演出取消。\n不过，交通仍然拥堵。", "演出取消。\n但交通仍然拥堵。"],
    ["小赵在场。\n他交了报告。", "小赵在场。\n小赵交了报告。"],
    ["她说。\n“他交了报告。”", "她说。\n“她交了报告。”"],
  ])("不误拦等义或超出判断范围的片段 %s", (a, b) => {
    expect(explicitConflicts(a, b)).toEqual([]);
    expect(reviewRelations(a)(b)).toEqual([]);
  });
});
