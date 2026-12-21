import { describe, expect, it } from "vitest";
import {
  mechanicalStats,
  parseCsv,
  scoreRatings,
  serializeRatings,
  type BlindKeyEntry,
  type MetaFile,
  type RatingRow,
} from "./holdout-eval.ts";

const baseRow = (over: Partial<RatingRow> = {}): RatingRow => ({
  sample_id: "HE-01",
  a_natural: "4",
  a_fidelity: "5",
  a_ai_tone: "4",
  a_errors: "0",
  b_natural: "3",
  b_fidelity: "4",
  b_ai_tone: "2",
  b_errors: "1",
  preference: "A",
  notes: "",
  ...over,
});

const meta: MetaFile = {
  version: 1,
  items: [
    { id: "HE-01", genre: "小红书种草", channel: "社交平台", focus: "营销腔", chars: 100 },
    { id: "HE-02", genre: "客服回复", channel: "在线客服", focus: "客服套话", chars: 100 },
  ],
};

describe("holdout-eval：CSV 与机械检查", () => {
  it("评分表序列化后可原样解析（含逗号/引号 notes）", () => {
    const rows = [
      baseRow({ notes: '读起来顺了, 但 "关键数字" 丢了' }),
      baseRow({ sample_id: "HE-02" }),
    ];
    const parsed = parseCsv(serializeRatings(rows));
    expect(parsed).toHaveLength(2);
    expect(parsed[0].notes).toBe('读起来顺了, 但 "关键数字" 丢了');
    expect(parsed[1].sample_id).toBe("HE-02");
  });

  it("机械保真能查出数字/行内代码/标题列表丢失与门禁", () => {
    const original = "# 标题\n\n- 共 200 篇，执行 `git push`。\n- 详见 https://example.com/a";
    const rewritten = "标题\n\n- 共 20 篇，执行 git push。\n- 详见 https://example.com/a";
    const m = mechanicalStats("HE-01", original, rewritten, {
      rewriteGate: { action: "review", change: { rate: 33 } },
    });
    expect(m.numbersMissing).toContain("200");
    expect(m.codeSpansMissing).toEqual(["`git push`"]);
    expect(m.headingKept).toBe(false);
    expect(m.listMarkersIn).toBe(2);
    expect(m.listMarkersOut).toBe(2);
    expect(m.fidelityOk).toBe(false);
    expect(m.gate).toBe("review");
  });

  it("数字齐全、代码保留、结构不变时 fidelityOk", () => {
    const original = "版本 0.9.98 支持一次导出 200 篇，执行 `git revert a1b2c3d`。";
    const rewritten = "0.9.98 版本能一次导出 200 篇，需执行 `git revert a1b2c3d`。";
    const m = mechanicalStats("HE-01", original, rewritten);
    expect(m.fidelityOk).toBe(true);
    expect(m.charsOut).toBeGreaterThan(0);
  });
});

describe("holdout-eval：盲评映射与汇总", () => {
  it("按 blind key 把 A/B 映射回原稿/改写稿并计算配对差值", () => {
    const key: Record<string, BlindKeyEntry> = {
      // HE-01：A=原稿，B=改写稿；A 自然度 4 / 改写稿 3
      "HE-01": { aIs: "original", originalChars: 10, rewrittenChars: 10 },
      // HE-02：A=改写稿，B=原稿；A 自然度 5 / 原稿 3
      "HE-02": { aIs: "rewritten", originalChars: 10, rewrittenChars: 10 },
    };
    const rows = [
      baseRow({ preference: "A" }), // HE-01: A 胜 → 原稿胜
      baseRow({
        sample_id: "HE-02",
        a_natural: "5",
        a_fidelity: "5",
        a_ai_tone: "5",
        a_errors: "0",
        b_natural: "3",
        b_fidelity: "5",
        b_ai_tone: "3",
        b_errors: "0",
        preference: "A", // HE-02: A 胜 → 改写稿胜
      }),
    ];
    const { summary, missing, invalid } = scoreRatings(rows, key, meta);
    expect(invalid).toEqual([]);
    expect(missing).toEqual([]);
    expect(summary.completed).toBe(2);
    expect(summary.original.naturalMean).toBe(3.5);
    expect(summary.rewritten.naturalMean).toBe(4);
    expect(summary.delta.natural).toBe(0.5);
    expect(summary.preference).toEqual({
      rewrittenWins: 1,
      originalWins: 1,
      ties: 0,
      winRate: 0.5,
    });
  });

  it("空白行记为 missing，格式错误记为 invalid", () => {
    const key: Record<string, BlindKeyEntry> = {
      "HE-01": { aIs: "original", originalChars: 10, rewrittenChars: 10 },
      "HE-02": { aIs: "rewritten", originalChars: 10, rewrittenChars: 10 },
    };
    const rows = [
      baseRow({
        a_natural: "",
        a_fidelity: "",
        a_ai_tone: "",
        a_errors: "",
        b_natural: "",
        b_fidelity: "",
        b_ai_tone: "",
        b_errors: "",
        preference: "",
      }),
      baseRow({ sample_id: "HE-02", preference: "C" }),
    ];
    const { summary, missing, invalid } = scoreRatings(rows, key, meta);
    expect(summary.completed).toBe(0);
    expect(missing).toEqual(["HE-01"]);
    expect(invalid.join("\n")).toContain('preference="C"');
  });
});
