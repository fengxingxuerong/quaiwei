import { describe, it, expect } from "vitest";
import { humanize } from "./humanize.ts";
import { stripVacuousPraiseSentences } from "./humanize-replace.ts";

describe("空泛升华句删除（竞品对照优化 2026-12-20）", () => {
  const sample = "这次更新充分彰显了团队的创新精神。它新增导出、搜索和批量重命名。";

  it("独立成句的空泛赞美整句删除，事实句保留", () => {
    expect(stripVacuousPraiseSentences(sample)).toBe("这次更新新增导出、搜索和批量重命名。");
    expect(
      stripVacuousPraiseSentences("这些成果生动展现了团队的工匠精神。项目已于周五上线。"),
    ).toBe("项目已于周五上线。");
  });

  it("删完没有实义内容时保留原句", () => {
    expect(stripVacuousPraiseSentences("这次更新充分彰显了团队的创新精神。")).toBe(
      "这次更新充分彰显了团队的创新精神。",
    );
  });

  it("含数字/字母/否定存疑/具体对象的句子不动", () => {
    const keep = [
      "该版本充分体现了团队的创新精神。",
      "该方案充分体现了以人民为中心的发展思想。",
      "这些数据体现了系统的稳定性。",
      "这次更新未必充分彰显了团队的创新精神。它新增了三个功能。",
    ];
    for (const s of keep) expect(stripVacuousPraiseSentences(s)).toBe(s);
  });

  it("humanize 默认强度以上、非公文/学术/叙事时应用", () => {
    const out = humanize(sample, { intensity: 0.9, style: "plain", seed: 20261220 });
    expect(out).toBe("这次更新新增导出、搜索和批量重命名。");
    expect(out).not.toContain("彰显");
    // 低强度（<0.5）不动整句，避免强度旋钮失灵
    expect(humanize(sample, { intensity: 0.3, style: "plain", seed: 20261220 })).toBe(sample);
    // 学术体保留评价句
    expect(humanize(sample, { intensity: 0.9, style: "academic", seed: 20261220 })).toBe(sample);
  });
});
