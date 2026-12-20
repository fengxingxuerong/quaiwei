import { describe, expect, it } from "vitest";
import { countFictionTells, fictionTells } from "./fiction-tells";
import { detectAI, segmentRisk } from "./detector";
import { reviewText } from "./review";

const FICTION =
  "她指尖微微泛白，声音不大却带着不容置疑的冷意。\n\n“你早就知道了？”他问。\n\n不是害怕，而是愤怒。她深吸一口气，空气仿佛瞬间凝固。她缓缓抬起头，眼底闪过一丝复杂的情绪，嘴角勾起一抹冷笑。这一刻，她终于明白，命运的齿轮已经开始转动。这不是结束，而是新的开始。";

describe("网文/叙事套式检测（第六轮）", () => {
  it("按三类套式统计命中，普通叙述不误报", () => {
    expect(
      fictionTells("她指尖微微泛白，声音不大却带着不容置疑的冷意。").map((x) => x.kind),
    ).toEqual(["微动作/体态套式", "情绪/反应套式"]);
    expect(countFictionTells("她深吸一口气，空气仿佛瞬间凝固。")).toBe(2);
    expect(countFictionTells("她缓缓抬起头，眼底闪过一丝复杂的情绪，嘴角勾起一抹冷笑。")).toBe(2);
    expect(countFictionTells("这一刻，她终于明白，命运的齿轮已经开始转动。")).toBe(2);
    expect(countFictionTells("这不是结束，而是新的开始。")).toBe(1);
    expect(countFictionTells("他把自行车停在门口，进屋倒了杯水，问母亲晚饭吃什么。")).toBe(0);
  });

  it("检测器能识别套式密集句并拉高短网文探针的代理分", () => {
    expect(segmentRisk("她深吸一口气，空气仿佛瞬间凝固。").reasons).toContain("网文套式密集");
    const report = detectAI(FICTION);
    expect(report.probability).toBeGreaterThanOrEqual(32);
    expect(report.topSegments.some((s) => s.reasons.includes("网文套式密集"))).toBe(true);
    expect(report.warnings.some((w) => w.includes("检测到网文套式"))).toBe(true);
  });

  it("审题模式列出命中句、类别计数和改写方向", () => {
    const review = reviewText(FICTION);
    expect(review.marks.length).toBeGreaterThan(0);
    expect(review.summary.some(([reason]) => reason === "网文套式密集")).toBe(true);
    expect(review.marks.some((m) => m.reasons.includes("网文套式密集"))).toBe(true);
    expect(
      review.marks.some((m) => m.suggestions.some((s) => s.includes("微动作、体态和抽象收尾"))),
    ).toBe(true);
  });

  it("长篇里零星出现两处密集套式不会按总命中数误报", () => {
    const filler = "他把自行车停在门口，进屋倒了杯水，问母亲晚饭吃什么。".repeat(80);
    const longText =
      filler +
      "她深吸一口气，空气仿佛瞬间凝固。" +
      filler +
      "她缓缓抬起头，眼底闪过一丝复杂的情绪，嘴角勾起一抹冷笑。";
    const report = detectAI(longText);
    expect(report.warnings.some((w) => w.includes("网文套式"))).toBe(false);
  });

  it("普通议论文不因新特征被误报为网文套式", () => {
    const essay =
      "这次改版把导出、搜索和批量重命名放进了同一个入口，老用户不用再翻三层菜单。测试组在 12 台旧电脑上跑了同一组操作，平均耗时从 48 秒降到 31 秒。";
    const report = detectAI(essay);
    expect(report.warnings.some((w) => w.includes("网文套式"))).toBe(false);
    expect(report.topSegments.every((s) => !s.reasons.includes("网文套式"))).toBe(true);
  });
});
