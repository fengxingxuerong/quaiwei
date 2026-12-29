/**
 * 场景预设：把新手最常见的五类稿子映射成一组安全、可预期的开关。
 *
 * 只切换「文风 / 严格保真 / 表达增强 / 句序重排」四项，不会自动开启 API，
 * 也不会改原文或已有结果。所有预设都能被用户手动改回任意组合。
 */
import type { RewriteStyle } from "./api/llm-config";

export type ScenarioPresetId = "thesis" | "weekly" | "official" | "wechat" | "xiaohongshu";

export interface ScenarioPreset {
  id: ScenarioPresetId;
  label: string;
  /** 一句话说明在状态栏展示 */
  summary: string;
  /** 选择器 title 里的详细说明 */
  detail: string;
  style: RewriteStyle;
  strictFidelity: boolean;
  enhancementMode: boolean;
  structuralMode: boolean;
}

export interface ScenarioSettingsSnapshot {
  style: RewriteStyle;
  strictFidelity: boolean;
  enhancementMode: boolean;
  structuralMode: boolean;
}

export const SCENARIO_PRESETS: readonly ScenarioPreset[] = [
  {
    id: "thesis",
    label: "论文摘要",
    summary: "学术体 · 严格保真 · 不改句序",
    detail: "优先保留术语、数字和句间结构；适合摘要、综述与论文段落。",
    style: "academic",
    strictFidelity: true,
    enhancementMode: false,
    structuralMode: false,
  },
  {
    id: "weekly",
    label: "工作周报",
    summary: "平实 · 严格保真 · 轻度重排",
    detail: "保留进度和数字；允许守卫通过的相邻句重排，读起来更顺。",
    style: "plain",
    strictFidelity: true,
    enhancementMode: false,
    structuralMode: true,
  },
  {
    id: "official",
    label: "公文通知",
    summary: "平实 · 严格保真 · 不重排",
    detail: "只做保守的套话和冗句清理，保留公文语体与原有句序。",
    style: "plain",
    strictFidelity: true,
    enhancementMode: false,
    structuralMode: false,
  },
  {
    id: "wechat",
    label: "公众号",
    summary: "平实 · 表达增强",
    detail:
      "允许更自然的语气和表达增强，适合观点文、科普和运营稿；可能新增口语插话或自问自答，要严格保留原意请选论文/周报/公文预设。",
    style: "plain",
    strictFidelity: false,
    enhancementMode: true,
    structuralMode: false,
  },
  {
    id: "xiaohongshu",
    label: "小红书",
    summary: "自然口语 · 表达增强",
    detail:
      "更口语、更像真人分享；可能新增口语插话或自问自答，正式通知、论文和要求严格保真的稿子不要选这个。",
    style: "casual",
    strictFidelity: false,
    enhancementMode: true,
    structuralMode: false,
  },
];

export function findScenarioPreset(id: ScenarioPresetId): ScenarioPreset {
  const preset = SCENARIO_PRESETS.find((item) => item.id === id);
  if (!preset) throw new Error(`未知场景预设：${id}`);
  return preset;
}

/** 当前四项开关恰好命中某个预设时返回它，否则返回 null（手工改过任何一项都会失配） */
export function matchScenarioPreset(snapshot: ScenarioSettingsSnapshot): ScenarioPreset | null {
  return (
    SCENARIO_PRESETS.find(
      (preset) =>
        preset.style === snapshot.style &&
        preset.strictFidelity === snapshot.strictFidelity &&
        preset.enhancementMode === snapshot.enhancementMode &&
        preset.structuralMode === snapshot.structuralMode,
    ) ?? null
  );
}

/** 场景预设的详细说明（给 button title 用，说明兼容性边界） */
export function scenarioPresetTitle(preset: ScenarioPreset): string {
  return `${preset.detail}（${preset.summary}；不会自动开启 API）`;
}
