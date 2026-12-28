/**
 * LLM 调用预算路由（快速 / 标准 / 严格）。
 *
 * 只在调用方**显式开启**自动预算时使用；不会因为本地强度路由自动开 LLM。
 * 这里的「快速/标准/严格」是调用次数与时间上限，不是质量承诺：
 * - 快速：单轮，最多 1 次逻辑调用，90 秒；
 * - 标准：单轮 + 严格保真复核，最多 4 次，150 秒；
 * - 严格：深度闭环 + 严格保真，最多 20 次，300 秒。
 *
 * 轮数换算参考设置面板：深度每轮约 5~6 次调用（改写+质检+评判+交叉评判），
 * 20 次大约够 2~3 轮；12 次在真实 SensNova 标准稿上已被 strict 复核耗光，
 * 只能回退本地（2026-12-28 真实 API 实测）。
 */
import type { AutoIntensityTier } from "./intensity-route";

export interface LlmBudgetPlan {
  tier: AutoIntensityTier;
  label: "快速" | "标准" | "严格";
  /** 给人看的预算摘要，如「标准 · ≤3 次 / 120s」 */
  summary: string;
  deepMode: boolean;
  strictFidelity: boolean;
  maxApiCalls: number;
  maxWaitSeconds: number;
  reason: string;
}

export function planLlmBudget(tier: AutoIntensityTier): LlmBudgetPlan {
  if (tier === "fast") {
    return {
      tier,
      label: "快速",
      summary: "快速 · ≤1 次 / 90s",
      deepMode: false,
      strictFidelity: false,
      maxApiCalls: 1,
      maxWaitSeconds: 90,
      reason: "只做单轮改写，不追加评分/复核调用；适合低风险稿或先看一版。",
    };
  }
  if (tier === "standard") {
    return {
      tier,
      label: "标准",
      summary: "标准 · ≤4 次 / 150s",
      deepMode: false,
      strictFidelity: true,
      maxApiCalls: 4,
      maxWaitSeconds: 150,
      reason: "单轮改写 + 严格保真复核，预算足够修一轮；适合大多数稿。",
    };
  }
  return {
    tier,
    label: "严格",
    summary: "严格 · ≤20 次 / 300s",
    deepMode: true,
    strictFidelity: true,
    maxApiCalls: 20,
    maxWaitSeconds: 300,
    reason: "深度闭环 + 严格保真；20 次约 2~3 轮，跑不满会自动回退，不保证全轮完成。",
  };
}
