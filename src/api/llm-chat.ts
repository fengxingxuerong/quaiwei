/**
 * 趣AI味 · OpenAI 兼容底层对话调用（超时/重试/错误归一）
 */

import { API_BUDGET, ApiConfig, effectiveKeys, freshApiBudget } from "./llm-config";
import { resolveDesktopBaseUrl } from "./desktop-proxy";

/* ----------------------------- 底层调用 ----------------------------- */

interface ChatMessage {
  role: "system" | "user";
  content: string;
}

/* ----------------------------- 调用计数与硬预算 -----------------------------
 * 按逻辑调用计（重试/换 Key 不重复计）；达到次数或时间上限后不再发起新调用。 */
let apiCallCount = 0;

export function resetApiCallCount(cfg?: ApiConfig): void {
  const budget = cfg?.[API_BUDGET];
  if (budget) Object.assign(budget, freshApiBudget(cfg));
  else apiCallCount = 0;
}

export function getApiCallCount(cfg?: ApiConfig): number {
  return cfg?.[API_BUDGET]?.calls ?? apiCallCount;
}

export function getApiBudgetRemainingMs(cfg: ApiConfig): number | null {
  const deadline = cfg[API_BUDGET]?.deadline;
  return deadline == null ? null : Math.max(0, deadline - Date.now());
}

export function isApiBudgetExhausted(cfg: ApiConfig): boolean {
  const maxCalls = cfg.maxApiCalls ?? 0;
  const remaining = getApiBudgetRemainingMs(cfg);
  return (maxCalls > 0 && getApiCallCount(cfg) >= maxCalls) || remaining === 0;
}

/**
 * 重试路径专用：calls 在进入 chat 时已 +1，所以「calls == maxCalls」代表
 * 当前这次逻辑调用**正在用最后一个名额**，仍应允许它换 Key/退避重试；
 * 只有 calls > maxCalls 才说明已经越过预算。否则 maxApiCalls=1 的快速档
 * 会被第一次 429 直接锁死，真实 API 上表现为 400ms 空回退（不是限流）。
 */
function isApiBudgetExhaustedForRetry(cfg: ApiConfig): boolean {
  const maxCalls = cfg.maxApiCalls ?? 0;
  return (maxCalls > 0 && getApiCallCount(cfg) > maxCalls) || getApiBudgetRemainingMs(cfg) === 0;
}

async function waitBeforeRetry(ms: number, cfg: ApiConfig): Promise<void> {
  const remaining = getApiBudgetRemainingMs(cfg);
  if (remaining === 0) throw new BudgetStoppedError();
  await new Promise((resolve) =>
    setTimeout(resolve, remaining === null ? ms : Math.min(ms, remaining)),
  );
  if (getApiBudgetRemainingMs(cfg) === 0) throw new BudgetStoppedError();
}

/**
 * 预算到点、拒绝再发起下一次重试。与"通道故障"区分开：后者可以降级放行/换 Key，
 * 而这个必须一路上抛到深模式闭环，被误当成"质检通道异常"会让**未核查的稿被放行**。
 */
export class BudgetStoppedError extends Error {
  constructor() {
    super("已达调用预算/时限，停止后续调用");
    this.name = "BudgetStopped";
  }
}

/**
 * 单次请求超时。默认 90 秒不变（老网关/老行为），可通过 ApiConfig.requestTimeoutMs 调长。
 * 抽成纯函数是为了能直接单测：慢思考型网关上，超时值配错的表现是「空内容回退本地」，
 * 现场完全没有时间线索，只能靠这里守住边界。
 */
export function resolveRequestTimeoutMs(cfg: Pick<ApiConfig, "requestTimeoutMs">): number {
  const n = cfg?.requestTimeoutMs;
  if (typeof n !== "number" || !Number.isFinite(n) || n < 1000) return 90_000;
  return Math.min(600_000, Math.round(n));
}

/** 同一地址或模型不存在时，加大输出长度也不能解决。 */
export class ApiNotFoundError extends Error {
  constructor(detail: string) {
    super("API 返回 404" + detail);
    this.name = "ApiNotFound";
  }
}

/** 网关可在 HTTP 200 中返回半句，包含完整标点也不能推断整篇已结束。 */
export class OutputTruncatedError extends Error {
  constructor(readonly reasoningOnly: boolean) {
    super(
      reasoningOnly
        ? "模型推理耗尽输出上限，未返回完整正文"
        : "模型输出达到长度上限，已丢弃截断内容",
    );
    this.name = "OutputTruncated";
  }
}

export async function chat(
  cfg: ApiConfig,
  messages: ChatMessage[],
  opts: { temperature: number; maxTokens: number; model?: string },
  /** 调用方可额外提前停止重试；cfg 内的次数/时间硬预算始终生效，收稿终审也不能越过。 */
  overBudget?: () => boolean,
): Promise<{ content: string; reasoning: string }> {
  if (isApiBudgetExhausted(cfg)) throw new BudgetStoppedError();
  // 桌面版要把「/sensenova/v1」这种相对路径改写成本机转发服务的绝对地址
  // （file:// 页取不到 file:// URL，且 CSP 原先只放行 https——见 desktop-proxy.ts）。
  // Web/dev 下没有 window.proxy，resolveDesktopBaseUrl 原样返回，行为不变。
  const url = (await resolveDesktopBaseUrl(cfg.baseUrl)).replace(/\/+$/, "") + "/chat/completions";
  if (isApiBudgetExhausted(cfg)) throw new BudgetStoppedError();
  // Key 池：429/401/403 先换下一个 Key 立即重试（Key 轮换），池耗尽或网络瞬断
  // 再走指数退避（深度模式一轮发多次请求，网关限流常见）
  const keys = effectiveKeys(cfg);
  if (keys.length === 0) throw new Error("未配置 API Key");
  const budget = cfg[API_BUDGET];
  if (budget) budget.calls++;
  else apiCallCount++;
  let keyIdx = 0;
  const backoffs = [2000, 5000, 12000];
  // v0.8.7 鉴权失效记忆：401/403 表示 Key 本身无效（配额封禁/被删），重试无意义——
  // 退避后不再使用；429 是限流，窗口恢复后 Key 仍可用，保持从首个 Key 重来
  const authDead = new Set<number>();
  /** 是否刚发生过退避等待：退避后下一轮重选 Key（跳过失效 Key）。
   *  注意换 Key（keyIdx++ continue）不算退避，attempt 计数不变语义即"立即重试"。 */
  let afterBackoff = false;
  // OpenRouter 网关推荐带上 HTTP-Referer 和 X-Title（用于排名，不带也能用但更稳）
  const isOpenRouter = /openrouter\.ai/i.test(cfg.baseUrl);
  const model = opts.model || cfg.model;
  // kimi-k3 网关限制 temperature 只能为 1（实测 400 报错）
  const temperature = /kimi/i.test(model) ? 1 : opts.temperature;
  for (let attempt = 0; ; attempt++) {
    // 到点就不再发起下一次尝试；硬预算在 chat 入口和每次重试前双重检查。
    if (attempt > 0 && (overBudget?.() || isApiBudgetExhaustedForRetry(cfg)))
      throw new BudgetStoppedError();
    // 仅退避后重选 Key：跳过已鉴权失效的（401/403），首个可用 Key 优先。
    // 不能按 attempt>0 判断——换 Key 立即重试也是新 attempt，会覆盖 keyIdx++ 轮换。
    if (afterBackoff) {
      afterBackoff = false;
      keyIdx = keys.findIndex((_, i) => !authDead.has(i));
      if (keyIdx < 0) {
        throw new Error(
          `API 返回 401/403：Key 池 ${keys.length} 个全部鉴权失效，请检查 Key 有效性`,
        );
      }
    }
    let resp: Response;
    try {
      resp = await fetch(url, {
        method: "POST",
        signal: AbortSignal.timeout(
          Math.min(
            resolveRequestTimeoutMs(cfg),
            getApiBudgetRemainingMs(cfg) ?? Number.POSITIVE_INFINITY,
          ),
        ),
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${keys[keyIdx]}`,
          ...(isOpenRouter
            ? { "HTTP-Referer": "https://github.com/quaiwei", "X-Title": "QuAiWei" }
            : {}),
        },
        body: JSON.stringify({
          model,
          temperature,
          // 思考型模型的 reasoning 要吃掉不少 token，不设 max_tokens 时
          // 网关默认预算常被思考烧光，content 返回空串。Ox Alpha 支持 131K 输出，
          // 这里给足预算（16000 ≈ 8000 字中文，改写绰绰有余 + 推理空间）
          max_tokens: opts.maxTokens,
          messages,
          // 推理强度（仅推理模型支持）：线格式随网关而异——
          //   nested（默认，旧行为）：reasoning.effort，OpenRouter 系；
          //   top-level：reasoning_effort，OFM 中继 glm/glm-5.3-flash 直连只认这个
          //   （传 nested 会报 1210「不支持关闭思考；请使用 low/high/max」）。
          // 不配 reasoningEffort 时两种格式都不附加，既有行为逐字不变。
          ...(cfg.reasoningEffort
            ? cfg.reasoningEffortFormat === "top-level"
              ? { reasoning_effort: cfg.reasoningEffort }
              : { reasoning: { effort: cfg.reasoningEffort } }
            : {}),
          // v0.9.92：显式关闭思考。思考型 flash 型号会把 max_tokens 全烧在 reasoning 上，
          // 正文恒空（实测 4096 tokens / 29.9s / content 0 字节），翻倍预算无效。
          // 只认这个字段的网关（OpenAI 兼容 + thinking 扩展）才生效；OFM 中继会报 1210。
          // 默认不开 → 既有请求体逐字不变。
          ...(cfg.disableThinking ? { thinking: { type: "disabled" } } : {}),
        }),
      });
    } catch (e: unknown) {
      // 网络瞬断也走退避重试
      if (attempt < backoffs.length) {
        afterBackoff = true;
        await waitBeforeRetry(backoffs[attempt], cfg);
        continue;
      }
      throw e;
    }
    // 限流/鉴权失败：优先换 Key（立即，不等待）；池耗尽再退避等待，
    // 退避后从第一个未失效的 Key 重新试（限流窗口恢复后第一个 Key 往往最有效；
    // 401/403 鉴权已死的 Key 跳过，不浪费调用）
    if (
      (resp.status === 429 || resp.status === 401 || resp.status === 403) &&
      keyIdx < keys.length - 1
    ) {
      if (resp.status !== 429) authDead.add(keyIdx);
      keyIdx++;
      continue;
    }
    if ((resp.status === 429 || resp.status >= 500) && attempt < backoffs.length) {
      keyIdx = 0;
      afterBackoff = true;
      await waitBeforeRetry(backoffs[attempt], cfg);
      continue;
    }
    if (resp.status !== 429 && (resp.status === 401 || resp.status === 403)) authDead.add(keyIdx);
    if (!resp.ok) {
      // 吸取网关响应体里的具体错误原因（如「模型不存在」「配额用尽」），
      // 截断到 200 字符防超长/敏感堆栈刷屏；解析失败静默忽略不影响主错误信息
      let detail = "";
      try {
        const body: unknown = await resp.json();
        const raw =
          typeof body === "object" && body !== null
            ? ((body as Record<string, unknown>).error ??
              (body as Record<string, unknown>).message ??
              (body as Record<string, unknown>).detail)
            : body;
        const text = typeof raw === "string" ? raw : raw != null ? JSON.stringify(raw) : "";
        if (text) detail = `：${text.slice(0, 200)}`;
      } catch {
        // 响应体非 JSON（如网关 HTML 错误页）→ 不附加
      }
      if (resp.status === 404) throw new ApiNotFoundError(detail);
      const dead = authDead.size ? `（失效 Key ${authDead.size}/${keys.length} 个已跳过重试）` : "";
      throw new Error(
        `API 返回 ${resp.status}${resp.status === 429 ? "（网关限流，已轮换 Key 并退避重试仍失败，稍后再试或回退本地引擎）" : ""}${dead}${detail}`,
      );
    }
    const data = await resp.json();
    if (getApiBudgetRemainingMs(cfg) === 0) throw new BudgetStoppedError();
    const choice = data?.choices?.[0];
    const msg = choice?.message ?? {};
    const content = String(msg.content ?? "").trim();
    const reasoning = String(msg.reasoning_content ?? msg.reasoning ?? "");
    if (choice?.finish_reason === "length" || choice?.finish_reason === "max_tokens") {
      throw new OutputTruncatedError(!content && !!reasoning.trim());
    }
    return { content, reasoning };
  }
}
