import { isProcedureText } from "../engine/procedure-doc";
import { AMD_MODEL, AMD_QWEN_MODEL, AMD_ROUTABLE_MODELS, isAmdBaseUrl } from "./providers";

/**
 * AMD 自动预算下的按体裁路由（2026-12-28 真实 20 篇两轮实测）：
 * - 操作步骤/流程说明 → DeepSeek-V4.1-Flash（C13 比 Qwen 稳 4 分）
 * - 其它文本 → Qwen3.8-Flash-Next（两轮均值 26.5 vs DeepSeek 27.1，快约 1.8s）
 *
 * 只在 autoLlmBudget=true、AMD 网关、且用户选的是这两个可路由模型时生效；
 * 用户手动选其它模型、或关掉自动预算时，完全保持原配置。
 */
export type AmdRouteReason = "procedure" | "general";

export interface AmdRouteInput {
  text: string;
  baseUrl: string;
  model: string;
  autoLlmBudget?: boolean;
}

export interface AmdRouteResult {
  model: string;
  routed: boolean;
  reason?: AmdRouteReason;
}

export function routeAmdModel(input: AmdRouteInput): AmdRouteResult {
  const unchanged = { model: input.model, routed: false };
  if (input.autoLlmBudget !== true || !isAmdBaseUrl(input.baseUrl)) return unchanged;
  if (!(AMD_ROUTABLE_MODELS as readonly string[]).includes(input.model)) return unchanged;

  const reason: AmdRouteReason = isProcedureText(input.text) ? "procedure" : "general";
  const model = reason === "procedure" ? AMD_MODEL : AMD_QWEN_MODEL;
  return { model, routed: model !== input.model, reason };
}
