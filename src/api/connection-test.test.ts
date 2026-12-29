// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { DEFAULT_TEST_TIMEOUT_MS, testApiConnection } from "./connection-test";
import { DEFAULT_API } from "./llm-config";

afterEach(() => {
  delete window.proxy;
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

  it("默认超时为 40 秒，慢网关不因 20 秒过短误报超时", async () => {
    expect(DEFAULT_TEST_TIMEOUT_MS).toBe(40_000);
    const fetchImpl = vi.fn(async () => {
      const err = new Error("timed out");
      err.name = "TimeoutError";
      throw err;
    });
    const res = await testApiConnection(makeCfg(), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("连接超时（40 秒内无响应）");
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

  it("未提供 fetchImpl 时使用全局 fetch；baseUrl 为 undefined 按空值处理", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ choices: [] }), { status: 200 }));
    const ok = await testApiConnection(makeCfg());
    expect(ok.ok).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
    const missing = await testApiConnection(makeCfg({ baseUrl: undefined as unknown as string }));
    expect(missing).toEqual({ ok: false, error: "请先填写 Base URL（接口地址）" });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("推理强度（顶层 / 嵌套）与关闭思考字段按配置发送", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(JSON.stringify({ choices: [] }), { status: 200 });
    });
    await testApiConnection(
      makeCfg({
        reasoningEffort: "high",
        reasoningEffortFormat: "top-level",
        disableThinking: true,
      }),
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    await testApiConnection(makeCfg({ reasoningEffort: "low", reasoningEffortFormat: "nested" }), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(bodies[0].reasoning_effort).toBe("high");
    expect(bodies[0].thinking).toEqual({ type: "disabled" });
    expect(bodies[0].reasoning).toBeUndefined();
    expect(bodies[1].reasoning).toEqual({ effort: "low" });
    expect(bodies[1].reasoning_effort).toBeUndefined();
  });

  it("接口地址解析失败：返回可读错误而不发起请求", async () => {
    window.proxy = { port: () => null };
    const fetchImpl = vi.fn();
    const res = await testApiConnection(
      makeCfg({ baseUrl: "https://developer.amd.com.cn/radeon/api/v1" }),
      { fetchImpl },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("接口地址无效");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("401/403/404/429/500 空响应体时不拼多余的详情分隔符", async () => {
    for (const status of [401, 403, 404, 429, 500]) {
      const fetchImpl = vi.fn(async () => new Response(null, { status }));
      const res = await testApiConnection(makeCfg(), {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toContain(String(status));
        expect(res.error).not.toContain(" · ");
        expect(res.error.endsWith("：")).toBe(false);
      }
    }
  });

  it("非 2xx 响应的详情支持对象 error、纯文本与空 JSON 对象", async () => {
    const detailOf = async (status: number, body: string) => {
      const fetchImpl = vi.fn(async () => new Response(body, { status }));
      const res = await testApiConnection(makeCfg(), {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
      return res.ok ? "" : res.error;
    };
    expect(await detailOf(500, JSON.stringify({ error: { message: "quota low" } }))).toContain(
      "quota low",
    );
    expect(await detailOf(500, JSON.stringify({ error: { code: "E500" } }))).toContain(
      '"code":"E500"',
    );
    expect(await detailOf(500, "{}")).toContain("：{}");
  });

  it("200 响应的 error 字段支持对象、空消息兜底与 null 响应体", async () => {
    const errorOf = async (body: string) => {
      const fetchImpl = vi.fn(async () => new Response(body, { status: 200 }));
      const res = await testApiConnection(makeCfg(), {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
      return res.ok ? "" : res.error;
    };
    expect(await errorOf(JSON.stringify({ error: { message: "model blocked" } }))).toContain(
      "model blocked",
    );
    expect(await errorOf(JSON.stringify({ error: { code: "X" } }))).toContain('"code":"X"');
    expect(await errorOf(JSON.stringify({ error: { message: "" } }))).toContain("未知错误");
    expect(await errorOf("null")).toContain("缺少 choices");
  });

  it("响应体读取失败按空串处理；非 Error 抛错也能读出文本", async () => {
    const readFail = {
      ok: false,
      status: 502,
      text: async () => {
        throw new Error("stream broken");
      },
    } as unknown as Response;
    const r1 = await testApiConnection(makeCfg(), {
      fetchImpl: vi.fn(async () => readFail) as unknown as typeof fetch,
    });
    expect(r1.ok).toBe(false);
    if (!r1.ok) {
      expect(r1.error).toContain("接口返回 502");
      expect(r1.error).not.toContain("：");
    }
    const r2 = await testApiConnection(makeCfg(), {
      fetchImpl: vi.fn(async () => {
        throw "plain failure";
      }) as unknown as typeof fetch,
    });
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.error).toContain("网络请求失败：plain failure");
  });
});
