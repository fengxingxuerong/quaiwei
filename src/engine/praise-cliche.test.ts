/**
 * 2026-12-25 第 37 轮：remove-the-ai-vibe S2「拔高意义」词表回归。
 *
 * 来源：竞品 score.py 的强模式 S2 把「里程碑 / 匠心 / 意义重大 / 划时代」
 * 直接判为 AI 拔高；我们只取其中不会改事实的两条，给正式安全替身，
 * 并锁住「重要里程碑 → 重要重要节点」这类叠词副作用。
 */
import { describe, it, expect } from "vitest";
import { humanize } from "./humanize";

const SOURCE = "这次发布是公司发展史上的重要里程碑，彰显了团队精益求精的匠心，具有划时代的意义。";

describe("拔高意义套话：降调但不叠词、不改事实", () => {
  it("重要里程碑 → 重要节点，划时代 → 影响深远", () => {
    for (const seed of [1, 2, 3]) {
      const out = humanize(SOURCE, { intensity: 0.9, seed });
      expect(out, `seed=${seed}`).toContain("重要节点");
      expect(out, `seed=${seed}`).not.toContain("重要重要");
      expect(out, `seed=${seed}`).toContain("影响深远");
      expect(out, `seed=${seed}`).not.toMatch(/具有影响深远的意义/);
    }
  });

  it("不改动事实性数字与主体", () => {
    const out = humanize(SOURCE, { intensity: 0.9, seed: 1 });
    expect(out).toContain("这次发布");
    expect(out).toContain("公司发展史");
  });

  it("第一/第二/第三三项并列不被切开", () => {
    const src =
      "第一本让我明白耐心的重要性，第二本让我理解节俭的价值，第三本则让我体会分享的意义。";
    const out = humanize(src, { intensity: 0.8, seed: 20261224 });
    expect(out).toContain("第一本");
    expect(out).toMatch(/第一本[^。]*第二本[^。]*第三本/);
    expect((out.match(/[。！？]/g) ?? []).length).toBe(1);
  });
});
