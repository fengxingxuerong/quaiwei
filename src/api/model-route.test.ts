import { describe, expect, it } from "vitest";
import { AMD_ENDPOINT, AMD_MODEL, AMD_PROXY, AMD_QWEN_MODEL } from "./providers";
import { routeAmdModel } from "./model-route";

const C13 =
  "按照以下步骤完成设备的首次配置：第一步，长按机身右侧的电源键 3 秒，直至指示灯呈蓝色常亮状态。第二步，打开手机端的「智联」App，点击首页右下角的【添加设备】按钮，允许应用获取蓝牙权限。";
const GENERAL = "团队围绕增长目标，持续梳理业务协同的链路，沉淀可复用的方法，方便后续复盘。";

describe("routeAmdModel", () => {
  it("AMD + 自动预算 + 步骤说明 → DeepSeek", () => {
    expect(
      routeAmdModel({
        text: C13,
        baseUrl: AMD_ENDPOINT,
        model: AMD_QWEN_MODEL,
        autoLlmBudget: true,
      }),
    ).toEqual({ model: AMD_MODEL, routed: true, reason: "procedure" });
  });

  it("AMD + 自动预算 + 普通文本 → Qwen", () => {
    expect(
      routeAmdModel({
        text: GENERAL,
        baseUrl: AMD_ENDPOINT,
        model: AMD_MODEL,
        autoLlmBudget: true,
      }),
    ).toEqual({ model: AMD_QWEN_MODEL, routed: true, reason: "general" });
  });

  it("AMD 代理地址同样生效", () => {
    expect(
      routeAmdModel({
        text: GENERAL,
        baseUrl: AMD_PROXY,
        model: AMD_MODEL,
        autoLlmBudget: true,
      }).model,
    ).toBe(AMD_QWEN_MODEL);
  });

  it("关掉自动预算不路由", () => {
    expect(
      routeAmdModel({
        text: GENERAL,
        baseUrl: AMD_ENDPOINT,
        model: AMD_MODEL,
        autoLlmBudget: false,
      }),
    ).toEqual({ model: AMD_MODEL, routed: false });
  });

  it("非 AMD 网关不路由", () => {
    expect(
      routeAmdModel({
        text: GENERAL,
        baseUrl: "https://example.com/v1",
        model: AMD_MODEL,
        autoLlmBudget: true,
      }),
    ).toEqual({ model: AMD_MODEL, routed: false });
  });

  it("用户选的是其它 AMD 模型时不覆盖", () => {
    expect(
      routeAmdModel({
        text: GENERAL,
        baseUrl: AMD_ENDPOINT,
        model: "GLM-5.3-Flash",
        autoLlmBudget: true,
      }),
    ).toEqual({ model: "GLM-5.3-Flash", routed: false });
  });

  it("已是目标模型时不重复标记 routed", () => {
    expect(
      routeAmdModel({
        text: C13,
        baseUrl: AMD_ENDPOINT,
        model: AMD_MODEL,
        autoLlmBudget: true,
      }),
    ).toEqual({ model: AMD_MODEL, routed: false, reason: "procedure" });
  });
});
