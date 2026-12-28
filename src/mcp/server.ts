/**
 * src/mcp/server.ts —— QuAiWei 的 MCP（Model Context Protocol）服务端，stdio 传输，零依赖。
 *
 * 为什么要有：用户已经不只在「打开某个网页」里写作，而是在 Claude Code / Codex / Cursor / DSH
 * 里让 agent 动手。同类项目这周都在往这条入口上走（humanizer-ru 带 MCP + Chrome 扩展、
 * humanpen-mcp 直接改 .docx）。本仓的引擎是纯函数、离线、确定性，最适合做成 MCP 工具——
 * 调用方拿到的是**改后正文**，不是一段「请模型自己改」的提示词。
 *
 * 边界（与 README 的诚实声明一致，工具描述里不许夸口）：
 *  · 只做简体中文；英文 / 繁中 / 日韩不在本引擎的调优范围内（词表是简中的）。
 *  · 本地两套分（检测分 detectAI / 去味自评分 aiScore）与任何检测器官方分都没有标定关系，只用于同一篇稿的前后对比。
 *  · **不承诺通过任何检测器**；默认离线、不联网、不需要 Key。
 *
 * 协议：JSON-RPC 2.0，按行分隔（MCP stdio 传输的规定），一个消息一行。
 * 本文件只依赖 Node 内置模块 + 本仓引擎，打包后是单文件 `dist-cli/quaiwei-mcp.mjs`。
 */
import readline from "node:readline";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readPackageVersion } from "../pkg-version";
import { humanize, adviceFor } from "../engine/humanize";
import { aiScore, checkFidelityLocal } from "../engine/humanize-metrics";
import { detectAI } from "../engine/detector";
import { registerIndex } from "../engine/register-metrics";
import { explainChanges, type ExplainItem } from "../engine/explain";
import { reviewText } from "../engine/review";
import { diagnoseBeforeRewrite, formatDiagnosis } from "../engine/preflight-diagnosis";
import { routeIntensity } from "../engine/intensity-route";
import { planLlmBudget } from "../engine/llm-budget";
import { formatIssues } from "../engine/format-integrity";
import { numericFidelityWarning } from "../engine/number-fidelity";
import { applyRegionalVariant, formatRegionalSummary } from "../engine/regional-zh";
import { academicAudit, formatAcademicReport } from "../engine/academic-check";
import { reviewRelations } from "../engine/meaning";
import { setProtectedTerms } from "../engine/term-protect";
import { parseProjectProfile, PROJECT_PROFILE_FILE } from "../engine/project-profile";
import { extractVoiceProfile, VOICE_SAMPLE_MIN } from "../engine/voice-profile";
import { scoreViaDetector, type DetectorConfig } from "../api/detector";
import type { HumanizeOptions, RewriteStyle } from "../engine/humanize-primitives";
import {
  compareLongform,
  formatLongformDelta,
  formatLongformMetrics,
  longformMetrics,
} from "../engine/longform-check";
import { formatSentenceReview, sentenceReview } from "../engine/sentence-review";
import { auditClaims, formatClaimAudit } from "../engine/claim-audit";
import { condensePlain } from "../engine/plain-writing";
import { rewriteLongform } from "../engine/longform-rewrite";
import { shouldRewritePolicyTerms } from "../engine/long-targets";
import { isLowYieldRisk } from "../engine/low-yield";
import { runHumanize as runLlmHumanize } from "../api/llm";
import { DEFAULT_API, type ApiConfig } from "../api/llm-config";
import { buildFactLock } from "../engine/fact-lock";
import { detectInterviewGaps } from "../engine/interview-gaps";
import { composeFromNotes } from "../api/compose-from-notes";

/* ------------------------------- 协议类型 ------------------------------- */

type JsonRpcId = string | number | null;

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: JsonRpcId;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

/** 工具返回：MCP 规定 content 非空；isError 表示"工具自己失败了"，不是协议错误 */
export interface ToolResult {
  content: { type: "text"; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

/** 单次调用允许的最大字符数：再大应该走 CLI 批量，而不是把一整本书塞进一次工具调用 */
const MAX_TEXT_CHARS = 200_000;

/** LLM 通道单次调用的文本上限：更深的长文请走 CLI --api，避免一次工具调用产生失控账单 */
const LLM_MAX_TEXT_CHARS = 30_000;

/** 批量工具单次最多几篇（再多请走 CLI 批量） */
const BATCH_MAX_ITEMS = 50;

/** 与 CLI `--seed` 一致的默认种子。引擎不传 seed 会退回 Date.now()，那样跨进程不可复现 */
const DEFAULT_SEED = 20260905;

/** 支持的协议版本（按新到旧）。客户端给的脸熟就回给它的，不脸熟就回我们最新的 */
const SUPPORTED_PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const LATEST_PROTOCOL = SUPPORTED_PROTOCOLS[0];

/**
 * 服务端版本：统一走 `src/pkg-version.ts`（与 CLI `--version` 同一实现），
 * 读不到就报 unknown——**不猜、不回落成 0.0.0**。
 */
export const SERVER_INFO = { name: "quaiwei", version: readPackageVersion() };

/** 初始化时回给客户端的说明：让 agent 一开始就知道这套工具的边界 */
const INSTRUCTIONS = [
  "趣AI味 QuAiWei：简体中文去 AI 味的本地引擎。",
  "humanize_text 只做换词/断句/删套话，不新增事实，不编数字；结果可复现（固定 seed）。",
  "论文题目、人名、产品名请用 protect 参数传进来（字符串数组），引擎不会动它们。",
  "academic_report 是论文场景的硬出口：判 READY / NOT READY，查数字、引用键与结构，",
  "但它不判论证对不对——READY 不等于审稿人会收。",
  "detect_ai 与 humanize_text 共用一套词表，所以「去味后分数变好看」是共用词表的必然结果，",
  "不等于通过了任何检测器；本工具不承诺通过任何检测。注意两套分不是一回事：",
  "preflight_diagnosis 先给 6 个本地信号和建议档位（不改稿、不调模型），适合在 humanize_text 前判断要不要改；",
  'humanize_text 的 intensity 传 "auto" 会按诊断选快速/标准/严格，只影响本地力度，不会自动开 LLM；',
  "项目偏好：不传 profile 时自动读当前工作目录的 .quaiwei.md（同 CLI）；`## 不动` 术语注入 protect，`## 语感样本` 只给 humanize_with_llm；显式 protect/voiceSample 优先，profile 传空字符串可关闭；",
  "detect_ai / longform_check 用检测分 detectAI；humanize_text / quality_report / batch_humanize / humanize_with_llm",
  "返回的 scoreBefore/scoreAfter 是去味自评分 aiScore，同一篇稿数值会不同，不要直接相减比较。",
  "要真实刻度可给 detect_ai 传 detectorUrl 送外部检测器（不传 URL 就完全离线、不出网）。",
  "longform_check 是离线长文体检（模板标记/冒号并列/检测分 detectAI/语体指数 + 定向目标段），只读不改；",
  "longform_rewrite 对 >1200 字长文做模板段定向改写与墙段切分，逐段 compare，block/review 不为 0 就回退；",
  "review_sentences 逐句对齐原稿与改写稿并提示风险；condense_plain 只精简公文/说明文冗句；",
  "interview_gaps 离线找「换个人也能照抄」的无锚点句并给出 ≤5 个具体问题；",
  "fact_lock 离线做双向事实审计（含新增与确定程度变化），只作报告不参与门禁；",
  "compose_from_notes 用作者笔记当骨架重组，AI 草稿只当要点清单，答不上留【待补】不编造；",
  "humanize_with_llm 与 compose_from_notes 才会调用外部模型，必须显式提供 apiKey/baseUrl，会产生 API 费用；",
  "humanize_with_llm 可传 llmAuto:true，按诊断选 1/4/20 次预算（默认关，不会自动开 API）；",
  "batch_humanize 最多 50 篇/总计 20 万字，批量更大请用 CLI（ai-humanizer batch）。",
  "超长文本（>20 万字）请用 CLI：npx ai-humanizer <目录> --out <目录>。",
].join("");

/* -------------------------------- 工具定义 ------------------------------- */

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** MCP 2025-06-18 outputSchema：描述 structuredContent 的形状（type: "object"） */
  outputSchema: Record<string, unknown>;
}

const STR = { type: "string" } as const;
const NUM = { type: "number" } as const;
const BOOL = { type: "boolean" } as const;
const STR_ARR = { type: "array", items: STR } as const;
const NUM_ARR = { type: "array", items: NUM } as const;
const NULLABLE_STR = { type: ["string", "null"] } as const;

function outSchema(
  properties: Record<string, unknown>,
  required: string[] = [],
): Record<string, unknown> {
  return {
    type: "object",
    properties,
    ...(required.length ? { required } : {}),
    additionalProperties: true,
  };
}

const TEXT_PROP = {
  type: "string",
  minLength: 1,
  description: "待处理的中文纯文本（不要包 Markdown 代码块围栏）",
};

/**
 * 项目偏好文件 `.quaiwei.md`（与 CLI `--profile` 同一个解析层 parseProjectProfile）：
 * 不传 → 自动找 process.cwd()/.quaiwei.md（同 CLI 默认）；显式路径优先；传 "" 关闭自动读取。
 */
const PROFILE_PROP = {
  type: "string",
  description:
    '项目偏好文件 .quaiwei.md 的路径（与 CLI --profile 同一份文件格式）：不传时自动读当前工作目录下的 .quaiwei.md；显式路径优先；传 "" 关闭自动读取。`## 不动` 的术语注入 protect（与 protect 数组合并），`## 语感样本` 只在 humanize_with_llm 里当 voiceSample 用（显式 voiceSample 优先）',
};

const OPTION_PROPS = {
  intensity: {
    anyOf: [
      { type: "number", minimum: 0, maximum: 1 },
      { type: "string", enum: ["auto"] },
    ],
    description:
      '去味强度 0~1，默认 0.6；传 "auto" 按改前诊断自动选快速/标准/严格（只影响本地力度，不会自动开 LLM 或加钱）。0.9 会动更多句式（论说/营销稿用 0.9，正式稿别超过 0.6）',
  },
  style: {
    type: "string",
    enum: ["plain", "casual", "academic"],
    description: "文风，默认 plain（平实书面）。论文与公文用 plain 或 academic，别用 casual",
  },
  genre: {
    type: "string",
    enum: ["main", "narrative", "dialogue", "humanHand"],
    description:
      "显式体裁，纠正自动判错；不传仍自动判定。humanHand 会把强度硬钳到 0.48 并关闭表达增强，适合已像人写的稿子",
  },
  seed: {
    type: "integer",
    description: "随机种子，默认 20260905。固定后同一段文本每次产出完全一致",
  },
  enhancement: {
    type: "boolean",
    description:
      "表达增强特征（方言/插入语/句式碎片/标点不规整）。默认 false；只说「更像人写」时不必开",
  },
  variant: {
    type: "string",
    enum: ["zh-TW"],
    description:
      "地区用词校正，默认不传（不动）。zh-TW = 台湾用词（软件→软体、信息→资讯）+ 半角标点转全角；不做简繁转换，输入简体输出简体",
  },
  structural: {
    type: "boolean",
    description:
      "受限句序重排，默认 false。开启后（强度 ≥0.55 且论说/公文/学术体裁）对守卫全过的相邻句做至多一次交换：产出是原句排列，不新增任何内容；叙事/人写体裁不受影响。sentenceBoundary=preserve 时不生效",
  },
  sentenceBoundary: {
    type: "string",
    enum: ["legacy", "preserve"],
    description:
      "句子边界策略，默认 legacy。preserve = 不新增或删除句末边界，跳过切句、并句、结构重排、表达增强、语气整句删除和省略号转句号；适合真人原稿、公文与学术稿。地区 variant 是独立后处理，可能另行调整标点",
  },
  editScope: {
    type: "string",
    enum: ["structural", "bounded", "in-place"],
    description:
      "编辑范围契约，默认 structural（不限制结构）。bounded = 不删整句、不并句、不重排，段落数不变（允许拆长句）；in-place = 只在句内改，另要求句界数量与末尾状态不变（不拆句）。越界自动兜底逐句保边界稿，仍越界回退原文；bounded/in-place 下 structural 不生效",
  },
  protect: {
    type: "array",
    items: { type: "string", minLength: 2 },
    description:
      "自定义保护术语（论文题目/人名/产品名，每项 ≥2 字）。这些词的保护优先于替换词表，一字不动；不传只用内置 58 项。只作用于本次调用",
  },
  forceLowRisk: {
    type: "boolean",
    description:
      "低收益风险稿（书面标记密度≤8/千字，判据同 CLI --skip-low-risk）默认原样退回、不改写；传 true 才强制改写。默认 false——实测这类稿改写后可能反而更像 AI",
  },
  profile: PROFILE_PROP,
};

export const TOOLS: ToolDef[] = [
  {
    name: "humanize_text",
    title: "中文去 AI 味（本地引擎）",
    description:
      "把简体中文里 AI 写的腔调改掉：套话、公式化句式、句首连接词、书面腔词表，只换词和断句，不编事实。默认离线、不需要 Key、固定 seed 可复现。低收益风险稿（书面标记密度≤8/千字，同 CLI 的 --skip-low-risk）默认原样退回不改写（skippedLowRisk=true）；确需强改传 forceLowRisk:true。返回改后正文；scoreBefore/scoreAfter 是去味自评分（aiScore），不是 detect_ai 的检测分（detectAI），也不是任何检测器的官方分，不承诺通过检测。只想看哪里像 AI 而不动原文，用 detect_ai；要一份带逐条改动与保真检查的报告，用 quality_report。",
    inputSchema: {
      type: "object",
      properties: { text: TEXT_PROP, ...OPTION_PROPS },
      required: ["text"],
      additionalProperties: false,
    },
    outputSchema: outSchema(
      {
        text: STR,
        scoreBefore: NUM,
        scoreAfter: NUM,
        charsBefore: NUM,
        charsAfter: NUM,
        changed: BOOL,
        intensityUsed: NUM,
        fidelityPass: BOOL,
        fidelityProblems: STR_ARR,
        adviceCode: STR,
        advice: STR,
        numberWarning: NULLABLE_STR,
        regional: { type: "object" },
        lowYieldRisk: BOOL,
        skippedLowRisk: BOOL,
        profile: { type: "object" },
      },
      ["text", "scoreBefore", "scoreAfter", "changed", "fidelityPass"],
    ),
  },
  {
    name: "detect_ai",
    title: "本地 AI 味自检（不改原文）",
    description:
      "只读检查：给一段简体中文打本地 AI 味检测分（detectAI，0~100，越高越像 AI 写的），列出风险最高的句子与命中原因。注意：这里的 probability 是检测分（detectAI），与 humanize_text / quality_report / batch_humanize 里的 scoreBefore/scoreAfter（去味自评分 aiScore）是两套口径，同一篇稿数值不同，不要直接相减比较。它测的是词表命中的套话与公式化表达，不是「像不像人写」的抽象判断——真人写的长文也能到 90 分左右，所以分数只能在同体裁、同一篇稿的前后对比里看。不是任何检测器的官方分。",
    inputSchema: {
      type: "object",
      properties: {
        text: TEXT_PROP,
        top: { type: "integer", minimum: 1, maximum: 8, description: "列出几条高风险句，默认 5" },
        detectorUrl: {
          type: "string",
          description:
            '可选：外部检测器 URL（POST {"text": ...}，按 detectorPath 从响应 JSON 取分）。给了就额外送检一次拿真实刻度的分；不传则完全离线、不出网',
        },
        detectorKey: {
          type: "string",
          description: "外部检测器的 Bearer 凭证",
        },
        detectorPath: {
          type: "string",
          description: '分数在响应 JSON 里的点路径，如 "score" 或 "data.prob"；默认 "score"',
        },
        detectorScale: {
          type: "string",
          enum: ["0-100", "0-1"],
          description: '外部分数刻度，默认 "0-100"；"0-1" 会自动乘 100（外部 API 用这个）',
        },
      },
      required: ["text"],
      additionalProperties: false,
    },
    outputSchema: outSchema(
      {
        probability: NUM,
        level: STR,
        levelText: STR,
        stats: { type: "object" },
        registerIndex: NUM,
        registerLabel: STR,
        topSegments: { type: "array", items: { type: "object" } },
        warnings: STR_ARR,
        detector: { type: "object" },
      },
      ["probability", "levelText", "stats"],
    ),
  },
  {
    name: "preflight_diagnosis",
    title: "改前诊断（只读，不改稿）",
    description:
      "先看「哪里像 AI、为什么、建议怎么改」，再决定要不要动稿。输出 6 个本地信号（代理分、句长节奏、模板标记、标点密度、段落结构和最多 3 条原文例句）与建议档位（先别改/轻改/标准/深改）。纯离线、不调 LLM、不出网、不改原文；代理分是本地词表统计，不是 AI 检测率，也不判断事实真假。看完要改再用 humanize_text。",
    inputSchema: {
      type: "object",
      properties: { text: TEXT_PROP },
      required: ["text"],
      additionalProperties: false,
    },
    outputSchema: outSchema(
      {
        score: NUM,
        band: STR,
        signals: { type: "array", items: { type: "object" } },
        examples: { type: "array", items: { type: "object" } },
        action: { type: "object" },
        caveat: STR,
      },
      ["score", "band", "signals", "action", "caveat"],
    ),
  },
  {
    name: "quality_report",
    title: "去味 + 自检报告",
    description:
      "跑一遍去味，然后给一份交稿前自检报告：前后去味自评分（aiScore，非 detect_ai 的检测分）、逐条改动（改了什么、凭什么、是不是推断）、结构保真问题（代码块/表格/标题/引用是否被破坏）、数字保真问题（原文的数字或单位有没有被改掉）、以及可读性小结。低收益风险稿默认原样退回不改写（同 humanize_text），确需强改传 forceLowRisk:true。要「改完这段给我看看有没有改坏」时用这个。",
    inputSchema: {
      type: "object",
      properties: { text: TEXT_PROP, ...OPTION_PROPS },
      required: ["text"],
      additionalProperties: false,
    },
    outputSchema: outSchema(
      {
        text: STR,
        scoreBefore: NUM,
        scoreAfter: NUM,
        changes: NUM,
        changesCertain: NUM,
        protectedTerms: { type: "array", items: { type: "object" } },
        relationWarnings: STR_ARR,
        formatIssues: { type: "array", items: { type: "object" } },
        numberWarning: NULLABLE_STR,
        fidelityPass: BOOL,
        review: { type: "object" },
        adviceCode: STR,
        lowYieldRisk: BOOL,
        skippedLowRisk: BOOL,
        profile: { type: "object" },
      },
      ["text", "scoreBefore", "scoreAfter", "changes", "fidelityPass"],
    ),
  },
  {
    name: "academic_report",
    title: "学术稿能不能投（硬判定）",
    description:
      "论文/投稿场景的交稿硬出口：判 READY 还是 NOT READY。查数字与单位、引用键（\\cite / \\ref / [@key] / [[EVIDENCE]] 丢了或凭空出现）、结构（代码块/表格/标题）、断言是否被说重、残留套话。给了 rewritten 就审那份现成稿（推荐：审 LLM 深度模式产出或别人改的版本，引擎不参与改写）；不给就先用本地 academic 文风跑一遍再审。它不判论证对不对——READY 不等于审稿人会收。",
    inputSchema: {
      type: "object",
      properties: {
        text: { ...TEXT_PROP, description: "原文（投稿稿的标准版本）" },
        rewritten: {
          type: "string",
          description:
            "可选：待检的改写稿。给了就审这一份，引擎不参与改写；不给就由引擎按 academic 文风生成",
        },
        intensity: OPTION_PROPS.intensity,
        seed: OPTION_PROPS.seed,
      },
      required: ["text"],
      additionalProperties: false,
    },
    outputSchema: outSchema(
      {
        verdict: STR,
        blockers: STR_ARR,
        warnings: STR_ARR,
        checked: STR_ARR,
        stats: { type: "object" },
        rewritten: STR,
      },
      ["verdict", "blockers", "warnings", "rewritten"],
    ),
  },
  {
    name: "longform_check",
    title: "长文体检（离线，不改原文）",
    description:
      "只读长文体检：统计模板标记（一是/二是、首先/其次、综上所述等 29 项词表）与每千字密度、句首「主题：说明」冒号并列数、本地 AI 味检测分（detectAI，不是 humanize_text 的 aiScore）、语体指数（量书面度，不是 AI 味），并列出段落级定向去模板的目标段（得分/所属小节/建议动作）。给了 rewritten 就并列输出前后对比与四项 delta。纯离线、不改原文、不调模型；模板标记为 0 不等于骨架消失，检测分与语体指数都不能单独当独立结论。",
    inputSchema: {
      type: "object",
      properties: {
        text: TEXT_PROP,
        rewritten: {
          type: "string",
          description:
            "可选：待对照的改写稿。给了就输出改写前后的四项指标对比（delta = 改写后 − 改写前）",
        },
        style: {
          type: "string",
          enum: ["plain", "casual", "academic"],
          description:
            "文风，默认 plain。academic 或学术文档不算政策固定语（以人民为中心/高质量发展）",
        },
      },
      required: ["text"],
      additionalProperties: false,
    },
    outputSchema: outSchema(
      {
        before: { type: "object" },
        after: { type: "object" },
        delta: { type: "array", items: { type: "object" } },
        summary: STR,
      },
      ["before", "summary"],
    ),
  },
  {
    name: "longform_rewrite",
    title: "长文定向重写（离线，模板段 + 墙段）",
    description:
      "把 >1200 可见字的长文做定向重写：挑模板密度最高的段落逐段改，每段必须通过 compareFidelity，block/review 都为 0 才接受，否则整段回退；≥420 字且 ≥6 句的墙段只在句末切成两段，只加空行不改字，标题、列表、表格、引用块、缩进代码块不切。纯离线、不调模型；不够门槛原样返回（eligible=false）。返回改后正文与逐段报告；要只看体检不改原文，用 longform_check。",
    inputSchema: {
      type: "object",
      properties: {
        text: TEXT_PROP,
        intensity: OPTION_PROPS.intensity,
        style: OPTION_PROPS.style,
        seed: OPTION_PROPS.seed,
        protect: OPTION_PROPS.protect,
        profile: PROFILE_PROP,
        splitWalls: {
          type: "boolean",
          description: "是否切墙段，默认 true；false 只改模板段",
        },
        maxTargets: {
          type: "integer",
          minimum: 1,
          maximum: 12,
          description: "最多改几个模板段；不传按篇幅自动（4~8）",
        },
        force: {
          type: "boolean",
          description:
            "强改档：跳过低风险边界冻结，但 compare 的 block/review 仍必须为 0。默认 false",
        },
      },
      required: ["text"],
      additionalProperties: false,
    },
    outputSchema: outSchema(
      {
        text: STR,
        visibleChars: NUM,
        eligible: BOOL,
        targetCount: NUM,
        changedTargets: NUM,
        rejectedTargets: NUM,
        splitWalls: NUM,
        actionsApplied: NUM,
        actionOnlyTargets: NUM,
        actionDetails: { type: "array", items: { type: "object" } },
        fidelityBlocks: NUM,
        fidelityReviews: NUM,
        targetDetails: { type: "array", items: { type: "object" } },
        summary: STR,
        profile: { type: "object" },
      },
      ["text", "visibleChars", "eligible", "summary"],
    ),
  },
  {
    name: "review_sentences",
    title: "逐句审阅（原稿 ↔ 改写稿对齐）",
    description:
      "把原稿 text 与改写稿 draft 按句对齐，逐组列出改动与风险提示（数值或单位、作者视角、推测语气、句序与指代、条件或用词）。可用 restore（1 起的组编号数组）指定哪些组保留原文，其余采用改写稿，拼出组合稿 composedText。只对齐不改写、不调模型、离线；重复句或大改找不到锚点会整组保留并给出句序与指代提示，需人工复看。",
    inputSchema: {
      type: "object",
      properties: {
        text: TEXT_PROP,
        draft: {
          type: "string",
          minLength: 1,
          description: "改写后的稿子（与 text 对照）",
        },
        restore: {
          type: "array",
          items: { type: "integer", minimum: 1 },
          description:
            "可选：要保留原文的组编号（1 起，对应 groups[].index）。其余组用 draft 的写法",
        },
      },
      required: ["text", "draft"],
      additionalProperties: false,
    },
    outputSchema: outSchema(
      {
        total: NUM,
        changed: NUM,
        warningsTotal: NUM,
        groups: { type: "array", items: { type: "object" } },
        labelCounts: {
          type: "object",
          properties: {
            equivalent: NUM,
            guess: NUM,
            delete: NUM,
          },
          required: ["equivalent", "guess", "delete"],
        },
        restored: NUM_ARR,
        composedText: STR,
      },
      ["total", "changed", "warningsTotal", "groups", "labelCounts", "restored", "composedText"],
    ),
  },
  {
    name: "claim_audit",
    title: "声明层审计（只报告，不改稿）",
    description:
      "检查模糊归因/假共识、无证据拔高、开头复述、结尾升华、模型残留/占位符、假平衡、体裁/读者失配；可选 against 对照改写稿检查引用丢失/新增/漂移，以及完成状态/范围/义务/限定词的证据强度翻转、「才…」结论的肯定/否定反转。每条带保护条件。只报告，不改写、不调模型、离线；命中不等于必须改。high 项只用于提示，不自动拒绝文本。",
    inputSchema: {
      type: "object",
      properties: {
        text: TEXT_PROP,
        against: {
          type: "string",
          description: "可选：改写稿。提供后检查引用标记丢失/新增/漂移；不参与改写",
        },
      },
      required: ["text"],
      additionalProperties: false,
    },
    outputSchema: outSchema(
      {
        issues: { type: "array", items: { type: "object" } },
        stats: {
          type: "object",
          properties: { chars: NUM, paragraphs: NUM, sentences: NUM },
          required: ["chars", "paragraphs", "sentences"],
        },
        verdict: STR,
      },
      ["issues", "stats", "verdict"],
    ),
  },
  {
    name: "condense_plain",
    title: "精简书面表达（规则句式）",
    description:
      "用规则把公文/说明文里的冗句式改短（如「截至目前为止→截至目前」「对…进行核查→核查…」「在…的过程中→…时」「通过…来→…」等），只作用平实/学术文风的有限句式，不调模型、不联网、不改代码/引号/书名号等保护区内容。不是 AI 改写，命中不了就原样返回；intensity <0.25 不生效，0.25~0.75 逐档放开更多句式。",
    inputSchema: {
      type: "object",
      properties: {
        text: TEXT_PROP,
        intensity: {
          type: "number",
          minimum: 0,
          maximum: 1,
          description: "精简强度 0~1，默认 0.6；<0.25 不改，越大放开越多句式（≥0.75 含最激进一档）",
        },
      },
      required: ["text"],
      additionalProperties: false,
    },
    outputSchema: outSchema(
      {
        text: STR,
        changed: BOOL,
        charsBefore: NUM,
        charsAfter: NUM,
        intensity: NUM,
        fidelityPass: BOOL,
        fidelityProblems: STR_ARR,
        numberWarning: NULLABLE_STR,
      },
      ["text", "changed", "charsBefore", "charsAfter", "intensity", "fidelityPass"],
    ),
  },
  {
    name: "humanize_with_llm",
    title: "LLM 深度改写（需显式 API 配置）",
    description:
      "调用外部 OpenAI 兼容网关做 LLM 改写（与 CLI --api 同一条 runHumanize 链路：单轮或深度闭环、严格保真、长文定向去模板、保真门禁与失败回退本地）。会产生 API 费用：apiKey 必须显式传参或由用户设置环境变量 QUAIWEI_API_KEY；baseUrl 同理（参数或 QUAIWEI_BASE_URL，必须是 http(s) 绝对地址）。没有 Key 直接报错，绝不静默改走本地或读其它 Key 文件。默认单轮 + 最多 4 次调用 + 120 秒等待上限；deep=true 走深度闭环（默认 12 次调用）；llmAuto=true 按改前诊断自动选快速 1 次/标准 4 次/严格 20 次（覆盖 deep/strict/maxCalls/maxWaitSeconds）。单次最多 3 万字，更长用 CLI。",
    inputSchema: {
      type: "object",
      properties: {
        text: { ...TEXT_PROP, description: "待改写的简体中文纯文本（单次 ≤3 万字）" },
        apiKey: { type: "string", description: "LLM 网关 Key；不传则读环境变量 QUAIWEI_API_KEY" },
        baseUrl: {
          type: "string",
          description:
            "OpenAI 兼容网关绝对地址（如 https://token.sensenova.cn/v1）；不传则读 QUAIWEI_BASE_URL",
        },
        model: { type: "string", description: "主改写模型；不传则读 QUAIWEI_MODEL 或默认模型" },
        judgeModel: { type: "string", description: "可选：交叉评判模型（深度模式用）" },
        altModel: { type: "string", description: "可选：备选改写模型" },
        deep: {
          type: "boolean",
          description: "是否走深度闭环（多轮改写→评分→再改写）。默认 false 单轮，更省钱",
        },
        strict: {
          type: "boolean",
          description: "严格保真：语义新增复核，不过则回退本地引擎稿；默认 false",
        },
        llmAuto: {
          type: "boolean",
          description:
            "按改前诊断自动选 LLM 预算：快速 ≤1 次/90s、标准 ≤4 次/150s、严格 ≤20 次/300s；会覆盖 deep/strict/maxCalls/maxWaitSeconds。默认 false，且不会自动开启 API",
        },
        intensity: OPTION_PROPS.intensity,
        style: OPTION_PROPS.style,
        genre: OPTION_PROPS.genre,
        voiceSample: {
          type: "string",
          maxLength: 5000,
          description:
            "可选：2~3 段本人写作样本（≥100 可见字符），只学句长节奏、标点和口气，不学样本里的事实；仅 LLM 通道生效。与 CLI --voice-sample / 设置面板「声线样本」同一口径；不传时若项目偏好 .quaiwei.md 有 `## 语感样本` 则用它的（见 profile）",
        },
        profile: PROFILE_PROP,
        enhancement: OPTION_PROPS.enhancement,
        longAggressive: {
          type: "boolean",
          description: "长文高强度实验开关（配合单轮、强度≥0.75 且可见字>1600）；默认 false",
        },
        target: {
          type: "integer",
          minimum: 1,
          maximum: 100,
          description: "深度模式达标线（LLM 评分 ≤ 此分即收手）；默认 10",
        },
        maxCalls: {
          type: "integer",
          minimum: 1,
          maximum: 100,
          description: "整篇调用硬上限；默认单轮 4、深度 12",
        },
        maxWaitSeconds: {
          type: "integer",
          minimum: 5,
          maximum: 600,
          description: "整篇等待上限（秒）；默认 120",
        },
        requestTimeoutSec: {
          type: "integer",
          minimum: 5,
          maximum: 600,
          description: "单次请求超时（秒）；默认 90",
        },
      },
      required: ["text"],
      additionalProperties: false,
    },
    outputSchema: outSchema(
      {
        text: STR,
        engine: STR,
        usedApi: BOOL,
        degrade: STR_ARR,
        note: STR,
        roundScores: NUM_ARR,
        scoreBefore: NUM,
        scoreAfter: NUM,
        charsBefore: NUM,
        charsAfter: NUM,
        changed: BOOL,
        intensityUsed: NUM,
        llmBudget: { type: "object" },
        fidelityPass: BOOL,
        fidelityProblems: STR_ARR,
        numberWarning: NULLABLE_STR,
        adviceCode: STR,
        longSelective: { type: "object" },
        profile: { type: "object" },
      },
      ["text", "engine", "usedApi", "scoreBefore", "scoreAfter", "fidelityPass"],
    ),
  },
  {
    name: "batch_humanize",
    title: "批量去 AI 味（本地引擎）",
    description:
      "一次处理多篇文本（1~50 篇，合计 ≤20 万字）：对 texts 里每篇依次跑本地引擎去味（与 humanize_text 同参数同语义，固定 seed 可复现），逐篇返回改后正文、前后去味自评分（aiScore）与保真检查。低收益风险稿（书面标记密度≤8/千字）默认原样退回不改写（skippedLowRisk=true）；确需强改传 forceLowRisk:true。纯离线、不需要 Key；超过 50 篇或更长请用 CLI（ai-humanizer batch 读 JSON，或目录批量）。",
    inputSchema: {
      type: "object",
      properties: {
        texts: {
          type: "array",
          minItems: 1,
          maxItems: BATCH_MAX_ITEMS,
          items: { type: "string", minLength: 1 },
          description: "待处理的文本数组（1~50 篇，合计 ≤20 万字）",
        },
        ...OPTION_PROPS,
      },
      required: ["texts"],
      additionalProperties: false,
    },
    outputSchema: outSchema(
      {
        count: NUM,
        changed: NUM,
        skippedLowRisk: NUM,
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              index: NUM,
              text: STR,
              scoreBefore: NUM,
              scoreAfter: NUM,
              charsBefore: NUM,
              charsAfter: NUM,
              changed: BOOL,
              fidelityPass: BOOL,
              fidelityProblems: STR_ARR,
              numberWarning: NULLABLE_STR,
              lowYieldRisk: BOOL,
              skippedLowRisk: BOOL,
            },
          },
        },
        profile: { type: "object" },
      },
      ["count", "changed", "items"],
    ),
  },
  {
    name: "interview_gaps",
    title: "访谈缺口探测（离线，只出问题）",
    description:
      "回答「换个人拿同一句提示词也能写出这篇吗」。离线找出无锚点的泛化句（无量化变化/空泛评价/套路开头/无主体判断/套路结尾），每句给一个能一句话答完的具体问题（≤5 条，引用待替换原句），并同时报 shouldInterview 与 shouldChange（后者直接复用低收益风险判据）。有数字、引号专名或明确主体的句子不报，宁可漏报不误伤。只提示「哪里缺材料」，不替作者回答、不改写、不改任何判定、不承诺更像人或能过检测器。",
    inputSchema: {
      type: "object",
      properties: { text: TEXT_PROP },
      required: ["text"],
      additionalProperties: false,
    },
    outputSchema: outSchema(
      {
        shouldInterview: BOOL,
        shouldChange: BOOL,
        gaps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              quote: STR,
              kind: STR,
              signal: STR,
              question: STR,
            },
          },
        },
        reason: STR,
        note: STR,
      },
      ["shouldInterview", "shouldChange", "gaps", "reason"],
    ),
  },
  {
    name: "fact_lock",
    title: "双向事实锁（离线，只作报告）",
    description:
      "对照原文与改写稿做双向事实审计：数字/日期/确定程度/承诺/条件五类，逐项标 kept / dropped / strengthChanged / added，并区分 major/minor。修两个已知缺口：精确 token 门禁看不见「新增」，以及把同义写法（尚未→还没、70%→七成、20:00→晚上8点）误报为丢事实。纯字符串+固定词表，无语义推理；名词、引语、因果与「新增叙述但无上述标记」不在覆盖范围。major/minor 只是提示分级，不是否决建议；本工具不参与任何门禁、不改变判定。",
    inputSchema: {
      type: "object",
      properties: {
        text: { ...TEXT_PROP, description: "原文" },
        rewritten: { ...TEXT_PROP, description: "改写稿（与 text 对照）" },
      },
      required: ["text", "rewritten"],
      additionalProperties: false,
    },
    outputSchema: outSchema(
      {
        items: { type: "array", items: { type: "object" } },
        summary: { type: "object" },
        note: STR,
      },
      ["items", "summary", "note"],
    ),
  },
  {
    name: "compose_from_notes",
    title: "作者笔记重组（需显式 API 配置）",
    description:
      "材料层重组：作者自己的笔记/口述转写当骨架（主张顺序、因为/所以、例子尽量整句保留），AI 草稿只当要点清单、绝不借骨架与过渡。作者答不上来的问题在正文留【待补：...】，不编造细节。会产生 API 费用：apiKey 必须显式传参或设置 QUAIWEI_API_KEY，baseUrl 同理（参数或 QUAIWEI_BASE_URL，必须 http(s) 绝对地址）；没有 Key 直接报错，不静默改走本地或读其它 Key 文件。专治「换词改不了谁创作的」——不承诺过检测器。单次最多 3 万字。",
    inputSchema: {
      type: "object",
      properties: {
        notes: { ...TEXT_PROP, description: "作者自己的笔记/口述转写/随手稿（主材料）" },
        draft: {
          type: "string",
          description: "可选的 AI 草稿，只当要点清单，不借骨架",
        },
        answers: {
          type: "array",
          items: { type: "string", minLength: 1 },
          description: "作者对访谈问题的回答，同样是主材料",
        },
        skippedQuestions: {
          type: "array",
          items: { type: "string", minLength: 1 },
          description: "作者跳过的问题：对应位置写【待补：...】，不要编",
        },
        apiKey: { type: "string", description: "显式 API Key；不传则读 QUAIWEI_API_KEY" },
        baseUrl: {
          type: "string",
          description: "OpenAI 兼容网关绝对地址；不传则读 QUAIWEI_BASE_URL",
        },
        model: { type: "string", description: "改写模型名，默认取项目配置" },
      },
      required: ["notes"],
      additionalProperties: false,
    },
    outputSchema: outSchema(
      {
        text: STR,
        pending: STR_ARR,
        chars: NUM,
      },
      ["text", "pending", "chars"],
    ),
  },
];

/* -------------------------------- 参数解析 ------------------------------- */

class ToolError extends Error {}

function asText(args: Record<string, unknown>): string {
  const v = args.text;
  if (typeof v !== "string" || !v.trim()) throw new ToolError("text 必须是非空字符串");
  if (v.length > MAX_TEXT_CHARS) {
    throw new ToolError(
      `text 过长（${v.length} 字 > ${MAX_TEXT_CHARS}）。超长文本请用 CLI：npx ai-humanizer <目录> --out <目录>`,
    );
  }
  return v;
}

function asGenre(args: Record<string, unknown>): HumanizeOptions["genre"] {
  const g = args.genre;
  if (g === undefined) return undefined;
  if (g !== "main" && g !== "narrative" && g !== "dialogue" && g !== "humanHand") {
    throw new ToolError(
      `genre 只认 "main" | "narrative" | "dialogue" | "humanHand"，收到：${String(g)}`,
    );
  }
  return g;
}

function asOptions(args: Record<string, unknown>, text?: string): HumanizeOptions {
  const o: HumanizeOptions = {};
  const n = args.intensity;
  if (n === "auto" && typeof text === "string") {
    o.intensity = routeIntensity(text).intensity;
  } else if (typeof n === "number" && Number.isFinite(n)) {
    o.intensity = Math.min(1, Math.max(0, n));
  } else if (n === "auto") {
    throw new ToolError('intensity: "auto" 需要同时提供 text，无法在缺少正文时选档');
  }
  const s = args.style;
  if (s === "plain" || s === "casual" || s === "academic") o.style = s as RewriteStyle;
  const g = asGenre(args);
  if (g !== undefined) o.genre = g;
  /**
   * seed 必须显式给默认值。引擎的 `makeRng(seed)` 在 seed 为 undefined 时会退回
   * `Date.now()`——不传 seed 时同一段文本每次跑出来的结果都不一样，"固定 seed 可复现"
   * 就成了空话（2026-10-26 实测：同一段 114 字，三个进程跑出 101/106/101 字三种结果）。
   * 这里用与 CLI `--seed` 相同的默认值，跨进程也逐字一致。
   */
  const seed = args.seed;
  o.seed = typeof seed === "number" && Number.isFinite(seed) ? Math.trunc(seed) : DEFAULT_SEED;
  if (args.enhancement === true) o.enhancementMode = true;
  if (args.structural === true) o.structural = true;
  const boundary = args.sentenceBoundary;
  if (boundary !== undefined) {
    if (boundary !== "legacy" && boundary !== "preserve") {
      throw new ToolError(`sentenceBoundary 只认 "legacy" | "preserve"，收到：${String(boundary)}`);
    }
    o.sentenceBoundary = boundary;
  }
  const scope = args.editScope;
  if (scope !== undefined) {
    if (scope !== "structural" && scope !== "bounded" && scope !== "in-place") {
      throw new ToolError(
        `editScope 只认 "structural" | "bounded" | "in-place"，收到：${String(scope)}`,
      );
    }
    o.editScope = scope;
  }
  return o;
}

const clip = (s: string, n: number): string => (s.length <= n ? s : s.slice(0, n) + "…");

/** 地区变体参数：不传 / 空 = 不动；给了不认识的直接报错，别静默忽略 */
function asVariant(args: Record<string, unknown>): "zh-TW" | undefined {
  const v = args.variant;
  if (v === undefined || v === null || v === "") return undefined;
  if (v === "zh-TW") return "zh-TW";
  throw new ToolError(`variant 只认 "zh-TW"（不传 = 不动），收到：${String(v)}`);
}

/**
 * 自定义保护术语：setProtectedTerms 是**进程级全局状态**，MCP server 是长驻进程，
 * 所以这里只解析不设置——设置/恢复由调用方包在 try/finally 里，用完即清，
 * 上一次调用的术语不许泄漏到下一次（否则 agent 连续处理两篇不同论文会互相污染）。
 */
function asProtect(args: Record<string, unknown>): string[] | null {
  const v = args.protect;
  if (v === undefined || v === null) return null;
  if (!Array.isArray(v) || v.some((t) => typeof t !== "string"))
    throw new ToolError("protect 必须是字符串数组（自定义保护术语，每项 ≥2 字）");
  const terms = (v as string[]).map((t) => t.trim()).filter((t) => t.length >= 2);
  return terms.length ? terms : null;
}

/**
 * 项目级偏好文件 `.quaiwei.md`：与 CLI `--profile` 共用同一解析层 parseProjectProfile，
 * 三端（CLI / 桌面导入 / MCP）同一份文件格式、同一套边界：
 *   - 不传 profile → 自动找 cwd/.quaiwei.md（没有就静默不用，同 CLI 默认）；
 *   - 显式 profile 路径 → 用它；不存在/读不了明确报错，不静默忽略；
 *   - profile: "" → 关闭自动读取（调用方想隔离 cwd 下的偏好时用）。
 * 只在本次工具调用内生效：术语由调用方 setProtectedTerms + try/finally 清理，不写全局配置。
 */
export interface ProjectProfileInfo {
  name: string;
  terms: string[];
  voiceSample: string;
}

export function resolveProjectProfile(
  args: Record<string, unknown>,
  cwd: string = process.cwd(),
): ProjectProfileInfo | null {
  const raw = args.profile;
  if (raw !== undefined && raw !== null && typeof raw !== "string")
    throw new ToolError('profile 必须是文件路径字符串（传 "" 关闭自动读取）');
  const explicit = typeof raw === "string" ? raw.trim() : null;
  if (explicit === "") return null;
  const file =
    explicit === null ? path.resolve(cwd, PROJECT_PROFILE_FILE) : path.resolve(cwd, explicit);
  if (explicit === null && !fs.existsSync(file)) return null;
  if (!fs.existsSync(file)) throw new ToolError(`项目偏好文件不存在：${file}`);
  let content: string;
  try {
    content = fs.readFileSync(file, "utf-8");
  } catch (e) {
    throw new ToolError(`读项目偏好失败（${file}）：${e instanceof Error ? e.message : String(e)}`);
  }
  const parsed = parseProjectProfile(content);
  return { name: path.basename(file), terms: parsed.terms, voiceSample: parsed.voiceSample };
}

/** 显式 protect + 项目偏好术语合并去重；两者都没有返回 null（不碰进程级状态） */
function mergeProtectedTerms(
  profile: ProjectProfileInfo | null,
  protect: string[] | null,
): string[] | null {
  const merged = [...new Set([...(protect ?? []), ...(profile?.terms ?? [])])];
  return merged.length ? merged : null;
}

/** 项目偏好被这条通道真正消费时，给返回文本加一行实话（没用上就不写） */
function profileNote(profile: ProjectProfileInfo | null, channel: "local" | "llm"): string | null {
  if (!profile) return null;
  const bits: string[] = [];
  if (channel === "local" && profile.terms.length) bits.push(`术语 ${profile.terms.length} 个`);
  if (channel === "llm" && extractVoiceProfile(profile.voiceSample))
    bits.push(`声线样本 ${profile.voiceSample.length} 字`);
  return bits.length ? `项目偏好：${profile.name}（${bits.join(" / ")}）` : null;
}

/** structuredContent 里的 profile 摘要：偏好文件里解析出了什么（terms / voiceSampleChars） */
function profileSummary(profile: ProjectProfileInfo | null): Record<string, unknown> | undefined {
  if (!profile) return undefined;
  return {
    file: profile.name,
    terms: profile.terms.length,
    voiceSampleChars: profile.voiceSample.length,
  };
}

/**
 * 外部检测器配置：给了 detectorUrl 才启用。凭证/路径/刻度不校验语义——
 * 错了会在送检时拿到明确的报错（401 原因、路径取不到分），比在这里猜更诚实。
 */
function asDetectorConfig(args: Record<string, unknown>): DetectorConfig | null {
  const url = args.detectorUrl;
  if (url === undefined || url === null || url === "") return null;
  if (typeof url !== "string" || !/^https?:\/\//i.test(url.trim()))
    throw new ToolError(`detectorUrl 必须是 http(s) URL，收到：${String(url)}`);
  const key = args.detectorKey;
  const p = args.detectorPath;
  const scale = args.detectorScale;
  return {
    enabled: true,
    url: url.trim(),
    apiKey: typeof key === "string" ? key : "",
    scorePath: typeof p === "string" && p.trim() ? p.trim() : "score",
    scale: scale === "0-1" ? "0-1" : "0-100",
  };
}

/* -------------------------------- 工具实现 ------------------------------- */

function toolHumanize(args: Record<string, unknown>): ToolResult {
  const text = asText(args);
  const opts = asOptions(args, text);
  const variant = asVariant(args);
  const profile = resolveProjectProfile(args);
  const protect = mergeProtectedTerms(profile, asProtect(args));
  if (protect) setProtectedTerms(protect);
  try {
    return runHumanize(text, opts, variant, args.forceLowRisk === true, profile);
  } finally {
    if (protect) setProtectedTerms([]); // 进程级状态用完即清，不许泄漏到下一次调用
  }
}

function runHumanize(
  text: string,
  opts: HumanizeOptions,
  variant: "zh-TW" | undefined,
  forceLowRisk = false,
  profile: ProjectProfileInfo | null = null,
): ToolResult {
  const before = aiScore(text).score;
  // v0.9.96：低收益风险稿默认原样退回（与 CLI --skip-low-risk 同判据同行为）。
  // 之前只有 CLI 文件/stdin 路径生效，MCP 会把真人稿切碎并把 4 分改到 8 分。
  const lowYield = isLowYieldRisk(text);
  const skip = lowYield && !forceLowRisk;
  const base = skip
    ? text
    : humanize(text, forceLowRisk ? { ...opts, allowPunctuationOnly: true } : opts);
  // v0.9.81：地区校正排在引擎之后——它是后处理，不进去味管线，也不动标定
  // v0.9.96：跳过改写时连地区校正也不跑，保证返回正文与输入逐字一致（同 CLI stdin）
  const regional = skip ? undefined : applyRegionalVariant(base, variant);
  const out = regional ? regional.text : base;
  const after = aiScore(out).score;
  const advice = adviceFor(text, before);
  const notes: string[] = [];
  const pNote = profileNote(profile, "local");
  if (pNote) notes.push(pNote);

  if (regional && variant) notes.push(`地区校正（${variant}）：${formatRegionalSummary(regional)}`);
  if (skip) {
    notes.push(
      "低收益风险（书面标记密度≤8/千字）：已原样退回、未改写；确需强改请传 forceLowRisk: true",
    );
  } else if (advice.code !== "ok" && advice.message) {
    notes.push(advice.message);
  }
  if (lowYield && forceLowRisk) {
    notes.push(
      "低收益风险（forceLowRisk=true 已强制改写）：这类稿改写后可能反而更像 AI，建议与原文对比",
    );
  }
  const numWarn = numericFidelityWarning(text, out);
  if (numWarn) notes.push(numWarn);
  const fid = checkFidelityLocal(text, out);
  if (!fid.pass && fid.problems.length) notes.push("保真：" + fid.problems.slice(0, 4).join("；"));

  const blocks: ToolResult["content"] = [{ type: "text", text: out }];
  if (notes.length) {
    blocks.push({
      type: "text",
      text: `---\n去味自评分（aiScore）${before} → ${after}（同篇前后对比才有意义；不是 detect_ai 的检测分，也不是检测器官方分）\n${notes.join("\n")}`,
    });
  }
  return {
    content: blocks,
    structuredContent: {
      text: out,
      scoreBefore: before,
      scoreAfter: after,
      adviceCode: advice.code,
      advice: advice.message,
      charsBefore: text.length,
      charsAfter: out.length,
      changed: out !== text,
      intensityUsed: opts.intensity ?? 0.6,
      fidelityPass: fid.pass,
      fidelityProblems: fid.problems,
      numberWarning: numWarn,
      regional:
        variant && regional
          ? { variant, terms: regional.terms, punctuation: regional.punctuation }
          : undefined,
      lowYieldRisk: lowYield,
      skippedLowRisk: skip,
      profile: profileSummary(profile),
    },
  };
}

function toolPreflightDiagnosis(args: Record<string, unknown>): ToolResult {
  const text = asText(args);
  const diagnosis = diagnoseBeforeRewrite(text);
  return {
    content: [{ type: "text", text: formatDiagnosis(diagnosis) }],
    structuredContent: {
      score: diagnosis.score,
      band: diagnosis.band,
      signals: diagnosis.signals,
      examples: diagnosis.examples,
      action: diagnosis.action,
      caveat: diagnosis.caveat,
      breakdown: diagnosis.breakdown,
      template: diagnosis.template,
      punctuation: diagnosis.punctuation,
      structure: diagnosis.structure,
    },
  };
}

async function toolDetect(args: Record<string, unknown>): Promise<ToolResult> {
  const text = asText(args);
  const rawTop = typeof args.top === "number" ? Math.trunc(args.top) : 5;
  const top = Math.min(8, Math.max(1, rawTop));
  const r = detectAI(text);
  // v0.9.82 语体维度：aiScore/detectAI 对「书面↔口语」替换是盲区（实测 2/21，见
  // artifacts/human-corpus/probe-inject.ts），registerIndex 是为此并列的第二把尺。
  const reg = registerIndex(text);
  // v0.9.84：可选外部送检（本工具唯一的出网路径；不传 detectorUrl 就完全离线）。
  // 送检失败只记原因，不让本地结果整个失败——与 CLI --detector-url 的哲学一致。
  const detector = asDetectorConfig(args);
  let detectorScore: number | null = null;
  let detectorError: string | null = null;
  if (detector) {
    try {
      detectorScore = await scoreViaDetector(text, detector);
    } catch (e) {
      detectorError = e instanceof Error ? e.message : String(e);
    }
  }

  const lines: string[] = [];
  lines.push(
    `本地 AI 味检测分（detectAI）${r.probability} / 100（${r.levelText}）· 置信度 ${r.confidence}`,
  );
  lines.push(
    `共 ${r.stats.sentences} 句 / ${r.stats.chars} 字 / 句长变异系数 ${r.stats.sentenceCV.toFixed(2)}`,
  );
  lines.push(
    `语体指数 ${reg.index} / 100（${reg.label}）——量的是书面度，不是 AI 味；与上面的套话分互补（语体高 + 套话少 = 政务体那类本地盲区画像）`,
  );
  if (r.topSegments.length) {
    lines.push("");
    lines.push(`风险最高的 ${Math.min(top, r.topSegments.length)} 句：`);
    r.topSegments.slice(0, top).forEach((s, i) => {
      lines.push(`${i + 1}. [${s.risk}] ${clip(s.text, 80)}`);
      lines.push(`   命中：${s.reason}`);
    });
  }
  if (detector) {
    lines.push("");
    if (detectorScore !== null) {
      lines.push(
        `外部检测器 ${detectorScore} / 100（${detector.url}）——真实通道刻度，与本地检测分不是同一把尺子，不要互相换算`,
      );
    } else {
      lines.push(`外部检测器送检失败：${detectorError}`);
      lines.push("本地结果不受影响；排查 URL 与凭证后可重试。");
    }
  }
  if (r.warnings.length) {
    lines.push("");
    for (const w of r.warnings) lines.push(`注意：${w}`);
  }
  lines.push("");
  lines.push("这是本地词表命中的代理指标，不是任何检测器的官方分；同体裁同篇前后对比才有意义。");

  return {
    content: [{ type: "text", text: lines.join("\n") }],
    structuredContent: {
      probability: r.probability,
      level: r.level,
      levelText: r.levelText,
      confidence: r.confidence,
      stats: r.stats,
      registerIndex: reg.index,
      registerLabel: reg.label,
      topSegments: r.topSegments.slice(0, top),
      warnings: r.warnings,
      detector: detector
        ? { url: detector.url, score: detectorScore, error: detectorError }
        : undefined,
    },
  };
}

function toolReport(args: Record<string, unknown>): ToolResult {
  const text = asText(args);
  const opts = asOptions(args, text);
  const variant = asVariant(args);
  const profile = resolveProjectProfile(args);
  const protect = mergeProtectedTerms(profile, asProtect(args));
  if (protect) setProtectedTerms(protect);
  try {
    return runReport(text, opts, variant, protect ?? [], args.forceLowRisk === true, profile);
  } finally {
    if (protect) setProtectedTerms([]);
  }
}

function runReport(
  text: string,
  opts: HumanizeOptions,
  variant: "zh-TW" | undefined,
  protect: string[],
  forceLowRisk = false,
  profile: ProjectProfileInfo | null = null,
): ToolResult {
  const before = aiScore(text).score;
  const lowYield = isLowYieldRisk(text);
  const skip = lowYield && !forceLowRisk;
  const base = skip
    ? text
    : humanize(text, forceLowRisk ? { ...opts, allowPunctuationOnly: true } : opts);
  const regional = skip ? undefined : applyRegionalVariant(base, variant);
  const out = regional ? regional.text : base;
  const after = aiScore(out).score;
  const items: ExplainItem[] = explainChanges(text, out);
  const issues = formatIssues(text, out);
  const numWarn = numericFidelityWarning(text, out);
  const fid = checkFidelityLocal(text, out);
  const review = reviewText(out);
  const advice = adviceFor(text, before);

  const lines: string[] = [];
  lines.push("# 去味自检报告（本地引擎）");
  lines.push("");
  lines.push(
    `原文 ${text.length} 字 → 产出 ${out.length} 字 · 去味自评分（aiScore）${before} → ${after}`,
  );
  lines.push(
    "去味自评分（aiScore）只用于同篇前后对比，与 detect_ai 的检测分（detectAI）是两套口径，也都与检测器官方分无标定关系。",
  );
  const pNote = profileNote(profile, "local");
  if (pNote) lines.push(pNote);

  lines.push("");
  lines.push("## 改了什么");
  if (skip) {
    lines.push(
      "低收益风险（书面标记密度≤8/千字）：默认原样退回、未改写（确需强改请传 forceLowRisk:true）。",
    );
  } else if (!items.length) {
    lines.push("引擎没有改动这段文本（可能已落在人写带，或句式不在词表里）。");
  } else {
    const certain = items.filter((i) => i.certain).length;
    lines.push(
      `共 ${items.length} 处改动，其中 ${certain} 处命中明确规则表、${items.length - certain} 处为形态推断。`,
    );
    for (const it of items.slice(0, 12)) {
      lines.push(
        `- [${it.kind}${it.certain ? "" : "·推断"}] ${clip(it.before, 40)} → ${clip(it.after, 40) || "（删去）"}`,
      );
      lines.push(`  为什么：${it.reason}（依据：${it.basis}）`);
    }
    if (items.length > 12)
      lines.push(`- …另有 ${items.length - 12} 处未列出，需要完整清单请用 CLI --explain`);
  }

  if (variant && regional) {
    lines.push("");
    lines.push("## 地区校正");
    lines.push(`${variant}：${formatRegionalSummary(regional)}`);
    lines.push("只换词与标点，不做简繁转换（字形请自行过 OpenCC）。");
  }

  lines.push("");
  lines.push("## 保真检查");
  // 改动清单只展示前 12 条，保护词应按实际产出核对。
  const terms = [...new Set(protect)]
    .filter((t) => text.includes(t))
    .map((term) => ({
      term,
      before: text.split(term).length - 1,
      after: out.split(term).length - 1,
    }));
  const risks = reviewRelations(text)(out);
  for (const t of terms.slice(0, 12))
    lines.push(`- 保护词「${t.term}」出现次数 ${t.before} → ${t.after}`);
  if (risks.length) lines.push(`- 请复核${risks.join("、")}，原文和改写稿的对应关系可能有变化。`);
  lines.push(issues.length ? `结构/格式违规 ${issues.length} 处：` : "结构/格式：没有发现违规。");
  for (const is of issues.slice(0, 8)) lines.push(`- [${is.rule}] ${is.detail}`);
  if (numWarn) lines.push(`- 数字保真：${numWarn}`);
  else if (fid.pass) lines.push("- 数字与英文专名：与原文一致。");
  if (!fid.pass && fid.problems.length) {
    for (const p of fid.problems.slice(0, 6)) lines.push(`- 保真：${p}`);
  }

  lines.push("");
  lines.push("## 产出读起来怎么样（本地检测分 detectAI，非官方）");
  lines.push(
    `检测分 ${review.probability} / 100（${review.levelText}）· 共 ${review.total} 句，其中 ${review.marked} 句达到痕迹门槛 · AI 参与比例估计 ${review.editedRatio}% · 样本置信度：${review.confidence.text}`,
  );
  if (review.summary.length)
    lines.push("残留痕迹：" + review.summary.map(([k, v]) => `${k}×${v}`).join("、"));

  lines.push("");
  lines.push("## 建议");
  lines.push(
    skip
      ? "低收益风险稿默认原样退回、不改写；确需改写请显式传 forceLowRisk:true，并对照原文复核。"
      : advice.code === "ok"
        ? "请对照原文复核数字、因果和指代，再决定是否采用改写稿。"
        : advice.message,
  );

  return {
    content: [{ type: "text", text: lines.join("\n") }],
    structuredContent: {
      text: out,
      scoreBefore: before,
      scoreAfter: after,
      changes: items.length,
      changesCertain: items.filter((i) => i.certain).length,
      protectedTerms: terms,
      relationWarnings: risks,
      formatIssues: issues,
      numberWarning: numWarn,
      fidelityPass: fid.pass,
      review: {
        probability: review.probability,
        levelText: review.levelText,
        marked: review.marked,
        total: review.total,
        editedRatio: review.editedRatio,
      },
      regional:
        variant && regional
          ? { variant, terms: regional.terms, punctuation: regional.punctuation }
          : undefined,
      adviceCode: advice.code,
      lowYieldRisk: lowYield,
      skippedLowRisk: skip,
      profile: profileSummary(profile),
    },
  };
}

/**
 * 学术硬出口：审的要么是引擎自己跑的稿，要么是调用方给的现成稿（`rewritten`）。
 * 给了 rewritten 就不跑引擎——这条门最有用的场景正是审 LLM 深度模式的产出，
 * 而那一步引擎不该插手（插手就变成自己审自己）。
 */
function toolAcademic(args: Record<string, unknown>): ToolResult {
  const text = asText(args);
  const given = args.rewritten;
  if (given !== undefined && typeof given !== "string")
    throw new ToolError("rewritten 必须是字符串（待检的改写稿）");
  const candidate =
    typeof given === "string" && given.trim()
      ? given
      : humanize(text, { ...asOptions(args, text), style: "academic" });
  const audit = academicAudit(text, candidate);
  const mode =
    typeof given === "string" && given.trim()
      ? "审现成改写稿（引擎未参与）"
      : "引擎按 academic 文风改写后自检";
  return {
    content: [
      {
        type: "text",
        text: formatAcademicReport(audit, { style: "academic", intensity: 0, mode }),
      },
    ],
    structuredContent: {
      verdict: audit.verdict,
      blockers: audit.blockers,
      warnings: audit.warnings,
      checked: audit.checked,
      stats: audit.stats,
      rewritten: candidate,
    },
  };
}

/* ------------------------- 新增：长文体检 / 逐句审阅 / 精简 / LLM / 批量 ------------------------- */

function asStyleArg(args: Record<string, unknown>, fallback: RewriteStyle = "plain"): RewriteStyle {
  const s = args.style;
  if (s === undefined || s === null) return fallback;
  if (s === "plain" || s === "casual" || s === "academic") return s;
  throw new ToolError(`style 只认 "plain" | "casual" | "academic"，收到：${String(s)}`);
}

function optStr(args: Record<string, unknown>, key: string): string {
  const v = args[key];
  return typeof v === "string" ? v.trim() : "";
}

function optInt(
  args: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  fallback: number,
): number {
  const v = args[key];
  if (v === undefined || v === null) return fallback;
  if (typeof v !== "number" || !Number.isFinite(v)) throw new ToolError(`${key} 必须是数字`);
  return Math.min(max, Math.max(min, Math.round(v)));
}

/** 长文体检：只读；给了 rewritten 就并列输出前后对比 */
function toolLongformCheck(args: Record<string, unknown>): ToolResult {
  const text = asText(args);
  const style = asStyleArg(args);
  const policy = shouldRewritePolicyTerms(style, text);
  const before = longformMetrics(text, { style, rewritePolicyTerms: policy });
  let after: ReturnType<typeof longformMetrics> | undefined;
  let delta: ReturnType<typeof compareLongform> | undefined;
  if (args.rewritten !== undefined) {
    if (typeof args.rewritten !== "string" || !args.rewritten.trim())
      throw new ToolError("rewritten 必须是非空字符串（待对照的改写稿）");
    if (args.rewritten.length > MAX_TEXT_CHARS)
      throw new ToolError(
        `rewritten 过长（${args.rewritten.length} 字 > ${MAX_TEXT_CHARS}），请用 CLI --long-check --against`,
      );
    // 改写稿沿用原文的 rewritePolicyTerms 判定，保证前后是同一把尺子
    after = longformMetrics(args.rewritten, { style, rewritePolicyTerms: policy });
    delta = compareLongform(before, after);
  }
  const lines: string[] = ["# 长文体检（离线 · 不改原文）", "", formatLongformMetrics(before)];
  if (after && delta) {
    lines.push("", "# 改写稿体检", "", formatLongformMetrics(after));
    lines.push("", "## 四项验收对比（delta = 改写后 − 改写前）", formatLongformDelta(delta));
  }
  lines.push(
    "",
    "边界：模板标记与冒号并列是确定性计数，降到 0 不等于骨架消失；检测分（detectAI）与引擎共用词表，语体指数量的是书面度——两者都只在同篇前后对比里有参考意义，不是任何检测器的官方分。",
  );
  const summary = delta
    ? formatLongformDelta(delta)
    : `模板标记 ${before.templateMarkers} · 冒号并列 ${before.colonTopicClauses} · 目标段 ${before.targetCount}/${before.candidateCount}`;
  return {
    content: [{ type: "text", text: lines.join("\n") }],
    structuredContent: {
      before,
      ...(after ? { after } : {}),
      ...(delta ? { delta } : {}),
      summary,
    },
  };
}

/** 长文定向重写：只改模板段 + 切墙，逐段 compare；不通过就回退原段 */
function toolLongformRewrite(args: Record<string, unknown>): ToolResult {
  const text = asText(args);
  const opts = asOptions(args, text);
  if (args.splitWalls !== undefined && typeof args.splitWalls !== "boolean") {
    throw new ToolError("splitWalls 必须是布尔值");
  }
  let maxTargets: number | undefined;
  if (args.maxTargets !== undefined) {
    if (
      typeof args.maxTargets !== "number" ||
      !Number.isInteger(args.maxTargets) ||
      args.maxTargets < 1 ||
      args.maxTargets > 12
    ) {
      throw new ToolError("maxTargets 必须是 1~12 的整数");
    }
    maxTargets = args.maxTargets;
  }
  if (args.force !== undefined && typeof args.force !== "boolean") {
    throw new ToolError("force 必须是布尔值");
  }
  const profile = resolveProjectProfile(args);
  const protect = mergeProtectedTerms(profile, asProtect(args));
  if (protect) setProtectedTerms(protect);
  try {
    const r = rewriteLongform(text, {
      ...opts,
      splitWalls: args.splitWalls !== false,
      maxTargets,
      force: args.force === true,
    });
    const summary = r.report.eligible
      ? `可见 ${r.report.visibleChars} 字 · 目标段 ${r.report.changedTargets}/${r.report.targetCount} · 动作 ${r.report.actionsApplied}（纯动作 ${r.report.actionOnlyTargets}） · 切墙 ${r.report.splitWalls} · compare block ${r.report.fidelityBlocks} / review ${r.report.fidelityReviews}`
      : `可见 ${r.report.visibleChars} 字，未超过 ${1200} 字门槛，原样返回`;
    const pNote = profileNote(profile, "local");
    const lines = [
      "# 长文定向重写（离线）",
      "",
      r.text,
      "",
      "---",
      summary,
      ...(pNote ? [pNote] : []),
      r.report.eligible
        ? "边界：只改模板段与墙段排版；每段 compare block/review 必须为 0，否则回退。长文骨架的章节重排不在此工具范围内。"
        : "边界：长文重写只处理 >1200 可见字；短稿请用 humanize_text。",
    ];
    return {
      content: [{ type: "text", text: lines.join("\n") }],
      structuredContent: {
        text: r.text,
        ...r.report,
        summary,
        profile: profileSummary(profile),
      },
    };
  } finally {
    if (protect) setProtectedTerms([]);
  }
}

/** 逐句审阅：原稿 ↔ 改写稿对齐，可指定 restore 编号保留原文 */
function toolReviewSentences(args: Record<string, unknown>): ToolResult {
  const text = asText(args);
  const draft = args.draft;
  if (typeof draft !== "string" || !draft.trim())
    throw new ToolError("draft 必须是非空字符串（改写稿）");
  if (draft.length > MAX_TEXT_CHARS)
    throw new ToolError(
      `draft 过长（${draft.length} 字 > ${MAX_TEXT_CHARS}），请用 CLI --sentence-review --against`,
    );
  let restore: number[] = [];
  if (args.restore !== undefined) {
    if (
      !Array.isArray(args.restore) ||
      args.restore.some((n) => typeof n !== "number" || !Number.isInteger(n))
    )
      throw new ToolError("restore 必须是整数数组（1 起的改动组编号）");
    restore = args.restore as number[];
  }
  let r: ReturnType<typeof sentenceReview>;
  try {
    r = sentenceReview(text, draft, restore);
  } catch (e) {
    throw new ToolError(e instanceof Error ? e.message : String(e));
  }
  return {
    content: [{ type: "text", text: formatSentenceReview(r) }],
    structuredContent: {
      total: r.total,
      changed: r.changed,
      warningsTotal: r.warningsTotal,
      groups: r.groups,
      labelCounts: r.labelCounts,
      restored: r.restored,
      composedText: r.composedText,
    },
  };
}

/**
 * 声明层审计：只报告，不改稿。与 CLI `--audit-claims` 同源。
 */
function toolClaimAudit(args: Record<string, unknown>): ToolResult {
  const text = asText(args);
  const against = typeof args.against === "string" ? args.against : undefined;
  const r = auditClaims(text, { against });
  return {
    content: [{ type: "text", text: formatClaimAudit(r) }],
    structuredContent: {
      issues: r.issues,
      stats: r.stats,
      verdict: r.verdict,
    },
  };
}

/** 精简书面表达：condensePlain 的只读出口 */
function toolCondensePlain(args: Record<string, unknown>): ToolResult {
  const text = asText(args);
  const raw = args.intensity;
  if (raw !== undefined && (typeof raw !== "number" || !Number.isFinite(raw)))
    throw new ToolError("intensity 必须是 0~1 的数字");
  const intensity = typeof raw === "number" ? Math.min(1, Math.max(0, raw)) : 0.6;
  const out = condensePlain(text, intensity);
  const fid = checkFidelityLocal(text, out);
  const numWarn = numericFidelityWarning(text, out);
  const blocks: ToolResult["content"] = [{ type: "text", text: out }];
  blocks.push({
    type: "text",
    text:
      out === text
        ? `---\n没有命中可精简的句式（强度 ${intensity}；<0.25 不生效，或文本不含对应冗句）；原文未改。`
        : `---\n精简书面表达：${text.length} → ${out.length} 字（强度 ${intensity}）· 保真${fid.pass ? "通过" : "有提示"}` +
          (numWarn ? `\n${numWarn}` : ""),
  });
  return {
    content: blocks,
    structuredContent: {
      text: out,
      changed: out !== text,
      charsBefore: text.length,
      charsAfter: out.length,
      intensity,
      fidelityPass: fid.pass,
      fidelityProblems: fid.problems,
      numberWarning: numWarn,
    },
  };
}

/** LLM 深度改写通道：显式 API 配置才出网，无 Key 直接报错，绝不静默花钱 */
async function toolHumanizeWithLlm(args: Record<string, unknown>): Promise<ToolResult> {
  const text = asText(args);
  if (text.length > LLM_MAX_TEXT_CHARS) {
    throw new ToolError(
      `text 过长（${text.length} 字 > ${LLM_MAX_TEXT_CHARS}）。更长的稿子请用 CLI：ai-humanizer <文件> --out <目录> --api --base-url <url>`,
    );
  }
  const apiKey = optStr(args, "apiKey") || (process.env.QUAIWEI_API_KEY ?? "").trim();
  if (!apiKey) {
    throw new ToolError(
      "未提供 apiKey（也没有设置环境变量 QUAIWEI_API_KEY）。本工具会调用外部模型并产生 API 费用，不会悄悄改走本地或读其它 Key 文件；不想花钱请用离线的 humanize_text。",
    );
  }
  const baseUrl = optStr(args, "baseUrl") || (process.env.QUAIWEI_BASE_URL ?? "").trim();
  if (!baseUrl) {
    throw new ToolError(
      "缺少 baseUrl：请传 OpenAI 兼容网关的绝对地址（如 https://token.sensenova.cn/v1），或设置环境变量 QUAIWEI_BASE_URL。",
    );
  }
  if (!/^https?:\/\//i.test(baseUrl)) {
    throw new ToolError(
      `baseUrl 必须是 http(s) 绝对地址，收到：${baseUrl}（CLI/UI 里的 /sensenova/v1 相对路径在 MCP 里没有同源代理，不可用）`,
    );
  }
  const model =
    optStr(args, "model") || (process.env.QUAIWEI_MODEL ?? "").trim() || DEFAULT_API.model;
  const style = asStyleArg(args, "plain");
  const profile = resolveProjectProfile(args);
  // 显式 voiceSample 优先（同 CLI：--voice-sample 显式给出时以它为准）；没给才落到项目偏好 `## 语感样本`
  const explicitVoice = optStr(args, "voiceSample").slice(0, 5000);
  const profileVoice = explicitVoice ? "" : (profile?.voiceSample ?? "");
  const autoBudget = args.llmAuto === true ? planLlmBudget(routeIntensity(text).tier) : null;
  const intensity =
    args.intensity === "auto"
      ? routeIntensity(text).intensity
      : typeof args.intensity === "number" && Number.isFinite(args.intensity)
        ? Math.min(1, Math.max(0, args.intensity))
        : 0.6;
  const deep = autoBudget ? autoBudget.deepMode : args.deep === true;
  const maxCalls = autoBudget
    ? autoBudget.maxApiCalls
    : optInt(args, "maxCalls", 1, 100, deep ? 12 : 4);
  const maxWaitSeconds = autoBudget
    ? autoBudget.maxWaitSeconds
    : optInt(args, "maxWaitSeconds", 5, 600, 120);
  const requestTimeoutSec = optInt(args, "requestTimeoutSec", 5, 600, 90);
  const target = args.target === undefined ? 0 : optInt(args, "target", 1, 100, 10);
  const cfg: ApiConfig = {
    ...DEFAULT_API,
    enabled: true,
    baseUrl: baseUrl.replace(/\/+$/, ""),
    apiKey,
    apiKeys: apiKey,
    model,
    deepMode: deep,
    autoLlmBudget: autoBudget ? true : undefined,
    strictFidelity: autoBudget ? autoBudget.strictFidelity : args.strict === true,
    style,
    voiceSample: explicitVoice || profileVoice,
    judgeModel: optStr(args, "judgeModel"),
    altModel: optStr(args, "altModel"),
    aggressiveLongRewrite: args.longAggressive === true,
    maxApiCalls: maxCalls,
    maxWaitSeconds,
    requestTimeoutMs: requestTimeoutSec * 1000,
    contestSamples: autoBudget ? 1 : undefined,
    ...(target > 0 ? { deepTargetScore: target } : {}),
  };
  const r = await runLlmHumanize(
    text,
    intensity,
    cfg,
    undefined,
    args.enhancement === true ? true : undefined,
    asGenre(args),
  );
  const out = r.text;
  const before = aiScore(text).score;
  const after = aiScore(out).score;
  const fid = checkFidelityLocal(text, out);
  const numWarn = numericFidelityWarning(text, out);
  const advice = adviceFor(text, before);
  const notes: string[] = [];
  notes.push(
    `LLM 通道：engine=${r.engine} ｜ usedApi=${r.usedApi} ｜ 模型 ${model} ｜ ${deep ? "深度闭环" : "单轮"}`,
  );
  if (cfg.voiceSample && extractVoiceProfile(cfg.voiceSample)) {
    notes.push("声线样本：已注入（只学句长/标点/口气，不取样本事实）");
  } else if (cfg.voiceSample) {
    notes.push(`声线样本不足 ${VOICE_SAMPLE_MIN} 可见字符，未注入（短样本不画像）`);
  }
  const pNote = profileVoice ? profileNote(profile, "llm") : null;
  if (pNote) notes.push(pNote);
  notes.push(
    `本地去味自评分（aiScore）${before} → ${after}（与引擎共用词表，只作同篇参考，不是 detect_ai 的检测分或检测器官方分）`,
  );
  if (r.roundScores.length) notes.push(`轮次分：${r.roundScores.join(" → ")}`);
  if (r.note) notes.push(`说明：${r.note}`);
  if (r.degrade.length) notes.push(`降级：${r.degrade.join("；")}`);
  if (numWarn) notes.push(numWarn);
  if (!fid.pass && fid.problems.length) notes.push("保真：" + fid.problems.slice(0, 4).join("；"));
  if (advice.code !== "ok" && advice.message) notes.push(advice.message);
  return {
    content: [
      { type: "text", text: out },
      { type: "text", text: `---\n${notes.join("\n")}` },
    ],
    structuredContent: {
      text: out,
      engine: r.engine,
      usedApi: r.usedApi,
      degrade: r.degrade,
      note: r.note,
      roundScores: r.roundScores,
      scoreBefore: before,
      scoreAfter: after,
      charsBefore: text.length,
      charsAfter: out.length,
      changed: out !== text,
      intensityUsed: intensity,
      llmBudget: autoBudget ? { ...autoBudget } : undefined,
      fidelityPass: fid.pass,
      fidelityProblems: fid.problems,
      numberWarning: numWarn,
      adviceCode: advice.code,
      longSelective: r.longSelective,
      profile: profileSummary(profile),
    },
  };
}

/** 批量去味：本地引擎顺序处理 1~50 篇，参数与 humanize_text 同语义 */
function toolBatchHumanize(args: Record<string, unknown>): ToolResult {
  const raw = args.texts;
  if (!Array.isArray(raw) || raw.length === 0)
    throw new ToolError("texts 必须是非空字符串数组（1~50 篇）");
  if (raw.length > BATCH_MAX_ITEMS)
    throw new ToolError(
      `texts 最多 ${BATCH_MAX_ITEMS} 篇，收到 ${raw.length} 篇；更多请用 CLI batch`,
    );
  const texts: string[] = [];
  let totalChars = 0;
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i];
    if (typeof t !== "string" || !t.trim()) throw new ToolError(`texts[${i}] 必须是非空字符串`);
    totalChars += t.length;
    texts.push(t);
  }
  if (totalChars > MAX_TEXT_CHARS)
    throw new ToolError(
      `texts 总字数 ${totalChars} 超过 ${MAX_TEXT_CHARS}，请分批调用或用 CLI：ai-humanizer batch`,
    );
  const opts = asOptions(args, texts[0]);
  const variant = asVariant(args);
  const profile = resolveProjectProfile(args);
  const protect = mergeProtectedTerms(profile, asProtect(args));
  const forceLowRisk = args.forceLowRisk === true;
  if (protect) setProtectedTerms(protect);
  let items: {
    index: number;
    text: string;
    scoreBefore: number;
    scoreAfter: number;
    charsBefore: number;
    charsAfter: number;
    changed: boolean;
    fidelityPass: boolean;
    fidelityProblems: string[];
    numberWarning: string | null;
    lowYieldRisk: boolean;
    skippedLowRisk: boolean;
  }[];
  try {
    items = texts.map((t, i) => {
      const before = aiScore(t).score;
      const lowYield = isLowYieldRisk(t);
      const skip = lowYield && !forceLowRisk;
      const itemOpts =
        args.intensity === "auto" ? { ...opts, intensity: routeIntensity(t).intensity } : opts;
      const base = skip ? t : humanize(t, itemOpts);
      const out = skip ? t : applyRegionalVariant(base, variant).text;
      const after = aiScore(out).score;
      const fid = checkFidelityLocal(t, out);
      return {
        index: i + 1,
        text: out,
        scoreBefore: before,
        scoreAfter: after,
        charsBefore: t.length,
        charsAfter: out.length,
        changed: out !== t,
        fidelityPass: fid.pass,
        fidelityProblems: fid.problems,
        numberWarning: numericFidelityWarning(t, out),
        lowYieldRisk: lowYield,
        skippedLowRisk: skip,
      };
    });
  } finally {
    if (protect) setProtectedTerms([]);
  }
  const changed = items.filter((it) => it.changed).length;
  const skippedLow = items.filter((it) => it.skippedLowRisk).length;
  const pNote = profileNote(profile, "local");
  const lines: string[] = [
    `批量去味完成：${items.length} 篇，改动 ${changed} 篇${skippedLow ? `，低收益风险原样退回 ${skippedLow} 篇` : ""}（本地引擎，同 seed 可复现）`,
    ...(pNote ? [pNote] : []),
  ];
  for (const it of items) {
    lines.push(
      "",
      `## ${it.index}（去味自评分 aiScore ${it.scoreBefore}→${it.scoreAfter}${it.skippedLowRisk ? "，低收益风险原样退回" : ""}，保真${it.fidelityPass ? "✓" : "✗"}）`,
    );
    lines.push(it.text);
  }
  return {
    content: [{ type: "text", text: lines.join("\n") }],
    structuredContent: {
      count: items.length,
      changed,
      skippedLowRisk: skippedLow,
      items,
      profile: profileSummary(profile),
    },
  };
}

function toolInterviewGaps(args: Record<string, unknown>): ToolResult {
  const text = asText(args);
  const r = detectInterviewGaps(text);
  const lines = [
    `访谈建议：${r.shouldInterview ? "先补料" : "无需补料"}；${r.reason}`,
    ...r.gaps.map((g, i) => `${i + 1}. [${g.kind}] ${g.question}\n   原句：${g.quote}`),
    "",
    r.note,
  ];
  return {
    content: [{ type: "text", text: lines.join("\n") }],
    structuredContent: r as unknown as Record<string, unknown>,
  };
}

function toolFactLock(args: Record<string, unknown>): ToolResult {
  const text = asText(args);
  const rewritten = args.rewritten;
  if (typeof rewritten !== "string" || !rewritten.trim()) {
    throw new ToolError("rewritten 必须是非空字符串");
  }
  if (rewritten.length > MAX_TEXT_CHARS) {
    throw new ToolError(`rewritten 过长（${rewritten.length} 字 > ${MAX_TEXT_CHARS}）`);
  }
  const r = buildFactLock(text, rewritten);
  const notable = r.items.filter((i) => i.status !== "kept");
  const lines = [
    `事实锁：kept ${r.summary.kept} / dropped ${r.summary.dropped} / strengthChanged ${r.summary.strengthChanged} / added ${r.summary.added}（major ${r.summary.major} / minor ${r.summary.minor}）`,
    ...notable.map(
      (i) =>
        `- [${i.status}/${i.severity}] ${i.kind} ${i.from ?? "—"} → ${i.to ?? "—"}：${i.detail}`,
    ),
    ...(notable.length ? [] : ["没有发现受覆盖的事实变化（注意：这不等于全篇保真）"]),
    "",
    r.note,
  ];
  return {
    content: [{ type: "text", text: lines.join("\n") }],
    structuredContent: r as unknown as Record<string, unknown>,
  };
}

async function toolComposeFromNotes(args: Record<string, unknown>): Promise<ToolResult> {
  const notes = args.notes;
  if (typeof notes !== "string" || !notes.trim()) {
    throw new ToolError("notes 必须是非空字符串（作者自己的笔记/口述转写）");
  }
  if (notes.length > LLM_MAX_TEXT_CHARS) {
    throw new ToolError(
      `notes 过长（${notes.length} 字 > ${LLM_MAX_TEXT_CHARS}）。更长的材料请用 CLI：ai-humanizer <文件> --notes <作者材料> --api`,
    );
  }
  const apiKey = optStr(args, "apiKey") || (process.env.QUAIWEI_API_KEY ?? "").trim();
  if (!apiKey) {
    throw new ToolError(
      "未提供 apiKey（也没有设置 QUAIWEI_API_KEY）。本工具会调用外部模型并产生 API 费用，不会悄悄改走本地或读其它 Key 文件；只想离线改写请用 humanize_text。",
    );
  }
  const baseUrl = optStr(args, "baseUrl") || (process.env.QUAIWEI_BASE_URL ?? "").trim();
  if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
    throw new ToolError(
      `baseUrl 必须是 http(s) 绝对地址（参数或 QUAIWEI_BASE_URL），收到：${baseUrl || "空"}`,
    );
  }
  const strArray = (key: string): string[] =>
    Array.isArray(args[key])
      ? (args[key] as unknown[]).filter((v): v is string => typeof v === "string" && v.length > 0)
      : [];
  const cfg: ApiConfig = {
    ...DEFAULT_API,
    enabled: true,
    baseUrl: baseUrl.replace(/\/+$/, ""),
    apiKey,
    apiKeys: apiKey,
    model: optStr(args, "model") || DEFAULT_API.model,
  };
  const r = await composeFromNotes(
    {
      notes,
      draft: typeof args.draft === "string" ? args.draft : "",
      answers: strArray("answers"),
      skippedQuestions: strArray("skippedQuestions"),
    },
    cfg,
  );
  return {
    content: [
      {
        type: "text",
        text: `${r.text}${r.pending.length ? `\n\n【待补】${r.pending.length} 处：${r.pending.join("；")}` : ""}`,
      },
    ],
    structuredContent: { text: r.text, pending: r.pending, chars: r.text.length },
  };
}

const HANDLERS: Record<
  string,
  (args: Record<string, unknown>) => ToolResult | Promise<ToolResult>
> = {
  humanize_text: toolHumanize,
  detect_ai: toolDetect,
  preflight_diagnosis: toolPreflightDiagnosis,
  quality_report: toolReport,
  academic_report: toolAcademic,
  longform_check: toolLongformCheck,
  longform_rewrite: toolLongformRewrite,
  review_sentences: toolReviewSentences,
  claim_audit: toolClaimAudit,
  condense_plain: toolCondensePlain,
  humanize_with_llm: toolHumanizeWithLlm,
  batch_humanize: toolBatchHumanize,
  interview_gaps: toolInterviewGaps,
  fact_lock: toolFactLock,
  compose_from_notes: toolComposeFromNotes,
};

/* ------------------------------- 协议分发 -------------------------------- */

function rpcError(id: JsonRpcId, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

/**
 * 处理一条 JSON-RPC 消息。返回 null 表示「这条不该有回应」（通知类消息）。
 * 抽成纯函数是为了让测试能直接喂消息、不必起进程。
 * v0.9.84 起 async：detect_ai 的外部送检要等网络返回；不发 detectorUrl 的调用
 * 照旧同步完成（await 一个已落地的 Promise 没有额外开销可感知）。
 */
export async function handleMessage(msg: unknown): Promise<JsonRpcResponse | null> {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
    return rpcError(null, -32600, "Invalid Request：需要一个 JSON 对象");
  }
  const m = msg as Record<string, unknown>;
  const method = typeof m.method === "string" ? m.method : "";
  const hasId = "id" in m && m.id !== undefined;
  const id: JsonRpcId = hasId ? (m.id as JsonRpcId) : null;
  if (!method) return hasId ? rpcError(id, -32600, "Invalid Request：缺少 method") : null;

  // 通知（没有 id）：按协议一律不回，包括 notifications/initialized
  const isNotification = !hasId;

  if (method === "initialize") {
    const params = (m.params ?? {}) as Record<string, unknown>;
    const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: SUPPORTED_PROTOCOLS.includes(asked) ? asked : LATEST_PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      },
    };
  }

  if (isNotification) return null;

  if (method === "ping") return { jsonrpc: "2.0", id, result: {} };

  if (method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        tools: TOOLS.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          outputSchema: t.outputSchema,
        })),
      },
    };
  }

  if (method === "tools/call") {
    const params = (m.params ?? {}) as Record<string, unknown>;
    const name = typeof params.name === "string" ? params.name : "";
    const args = (params.arguments ?? {}) as Record<string, unknown>;
    const handler = HANDLERS[name];
    if (!handler)
      return rpcError(
        id,
        -32602,
        `未知工具：${name || "(空)"}；可用：${Object.keys(HANDLERS).join(" / ")}`,
      );
    try {
      return { jsonrpc: "2.0", id, result: await handler(args) };
    } catch (e) {
      // 工具自己失败（参数不合法、文本过长）按 MCP 约定走 isError，而不是 JSON-RPC error
      const message = e instanceof Error ? e.message : String(e);
      const failed: ToolResult = {
        content: [{ type: "text", text: `调用失败：${message}` }],
        isError: true,
      };
      return { jsonrpc: "2.0", id, result: failed };
    }
  }

  return rpcError(id, -32601, `不支持的方法：${method}`);
}

/**
 * 把服务端接到一对流上（生产是 stdin/stdout，测试是内存流）。
 * 返回一个关闭函数。行分隔 JSON；坏 JSON 回 -32700 而不是直接崩。
 * 消息按**到达顺序串行处理**（promise 链）：handleMessage 变 async 后（外部送检要等网络），
 * 不能让两行并发乱序回包——严格客户端按 id 配对，乱序虽不至于错配，但批量行内保序是便宜的自证。
 */
export function attachStdio(
  input: NodeJS.ReadableStream,
  output: NodeJS.WritableStream,
): () => void {
  const write = (obj: unknown) => {
    output.write(JSON.stringify(obj) + "\n");
  };
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  let queue: Promise<void> = Promise.resolve();
  rl.on("line", (line) => {
    queue = queue.then(async () => {
      const t = line.trim();
      if (!t) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(t);
      } catch {
        write(rpcError(null, -32700, "Parse error：这一行不是合法 JSON"));
        return;
      }
      if (Array.isArray(parsed)) {
        const out: JsonRpcResponse[] = [];
        for (const p of parsed) {
          const r = await handleMessage(p);
          if (r !== null) out.push(r);
        }
        if (out.length) write(out);
        return;
      }
      const res = await handleMessage(parsed);
      if (res) write(res);
    });
  });
  // 客户端先走一步是常态（编辑器重启、管道结束）：别让它冒成未捕获异常
  output.on?.("error", () => rl.close());
  return () => rl.close();
}

/* --------------------------------- 入口 ---------------------------------- */

const isMain = (() => {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return pathToFileURL(entry).href === import.meta.url;
  } catch {
    return false;
  }
})();

if (isMain) {
  // stdout 只能走协议：引擎里任何 console.log 都会毁掉这一路，所以这里把游离输出导向 stderr
  const log = console.log.bind(console);
  console.log = (...a: unknown[]) => console.error(...a);
  void log;
  process.stdin.setEncoding("utf8");
  attachStdio(process.stdin, process.stdout);
  process.on("SIGINT", () => process.exit(0));
}
