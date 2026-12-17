import { describe, expect, it } from "vitest";
import { templateMarkerStats } from "./long-metrics.ts";

describe("long-metrics（长文模板标记指标）", () => {
  it("统计并列/公式化标记的数量、分项与每千字密度", () => {
    const text =
      "近年来，城东区紧紧围绕文化惠民的目标，持续加大投入，不断完善服务。一是布局均衡；二是供给匹配。下一步，将继续努力。";
    const s = templateMarkerStats(text);
    expect(s.total).toBe(7); // 紧紧围绕 1 + 持续加大 1 + 不断完善 1 + 一是 1 + 二是 1 + 下一步 1 + 将继续 1
    expect(s.breakdown.find((b) => b.marker === "一是")?.count).toBe(1);
    expect(s.breakdown.find((b) => b.marker === "紧紧围绕")?.count).toBe(1);
    expect(s.per1k).toBeGreaterThan(0);
  });

  it("干净文本为 0，空文本不产生 NaN", () => {
    expect(templateMarkerStats("调研组走访了三个社区，记录了居民意见。").total).toBe(0);
    expect(templateMarkerStats("")).toEqual({
      total: 0,
      per1k: 0,
      breakdown: [],
      colonTopicClauses: 0,
    });
  });

  it("「主题：说明」冒号并列单独计数，不计入词表标记总数", () => {
    const text =
      "布局不够均衡：部分小区设施较为缺乏。供给匹配度有待提高：问卷显示满意度不高。基层人才亟待加强：专职人员比例偏低。";
    const s = templateMarkerStats(text);
    expect(s.colonTopicClauses).toBe(3);
    expect(s.total).toBe(0); // 结构残留不混进词表计数，二者分别对照
    expect(templateMarkerStats("调研组走访了三个社区，记录了居民意见。").colonTopicClauses).toBe(0);
    expect(templateMarkerStats("他说：明天再来。").colonTopicClauses).toBe(1); // 只计数，是否残留由调用方判定
  });

  it("政策固定语纳入模板标记计数（作为改写目标验收）", () => {
    const s = templateMarkerStats(
      "城东区将坚持以人民为中心的发展思想，推动公共文化服务高质量发展，让群众享有更高质量的生活。",
    );
    expect(s.total).toBe(2);
    expect(s.breakdown).toEqual([
      { marker: "以人民为中心", count: 1 },
      { marker: "高质量发展", count: 1 },
    ]);
  });

  it("学术/严谨体裁保留政策固定语时，不把这些词计为模板标记", () => {
    const text =
      "城东区将坚持以人民为中心的发展思想，推动公共文化服务高质量发展，让群众享有更高质量的生活。";
    const s = templateMarkerStats(text, { rewritePolicyTerms: false });
    expect(s.total).toBe(0);
    expect(s.breakdown).toEqual([]);
  });

  it("支持「取得阶段性成效」等变体计数", () => {
    const s = templateMarkerStats("这项工作取得阶段性成效，另一项取得显著成效。");
    expect(s.breakdown.find((b) => b.marker === "取得…成效")?.count).toBe(2);
    const withLe = templateMarkerStats("这项工作取得了阶段性成效，另一项取得了显著成效。");
    expect(withLe.breakdown.find((b) => b.marker === "取得…成效")?.count).toBe(2);
  });

  it("独立成行的小节标题不计入正文模板标记（标题里的下一步等不算残留）", () => {
    const s = templateMarkerStats(
      "三、下一步工作建议\n\n城东区将继续完善公共文化服务体系，推动各项任务落地。",
    );
    expect(s.breakdown.some((b) => b.marker === "下一步")).toBe(false);
    expect(s.breakdown.find((b) => b.marker === "将继续")?.count).toBe(1);
    expect(s.total).toBe(1);
  });
});
