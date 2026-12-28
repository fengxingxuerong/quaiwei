export const AMD_ENDPOINT = "https://developer.amd.com.cn/radeon/api/v1";
export const AMD_PROXY = "/amd/v1";
export const AMD_MODEL = "DeepSeek-V4.1-Flash";
/**
 * 2026-12-28：AMD 第二模型。
 * 真实 20 篇两轮实测：关思考后 26.5，DeepSeek 27.1；但步骤说明 C13 稳定差 4 分。
 * 只用于自动预算下的按体裁路由，不改变用户手动选择的模型。
 */
export const AMD_QWEN_MODEL = "Qwen3.8-Flash-Next";
export const AMD_ROUTABLE_MODELS = [AMD_MODEL, AMD_QWEN_MODEL] as const;
export function isAmdBaseUrl(baseUrl: string) {
  const url = baseUrl.trim().replace(/\/+$/, "");
  return url === AMD_ENDPOINT || url === AMD_PROXY;
}

/* ----------------------------- 白鹿 BAILU（2026-12-17 从 llm api.txt 接入） ----------------------------- */
export const BAILU_ENDPOINT = "https://bailucode.com/openapi/v1";
export const BAILU_MODEL = "bailu-2.7-free";
/** 2026-12-17 GET /models 实测在售型号；bailu-2.8-free 已 404，不再列入 */
export const BAILU_MODELS = [
  "bailu-2.7-free",
  "bailu-2.8",
  "bailu-2.8-nvfp8",
  "bailu-2.6",
  "bailu-auto",
] as const;
export function isBailuBaseUrl(baseUrl: string) {
  return baseUrl.trim().replace(/\/+$/, "") === BAILU_ENDPOINT;
}

/* ----------------------------- 书生 TokenPlan / discovery 网关（2026-12-17 从 llm api.txt 接入） ----------------------------- */
export const DISCOVERY_ENDPOINT = "https://discovery-api.intern-ai.org.cn/v1";
export const DISCOVERY_MODEL = "deepseek-v4.1-flash-1017";
/** 2026-12-17 GET /models 实测可用型号（glm-5.3 / kimi-k3.1-pro 当轮配额不足，仍列在售） */
export const DISCOVERY_MODELS = [
  "deepseek-v4.1-flash-1017",
  "qwen3.8-27b",
  "intern-s2",
  "Sage-S2.1-Flash",
  "glm-5.3",
  "kimi-k3.1-pro",
] as const;
export function isDiscoveryBaseUrl(baseUrl: string) {
  return baseUrl.trim().replace(/\/+$/, "") === DISCOVERY_ENDPOINT;
}
