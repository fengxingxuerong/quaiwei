import { describe, it, expect, vi, afterEach } from "vitest";
import { createDraftReviewer, contestInstruction } from "./draft-review";
import { DEFAULT_API, runHumanize } from "./llm";
import cases from "../../evidence/contest-2026-12-18/cases.json";
afterEach(() => vi.unstubAllGlobals());
describe("多稿比较", () => {
  it.each(cases)("按事实和表达选择 $id", ({ input, candidates, scores, expected }) => {
    const review = createDraftReviewer(input);
    const ranks = candidates.map((s, i) => review(s, scores[i]).rank);
    expect(ranks.indexOf(Math.min(...ranks))).toBe(expected);
  });
  it("不同写法有不同编辑重点，轻度不重排", () => {
    expect(new Set([0, 1, 2].map((i) => contestInstruction(i, 0.6))).size).toBe(3);
    expect(contestInstruction(1, 0.2)).toContain("保持原句次序");
  });
  it("声线相近时可在分数接近的稿件间择优，不能覆盖明显的质量差距", () => {
    const sample = "今天起风了。小猫躲在门边。".repeat(10);
    const short = "今天放晴了。小狗趴在窗边。".repeat(10);
    const long =
      "今天放晴了，小狗趴在窗边，今天放晴了，小狗趴在窗边，今天放晴了，小狗趴在窗边。".repeat(4);
    const rank = createDraftReviewer("天气晴朗。", sample);
    expect(rank(short, 11).rank).toBeLessThan(rank(long, 10).rank);
    expect(rank(short, 30).rank).toBeGreaterThan(rank(long, 10).rank);
    expect(createDraftReviewer("原文", "不足")(short, 10).distance).toBeNull();
    expect(rank("短稿。", 10).distance).toBeNull();
  });
  it("样本只参考风格，不照搬长句", () => {
    const t = "屋檐下的那只猫已经在花盆旁睡了整整一个下午没有挪过地方。";
    expect(createDraftReviewer("春天来了。", t.repeat(6))(t, 1).issues).toContain(
      "带入声线样本原句",
    );
    expect(createDraftReviewer(t, t.repeat(6))(t, 1).issues).toEqual([]);
  });
  it("真实分发入口使用不同提示，优先选择有效编辑，保留原始评分", async () => {
    const input = "为了减少排队时间，车站对检票流程进行了调整。",
      revised = "车站调整了检票流程，以缩短排队时间。";
    const writers: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { messages } = JSON.parse(String(init.body)),
          system = messages[0].content;
        let content = "12";
        if (system.includes("质检员")) content = "PASS";
        else if (system.includes("改写专家")) {
          writers.push(system);
          content = system.includes("本稿编辑重点（精简）") ? input : revised;
        }
        return Response.json({ choices: [{ message: { content } }] });
      }),
    );
    const out = await runHumanize(input, 0.6, {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "dummy",
      contestSamples: 2,
      deepMode: true,
    });
    expect(writers.length).toBe(2);
    expect(out.text).toBe(revised);
    expect(out.note).toContain("首轮选中");
    expect(out.note).toContain("2/2 稿通过");
    expect(out.note).toContain("12、12");
    expect(out.roundScores).toEqual([12, 12]);
  });
  it("择优阶段 repeated-fragment 只作减分线索，控制符与乱码仍一票否决", () => {
    const source =
      "本院认为，用人单位招用劳动者后迟迟不订立书面合同，应当向劳动者每月支付足额报酬。";
    const repeated =
      "本院认为，用人单位招用劳动者后迟迟不订立书面合同，应当向劳动者每月支付劳动合同的，应当向劳动者每月支付足额报酬。";
    const controlled =
      "本院认为，用人单位招用劳动者后迟迟不订立书面合同，</think>应当向劳动者每月支付足额报酬。";
    const garbled =
      "本院认为，用人单位招用劳动者后迟迟不订立书面合同，⟧应当向劳动者每月支付足额报酬。";
    const review = createDraftReviewer(source);
    const repeatedResult = review(repeated, 12);
    expect(repeatedResult.issues.some((x) => x.startsWith("repeated-fragment:"))).toBe(false);
    expect(Number.isFinite(repeatedResult.rank)).toBe(true);
    const controlledResult = review(controlled, 10);
    expect(controlledResult.issues).toContain("control-token:</think>");
    expect(controlledResult.rank).toBe(Infinity);
    const garbledResult = review(garbled, 10);
    expect(garbledResult.issues.some((x) => x.startsWith("garbled-symbol:U+27E7"))).toBe(true);
    expect(garbledResult.rank).toBe(Infinity);
  });
});
