/**
 * 按改前诊断自动选强度（快速 / 标准 / 严格）。
 *
 * 这是**本地改写力度**的路由，不是自动开 LLM、不是自动加钱：
 * 「严格」只代表更高的本地强度（0.9），LLM 是否启用、是否深度/严格保真仍由调用方
 * 显式配置决定。这样自动路由不会因为一篇高风险稿子就悄悄产生 API 费用。
 *
 * 口径直接复用 preflight-diagnosis 的 action，避免第二套阈值：
 * - action=skip / light -> fast（0.4 / 0.55）
 * - action=standard      -> standard（0.7）
 * - action=deep          -> strict（0.9）
 *
 * v0.9.103 真实 API 复测发现：此前额外把代理分 ≤27 一律压回 fast，会吞掉
 * 诊断的 standard 档（分档 18~29），导致「快速/标准/严格」实际只剩两档。
 * 现在严格按诊断 action 走；是否调用 LLM 仍由显式配置决定。
 */
import { diagnoseBeforeRewrite, type PreflightDiagnosis } from "./preflight-diagnosis";

export type AutoIntensityTier = "fast" | "standard" | "strict";

export interface AutoIntensityRoute {
  /** 最终交给引擎的强度，0~1 */
  intensity: number;
  tier: AutoIntensityTier;
  /** 给人看的档位名：快速 / 标准 / 严格 */
  tierLabel: "快速" | "标准" | "严格";
  /** 诊断给出的原始建议档位（先别改/轻改/标准/深改） */
  actionLabel: string;
  reason: string;
  diagnosis: PreflightDiagnosis;
}

export function tierOfIntensity(intensity: number): AutoIntensityTier {
  if (intensity < 0.6) return "fast";
  if (intensity < 0.8) return "standard";
  return "strict";
}

export function tierLabelOf(tier: AutoIntensityTier): AutoIntensityRoute["tierLabel"] {
  return tier === "fast" ? "快速" : tier === "standard" ? "标准" : "严格";
}

export function routeIntensity(text: string): AutoIntensityRoute {
  const diagnosis = diagnoseBeforeRewrite(text);
  const action = diagnosis.action;
  const tier: AutoIntensityTier =
    action.id === "skip" || action.id === "light"
      ? "fast"
      : action.id === "standard"
        ? "standard"
        : "strict";
  return {
    intensity: action.intensity,
    tier,
    tierLabel: tierLabelOf(tier),
    actionLabel: action.label,
    reason: action.reason,
    diagnosis,
  };
}
