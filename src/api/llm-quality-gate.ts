/**
 * LLM 出口质量闸（v0.9.103）。
 *
 * 真实 API 实测有两种“越改越差”：
 * 1. 代理分上升：标准档 40→50；
 * 2. 代理分几乎不动、但 detectAI 上升：严格档 58→66（aiScore 26→25）。
 *
 * 两套分数同源但口径不同，不能只看其中一套；任一明显变差且本地引擎
 * 在该指标上更低，就允许回退本地。阈值 5 留给正常措辞波动。
 */
export const LLM_SCORE_REGRESSION_THRESHOLD = 5;

/**
 * detectAI 是 0~100 的整数趋势分，±1 当采样噪声；+2 起视为用户可见的变差。
 * 若 LLM 在 detectAI 上已经可见变差，而本地稿没有比原文更差，优先本地，
 * 避免 aiScore 的轻微优势把 detectAI 的退步抵消掉（C18 26→28 的实际边界）。
 */
export const LLM_VISIBLE_DETECT_REGRESSION = 2;

export function shouldFallbackOnAiScore(
  before: number,
  llmAfter: number,
  localAfter: number,
  threshold = LLM_SCORE_REGRESSION_THRESHOLD,
): boolean {
  return llmAfter > before + threshold && localAfter < llmAfter;
}

export function shouldFallbackOnDetectScore(
  before: number,
  llmAfter: number,
  localAfter: number,
  threshold = LLM_SCORE_REGRESSION_THRESHOLD,
): boolean {
  return llmAfter > before + threshold && localAfter < llmAfter;
}

/**
 * 本地回退稿是否比原文更差。
 *
 * 真实 AMD 标准档：原文代理分 18 / detectAI 40；LLM 代理分 32；
 * 本地回退稿代理分 20（没超 5 分阈值）、detectAI 50（超了）。
 * 此时 LLM 和本地都不如原文，正确动作是保留原文，而不是二选一。
 */
export function isLocalFallbackWorseThanOriginal(
  beforeAi: number,
  beforeDetect: number,
  localAi: number,
  localDetect: number,
  threshold = LLM_SCORE_REGRESSION_THRESHOLD,
): boolean {
  return localAi > beforeAi + threshold || localDetect > beforeDetect + threshold;
}

export interface QualityCandidate {
  ai: number;
  detect: number;
}

export type QualityChoice = "original" | "llm" | "local";

/**
 * 三候选择优：原文 / LLM / 本地。
 *
 * 先用“比原文差 5 分以上”做安全边界；两边都差选原文，只有一边差选另一边。
 * 都不差时用 detectAI + aiScore/2 排序（detectAI 是用户侧可见趋势分，
 * 代理分只做辅助），本地要领先 1 分以上才切，避免 0.x 分来回抖动。
 * 另有一道窄守卫：LLM 的 detectAI 比原文高 2 分以上、而本地没有比原文差时，
 * 不让 aiScore 的优势抵消这个可见退步，直接选本地。
 */
export function chooseQualityCandidate(
  before: QualityCandidate,
  llm: QualityCandidate,
  local: QualityCandidate,
  threshold = LLM_SCORE_REGRESSION_THRESHOLD,
): QualityChoice {
  const worseThanOriginal = (x: QualityCandidate) =>
    x.ai > before.ai + threshold || x.detect > before.detect + threshold;
  const llmWorse = worseThanOriginal(llm);
  const localWorse = worseThanOriginal(local);
  if (llmWorse && localWorse) return "original";
  if (localWorse) return "llm";
  if (llmWorse) return "local";
  if (
    llm.detect >= before.detect + LLM_VISIBLE_DETECT_REGRESSION &&
    local.detect <= before.detect
  ) {
    return "local";
  }
  if (
    local.detect >= before.detect + LLM_VISIBLE_DETECT_REGRESSION &&
    llm.detect <= before.detect
  ) {
    return "llm";
  }
  const rank = (x: QualityCandidate) => x.detect + x.ai / 2;
  return rank(local) + 1 < rank(llm) ? "local" : "llm";
}
