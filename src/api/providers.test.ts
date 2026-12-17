import { describe, expect, it } from "vitest";
import {
  AMD_ENDPOINT,
  AMD_PROXY,
  BAILU_ENDPOINT,
  BAILU_MODEL,
  BAILU_MODELS,
  DISCOVERY_ENDPOINT,
  DISCOVERY_MODEL,
  DISCOVERY_MODELS,
  isAmdBaseUrl,
  isBailuBaseUrl,
  isDiscoveryBaseUrl,
} from "./providers";

describe("服务商预置（llm api.txt 接入）", () => {
  it("AMD 端点判定保持原行为", () => {
    expect(isAmdBaseUrl(AMD_ENDPOINT)).toBe(true);
    expect(isAmdBaseUrl(AMD_PROXY)).toBe(true);
    expect(isAmdBaseUrl(" https://developer.amd.com.cn/radeon/api/v1/ ")).toBe(true);
    expect(isAmdBaseUrl(BAILU_ENDPOINT)).toBe(false);
  });

  it("白鹿 BAILU 端点判定与默认模型", () => {
    expect(BAILU_ENDPOINT).toBe("https://bailucode.com/openapi/v1");
    expect(BAILU_MODEL).toBe("bailu-2.7-free");
    expect(BAILU_MODELS).toContain("bailu-2.8");
    expect(BAILU_MODELS).not.toContain("bailu-2.8-free"); // 2026-12-17 已 404
    expect(isBailuBaseUrl(BAILU_ENDPOINT)).toBe(true);
    expect(isBailuBaseUrl(" https://bailucode.com/openapi/v1/ ")).toBe(true);
    expect(isBailuBaseUrl(AMD_ENDPOINT)).toBe(false);
  });

  it("书生 TokenPlan 端点判定与默认模型", () => {
    expect(DISCOVERY_ENDPOINT).toBe("https://discovery-api.intern-ai.org.cn/v1");
    expect(DISCOVERY_MODEL).toBe("deepseek-v4.1-flash-1017");
    expect(DISCOVERY_MODELS).toContain("qwen3.8-27b");
    expect(isDiscoveryBaseUrl(DISCOVERY_ENDPOINT)).toBe(true);
    expect(isDiscoveryBaseUrl(" https://discovery-api.intern-ai.org.cn/v1/ ")).toBe(true);
    expect(isDiscoveryBaseUrl(BAILU_ENDPOINT)).toBe(false);
  });
});
