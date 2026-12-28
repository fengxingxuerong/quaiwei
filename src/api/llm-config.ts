/**
 * 趣AI味 · API 配置模型与深度闭环常量
 */

import type { RewriteStyle } from "../engine/humanize-primitives";

export type { RewriteStyle };

/* ----------------------------- 深度去味闭环常量 ----------------------------- */
//
// ⚠️ 位置有讲究：这两个常量**必须定义在 DEFAULT_API 之前**——
// v0.9.62 起 DEFAULT_API.deepTargetScore 要引用 DEEP_TARGET_SCORE 作默认值，
// 而 `const` 存在暂时性死区（TDZ）：若常量留在文件末尾，DEFAULT_API 在模块
// 顶层求值时就会抛 ReferenceError（Cannot access before initialization）。

/** 达标分：LLM 评判 ≤ 此分即视为"压到了目标以下"，提前收手（可被 cfg.deepTargetScore 覆盖） */
export const DEEP_TARGET_SCORE = 10;
/** 深度去味最大轮数：UI 提示、分块收敛与主循环统一引用，避免文案与逻辑脱节 */
export const DEEP_MAX_ROUNDS = 4;

export const API_BUDGET: unique symbol = Symbol("quaiwei.apiBudget");
export interface ApiBudget {
  calls: number;
  deadline: number | null;
}

export function freshApiBudget(cfg: ApiConfig): ApiBudget {
  const seconds = cfg.maxWaitSeconds ?? 0;
  return {
    calls: 0,
    deadline: seconds > 0 ? Date.now() + seconds * 1000 : null,
  };
}

export function withApiBudget(cfg: ApiConfig): ApiConfig {
  return cfg[API_BUDGET] ? cfg : { ...cfg, [API_BUDGET]: freshApiBudget(cfg) };
}

export interface ApiConfig {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  /** Key 池：多个 Key 换行/逗号分隔，429/401 自动切下一个（与 apiKey 合并去重） */
  apiKeys?: string;
  model: string;
  temperature: number;
  /** 深度模式：多轮"改写→评分→再改写"闭环，直到达标或用完轮数 */
  deepMode: boolean;
  /**
   * v0.9.103：按改前诊断自动选 LLM 调用预算（快速 1 次 / 标准 3 次 / 严格 12 次）。
   * 默认 false——必须显式开启；开启后覆盖 deepMode / strictFidelity / maxApiCalls / maxWaitSeconds。
   */
  autoLlmBudget?: boolean;
  /** 交叉评判模型（可选但强烈建议）：与主模型不同家族，消除自评偏差。 */
  judgeModel: string;
  /** 备选改写模型（可选）：配置后深度模式首轮"双模型竞争"择优。 */
  altModel: string;
  /**
   * v0.8.9：首轮多候选竞争采样数（默认 1 = 关闭）。仅在<b>未配置 altModel</b> 时生效——
   * 配了 altModel 就走原来的双模型竞争。
   *
   * 依据：专项实测同一 temperature=0.9 的改写稿质量在 20~88 分之间横跳（极差 89），
   * 而评判尺子极稳（同文本重复评判极差 2）——瓶颈是改写采样的运气，不是尺子。
   * 首轮多采 N 稿、评判后取最低分，能直接抹掉"运气差"的下限。
   *
   * 代价：首轮调用数 × N（每稿含改写 + 质检 + 评判）。建议 2~3，配合 maxApiCalls 使用。
   */
  contestSamples?: number;
  /** 文风预设：casual=自然口语 / plain=平实书面 / academic=学术体保术语 */
  style: RewriteStyle;
  /** 实验开关（默认关）：长文高强度档（intensity≥0.75 且可见字 >1600）追加更积极的句式重组规则 */
  aggressiveLongRewrite?: boolean;
  /** 推理强度（可选，仅推理模型如 Ox Alpha / o1 / DeepSeek-R1 支持）：
   *  low / medium / high / max / x-high。max 最强但最慢。
   *  OpenRouter 的推理模型通过 reasoning.effort 参数传入。 */
  reasoningEffort?: "low" | "medium" | "high" | "max" | "x-high";
  /**
   * 推理强度参数的**线格式**（v0.9.90）：不同网关对同一语义的字段名不统一——
   *   - `nested`（默认，旧行为）：`reasoning: { effort }`，OpenRouter 系用这个；
   *   - `top-level`：顶层 `reasoning_effort`，OFM 中继的 `glm/glm-5.3-flash` 直连通道
   *     始终思考，只认这个字段（传 nested 报 1210「不支持关闭思考；请使用 low/high/max」）。
   * 只影响请求体序列化，不影响判据。不填 = nested，既有网关行为逐字不变。
   */
  reasoningEffortFormat?: "nested" | "top-level";
  /**
   * v0.9.92：显式关闭模型思考（`thinking: { type: "disabled" }`）。
   *
   * 为什么需要：部分"flash"型号是思考型（如 discovery 网关的 deepseek-v4.1-flash-1017），
   * `reasoning` 会把 max_tokens 整个吃光——实测 4096 tokens 全为 reasoning、正文 0 字节、
   * 单请求 29.9s，翻倍预算只让思考更长。带上这个字段后同一提示词 3.6s 出 513 字。
   *
   * 边界：不是所有网关都认。OFM 中继的 glm/glm-5.3-flash 对 thinking.* 直接报 1210
   * 「不支持关闭思考」；那类通道请改用 reasoningEffort=low。默认 false = 不附加字段，
   * 既有网关请求体逐字不变。
   */
  disableThinking?: boolean;
  /** 单次 LLM 请求超时（毫秒）。不传 = 90 秒（保持旧行为）。
   *  2026-11-05 实测：思考型模型 + 长 system prompt + 8000/16000 max_tokens 在部分网关上
   *  单次要 88~180 秒，90 秒硬编码会把可用请求掐断，最终被误报成「模型返回空内容」。
   *  上限 600000（10 分钟），下限 1000，避免误填 0 或负数把请求立刻掐掉。 */
  requestTimeoutMs?: number;
  /** 深度模式最长等待时间（秒）：0 = 不限制。达到截止时间后拒绝新调用，并截断在途请求与退避等待。 */
  maxWaitSeconds?: number;
  /** 深度模式最大 LLM 逻辑调用次数（0 = 不限制）。达到上限后拒绝新调用；重试/换 Key 不重复计数。 */
  maxApiCalls?: number;
  /** 内部运行期预算；Symbol 不参与 JSON 序列化，不会写入用户配置。 */
  [API_BUDGET]?: ApiBudget;
  /**
   * v0.9.62 深度模式达标线：LLM 评判 ≤ 此分即视为"压到目标以下"、提前收手。
   *
   * 此前这是**硬编码常量** `DEEP_TARGET_SCORE`（UI 只显示它、CLI 无开关），
   * 用户想要"降到 20 分就停"或"压到 5 分为止"都做不到——竞品（文必过）的
   * 「设定降至 30%」正是这个能力。
   *
   * 不填 = 沿用默认（`DEEP_TARGET_SCORE`）。合法范围 1~100，由 store.loadApi 钳制。
   * ⚠️ 加这个字段必须同时改 store.loadApi 的白名单解析，否则刷新即丢失
   * （同类漏读已复发四次：apiKeys / contestSamples / strictFidelity / backTranslation）。
   */
  deepTargetScore?: number;
  /** v0.9.4 P1 严格保真模式：财经/新闻/学术等事实敏感场景开启。
   *  背景：实测深度闭环超时/未达标收场时，最后一轮未修复的编造类质检项
   *  （如现编「我见过不少例子」）会随最优稿交付。开启后：收稿前做一轮定向补偿修订
   *  （只修事实错误不追分数）；若预算不足无法完成复核，则拒绝 LLM 稿并回退本地。
   *  语义保真门禁：单轮与分块 LLM 出口也接同一道复核，观点/建议/使用体验等新增
   *  同样修复或回退；默认仍关闭，避免增加调用与误伤。 */
  strictFidelity?: boolean;
  /** v0.9.5 P4 人味人格：同一 casual 语体下的风格分档（对抗单一模板被针对）。
   *  default=自然口语（现行范例教学的那套）；netgen=网络世代（句更碎、判断更直接，
   *  禁网络烂梗——绝绝子/yyds 式表演反而是 AI 模仿人类的破绽）；
   *  classic=老派文青（书面骨架+人味态度，垫词降浓度，句有呼吸，结尾留余韵）。 */
  persona?: "default" | "netgen" | "classic";
  /**
   * v0.9.55 竞品吸收（一）：声线样本（用户自己的写作节选，可选）。
   *
   * 来源：blader/humanizer 的 voice matching（样本优先于全部默认规则，含
   * "样本用破折号就跟随样本密度"）+ harshaneel/humanize 的 HyPerAlign 蒸馏思路。
   * 非空且 ≥100 可见字符时，buildSystemPrompt 追加声线画像指令——句长节奏、
   * 标点密度、口气向样本靠拢，样本本身用破折号则覆盖"整篇最多一次"的默认上限。
   * 只对 LLM 改写生效（本地引擎不消费画像，阈值标定面不动）。
   */
  voiceSample?: string;
  /**
   * v0.9.89：事实钉住标记数（CLI --pin 走 LLM 通道时 >0）。
   * buildSystemPrompt 追加一条硬指令：原文里的 ⟦逐字保留N⟧ 标记必须原样出现在产出中，
   * 不得改写/翻译/删除。CLI 在 restorePins 里按标记换回用户指定的原文片段。
   * 只服务 LLM 路径；本地引擎用私用区占位符，不消费此字段。
   */
  pinCount?: number;
  /**
   * v0.9.55 竞品吸收（四）：回译洗稿（仅深度模式收尾执行，默认关）。
   *
   * 来源：lynote-ai 的"中→外→中回译"——绕一圈外语再回来，句式与用词换了
   * 一茬，统计指纹随之改变。两道硬防线：本地保真复核（数字/英文术语比对）
   * 不过即弃用；开严格保真时补做编造复核，凡不过一律保留原稿并在 note 说明。
   * 多花约 2 次调用；回译轮不参与评分（不改变 roundScores 语义）。
   */
  backTranslation?: boolean;
  /**
   * v0.9.94+ 竞品吸收（2026-12-19）：约束优先级总纲前置（blader/op7418 做法）。
   * 把"保真/受众/确定程度/作者声口 > 模式命中"写成系统提示词首段总纲，默认关——
   * 提示词改动会改变所有改写稿，须双席 A/B 后再决定是否翻默认。
   */
  priorityPreamble?: boolean;
}

/* ---------------------- SenseNova 常驻预置 ----------------------
 * 2026-10-24 实测复核（3 Key 轮换；工具 scripts/probe-sensenova.mjs，
 * 完整清单见 docs/sensenova-models-2026-10-24.md）——在售 7 个，可用 5 个：
 *   deepseek-v4-flash        ✅ 1.9s  → 默认主力改写
 *   glm-5.2                  ✅ 3.1s  → 交叉评判（思考型，max_tokens≥1024 才有 content）
 *   kimi-k3                  ✅ 2.0s  → 备选改写（网关强制 temperature=1，chat 已自动适配）
 *   sensenova-6.8-flash-lite ✅ 1.4s  → 兜底备选（同族，多样性差）
 *   deepseek-flash           ✅ 1.3s  → 可用，但**容易撞 429**（tpm/rpm 限流）；Key 轮换后即通
 *   deepseek-v4.1-flash      ❌ 403 not available in the current token plan（在售但套餐无权限）
 *   sensenova-u1.5-lite      ❌ 404 model is not found（还在列表里，实际已下线）
 * ⚠️ 这份清单会随网关变更而过期。核实办法：`npm run probe:models`
 *   （GET {baseUrl}/models 看在售清单，再逐个发最小请求确认权限——**在售 ≠ 有权限**：
 *   v4.1-flash 在售但 403、u1.5-lite 在列表里但 404；而 deepseek-flash 的 429 只是限流，
 *   换一把 Key 就通，别用单把 Key 的失败给模型判死）。
 * ⚠️ altModel 指向不可用模型的症状：深度模式首轮「双模型竞争」拿到空输出并白等一轮——
 *   engine 仍为 llm，但 note 里出现「换模型 X：空输出」。且 altModel 不宜与主模型同族
 *   （否则「竞争」只是同温重采样，没有互补价值）。
 * baseUrl 用同源相对路径 /sensenova/v1：dev 由 vite 代理转发、桌面版由 Electron
 * main.js 内置代理转发（网关 OPTIONS 预检 404，浏览器直连必挂）。静态托管 dist
 * 的用户需自备反代或改填 CORS 放行的服务商。
 *
 * v0.8.6 安全改造：Key 不再硬编码。读取优先级：
 *   1) 环境变量 SENSENOVA_KEYS（换行/逗号分隔多个）
 *   2) 开发者本地 scripts/.sensenova-keys（gitignore，格式同上）
 *   3) 都没有 → keys 为空数组，UI「填入 SenseNova 常驻通道」仍可用（用户自己填）
 * 注意：若你从旧版本升级，旧 Key 已随 git 历史泄露，请到商汤后台轮换。
 */
/**
 * v0.9.46 桌面版 Key 池异步补齐（Electron preload → 主进程 → preset-keys.txt）。
 *
 * 为什么需要第二级：loadPresetKeys 跑在**浏览器环境**的 bundle 里（`process.versions?.node`
 * 为假），文件那一支永远不会生效 ⇒ 桌面端 `SENSENOVA_PRESET.keys` 恒为空，
 * 「填入 SenseNova 常驻通道」按钮被置灰 —— 这是 v0.8.6「Key 不硬编码」改造的副作用。
 *
 * Key 的落点是**产物根目录下的 preset-keys.txt**（不入 Git），所以：
 *   - bundle 里没有明文（拆包找不到）
 *   - GitHub Release 的 zip 只要不带这个文件，就是干净的（发版纪律，见 key-rotation-status.md）
 *
 * 幂等：重复调用只做去重合并，不重复追加。
 */
export async function hydratePresetKeys(): Promise<string[]> {
  const bridge = (globalThis as Record<string, unknown>).preset as
    { keys?: () => Promise<unknown> } | undefined;
  if (!bridge || typeof bridge.keys !== "function") return SENSENOVA_PRESET.keys;
  try {
    const raw = await bridge.keys();
    if (typeof raw === "string") {
      for (const k of splitKeys(raw)) {
        if (!SENSENOVA_PRESET.keys.includes(k)) SENSENOVA_PRESET.keys.push(k);
      }
    }
  } catch {
    // 通道不存在 / 主进程读不到文件：保持现状（可能为空），绝不阻塞启动
  }
  return SENSENOVA_PRESET.keys;
}

/** v0.8.7 修复后导出：供测试锁死「ESM 下 Key 池不得静默丢失」回归 */
export function loadPresetKeys(): string[] {
  const out: string[] = [];
  const push = (raw: string | undefined) => {
    if (!raw) return;
    for (const k of raw.split(/[\n,;，；]+/)) {
      const t = k.trim();
      if (t && !out.includes(t)) out.push(t);
    }
  };
  // 1) 环境变量（优先，适合 CI / 一次性运行）
  push(typeof process !== "undefined" ? process.env?.SENSENOVA_KEYS : undefined);
  // 2) 本地非托管文件（适合日常开发；.gitignore 已忽略）
  try {
    // Node 环境（tsx 脚本 / Electron 主进程）才读文件；浏览器构建时 fs 不存在
    if (typeof process !== "undefined" && process.versions?.node) {
      // 取 node:fs / node:path 必须避开静态 import（浏览器构建会被 rollup 解析报错）。
      // 历史教训：此前用 new Function("return require") 在 ESM 下必挂——本项目
      // "type": "module"，脚本全走 ESM，require 未定义被 catch 吞掉后 keys 恒为空，
      // Node 侧 LLM 通道静默失效（v0.8.7 实测发现并修复）。
      // 现按优先级：process.getBuiltinModule（Node ≥22.3，同步且对打包器不可见）
      // → new Function require（CJS 场景如 Electron main 的旧路径兜底）→ 静默降级。
      type FsLike = {
        existsSync(p: string): boolean;
        readFileSync(p: string, enc: string): string;
      };
      type PathLike = { resolve(...parts: string[]): string };
      let fs: FsLike | undefined;
      let path: PathLike | undefined;
      const proc = process as NodeJS.Process;
      if (typeof proc.getBuiltinModule === "function") {
        fs = proc.getBuiltinModule("node:fs") as unknown as FsLike;
        path = proc.getBuiltinModule("node:path") as unknown as PathLike;
      } else {
        try {
          const nodeRequire = new Function("return require") as () => (m: string) => unknown;
          const req = nodeRequire();
          fs = req("node:fs") as FsLike;
          path = req("node:path") as PathLike;
        } catch {
          // ESM 且无 getBuiltinModule 的老 Node：放弃文件读取（env 变量路径仍可用）
        }
      }
      if (fs && path) {
        const candidates = [
          path.resolve(process.cwd(), "scripts/.sensenova-keys"),
          path.resolve(process.cwd(), "../scripts/.sensenova-keys"),
        ];
        for (const p of candidates) {
          if (fs.existsSync(p)) {
            push(fs.readFileSync(p, "utf-8"));
            break;
          }
        }
      }
    }
  } catch {
    // 浏览器/无文件系统环境静默降级
  }
  return out;
}

export const SENSENOVA_PRESET = {
  baseUrl: "/sensenova/v1",
  keys: loadPresetKeys(),
  models: [
    "deepseek-v4-flash",
    "glm-5.2",
    // v0.9.56 换掉 deepseek-v4-pro：2026-10-19 实测网关已下线它（404），
    // 且 deepseek-v4.1-flash 在售却无套餐权限（403）。kimi-k3 实测可用（17.8s），
    // 且与主模型 deepseek 跨族——「双模型竞争」要的是多样性，同族只是同温重采样。
    "kimi-k3",
    "sensenova-6.8-flash-lite",
  ],
};

export const DEFAULT_API: ApiConfig = {
  enabled: false,
  baseUrl: "https://api.openai.com/v1",
  apiKey: "",
  model: "gpt-4o-mini",
  temperature: 0.9,
  deepMode: true,
  autoLlmBudget: false,
  judgeModel: "",
  altModel: "",
  // v0.9.8 P0 收敛（七）：默认风格 casual → plain。
  //
  // 实测依据（scripts/_style_cost.ts，4 组真实 AI 文本 × 4 档 × 20 seed = 320 次）：
  //
  //   文本             原文   casual 成功/均值/max    plain 成功/均值/max
  //   A 公众号议论文     39    69/80 · 14.7 / 38       80/80 · 11.7 / 20
  //   B 工作总结        12    76/80 ·  8.0 / 34       80/80 ·  3.4 /  8
  //   C 产品介绍         6    80/80 ·  2.9 / 24       80/80 ·  1.4 /  6
  //   D 议论文长文       18    76/80 ·  4.3 / 40       80/80 ·  0.8 /  8
  //
  // plain 四组全部 80/80 通过且 max 全在 20 以下；casual 三组漏判、max 冲到 38/34/40。
  // 交叉验证（scripts/_inj_ab.ts）：casual 的污染上界 T1=100 / T2=56 / T4=40，
  // plain 对应 56 / 30 / 16。差异全部来自 casual 独有的四个口语注入器
  // （injectParentheticals / injectOpinion / injectParentheticNotes / injectFragments）。
  //
  // 关键反直觉点：plain 不是"去味更弱"而是"去味更强"。
  // 原先的假设是 casual 更口语化 → 更像人 → 分数更低，实测相反：
  // 引擎的"口语化手法"就是往文本里塞垫词，而垫词正是标尺判定的机器味。
  // casual 等于一边拆机器味、一边造机器味。
  //
  // 另验证（scripts/_dialogue_style.ts）：casual 在对话/叙事/人写三体裁上
  // 与 plain、academic 完全同分（这些体裁本就被 skipSelfQA 挡住注入器），
  // 即 casual 没有任何一个体裁上的量化优势。
  style: "plain",
  reasoningEffort: undefined,
  reasoningEffortFormat: "nested",
  disableThinking: false,
  maxWaitSeconds: 0,
  maxApiCalls: 0,
  contestSamples: 1,
  // v0.9.5 补默认值：此前 DEFAULT_API 与 store.loadApi 均漏这两个字段，
  // 导致设置面板里勾了「严格保真」/选了「人味人格」，刷新后静默回默认——
  // 而 strictFidelity 正是编造复核的开关，静默失效等于防线漏空。
  strictFidelity: false,
  persona: "default",
  // v0.9.55 竞品吸收（一）：声线样本默认空（不注入，行为与升级前逐字一致）
  voiceSample: "",
  pinCount: 0,
  // v0.9.55 竞品吸收（四）：回译洗稿默认关（多花 2 次调用，且引入新的改写面；
  // 不做默认行为变更——默认用户的产出与升级前逐字一致）
  backTranslation: false,
  // v0.9.94+：优先级总纲默认关（A/B 验证前不改默认行为）
  priorityPreamble: false,
  // v0.9.62：深度模式达标线默认值 = DEEP_TARGET_SCORE（此前是硬编码，用户改不了）。
  // 必须给默认值而不是留空：store.loadApi 的反向守卫会检查
  // 「DEFAULT_API 的每个键都要被读回」，留空等于这个字段永远不在检查范围里。
  deepTargetScore: DEEP_TARGET_SCORE,
};

/**
 * 拆分 Key 串：换行/半角逗号分号/全角逗号分号均可，去空白、去重、保序。
 * 全角必须支持——设置面板是中文界面，用户复制粘贴时带「，」「；」是常态；
 * 只认半角会导致第二个之后的 Key 被静默吞掉（表现：明明填了 3 个 Key 却照样 429）。
 * 全局唯一实现：multi-roles 读本地 Key 文件也走这里，避免两套规则漂移。
 */
export function splitKeys(raw: string): string[] {
  const seen = new Set<string>();
  for (const k of raw.split(/[\n,;，；]+/)) {
    const t = k.trim();
    if (t) seen.add(t);
  }
  return [...seen];
}

/** 解析 Key 池：apiKey 与 apiKeys 合并去重（换行/逗号/分号分隔均可） */
export function effectiveKeys(cfg: ApiConfig): string[] {
  return splitKeys([cfg.apiKey || "", cfg.apiKeys || ""].join("\n"));
}

// （深度去味闭环常量已移至文件顶部：DEFAULT_API 需要引用它们作默认值，见那里的注释）

/**
 * v0.9.5 竞争段自适应阈值：可见字符数超过此值的文本，竞争段自动降级为
 * 「仅主力模型首稿」，不再双模型/多采样赛马。
 *
 * 实测依据（2026-09-12）：1200 字文本双模型竞争在 420s 预算内零产出
 * （deepseek-v4-pro 对长文极慢，整篇回退本地）；而短文竞争有真实收益
 * （s6 小说 pro 14 分 vs flash 39 分，pro 大幅胜出）。阈值取 600：
 * 覆盖 CHUNK_SIZE=1000 的分块场景（分块后单块 ≤1000 字，仍可赛马），
 * 同时把实测必超时的单篇长文挡在赛马之外。
 */
export const ADAPTIVE_CONTEST_CHARS = 600;
