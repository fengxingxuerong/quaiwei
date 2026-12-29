/**
 * LLM 连通性测试（设置面板「测试连接」按钮）。
 *
 * 独立于正式改写链路：不走 chat() 的 3 次退避重试（失败要等 19 秒），
 * 也不计入 API 调用预算——只发一条最小请求确认地址、Key、模型名确实可用。
 * 桌面版同样通过 resolveDesktopBaseUrl 走本机转发（AMD / SenseNova 相对路径）。
 */
import { ApiConfig, effectiveKeys } from "./llm-config";
import { resolveDesktopBaseUrl } from "./desktop-proxy";

export type ConnectionTestResult =
  { ok: true; latencyMs: number; model: string } | { ok: false; error: string };

/**
 * 默认超时 40 秒。v0.9.107 真实厂商复验时，20 秒内曾出现偶发超时
 * （重试 12.2 秒成功，实际改写也能成功），说明慢网关下 20 秒偏紧；
 * 放宽到 40 秒可减少「连接失败」误报，仍保持测试连接独立于正式改写链路。
 */
export const DEFAULT_TEST_TIMEOUT_MS = 40_000;

function errorDetail(text: string): string {
  if (!text) return "";
  try {
    const body: unknown = JSON.parse(text);
    if (typeof body === "object" && body !== null) {
      const rec = body as Record<string, unknown>;
      const raw = rec.error ?? rec.message ?? rec.detail;
      const s =
        typeof raw === "string"
          ? raw
          : typeof raw === "object" && raw !== null
            ? String((raw as Record<string, unknown>).message ?? JSON.stringify(raw))
            : raw != null
              ? String(raw)
              : "";
      if (s) return s.slice(0, 180);
    }
  } catch {
    /* 非 JSON 响应（网关 HTML 错误页等） */
  }
  return text.replace(/\s+/g, " ").trim().slice(0, 120);
}

export async function testApiConnection(
  cfg: ApiConfig,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<ConnectionTestResult> {
  const baseUrl = (cfg.baseUrl || "").trim();
  const model = (cfg.model || "").trim();
  const keys = effectiveKeys(cfg);
  if (!baseUrl) return { ok: false, error: "请先填写 Base URL（接口地址）" };
  if (!keys.length) return { ok: false, error: "请先填写 API Key" };
  if (!model) return { ok: false, error: "请先填写模型名" };

  const timeoutMs = Math.max(1000, opts.timeoutMs ?? DEFAULT_TEST_TIMEOUT_MS);
  const doFetch = opts.fetchImpl ?? fetch;
  let url: string;
  try {
    url = (await resolveDesktopBaseUrl(baseUrl)).replace(/\/+$/, "") + "/chat/completions";
  } catch (e) {
    return { ok: false, error: `接口地址无效：${e instanceof Error ? e.message : String(e)}` };
  }

  const isOpenRouter = /openrouter\.ai/i.test(baseUrl);
  const temperature = /kimi/i.test(model) ? 1 : 0;
  const started = Date.now();
  let resp: Response;
  try {
    resp = await doFetch(url, {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${keys[0]}`,
        ...(isOpenRouter
          ? { "HTTP-Referer": "https://github.com/quaiwei", "X-Title": "QuAiWei" }
          : {}),
      },
      body: JSON.stringify({
        model,
        temperature,
        max_tokens: 16,
        messages: [{ role: "user", content: "只回复两个字母：OK" }],
        ...(cfg.reasoningEffort
          ? cfg.reasoningEffortFormat === "top-level"
            ? { reasoning_effort: cfg.reasoningEffort }
            : { reasoning: { effort: cfg.reasoningEffort } }
          : {}),
        ...(cfg.disableThinking ? { thinking: { type: "disabled" } } : {}),
      }),
    });
  } catch (e: unknown) {
    const err = e as { name?: string; message?: string };
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      return {
        ok: false,
        error: `连接超时（${Math.round(timeoutMs / 1000)} 秒内无响应），请检查网络或 Base URL`,
      };
    }
    return { ok: false, error: `网络请求失败：${err?.message || String(e)}` };
  }

  const latencyMs = Date.now() - started;
  let raw = "";
  try {
    raw = await resp.text();
  } catch {
    /* 读响应体失败时按空串处理，仍按状态码给结论 */
  }
  const detail = errorDetail(raw);
  if (!resp.ok) {
    if (resp.status === 401 || resp.status === 403) {
      return {
        ok: false,
        error: `鉴权失败（${resp.status}）：API Key 无效或无权限${detail ? ` · ${detail}` : ""}`,
      };
    }
    if (resp.status === 404) {
      return {
        ok: false,
        error: `地址或模型不存在（404）：请检查 Base URL 是否需要带 /v1，以及模型名是否正确${detail ? ` · ${detail}` : ""}`,
      };
    }
    if (resp.status === 429) {
      return {
        ok: false,
        error: `网关限流（429）：Key 可用但当前额度/频率受限，稍后再试${detail ? ` · ${detail}` : ""}`,
      };
    }
    return {
      ok: false,
      error: `接口返回 ${resp.status}${detail ? `：${detail}` : ""}`,
    };
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return {
      ok: false,
      error: "接口返回的不是 JSON，请检查 Base URL 是否指向 OpenAI 兼容接口（通常以 /v1 结尾）",
    };
  }
  const obj = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  if (obj.error) {
    const err = obj.error;
    const msg =
      typeof err === "string"
        ? err
        : err && typeof err === "object" && "message" in err
          ? String((err as { message?: unknown }).message ?? "")
          : JSON.stringify(err);
    return { ok: false, error: `接口返回错误：${msg.slice(0, 180) || "未知错误"}` };
  }
  if (!Array.isArray(obj.choices)) {
    return {
      ok: false,
      error: "接口响应格式不兼容：缺少 choices 字段，请确认这是 Chat Completions 接口",
    };
  }
  return { ok: true, latencyMs, model };
}
