// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { testApiConnection } from "./connection-test";
import { DEFAULT_API } from "./llm-config";

afterEach(() => {
  vi.restoreAllMocks();
});

function makeCfg(patch: Partial<typeof DEFAULT_API> = {}) {
  return {
    ...DEFAULT_API,
    baseUrl: "https://api.example.com/v1",
    apiKey: "sk-test-key",
    model: "test-model",
    enabled: true,
    ...patch,
  };
}

describe("testApiConnection", () => {
  it("缺 Key / Base URL / 模型时本地拦截，不发请求", async () => {
    const fetchImpl = vi.fn();
    const noKey = await testApiConnection(makeCfg({ apiKey: "", apiKeys: "" }), { fetchImpl });
    expect(noKey).toEqual({ ok: false, error: "请先填写 API Key" });
    const noUrl = await testApiConnection(makeCfg({ baseUrl: " " }), { fetchImpl });
    expect(noUrl).toEqual({ ok: false, error: "请先填写 Base URL（接口地址）" });
    const noModel = await testApiConnection(makeCfg({ model: "" }), { fetchImpl });
    expect(noModel).toEqual({ ok: false, error: "请先填写模型名" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("成功：POST 到 chat/completions，带 Bearer 与最小请求体，返回耗时", async () => {
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(String(url)).toBe("https://api.example.com/v1/chat/completions");
      expect(init?.method).toBe("POST");
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer sk-test-key");
      const body = JSON.parse(String(init?.body));
      expect(body.model).toBe("test-model");
      expect(body.max_tokens).toBe(16);
      expect(body.messages[0].content).toContain("OK");
      return new Response(JSON.stringify({ choices: [{ message: { content: "OK" } }] }), {
        status: 200,
      });
    });
    const res = await testApiConnection(makeCfg(), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.model).toBe("test-model");
      expect(res.latencyMs).toBeGreaterThanOrEqual(0);
    }
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("Key 池取第一个 Key；OpenRouter 带额外头；kimi 温度固定为 1", async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer sk-first");
      expect(headers["HTTP-Referer"]).toContain("github.com/quaiwei");
      const body = JSON.parse(String(init?.body));
      expect(body.temperature).toBe(1);
      return new Response(JSON.stringify({ choices: [] }), { status: 200 });
    });
    const res = await testApiConnection(
      makeCfg({
        baseUrl: "https://openrouter.ai/api/v1/",
        apiKey: "",
        apiKeys: "sk-first\nsk-second",
        model: "kimi-k3",
      }),
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    expect(res.ok).toBe(true);
    expect(String(fetchImpl.mock.calls[0][0])).toBe(
      "https://openrouter.ai/api/v1/chat/completions",
    );
  });

  it("401/403 明确归因为 Key 无效，并带出网关原因", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { message: "invalid api key" } }), { status: 401 }),
    );
    const res = await testApiConnection(makeCfg(), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain("鉴权失败（401）");
      expect(res.error).toContain("invalid api key");
    }
  });

  it("404 提示检查 /v1 与模型名", async () => {
    const fetchImpl = vi.fn(async () => new Response("not found", { status: 404 }));
    const res = await testApiConnection(makeCfg(), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("地址或模型不存在（404）");
  });

  it("429 提示限流而不是 Key 错", async () => {
    const fetchImpl = vi.fn(async () => new Response("quota", { status: 429 }));
    const res = await testApiConnection(makeCfg(), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("网关限流（429）");
  });

  it("500 带状态码与响应摘要", async () => {
    const fetchImpl = vi.fn(async () => new Response("upstream exploded", { status: 502 }));
    const res = await testApiConnection(makeCfg(), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain("接口返回 502");
      expect(res.error).toContain("upstream exploded");
    }
  });

  it("200 但非 JSON（HTML 错误页）→ 提示检查 Base URL", async () => {
    const fetchImpl = vi.fn(async () => new Response("<html>login</html>", { status: 200 }));
    const res = await testApiConnection(makeCfg(), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("不是 JSON");
  });

  it("200 但缺少 choices → 响应格式不兼容", async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    const res = await testApiConnection(makeCfg(), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("缺少 choices");
  });

  it("200 但 body 带 error 字段 → 判失败", async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ error: "model disabled" }), { status: 200 }),
    );
    const res = await testApiConnection(makeCfg(), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("model disabled");
  });

  it("超时：明确提示超时秒数", async () => {
    const fetchImpl = vi.fn(async () => {
      const err = new Error("timed out");
      err.name = "TimeoutError";
      throw err;
    });
    const res = await testApiConnection(makeCfg(), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      timeoutMs: 5000,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("连接超时（5 秒内无响应）");
  });

  it("网络错误：带出原始错误信息", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("fetch failed: ECONNREFUSED");
    });
    const res = await testApiConnection(makeCfg(), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("网络请求失败：fetch failed");
  });
});
