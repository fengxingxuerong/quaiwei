import { describe, it, expect } from "vitest";
import {
  findScenarioPreset,
  matchScenarioPreset,
  scenarioPresetTitle,
  SCENARIO_PRESETS,
  type ScenarioPresetId,
} from "./scenario-presets";

describe("scenario-presets", () => {
  it("五个场景预设 id 与名称唯一，覆盖新手常见稿型", () => {
    expect(SCENARIO_PRESETS.map((p) => p.id)).toEqual([
      "thesis",
      "weekly",
      "official",
      "wechat",
      "xiaohongshu",
    ]);
    expect(new Set(SCENARIO_PRESETS.map((p) => p.label)).size).toBe(SCENARIO_PRESETS.length);
    for (const p of SCENARIO_PRESETS) {
      expect(p.summary.length).toBeGreaterThan(0);
      expect(p.detail.length).toBeGreaterThan(0);
    }
  });

  it("每个预设的开关组合互不相同（保证按当前设置能唯一高亮）", () => {
    const combos = SCENARIO_PRESETS.map((p) =>
      [p.style, p.strictFidelity, p.enhancementMode, p.structuralMode].join("|"),
    );
    expect(new Set(combos).size).toBe(SCENARIO_PRESETS.length);
  });

  it("论文摘要：学术体 + 严格保真，不增强不重排", () => {
    const p = findScenarioPreset("thesis");
    expect(p.style).toBe("academic");
    expect(p.strictFidelity).toBe(true);
    expect(p.enhancementMode).toBe(false);
    expect(p.structuralMode).toBe(false);
  });

  it("小红书：自然口语 + 表达增强", () => {
    const p = findScenarioPreset("xiaohongshu");
    expect(p.style).toBe("casual");
    expect(p.enhancementMode).toBe(true);
    expect(p.structuralMode).toBe(false);
  });

  it("matchScenarioPreset 命中预设；任一项手工改掉就失配", () => {
    const weekly = findScenarioPreset("weekly");
    expect(
      matchScenarioPreset({
        style: weekly.style,
        strictFidelity: weekly.strictFidelity,
        enhancementMode: weekly.enhancementMode,
        structuralMode: weekly.structuralMode,
      })?.id,
    ).toBe("weekly");

    expect(
      matchScenarioPreset({
        style: "plain",
        strictFidelity: false,
        enhancementMode: false,
        structuralMode: false,
      }),
    ).toBeNull();
  });

  it("每个预设都能按 id 找回，title 带出说明与“不会自动开启 API”承诺", () => {
    for (const p of SCENARIO_PRESETS) {
      expect(findScenarioPreset(p.id as ScenarioPresetId)).toBe(p);
      const title = scenarioPresetTitle(p);
      expect(title).toContain(p.summary);
      expect(title).toContain("不会自动开启 API");
    }
    expect(() => findScenarioPreset("nope" as ScenarioPresetId)).toThrow(/未知场景预设/);
  });
});
