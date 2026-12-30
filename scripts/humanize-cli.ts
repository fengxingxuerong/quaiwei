/**
 * scripts/humanize-cli.ts —— 批量去味 CLI（v0.8.6 起；v0.9.15 补 LLM 通道）
 *
 * 竞品（嘎嘎降AI/零感AI/千笔AI）标配「批量上传多文件处理」，本项目此前只有 UI 单篇模式。
 * 本 CLI 补齐：批量处理 .txt 文件，输出到指定目录。
 *
 * v0.9.15 之前只接了本地引擎（`src/engine/humanize`），`src/api` 那 28 个模块
 * （深度闭环 / 交叉评判 / 定向修订 / 长文分块）CLI 完全够不到 —— 等于「批量」这个卖点
 * 只兑现了一半。现在 `--api` 走 UI 同款的 `runHumanize`，本地回退逻辑一并继承。
 *
 * v0.9.17：输入侧接上 .docx（v0.9.16 只做了 UI，CLI 仍是「.txt only」，CHANGELOG 里
 * 明写着「CLI 的 .docx 输入暂未接」）。现在 `.docx` 与 `.txt`/`.md` 一并批量处理，
 * 输出格式默认**跟随输入**（.docx 进 → .docx 出），`--out-format txt|docx` 可强制覆盖。
 *
 * 用法：
 *   npx tsx scripts/humanize-cli.ts <input-dir-or-file> [--out <dir>] [--intensity 0.6]
 *       [--enhancement] [--style casual|plain|academic] [--genre main|narrative|dialogue|humanHand]
 *       [--suffix .humanized] [--seed 20260905]
 *       [--api [--base-url <url>] [--model <name>] [--api-key <key>] [--judge-model <name>]]
 *       [--alt-model <name>] [--no-deep] [--contest <n>] [--priority-preamble] [--max-calls <n>] [--max-wait <sec>]
 *       [--target <1-100>] [--strict] [--persona default|netgen|classic] [--report <file.json>]
 *       [--out-format follow|txt|docx] [--explain] [--detect-only] [--interview]
 *       [--notes <作者材料文件> --api [--answers <answers.json>]]
 *       [--detector-url <url> [--detector-key <key>] [--detector-path <json.path>]...  // 可重复，多档对比
 *        [--detector-scale 0-100|0-1]]
 *       [--recursive] [--jobs <n>] [--dry-run]
 *
 * 示例：
 *   npx tsx scripts/humanize-cli.ts ./docs-txt --out ./out --intensity 0.9 --enhancement
 *   npx tsx scripts/humanize-cli.ts ./docs-txt --explain   # 每篇改完附「为什么这么改」清单
 *   npx tsx scripts/humanize-cli.ts ./word-docs --out ./out          # .docx 进 .docx 出
 *   npx tsx scripts/humanize-cli.ts ./word-docs --out-format txt     # 强制落成 .txt
 *   npx tsx scripts/humanize-cli.ts ./稿箱 --recursive --dry-run      # 递归预览，不落盘
 *   # LLM 深度模式（Key 走环境变量，别写进命令行历史）：
 *   QUAIWEI_API_KEY=sk-xxx npx tsx scripts/humanize-cli.ts ./in --api --model deepseek-v4-flash
 *
 * 支持输入：.txt / .md（按 UTF-8 文本读；v0.9.32 起自动识别 UTF-8 BOM / UTF-16 / GBK 并转码）
 * 与 .docx（零依赖 OOXML 解析，只取段落纯文本）。
 *
 * v0.9.32（全方位优化轮，依据 cli-fulltest 26+11 场景实战测试的发现）：
 *   1) 编码检测：Windows 记事本老文件常见 GBK/UTF-16，此前按 UTF-8 硬读直接变乱码稿
 *      （去味引擎再怎么改也是乱码——最坏的是用户看不出来）。现在 BOM 优先，
 *      无 BOM 先严格 UTF-8、失败落 GBK，并在控制台明说转码了哪个文件；产物一律 UTF-8。
 *   2) 回环防护：out=输入目录时，二轮会把上一轮产物 *.humanized.txt 再吃一遍，
 *      产出 *.humanized.humanized.txt 且层层叠加。现在目录批量默认跳过带输出后缀的文件
 *      （单文件显式指名不受限），重跑幂等。
 *   3) --recursive：目录默认仍不递归（旧行为），给了开关才走进子目录（隐藏目录一律跳过）。
 *   4) --jobs：--api 模式按 N 路并发处理文件（网络等待型，加速明显）；本地引擎单线程，
 *      给了也只提示不生效。
 *   5) --dry-run：只列出将处理哪些文件（含跳过原因），不建目录不落盘，随时可跑。
 *   6) 输出增强：批量行加 [k/n] 进度前缀；收尾加耗时/字数/AI 味代理分均值汇总；
 *      report 增加 outPath 与 totals 段。输入路径不存在时给一句话错误而非 ENOENT 堆栈。
 *
 * Key 来源优先级（CLI 专用，与 UI 设置面板无关）：
 *   1) --api-key
 *   2) 环境变量 QUAIWEI_API_KEY
 *   3) 环境变量 OPENAI_API_KEY
 *   4) loadPresetKeys()：SENSENOVA_KEYS 环境变量 / scripts/.sensenova-keys（gitignore）
 */
import fs from "fs";
import path from "path";
import { readPackageVersion } from "../src/pkg-version.ts";
import { humanize, adviceFor } from "../src/engine/humanize";
import { aiScore, checkFidelityLocal } from "../src/engine/humanize-metrics.ts";
import { numericFidelityWarning } from "../src/engine/number-fidelity.ts";
import { registerIndex, type RegisterReport } from "../src/engine/register-metrics.ts";
import { isLowYieldRisk, LOW_YIELD_FORMAL_PER_1K } from "../src/engine/low-yield.ts";
import { detectAI } from "../src/engine/detector";
import { templateMarkerStats } from "../src/engine/long-metrics.ts";
import { shouldRewritePolicyTerms } from "../src/engine/long-targets.ts";
import { applySelectedSentences, parseIndexList } from "../src/engine/apply-selected";
import { explainChanges, formatExplain, type ExplainItem } from "../src/engine/explain";
import { formatReview, reviewText, type ReviewReport } from "../src/engine/review";
import { runHumanize } from "../src/api/llm";
import { DEFAULT_API, loadPresetKeys, type ApiConfig } from "../src/api/llm-config";
import { scoreViaDetector, type DetectorConfig } from "../src/api/detector";
import { readDocxText, writeDocxText } from "../src/docx-io";
import {
  applyRegionalVariant,
  formatRegionalSummary,
  type RegionalHit,
} from "../src/engine/regional-zh";
import { academicAudit, formatAcademicReport } from "../src/engine/academic-check";
import { auditStructure, formatStructureReport } from "../src/engine/structure-audit";
import { auditClaims, formatClaimAudit } from "../src/engine/claim-audit";
import { autoStructurePins, parsePinFile, preparePins, restorePinsWithRetry } from "./pin-guard";
import {
  createBoundaryLedger,
  summarizeBoundaryCuts,
  type BoundaryLedger,
  type BoundarySummary,
} from "../src/engine/sentence-boundary.ts";
import { rewriteDocxInplace } from "../src/docx-inplace";
import { readPptxText, rewritePptxInplace } from "../src/pptx-inplace";
import {
  structureMetrics,
  formatMetrics,
  compareMetrics,
  type StructureMetrics,
  type MetricDelta,
} from "../src/engine/structure-metrics";
import {
  compareLongform,
  formatLongformMetrics,
  longformMetrics,
} from "../src/engine/longform-check.ts";
import { sentenceReview } from "../src/engine/sentence-review.ts";
import { condensePlain } from "../src/engine/plain-writing.ts";
// v0.9.97 候选：事实锁只作 --report 观察层，不参与任何判定（详见 fact-lock.ts 头注）
import { buildFactLock, type FactLockResult } from "../src/engine/fact-lock.ts";
import { formatRewriteGate, type RewriteGateReport } from "../src/engine/rewrite-gate.ts";
import type { EditScope, EditScopeReport } from "../src/engine/edit-scope.ts";
import { detectInterviewGaps } from "../src/engine/interview-gaps.ts";
import { composeFromNotes } from "../src/api/compose-from-notes.ts";
import { setProtectedTerms } from "../src/engine/term-protect.ts";
import { parseProjectProfile, PROJECT_PROFILE_FILE } from "../src/engine/project-profile.ts";
import { diagnoseBeforeRewrite, formatDiagnosis } from "../src/engine/preflight-diagnosis.ts";
import { routeIntensity } from "../src/engine/intensity-route.ts";
import { planLlmBudget } from "../src/engine/llm-budget.ts";

/** Buffer → 独立 ArrayBuffer（Buffer 可能是共享内存池上的视图，直接给 .buffer 会串） */
function toArrayBuffer(b: Buffer): ArrayBuffer {
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

/**
 * 输入文件 → 纯文本。.docx 解析失败时把真实部件名抛给上层（与 UI 一致，不吞根因）。
 *
 * v0.9.32：txt/md 的编码检测。此前一律按 UTF-8 硬读，GBK 老文件会变成整篇乱码
 * 且**看不出来**（乱码照样能"去味"，产出一份谁也用不了的稿子）。
 * 顺序：BOM（UTF-8/UTF-16LE/UTF-16BE）→ 严格 UTF-8 → GBK → lenient UTF-8 兜底。
 * 产物侧无条件落 UTF-8（writeOutput 的 encoding 参数固定 "utf-8"）。
 */
async function readInputText(f: string): Promise<string> {
  const lower = f.toLowerCase();
  if (lower.endsWith(".pptx")) {
    return readPptxText(toArrayBuffer(fs.readFileSync(f)));
  }
  if (!lower.endsWith(".docx")) return decodeTextBuffer(fs.readFileSync(f), f);
  return readDocxText(toArrayBuffer(fs.readFileSync(f)));
}

/** BOM / GBK 检测 + 转码（纯函数语义，便于单独推理；console.warn 说明转码了谁） */
function decodeTextBuffer(buf: Buffer, f: string): string {
  const name = path.basename(f);
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(buf.subarray(3)); // UTF-8 BOM：剥掉再读
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    console.warn(`⚠ ${name}：UTF-16LE 编码，已转码为 UTF-8 读取`);
    return new TextDecoder("utf-16le").decode(buf.subarray(2));
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    console.warn(`⚠ ${name}：UTF-16BE 编码，已转码为 UTF-8 读取`);
    return new TextDecoder("utf-16be").decode(buf.subarray(2));
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    /* 非法 UTF-8 字节序列 → 落 GBK 试一次 */
  }
  try {
    const gbk = new TextDecoder("gbk").decode(buf);
    console.warn(`⚠ ${name}：不是合法 UTF-8，已按 GBK 转码读取（产物统一落 UTF-8）`);
    return gbk;
  } catch {
    return new TextDecoder("utf-8").decode(buf); // lenient 兜底：宁可有稿也不吞文件
  }
}

/**
 * 输出扩展名：`--out-format` 显式给了就听它的，否则跟随输入
 * （.docx 进 → .docx 出；用户拿 Word 稿来批量处理，落回 .txt 反而多一道手）。
 */
function outExtOf(inputFile: string, outFormat: string): string {
  if (outFormat === "docx") return ".docx";
  if (outFormat === "txt") return ".txt";
  return inputFile.toLowerCase().endsWith(".docx") ? ".docx" : ".txt";
}

async function writeOutput(dest: string, text: string, asDocx: boolean): Promise<void> {
  if (!asDocx) {
    fs.writeFileSync(dest, text, "utf-8");
    return;
  }
  const blob = await writeDocxText(text);
  fs.writeFileSync(dest, Buffer.from(await blob.arrayBuffer()));
}

interface Args {
  input: string;
  out: string;
  intensity: number;
  /** v0.9.103：强度传 auto——按改前诊断逐篇选快速/标准/严格（只影响本地力度） */
  autoIntensity: boolean;
  /** v0.9.103：LLM 调用预算也按诊断自动选（快速 1 次 / 标准 4 次 / 严格 20 次） */
  llmAuto: boolean;
  enhancement: boolean;
  /** v0.9.99：长文强改档（--force-rewrite）：解除低风险冻结与低改动回退，硬退化仍拦。 */
  forceRewrite?: boolean;
  style: "casual" | "plain" | "academic";
  /** v0.9.102 候选：显式体裁覆盖；不传仍走自动判定（默认行为不变）。 */
  genre?: "main" | "narrative" | "dialogue" | "humanHand";
  suffix: string;
  /** v0.9.15：本地引擎种子。此前硬编码 20260905 且不可改，批量结果无法与 UI 对齐复现。 */
  seed: number;
  /* ---- LLM 通道（--api 生效） ---- */
  api: boolean;
  baseUrl: string;
  model: string;
  apiKey: string;
  judgeModel: string;
  altModel: string;
  deep: boolean;
  contest: number;
  /** 约束优先级总纲前置（默认关，A/B 验证前不改默认行为） */
  priorityPreamble: boolean;
  maxCalls: number;
  maxWait: number;
  /** 单次 LLM 请求超时（秒）。0 = 沿用默认 90 秒 */
  llmTimeout: number;
  /** 推理强度（推理模型专用）：low/medium/high/max/x-high，空 = 不附加 */
  reasoningEffort: string;
  /** 推理参数线格式：nested（OpenRouter，默认）/ top-level（OFM GLM 直连） */
  reasoningEffortFormat: "nested" | "top-level";
  /**
   * v0.9.92：显式关闭模型思考（`thinking:{type:"disabled"}`）。
   *
   * 实测触发（2026-11-26 完整回归）：discovery 网关的 `deepseek-v4.1-flash-1017` 是思考型，
   * `reasoning` 把 max_tokens 全吃掉——512 tokens 时 reasoning 786 字、4096 tokens 时
   * reasoning 4096 tokens，正文两次都是 0 字节，单请求 29.9s。CLI 当时没有任何关闭开关，
   * 空内容重试把单篇拖到 14 分钟无产出。加开这个字段后同一提示词 3.6s 出 513 字。
   *
   * 不是所有网关都认：OFM 中继 glm/glm-5.3-flash 对 thinking.* 报 1210「不支持关闭思考」，
   * 那类通道用 `--reasoning-effort low`。默认关 = 请求体逐字不变。
   */
  disableThinking: boolean;
  /** v0.9.62 深度模式达标线：LLM 评判 ≤ 此分即收手。0 = 沿用默认（DEEP_TARGET_SCORE） */
  target: number;
  strict: boolean;
  /** v0.9.82：受限句序重排（默认关）。产出是原句排列，"不新增事实"构造上成立 */
  structural: boolean;
  /** 实验开关（默认关）：长文高强度档追加更积极的句式重组规则 */
  longAggressive: boolean;
  /**
   * 句子边界策略；preserve 只作用于本地整篇改写。
   * 默认 undefined：交给引擎自动判定低风险纯散文保边界（v0.9.98 第三十轮）；
   * 显式传 --sentence-boundary legacy 才强制旧路径。
   */
  sentenceBoundary?: "legacy" | "preserve";
  /** v0.9.97 第九轮 编辑范围契约：structural 不限 / bounded 不删句不并句不重排 / in-place 还要求不拆句 */
  editScope: EditScope;
  /**
   * v0.9.90：低收益风险稿是否原样出稿。**默认 true**（反转旧默认）——实测本地 GLM 臂
   * C8（3→13）/C17（28→33）在原文已落人写带时改写反而更像 AI，默认跳过可止住反噬。
   * `--force-low-risk` 可恢复旧行为（强制改写）。判据 AUC 0.683、短档体裁未分离，见 SKILL.md。
   */
  skipLowRisk: boolean;
  persona: string;
  report: string;
  /** v0.9.101：CLI 门禁——产出 detectAI 高于此分则退出码 1（未给不门禁） */
  gate?: number;
  /**
   * v0.9.89：声口样本文件（用户本人写作节选，≥100 可见字符才生效）。
   * 只服务 --api 的 LLM 通道（注入 system prompt 的声线画像）；本地引擎不消费。
   * 与 UI 设置里的 voiceSample 同一口径，上限 5000 字符。
   */
  voiceSamplePath: string;
  /** v0.9.103 项目级偏好文件（默认自动找 cwd/.quaiwei.md；--profile 显式指定） */
  profilePath: string;
  /** 项目偏好里读到的语感样本；没有 --voice-sample 时才用 */
  profileVoiceSample: string;
  /**
   * v0.9.89：事实钉住文件。每行一段「逐字保留」的原文片段（数字/引文/承诺句/专名），
   * 改写前后必须原样出现。占位符在 CLI 层做，引擎不消费。
   */
  pinFile: string;
  /** v0.9.89：docx 原地编辑——只改 word/document.xml 的 <w:t>，保样式/批注/公式/文本框 */
  docxInplace: boolean;
  /** v0.9.119：pptx 原地编辑——只改 ppt/slides/slideN.xml 的 <a:t>，保主题/图片/动画/备注 */
  pptxInplace: boolean;
  /** v0.9.17：输出格式。follow = 跟随输入扩展名（.docx 进 → .docx 出） */
  outFormat: "follow" | "txt" | "docx";
  /** v0.9.30：改完附「为什么这么改」清单（句级 diff 反查规则表，事后归因） */
  explain: boolean;
  /** v0.9.32：目录扫描递归子目录（默认关，与旧行为一致；隐藏目录一律跳过） */
  recursive: boolean;
  /** v0.9.32：--api 模式并发路数（本地引擎单线程，>1 只提示不生效） */
  jobs: number;
  /** v0.9.32：只列出将处理的文件，不建目录不落盘 */
  dryRun: boolean;
  /** v0.9.103：改前诊断（只读，不改稿） */
  diagnose: boolean;
  /** v0.9.103：改前诊断 JSON 输出 */
  diagnoseJson: boolean;
  /** v0.9.38：stdin 管道模式。输入参数给 `-` 或整个省略时置位；正文走 stdout、诊断走 stderr */
  stdin: boolean;
  /** v0.9.40：--help / -h。打印用法后正常退出（0），不再落进「未知参数」的错误分支 */
  help: boolean;
  /**
   * v0.9.93：--version / -v。打印版本号后退出 0。
   * 此前传 `--version` 会落进 `--help` 之前的「未知参数」分支（打印整屏 USAGE），
   * 对 npm 分发来说这是「装完先查版本」的第一个动作，必须给个正常回答。
   */
  version: boolean;
  /**
   * v0.9.52：审题模式。只输出「AI 味痕迹地图」（哪些句、为什么、怎么改），
   * **一个字都不改、一个文件都不落盘**。与 `--dry-run` 的区别：后者列的是待处理文件清单，
   * 这里列的是本文的问题清单。
   */
  detectOnly: boolean;
  /** 只改痕迹地图上指定编号的句子（1 起），其余逐字不动 */
  applyOnly?: number[];
  /**
   * v0.9.81：地区用词校正。`none` = 不动（默认，行为与之前逐字相同）；
   * `zh-TW` = 台湾用词 + 半角标点转全角。**不做简繁转换**——字形是 OpenCC 的活，
   * 本仓手写表只会拼出混合字形，所以这里明确只换词与标点。
   */
  variant: "none" | "zh-TW";
  /**
   * v0.9.81：学术自检（`--academic-check`）。**不落盘**，只打一份带判定的报告：
   * 数字/单位、引用键、结构、断言词、残留套话，有阻断项退出码 2（NOT READY）。
   */
  academicCheck: boolean;
  /**
   * v0.9.84：篇章结构审计（`--audit-structure`）。**不落盘、不改一个字**，
   * 只报「骨架像不像 AI」：标题承诺兑现、论点前置、首尾复述、小标题密度、
   * 无人称解说腔、编号步骤化、段落均匀度。有 high 项退出码 2。
   */
  auditStructure: boolean;
  /** 声明层审计（--audit-claims）：只报模糊归因/无证据拔高/开头复述/结尾升华/模型残留/假平衡/证据强度翻转/「才…」结论否定反转，不改稿 */
  claimAudit: boolean;
  /** v0.9.85：结构指标（`--metrics`）。**不落盘、不改一个字**，只输出句法统计。 */
  metrics: boolean;
  /** v0.9.95：长文体检（`--long-check`）。**不落盘、不改一个字**，只输出长文四项指标 + 目标段（JSON）。 */
  longCheck: boolean;
  /** v0.9.95：逐句审阅（`--sentence-review`，配 `--against <改写稿>`）。只对齐不改写，输出 JSON。 */
  sentenceReview: boolean;
  /** v0.9.95：`--restore 1,3,5`，配 `--sentence-review`：指定保留原句的改动组编号（1 起）。 */
  restore?: number[];
  /** v0.9.95：精简书面表达（`--plain-writing`）。只跑 condensePlain 规则句式，轻量改写通道。 */
  plainWriting: boolean;
  /** v0.9.97 候选：访谈缺口探测（`--interview`）。离线只读，输出该问作者的 ≤5 个问题（JSON）。 */
  interview: boolean;
  /** v0.9.97 候选：作者材料文件（`--notes <file>`），材料层重组的主材料，必须配 --api。 */
  notes: string;
  /** v0.9.97 候选：`--answers <file.json>`，访谈回答 {answers:[...], skipped:[...]}，配 --notes。 */
  answersFile: string;
  /** v0.9.95：`batch` 子命令（首个位置参数为 batch）。JSON 进、JSON 出，供 AI/脚本批量调用。 */
  batchJson: boolean;
  /**
   * v0.9.81：`--against <文件>`。给学术自检用：拿这份**外部改写稿**去比原文，
   * 引擎不参与改写（审的是 LLM 深度模式产出 / 外部改写 / 合作者改的版本）。
   */
  against: string;
  /** v0.9.81：`--style` 是否被显式给过。学术自检默认按 academic 跑，用户显式指定就不覆盖 */
  styleExplicit: boolean;
  /* ---- v0.9.66：外部检测器（任意 OpenAI 无关的 HTTP 接口，不绑定任何厂商） ---- */
  /**
   * v0.9.71：**可重复**的检测器档位。`--detector-url` 每出现一次就开一个新档，
   * 紧随其后的 --detector-key/--detector-path/--detector-scale 作用在**最近一档**上。
   * 一档时的行为与 v0.9.66 完全一致；多档时同一篇稿子会分别送检，做跨厂商横向对比。
   */
  detectors: {
    url: string;
    key: string;
    path: string;
    scale: "0-100" | "0-1";
  }[];
  /** 检测器 URL；给了就启用（把 {text} POST 过去，按 --detector-path 取分） */
  detectorUrl: string;
  /** 检测器凭证（也可用环境变量 QUAIWEI_DETECTOR_KEY，避免写进 shell 历史） */
  detectorKey: string;
  /** 响应里分数的 JSON 点路径，默认 score */
  detectorPath: string;
  /** 分数刻度，默认 0-100 */
  detectorScale: "0-100" | "0-1";
}

const USAGE =
  "用法: ai-humanizer <input-dir-or-file> [--out <dir>] [--intensity 0.6|auto]" +
  " [--enhancement] [--style casual|plain|academic] [--genre main|narrative|dialogue|humanHand] [--suffix .humanized] [--seed 20260905]" +
  " [--api [--base-url <url>] [--model <name>] [--api-key <key>] [--judge-model <name>]]" +
  " [--alt-model <name>] [--no-deep] [--contest <n>] [--priority-preamble] [--max-calls <n>] [--max-wait <sec>]" +
  " [--llm-timeout <sec>] [--reasoning-effort low|medium|high|max|x-high]" +
  " [--reasoning-format nested|top-level] [--no-think]" +
  " [--voice-sample <本人写作样本.txt>] [--profile <项目偏好.md>] [--pin <逐字保留清单.txt>] [--docx-inplace] [--pptx-inplace]" +
  " [--target <1-100>] [--strict] [--llm-auto] [--long-aggressive] [--persona default|netgen|classic] [--report <file.json>]" +
  " [--out-format follow|txt|docx] [--explain] [--detect-only] [--apply-only 1,3,5] [--variant none|zh-TW]" +
  " [--gate <0-100>]" +
  " [--academic-check [--against <改后稿>]]" +
  " [--audit-structure [--against <改后稿>]]" +
  " [--audit-claims]" +
  " [--metrics [--against <对比稿>]] [--diagnose | --diagnose-json]" +
  " [--long-check [--against <改写稿>]] [--sentence-review --against <改写稿> [--restore 1,3]]" +
  " [--plain-writing] [--interview] [--notes <作者材料文件> --api [--answers <answers.json>]]" +
  " [--detector-url <url> [--detector-key <key>] [--detector-path <json.path>] [--detector-scale 0-100|0-1]]..." +
  " [--recursive] [--jobs <n>] [--dry-run] [--skip-low-risk] [--force-low-risk] [--force-rewrite]\n" +
  "  输入参数给 - 或整个省略时走标准输入：cat 稿.txt | ai-humanizer --intensity 0.8（正文 stdout，诊断 stderr）\n" +
  "  --base-url 填网关绝对地址（如 https://token.sensenova.cn/v1）。UI 设置里的 /sensenova/v1" +
  " 是同源代理专用写法（代理会剥掉 /sensenova 前缀再转发），CLI 直连勿带这段前缀。\n" +
  "  --llm-timeout <sec>：单次 LLM 请求超时，默认 90 秒（上限 600）。思考型模型 + 长提示词" +
  " 在慢网关上可能要 2~3 分钟，调大它可避免请求被掐断后误报「模型返回空内容」。\n" +
  "  --max-calls <n>：整篇 LLM 逻辑调用硬上限（0=不限）；--max-wait <sec>：整篇时间硬上限（0=不限）。\n" +
  "  达到任一上限后拒绝新调用，在途请求与退避等待也会按剩余时间截断；严格模式复核未完成会回退本地。\n" +
  "  --reasoning-effort <档>：推理强度（low/medium/high/max/x-high），只作用 --api 推理模型。\n" +
  "  --reasoning-format nested|top-level：推理参数的线格式。nested=reasoning:{effort}（OpenRouter，" +
  "默认）；top-level=reasoning_effort（OFM 中继 glm/glm-5.3-flash 直连专用——该模型始终思考，" +
  "传 nested 报 1210）。配 --reasoning-effort 才生效。\n" +
  '  --no-think：显式关闭模型思考（请求体加 thinking:{type:"disabled"}）。思考型 flash 型号会把' +
  "max_tokens 全烧在 reasoning 上、正文恒空（实测 4096 tokens / 29.9s / 0 字节），翻倍预算无效；" +
  "加这个字段后同一提示词 3.6s 出稿。**不是所有网关都认**——OFM 中继 glm/glm-5.3-flash 对 thinking.* " +
  "直接报 1210「不支持关闭思考」，那类通道改用 --reasoning-effort low。默认不开，请求体逐字不变。\n" +
  "  --gate <0-100>：门禁。产出 detectAI 高于阈值时退出码 1；配 --detect-only 时按审题分门禁。" +
  "只比较本地趋势分，不冒充外部检测器；不改稿、不中断已完成的批次。\n" +
  "  --strict：严格保真。除数字/格式门外，单轮与分块 LLM 稿还会对照原文复核观点、建议、使用体验等语义新增；" +
  "能修复则交付修复稿，修不掉或复核失败则回退保守本地引擎。默认关，额外增加调用。\n" +
  "  --llm-auto：只配 --api 用。按改前诊断自动选 LLM 预算：快速 ≤1 次/90 秒、标准 ≤4 次/150 秒、" +
  "严格 ≤20 次/300 秒；会覆盖 --no-deep/--strict/--max-calls/--max-wait。不会自动开启 API。\n" +
  "  --detector-url：接**任意**外部检测器（把 {text} POST 过去，按 --detector-path 取分，" +
  "默认 0-100 刻度）。原文与产出各送一次，前后分与降幅写进 --report 的 detector 段；" +
  "**可重复**——给多个 --detector-url 就逐档送检、横向对比（紧跟其后的 key/path/scale 只作用在这一档）。" +
  " 凭证建议走环境变量 QUAIWEI_DETECTOR_KEY，别写进命令行历史。\n" +
  "  --recursive 目录扫描进子目录（默认不进）；--jobs 仅 --api 模式生效（并发路数）。" +
  "\n  本地 GLM 网关（OFM 中继）并发硬上限 3，超过易 502/429——大批量建议 --jobs 2~3。" +
  "  --dry-run 只列出将处理的文件不落盘。目录批量默认跳过已带输出后缀的产物（重跑幂等）。" +
  "\n  --detect-only 审题模式：只给「AI 味痕迹地图」（哪句、为什么命中、怎么改），" +
  "一个字都不改也不落盘，无需 API Key。与 --dry-run（列待处理文件清单）不是一回事。" +
  "\n  --apply-only <编号>：只改痕迹地图上点名的句子（1 起，支持 1,3,5 与 2-4），其余句子、" +
  "换行、缩进逐字不动。先 --detect-only 看地图拿编号，再回来执行。纯本地、不走 --api、不消耗额度；" +
  "stdin 管道同样生效（选项可放在 stdin 之前或省略位置参数）。" +
  "与 --pin 同用时以本参数为准（逐句改写不经过钉住层）。--report 记 appliedSentences / skippedSentences。" +
  "编号全部越界时不落盘、退出码 1（部分越界只警告，其余照常改写）。" +
  "\n  --help / -h 打印本用法（退出码 0）。" +
  "\n  --version / -v 打印版本号（退出码 0）。" +
  "\n  --voice-sample <文件>：本人写作样本（2~3 段，≥100 可见字符），只作用 --api 通道。" +
  "把你的句长节奏/标点习惯/口气抽成画像注入提示词，让改写跟随你的声口而非通用默认；" +
  "样本过短或文件读不到就原样出稿（不瞎画像）。本地引擎不消费这个参数。" +
  "\n  --profile <文件>：项目级偏好（默认自动读 cwd/.quaiwei.md，显式 --profile 优先）。" +
  "文件用 Markdown section：`## 不动` 下每行一个保护术语；`## 语感样本` 下贴 2~3 段本人文字。" +
  "术语注入本地引擎的 term-protect；语感样本只作用 --api，且 --voice-sample 显式给出时以它为准。" +
  "\n  --pin <文件>：事实钉住。每行一段原文片段（数字、引文、承诺、专名），" +
  "这些片段改写前后逐字不变；任何一段没保住就整篇回退原文，宁可不改也不毁事实。" +
  "文件批量与 stdin 管道均生效（与 --apply-only 同用时以 --apply-only 为准）。" +
  "空行与 # 注释行忽略，单段至少 4 个可见字符，单篇最多 64 段。" +
  "\n  --docx-inplace：docx 富文本原地编辑（只吃 .docx）。只改 word/document.xml 的 <w:t>，" +
  "样式/批注/修订/公式/文本框/图片逐字节保留；改写单位是段落、不跨段。保格式但去味强度受限。" +
  "\n  --pptx-inplace：pptx 幻灯片原地编辑（只吃 .pptx）。只改 ppt/slides/slideN.xml 的 <a:t>，" +
  "主题/母版/图片/图表/动画/备注逐字节保留；含页码/日期域、段内换行、兼容回退块的段落跳过；段内多 run 合并到首 run。" +
  "\n  --variant zh-TW：台湾用词 + 半角标点转全角（默认 none 不动）。" +
  "\n  --edit-scope structural|bounded|in-place：编辑范围契约（默认 structural，旧行为不变）。" +
  "bounded = 段落数不变、不删整句、不并句、不重排整段/整句（允许拆长句）；" +
  "in-place = 只在句内改，另要求句界数量与末尾状态不变（不拆句）。越界自动兜底逐句保边界稿，仍越界则回退原文；" +
  "--report 的 editScope 字段记录是否触发兜底（仅本地引擎；--api/--apply-only 不消费）。" +
  "\n  --preserve-sentences（等价 --sentence-boundary preserve）：只做不改变句末边界的润色，" +
  "不新增/删除句子，跳过切句、并句、结构重排、表达增强、语气整句删除和省略号转句号。" +
  "适合真人原稿、公文和学术稿；与 --structural / --enhancement 同用时这两项不生效。" +
  "--api 深度模式和 --apply-only 不消费此选项；默认 legacy（原行为）。" +
  "\n  --structural 受限句序重排（默认关）：强度 ≥0.55 且论说/公文/学术体裁时，" +
  "对守卫全过的相邻句做至多一次交换——产出是原句排列，句多重集逐字不变，" +
  '"不新增事实"构造上成立；叙事/人写体裁不受影响（保留作者结构）。' +
  "开启即尝试（不再随机跳过），守卫全过才换；--report 的 structuralApplied 可查本轮是否真的换了。" +
  "\n  --long-aggressive：长文高强度实验开关（配合 --api、强度≥0.75）：在去模板基础上" +
  "要求更积极的句内句式重组（拆分合并长句、调整分句顺序与主语），仍以事实/数字/标题保真为前提；默认关。" +
  "**不做简繁转换**——字形请自己过 OpenCC，这里只换词与标点，输入简体、输出简体。" +
  "词表只收无歧义的词（`程序`/`质量`/`文件` 这类一词两义的不换）。" +
  "\n  --academic-check：学术自检。**不落盘**，只打一份带判定的报告（数字/单位、引用键、" +
  "结构、断言词、残留套话）。退出码 0 = READY，2 = NOT READY（有阻断项），1 = 没法跑。" +
  "默认按 academic 文风跑，显式给 --style 则以你给的为准。" +
  "\n  --skip-low-risk 低收益风险稿**原样出稿、不改写**（v0.9.90 起默认开；旧默认是照常改写）。" +
  "本地 GLM 臂实测 C8（3→13）/C17（28→33）在原文已落人写带时改写反而更像 AI，" +
  "默认跳过可止住这类反噬；要强制改写给 --force-low-risk。" +
  `判据 = 书面标记密度 formalPer1k≤${LOW_YIELD_FORMAL_PER_1K}/千字（长度归一，不看 aiScore）：` +
  "书面套话稀薄时删套话规则没有作用对象，改写主要只能动断句和用词。" +
  "44 篇误伤基准台归因：旧判据 aiScore≤27 && formalHits≤2 在真人长文上 0 命中" +
  "（formalHits 是长度函数，字数相关系数 0.958）；新判据命中 15/21，" +
  "开启后模拟残余误伤率 57%→14%，该改面板达改率不变。" +
  "代价（如实标注）：23 篇该改稿里仍误跳 10 篇，双网关配对显示这些稿改写多半更像人；" +
  "判据 AUC 0.683、短档体裁未分离（11-21 扩样结论）⇒ 默认跳过是保守取向，非能力承诺。" +
  "交叉复核 evidence/collateral-cross-2026-11-09/：15 篇短真人稿密度中位 4.6（长真人 6.4）、" +
  "同长度区间 AUC 0.683、长度分层 5.1~6.1 稳定 ⇒ 判据不随长度漂移；但体裁混淆未分离、长 AI 稿未实测，阈值仍属探索性。" +
  "--report 记 lowYieldRisk / skippedLowRisk；v0.9.96 起 MCP 的 humanize_text / quality_report / batch_humanize 与 CLI batch 子命令也默认同样跳过（对应 forceLowRisk:true）；MCP humanize_with_llm 与 Web 引擎层不做此跳过。" +
  "\n  --against <文件>：配合 --academic-check 用。拿这份**外部改写稿**去比原文，" +
  "引擎不参与改写——审的是 LLM 深度模式产出、别人改的版本。这条路最容易真的丢数字/丢引用，" +
  "也是唯一能判出 NOT READY 的实战场。" +
  "\n  --long-check：离线长文体检（**只读 JSON、不落盘**）：模板标记总数与每千字密度、" +
  "句首「主题：说明」冒号并列数、本地 AI 味检测分（detectAI）、语体指数（书面度），外加段落级定向目标段清单；" +
  "配 --against <改写稿> 给出改写前后五项 delta。与 MCP longform_check 同源。" +
  "\n  --sentence-review：逐句审阅（**只读 JSON、不落盘**），必须配 --against <改写稿>。" +
  "把原稿与改写稿按句对齐，逐组列出改动与风险提示（数值/单位、作者视角、推测语气、句序与指代、条件或用词）；" +
  "加 --restore 1,3（1 起的组编号）指定这些组保留原文，其余采用改写稿，JSON 里的 composedText 就是拼好的组合稿。" +
  "\n  --plain-writing：精简书面表达（只跑规则句式：截至目前为止→截至目前、对…进行核查→核查…、" +
  "在…的过程中→…时、通过…来→… 等），不改结构、不调模型。stdin 模式直接吐精简稿；" +
  "文件/目录模式按 --out/--suffix 落盘，强度走 --intensity（<0.25 不生效）。" +
  "\n  --interview：访谈缺口探测（**只读 JSON、不落盘、不调模型**）。找出「换个人也能照抄」的" +
  "无锚点句子，每句给一个能一句话答完的具体问题（≤5 条，引用待替换原句）；" +
  "同时报 shouldInterview / shouldChange 供决定先补料还是先改写。答不上就标【待补】，不要编。" +
  "\n  --notes <作者材料文件> --api：材料层重组。笔记/口述当骨架，AI 草稿（位置参数或 stdin）" +
  "只当要点清单。可选 --answers <answers.json>（{answers:[...],skipped:[...]}）把访谈回答喂回来；" +
  "跳过的问题在正文留【待补：...】，绝不编造。走模型通道，默认路径不受影响。" +
  "\n  ai-humanizer batch [items.json]：批量 JSON 子命令（本地引擎）。从 items.json 或 stdin 读" +
  "「字符串数组 / {id,text} 数组 / {items:[...]}」，对每篇跑与 humanize_text 同语义的去味，" +
  "stdout 只输出一份 JSON（含每篇 text、去味自评分 aiScore 前后分、保真、lowYieldRisk/skippedLowRisk）；" +
  "低收益风险稿（书面标记密度≤8/千字）默认原样退回不改写（同文件批量；--force-low-risk 可强制改写）；" +
  "上限 100 篇且合计 ≤20 万字，不接受 --api。" +
  "\n  --force-rewrite：长文强改档。解除低风险边界冻结与「内容几乎未改、句号净增」回退；" +
  "截断/复读/语言漂移等硬退化仍会回退。用于 6 万字以上论文、报告默认改动率过低时。" +
  "\n  --audit-structure：篇章结构审计。**不落盘、不改一个字**，只报骨架问题：" +
  "标题承诺没兑现（说三个方法只写了一个）、论点后置（结论落在 60% 之后）、首尾复述、" +
  "小标题过密、无人称解说腔、编号步骤化、段落长度过于均匀。判据全是可数特征，" +
  "同一份稿子跑一百次报告逐字相同；不调模型、不联网。有 high 项退出码 2，否则 0。" +
  "配 --against 则把外部改写稿也审一遍（对比用），不参与改写。" +
  "**只报告，不自动改结构**——动段落顺序会破「不新增事实」的构造性保证，那一步留给人。" +
  "\n  --audit-claims：声明层审计。**不落盘、不改一个字**，只报模糊归因/假共识、无证据拔高、" +
  "开头复述、结尾升华、模型残留/占位符、假平衡、体裁/读者失配；每条都带「保护条件」。" +
  "配 --against <改写稿> 可检查引用标记丢失/新增/漂移，以及完成状态/范围/义务/限定词的证据强度翻转、「才…」结论的肯定/否定反转。有 high 项退出码 2。" +
  "\n  --intensity auto：按改前诊断逐篇选快速/标准/严格（只影响本地改写力度，不会自动开 LLM 或加钱）。" +
  "\n  --genre 显式指定体裁（main / narrative / dialogue / humanHand）；不传仍自动判定，自动判错时用它纠正。" +
  "\n  --style academic 时「无人称解说腔」降为 low（学术写作里「我们」本就合法），其余判据一视同仁。";

function parseArgs(argv: string[]): Args {
  const args: Args = {
    input: "",
    out: "",
    intensity: 0.6,
    autoIntensity: false,
    llmAuto: false,
    enhancement: false,
    style: "plain",
    variant: "none",
    academicCheck: false,
    auditStructure: false,
    claimAudit: false,
    metrics: false,
    longCheck: false,
    sentenceReview: false,
    plainWriting: false,
    interview: false,
    notes: "",
    answersFile: "",
    batchJson: false,
    against: "",
    styleExplicit: false,
    suffix: ".humanized",
    seed: 20260905,
    api: false,
    baseUrl: "",
    model: "",
    apiKey: "",
    judgeModel: "",
    altModel: "",
    deep: true,
    contest: 1,
    priorityPreamble: false,
    maxCalls: 0,
    maxWait: 0,
    llmTimeout: 0,
    reasoningEffort: "",
    reasoningEffortFormat: "nested",
    disableThinking: false,
    target: 0,
    strict: false,
    structural: false,
    longAggressive: false,
    sentenceBoundary: undefined,
    editScope: "structural",
    skipLowRisk: true,
    persona: "default",
    report: "",
    voiceSamplePath: "",
    profilePath: "",
    profileVoiceSample: "",
    pinFile: "",
    docxInplace: false,
    pptxInplace: false,
    outFormat: "follow",
    explain: false,
    recursive: false,
    jobs: 1,
    dryRun: false,
    diagnose: false,
    diagnoseJson: false,
    stdin: false,
    help: false,
    version: false,
    detectOnly: false,
    detectors: [],
    detectorUrl: "",
    detectorKey: "",
    detectorPath: "score",
    detectorScale: "0-100",
  };
  const rawA = argv.slice(2);
  // v0.9.95：首个位置参数为 batch 时切到批量子命令（JSON 进 / JSON 出），其余参数照常解析。
  const isBatch = rawA[0] === "batch";
  const a = isBatch ? rawA.slice(1) : rawA;
  args.batchJson = isBatch;
  // v0.9.40：--help / -h 在最前面拦截。此前它落进 default 分支 →「未知参数」+ 退出码 1，
  // 而 --help 恰是命令行工具的第一个动作（也是 npm 分发后别人的第一印象）。
  // 这里只置位不做输出：parseArgs 是纯函数（scripts-logic.test.ts 的 vm 沙箱里没有
  // process 的 argv/stdin 可依赖），打印统一交给 main。
  if (a.includes("--help") || a.includes("-h")) {
    args.help = true;
    return args;
  }
  // v0.9.93：--version / -v 同理。只在 help 之后判，两个都给以 --help 为准（信息量更大）。
  // 同样只置位不输出：版本号的读取涉及 fs，留在 main 里，parseArgs 保持纯函数。
  if (a.includes("--version") || a.includes("-v")) {
    args.version = true;
    return args;
  }
  // v0.9.38：stdin 管道模式。输入参数给 `-`（Unix 惯例）或**没有任何位置参数**时置位
  // stdin，正文从 fd 0 读、结果写 stdout、诊断走 stderr（`ai-humanizer - < 稿.txt > 去味.txt`）。
  // 位置参数要「剥掉选项」才能定位：选项可以占首位（`--seed 42` 无路径也是合法管道用法），
  // 所以第一遍扫出输入 token 的下标，第二遍再解析选项（跳过该下标）。
  // 省略参数时**不能在这里判 TTY**——parseArgs 是纯函数（scripts-logic.test.ts 的 vm 沙箱里
  // 没有 process.stdin），交互终端下的「用法+退出」交给 main 补判。
  const VALUED_OPTS = new Set([
    "--out",
    "--intensity",
    "--style",
    "--genre",
    "--variant",
    "--against",
    "--suffix",
    "--seed",
    "--base-url",
    "--model",
    "--api-key",
    "--judge-model",
    "--alt-model",
    "--contest",
    "--max-calls",
    "--max-wait",
    "--llm-timeout",
    "--reasoning-effort",
    "--reasoning-format",
    "--persona",
    "--report",
    "--voice-sample",
    "--profile",
    "--pin",
    "--out-format",
    "--jobs",
    "--restore",
    // v0.9.98：补上 9 个此前漏列的带值选项（BUG-01/02）。缺一个就会让它的取值
    // 被第一遍位置参数扫描当成输入路径：`cat 稿 | --apply-only 1,3` 报「读不到 1,3」、
    // `--notes 笔记.txt --api` 把草稿悄悄换成笔记文件本身、选项在前时路径被当未知参数。
    "--answers",
    "--apply-only",
    "--detector-key",
    "--detector-path",
    "--detector-scale",
    "--detector-url",
    "--notes",
    "--sentence-boundary",
    "--target",
  ]);
  let inputIdx = -1;
  for (let i = 0; i < a.length; i++) {
    const t = a[i];
    if (t === "-") {
      inputIdx = i; // 显式 stdin
      break;
    }
    if (t.startsWith("-") && t !== "") {
      if (t.startsWith("--") && VALUED_OPTS.has(t)) i++; // 带值选项：连它的值一起跳过
      continue;
    }
    inputIdx = i; // 第一个位置参数（空串也落这里，下面按原行为打法）
    break;
  }
  if (inputIdx === -1 || a[inputIdx] === "-") {
    args.input = "-";
    args.stdin = true;
  } else if (a[inputIdx] === "") {
    console.error(USAGE);
    process.exit(1);
  } else {
    args.input = a[inputIdx];
  }
  const num = (v: string | undefined, d: number) => {
    const n = parseFloat(v ?? "");
    return Number.isFinite(n) ? n : d;
  };
  for (let i = 0; i < a.length; i++) {
    if (i === inputIdx) continue; // 输入路径已在上面定走，不当选项解析
    switch (a[i]) {
      case "--out":
        args.out = a[++i] ?? "";
        break;
      case "--intensity": {
        // v0.9.98：非数字不再静默回退 0.6（BUG-05）——越界仍按 0~1 夹取，非数字给一句警告。
        // v0.9.103：auto = 按改前诊断逐篇选档；只影响本地力度，不会自动开 LLM。
        const rawIntensity = a[++i];
        if (rawIntensity?.trim().toLowerCase() === "auto") {
          args.autoIntensity = true;
          args.intensity = 0.6;
          break;
        }
        const parsedIntensity = parseFloat(rawIntensity ?? "");
        args.autoIntensity = false;
        if (
          rawIntensity !== undefined &&
          rawIntensity.trim() !== "" &&
          !Number.isFinite(parsedIntensity)
        ) {
          console.error(`   ⚠ --intensity 收到非数字「${rawIntensity}」，已按默认 0.6 处理`);
        }
        args.intensity = Math.max(
          0,
          Math.min(1, Number.isFinite(parsedIntensity) ? parsedIntensity : 0.6),
        );
        break;
      }
      case "--enhancement":
        args.enhancement = true;
        break;
      case "--style":
        args.style = (a[++i] as Args["style"]) || "plain";
        args.styleExplicit = true;
        break;
      case "--genre": {
        const g = a[++i];
        if (!g || !["main", "narrative", "dialogue", "humanHand"].includes(g)) {
          console.error("--genre 只能是 main / narrative / dialogue / humanHand");
          process.exit(2);
        }
        args.genre = g as Args["genre"];
        break;
      }
      case "--academic-check":
        args.academicCheck = true;
        break;
      case "--audit-structure":
        args.auditStructure = true;
        break;
      case "--audit-claims":
        args.claimAudit = true;
        break;
      case "--metrics":
        args.metrics = true;
        break;
      case "--diagnose":
        args.diagnose = true;
        break;
      case "--diagnose-json":
        args.diagnose = true;
        args.diagnoseJson = true;
        break;
      case "--long-check":
        args.longCheck = true;
        break;
      case "--sentence-review":
        args.sentenceReview = true;
        break;
      case "--plain-writing":
        args.plainWriting = true;
        break;
      case "--interview":
        args.interview = true;
        break;
      case "--notes":
        args.notes = a[++i] ?? "";
        if (!args.notes) {
          console.error("✗ --notes 需要一个作者材料文件路径");
          process.exit(1);
        }
        break;
      case "--answers":
        args.answersFile = a[++i] ?? "";
        if (!args.answersFile) {
          console.error("✗ --answers 需要一个 JSON 文件路径");
          process.exit(1);
        }
        break;
      case "--restore": {
        const spec = a[++i] ?? "";
        const parsed = parseIndexList(spec);
        if (!parsed.indexes.length) {
          console.error(`✗ --restore 需要改动组编号，例如 --restore 1,3,5 或 2-4；收到「${spec}」`);
          process.exit(1);
        }
        if (parsed.invalid.length) {
          console.error(`   ⚠ 忽略无法解析的片段：${parsed.invalid.join("、")}`);
        }
        args.restore = parsed.indexes;
        break;
      }
      case "--against":
        args.against = a[++i] ?? "";
        break;
      case "--variant": {
        const v = (a[++i] ?? "").trim();
        if (v !== "none" && v !== "zh-TW") {
          console.error(`--variant 只认 none 或 zh-TW，收到：${v}\n${USAGE}`);
          process.exit(1);
        }
        args.variant = v;
        break;
      }
      case "--suffix":
        args.suffix = a[++i] ?? ".humanized";
        break;
      case "--seed":
        args.seed = Math.floor(num(a[++i], 20260905));
        break;
      case "--api":
        args.api = true;
        break;
      case "--base-url":
        args.baseUrl = a[++i] ?? "";
        break;
      case "--model":
        args.model = a[++i] ?? "";
        break;
      case "--api-key":
        args.apiKey = a[++i] ?? "";
        break;
      case "--judge-model":
        args.judgeModel = a[++i] ?? "";
        break;
      case "--alt-model":
        args.altModel = a[++i] ?? "";
        break;
      case "--no-deep":
        args.deep = false;
        break;
      case "--contest":
        args.contest = Math.max(1, Math.floor(num(a[++i], 1)));
        break;
      case "--max-calls":
        args.maxCalls = Math.max(0, Math.floor(num(a[++i], 0)));
        break;
      case "--max-wait":
        args.maxWait = Math.max(0, Math.floor(num(a[++i], 0)));
        break;
      case "--llm-timeout":
        // 0 = 不覆盖（沿用 90 秒）；上限由 resolveRequestTimeoutMs 统一钳到 600 秒
        args.llmTimeout = Math.max(0, Math.floor(num(a[++i], 0)));
        break;
      case "--reasoning-effort": {
        const v = (a[++i] ?? "").trim();
        args.reasoningEffort = ["low", "medium", "high", "max", "x-high"].includes(v) ? v : "";
        break;
      }
      case "--reasoning-format":
        args.reasoningEffortFormat = a[++i] === "top-level" ? "top-level" : "nested";
        break;
      case "--no-think":
        args.disableThinking = true;
        break;
      case "--target":
        // 1~100：0 与负数留给"不设、走默认"，>100 等于永不达标之外的反效果
        args.target = Math.max(0, Math.min(100, Math.floor(num(a[++i], 0))));
        break;
      case "--strict":
        args.strict = true;
        break;
      case "--llm-auto":
        args.llmAuto = true;
        break;
      case "--structural":
        args.structural = true;
        break;
      case "--long-aggressive":
        args.longAggressive = true;
        break;
      case "--preserve-sentences":
        args.sentenceBoundary = "preserve";
        break;
      case "--sentence-boundary": {
        const value = a[++i] ?? "";
        if (value !== "legacy" && value !== "preserve") {
          console.error(`--sentence-boundary 只接受 legacy | preserve，收到 "${value}"\n${USAGE}`);
          process.exit(1);
        }
        args.sentenceBoundary = value;
        break;
      }
      case "--edit-scope": {
        const value = a[++i] ?? "";
        if (value !== "structural" && value !== "bounded" && value !== "in-place") {
          console.error(
            `--edit-scope 只接受 structural | bounded | in-place，收到 "${value}"\n${USAGE}`,
          );
          process.exit(1);
        }
        args.editScope = value;
        break;
      }
      case "--priority-preamble":
        // 2026-12-19 竞品吸收：约束优先级总纲前置（默认关）
        args.priorityPreamble = true;
        break;
      case "--skip-low-risk":
        args.skipLowRisk = true;
        break;
      case "--force-low-risk":
        // v0.9.90：恢复旧默认——强制改写低收益稿（默认已改为跳过）
        args.skipLowRisk = false;
        break;
      case "--force-rewrite":
        // v0.9.99：长文强改档，解除低风险冻结与低改动/标点膨胀回退
        args.forceRewrite = true;
        break;
      case "--persona":
        args.persona = a[++i] || "default";
        break;
      case "--report":
        args.report = a[++i] ?? "";
        break;
      case "--gate": {
        const v = Number(a[++i]);
        if (!Number.isFinite(v) || v < 0 || v > 100) {
          console.error(`--gate 只接受 0~100 的数字，收到 "${a[i] ?? ""}"\n${USAGE}`);
          process.exit(1);
        }
        args.gate = v;
        break;
      }
      case "--voice-sample":
        args.voiceSamplePath = a[++i] ?? "";
        break;
      case "--profile":
        args.profilePath = a[++i] ?? "";
        break;
      case "--pin":
        args.pinFile = a[++i] ?? "";
        break;
      case "--docx-inplace":
        args.docxInplace = true;
        break;
      case "--pptx-inplace":
        args.pptxInplace = true;
        break;
      case "--out-format": {
        const v = (a[++i] ?? "").toLowerCase();
        if (v === "follow" || v === "txt" || v === "docx") args.outFormat = v;
        else {
          console.error(`--out-format 只接受 follow | txt | docx，收到 "${v}"\n${USAGE}`);
          process.exit(1);
        }
        break;
      }
      case "--explain":
        args.explain = true;
        break;
      case "--recursive":
        args.recursive = true;
        break;
      case "--jobs":
        args.jobs = Math.max(1, Math.floor(num(a[++i], 1)));
        // v0.9.90：本地 GLM 网关（OFM 中继）并发硬上限 3，超了易触发 key 池 502/429。
        // 只警告不拦截——其他网关（SenseNova 等）并发更高没问题。
        if (args.jobs > 3) {
          console.error(
            "   ⚠ --jobs > 3：本地 GLM 网关并发上限为 3，超过易触发 502/429 限流；已照常执行，失败请调低。",
          );
        }
        break;
      case "--dry-run":
        args.dryRun = true;
        break;
      case "--detect-only":
        args.detectOnly = true;
        break;
      case "--apply-only": {
        const spec = a[++i] ?? "";
        const parsed = parseIndexList(spec);
        if (!parsed.indexes.length) {
          console.error(
            `✗ --apply-only 需要句子编号，例如 --apply-only 1,3,5 或 2-4；收到「${spec}」`,
          );
          process.exit(1);
        }
        if (parsed.invalid.length) {
          console.error(`   ⚠ 忽略无法解析的片段：${parsed.invalid.join("、")}`);
        }
        args.applyOnly = parsed.indexes;
        break;
      }
      /* ---- v0.9.66 外部检测器（v0.9.71：--detector-url 可重复，多档横向对比） ---- */
      case "--detector-url": {
        const url = a[++i] ?? "";
        args.detectorUrl = url; // 兼容单档：仍保留顶层字段（= 第一档）
        args.detectors.push({ url, key: "", path: "score", scale: "0-100" });
        break;
      }
      case "--detector-key": {
        const key = a[++i] ?? "";
        args.detectorKey = key;
        // 作用在**最近一档**上；还没有任何档就先记到顶层（后面的 --detector-url 会带上它）
        const last = args.detectors[args.detectors.length - 1];
        if (last) last.key = key;
        break;
      }
      case "--detector-path": {
        const p = a[++i] || "score";
        args.detectorPath = p;
        const last = args.detectors[args.detectors.length - 1];
        if (last) last.path = p;
        break;
      }
      case "--detector-scale": {
        const s = (a[++i] ?? "").trim();
        if (s !== "0-100" && s !== "0-1") {
          console.error(`--detector-scale 只认 0-100 或 0-1，收到：${s}\n${USAGE}`);
          process.exit(2);
        }
        args.detectorScale = s;
        const last = args.detectors[args.detectors.length - 1];
        if (last) last.scale = s;
        break;
      }
      default:
        console.error(`未知参数: ${a[i]}\n${USAGE}`);
        process.exit(1);
    }
  }
  if (!args.out) {
    // 单文件时默认输出到它所在目录；目录时输出到它自身（沿用既有行为，只把判定从 .txt 放宽）。
    // stdin 模式的 out 无意义（单篇不落盘），main 会提前返回，这里给个占位即可。
    args.out = isSupportedInput(args.input) ? path.dirname(args.input) : args.input;
  }
  return args;
}

/**
 * 项目级偏好：显式 --profile 优先；否则自动找 cwd/.quaiwei.md。
 * 只注入 term-protect 与 LLM 声线样本，不改变默认强度/文风/规则。
 */
function applyProjectProfile(args: Args): void {
  const explicit = args.profilePath.trim();
  const file = explicit
    ? path.resolve(explicit)
    : path.resolve(process.cwd(), PROJECT_PROFILE_FILE);
  if (!explicit && !fs.existsSync(file)) return;
  if (!fs.existsSync(file)) {
    console.error(`✗ 项目偏好文件不存在：${file}`);
    process.exit(2);
  }
  let profile: ReturnType<typeof parseProjectProfile>;
  try {
    profile = parseProjectProfile(fs.readFileSync(file, "utf-8"));
  } catch (e) {
    console.error(`✗ 读项目偏好失败（${file}）：${e instanceof Error ? e.message : String(e)}`);
    process.exit(2);
  }
  if (profile.terms.length) setProtectedTerms(profile.terms);
  if (profile.voiceSample) args.profileVoiceSample = profile.voiceSample;
  if (explicit || profile.terms.length || profile.voiceSample) {
    const bits = [
      profile.terms.length ? `术语 ${profile.terms.length} 个` : "",
      profile.voiceSample ? `声线样本 ${profile.voiceSample.length} 字` : "",
    ].filter(Boolean);
    console.error(
      `ⓘ 项目偏好：${path.basename(file)}${bits.length ? `（${bits.join(" / ")}）` : ""}`,
    );
  }
}

/** 组装 ApiConfig：只覆盖用户显式给过的字段，其余沿用 DEFAULT_API */
function buildApiConfig(args: Args): ApiConfig {
  const keys =
    args.apiKey ||
    process.env.QUAIWEI_API_KEY ||
    process.env.OPENAI_API_KEY ||
    loadPresetKeys().join("\n");
  const cfg: ApiConfig = {
    ...DEFAULT_API,
    enabled: true,
    deepMode: args.deep,
    apiKey: keys,
    apiKeys: keys, // Key 池：429/401 自动切下一个（与 apiKey 合并去重）
    strictFidelity: args.strict,
    contestSamples: args.contest,
    priorityPreamble: args.priorityPreamble,
    maxApiCalls: args.maxCalls,
    maxWaitSeconds: args.maxWait,
    style: args.style,
  };
  // 达标线：只覆盖用户显式给过的（0 = 沿用 DEEP_TARGET_SCORE），保持"不传即旧行为"
  if (args.target > 0) cfg.deepTargetScore = args.target;
  if (args.baseUrl) cfg.baseUrl = args.baseUrl;
  if (args.llmTimeout > 0) cfg.requestTimeoutMs = args.llmTimeout * 1000;
  if (args.reasoningEffort) {
    cfg.reasoningEffort = args.reasoningEffort as ApiConfig["reasoningEffort"];
    cfg.reasoningEffortFormat = args.reasoningEffortFormat;
  }
  if (args.disableThinking) cfg.disableThinking = true;
  if (args.longAggressive) cfg.aggressiveLongRewrite = true;
  if (args.model) cfg.model = args.model;
  if (args.judgeModel) cfg.judgeModel = args.judgeModel;
  if (args.altModel) cfg.altModel = args.altModel;
  if (args.persona === "default" || args.persona === "netgen" || args.persona === "classic") {
    cfg.persona = args.persona;
  }
  // v0.9.89：声口样本。读不到/过短不报错——按 DEFAULT_API 的空串走，追问都不做（与 UI 口径一致：
  // extractVoiceProfile 对 <100 可见字符返回 null，注入层自然跳过）。上限与 store 的 5000 对齐。
  if (args.voiceSamplePath) {
    try {
      cfg.voiceSample = fs.readFileSync(args.voiceSamplePath, "utf-8").slice(0, 5000);
    } catch {
      console.error(
        `✗ 读声口样本失败（--voice-sample ${args.voiceSamplePath}），本次不注入声线画像`,
      );
    }
  } else if (args.profileVoiceSample) {
    cfg.voiceSample = args.profileVoiceSample.slice(0, 5000);
  }
  return cfg;
}

/**
 * CLI 认的输入扩展名（.docx 自 v0.9.17；去味引擎只吃纯文本，富文本格式一律不保留）。
 *
 * 定义位置有讲究：`scripts/scripts-logic.test.ts` 会按字面量找起止点，把「USAGE 常量 →
 * 主函数」之间的源码切进 vm 沙箱跑纯函数测试，所以这里要用到的常量不能写在文件顶部
 * 那段（不进切片）。同理，本文件的注释里也别写出那两个定位用的字面量——否则切片
 * 会从注释中间开始或结束，esbuild 转译直接失败（v0.9.17 接线时踩到，现象是
 * `Expected 星斜杠 to terminate multi-line comment`）。
 *
 * 自指陷阱备忘：上一行报错原文里含「星号+斜杠」的块注释终止符，原样写进本注释
 * 会把这段 JSDoc 提前掐断——这正是 v0.9.17 接线卡住的根因（esbuild 报
 * Unterminated string literal），所以只能转述为「星斜杠」，后人别手痒改回原样。
 */
const INPUT_EXTS = [".txt", ".md", ".docx", ".pptx"] as const;
const INPUT_EXTS_LABEL = ".txt / .md / .docx / .pptx";

function isSupportedInput(f: string): boolean {
  const lower = f.toLowerCase();
  return INPUT_EXTS.some((e) => lower.endsWith(e));
}

/**
 * 收集待处理文件：.txt / .md / .docx。
 * （v0.9.17 前只认 .txt，名字也叫 collectTxtFiles——改名是因为它现在不止收 txt。）
 *
 * v0.9.32 返回 { files, skipped }：skipped 统计「已带输出后缀、按回环防护规则跳过」的个数，
 * 供 main 打印。回环防护只作用于**目录扫描**——单文件是用户显式指名的，照单全收。
 */
function collectInputFiles(
  input: string,
  opts: { recursive?: boolean; skipSuffix?: string } = {},
): { files: string[]; skipped: number } {
  const st = fs.statSync(input);
  if (st.isFile()) return { files: isSupportedInput(input) ? [input] : [], skipped: 0 };
  const files: string[] = [];
  let skipped = 0;
  const skip = (opts.skipSuffix ?? "").trim().toLowerCase();
  const walk = (dir: string) => {
    for (const f of fs.readdirSync(dir)) {
      if (f.startsWith(".")) continue; // 隐藏项一律不进批量（.git/.covtmp 这类）
      const p = path.join(dir, f);
      if (fs.statSync(p).isDirectory()) {
        if (opts.recursive) walk(p);
        continue;
      }
      if (!isSupportedInput(f)) continue;
      // 回环防护：*.humanized.txt 这类上一轮产物不再吃回去（--suffix 可自定义判定词）
      if (skip && INPUT_EXTS.some((e) => f.toLowerCase().endsWith(skip + e))) {
        skipped++;
        continue;
      }
      files.push(p);
    }
  };
  walk(input);
  return { files: files.sort(), skipped };
}

/**
 * CLI 直连误带同源代理前缀检测：UI/桌面版设置里的「/sensenova/v1」由 vite/Electron 代理
 * 剥掉 /sensenova 前缀后转发（rewrite: ^/sensenova → ""）。CLI 直连没有这层代理，
 * 带前缀的地址原样发出去会撞网关 404（{"code":5,"message":"NOT_FOUND"}，报错完全看不出
 * 是路径多了一段——v0.9.17 功能验收实测踩到）。
 *
 * 只判定绝对地址（http(s):// 开头）；相对路径由 main 里另一条「同源相对路径」拦截负责。
 * host 里的 sensenova 域名不受影响：token.sensenova.cn 中该词的前缀是点不是斜杠。
 * 用正则剥 host 而非 new URL——vm 沙箱（scripts-logic.test.ts 切片）没有注入 URL 全局。
 */
function baseUrlHasProxyPrefix(baseUrl: string): boolean {
  const m = /^[a-z][a-z0-9+.-]*:\/\/[^/]+(\/.*)?$/i.exec(baseUrl.trim());
  if (!m) return false;
  return /^\/sensenova(\/|$)/.test(m[1] ?? "");
}

/** v0.9.82：report 里的语体摘要只留 {index,label}，密度明细不进报告（要细节走 --explain 的思路，别把 JSON 撑肥） */
function briefRegister(r: RegisterReport): { index: number; label: string } {
  return { index: r.index, label: r.label };
}

interface FileReport {
  file: string;
  ms: number;
  charsIn: number;
  charsOut: number;
  detectBefore: number;
  detectAfter: number;
  /** v0.9.94 长文去模板验收指标：模板标记总数（报告前后对照，不替代本地代理分） */
  templateMarkersBefore?: number;
  templateMarkersAfter?: number;
  /** v0.9.95「主题：说明」冒号并列句数：词表标记清零后仍可能存在的结构性残留 */
  templateColonBefore?: number;
  templateColonAfter?: number;
  /** v0.9.94 长文段落级定向去模板：命中/改写段数 */
  longSelective?: {
    totalCandidates: number;
    hits: number;
    changed: number;
    skipped: string[];
    retried?: number;
    secondWaveHits?: number;
    secondWaveChanged?: number;
    aggressiveApplied?: boolean;
  };
  ok: boolean;
  error?: string;
  /** v0.9.32：产物落盘路径（并发/嵌套目录场景里 basename 不足以定位） */
  outPath?: string;
  /** 低收益风险（书面标记密度 formalPer1k≤8/千字，长度归一），与开关是否开启无关 */
  lowYieldRisk?: boolean;
  /** v0.9.84：仅 --skip-low-risk 生效时置位：低收益稿原样出稿（未改写） */
  skippedLowRisk?: boolean;
  /** v0.9.85：仅 --structural 时有意义——本轮是否真的发生了相邻句交换。
   *  守卫全过才为 true；没有可换对、或走 --api 深度模式（不接结构层）时为 false。 */
  structuralApplied?: boolean;
  /** 仅 --apply-only：实际改动了的句号（与痕迹地图同口径，1 起） */
  appliedSentences?: number[];
  /** 仅 --apply-only：选中但改写后与原句相同的句号 */
  skippedSentences?: number[];
  /* 以下仅 --api 模式有 */
  engine?: string;
  usedApi?: boolean;
  roundScores?: number[];
  note?: string;
  degrade?: string[];
  /** --contest n≥2 的 --api 单轮：各候选质检/评分与选中序号 */
  contest?: {
    picked: { index: number; qcPass: boolean; score: number | null };
    candidates: Array<{ index: number; qcPass: boolean; score: number | null }>;
  };
  /** v0.9.97 候选：双向事实锁（纯报告，不参与任何门禁；只在 --report 落盘） */
  factLock?: FactLockResult;
  /** v0.9.99：改写后质量门禁（改动率预算 + 退化检查；回退时正文=原文） */
  rewriteGate?: RewriteGateReport;
  /** v0.9.97 第九轮 编辑范围契约核验结果（bounded/in-place 越界时记录兜底方式） */
  editScope?: EditScopeReport;
  /* 仅 --explain 模式有 */
  explain?: ExplainItem[];
  /* v0.9.66：外部检测器（--detector-url）前后分。失败只记原因，不让整篇失败 */
  detectorBefore?: number | null;
  detectorAfter?: number | null;
  /* v0.9.82：语体指数（registerIndex，独立维度不并入代理分）。书面↔口语替换
   * 在 aiScore 上是实测盲区（2/21），这两处让批量报告能看到语体被往哪边推 */
  registerBefore?: { index: number; label: string };
  registerAfter?: { index: number; label: string };
  detectorError?: string;
  /** v0.9.71：多档检测器的逐档结果（单档时就是一条，与顶层字段同源） */
  detectorScores?: DetectorScoreRow[];
  /* v0.9.81：地区用词/标点校正（--variant zh-TW 时才有） */
  regional?: { variant: string; terms: RegionalHit[]; punctuation: number };
  /** v0.9.89：docx 原地编辑（--docx-inplace）逐篇结果 */
  docxInplace?: { paragraphs: number; skipped: number };
  /** v0.9.119：pptx 原地编辑（--pptx-inplace）逐篇结果 */
  pptxInplace?: { paragraphs: number; skipped: number; slides: number };
  /* v0.9.89：事实钉住（--pin）逐篇结果 */
  pins?: {
    requested: number;
    applied: number;
    unmatched: number;
    fallbackToOriginal: boolean;
    missingTokens: number[];
  };
  /** v0.9.90：pin 失败后是否做过低强度保真重试 */
  pinRetried?: boolean;
  /** 本地主引擎实际提交的切句点（按原因汇总；不含 LLM / apply-only）。 */
  boundaryCuts?: BoundarySummary;
}

/** 一档检测器的读数：失败时分数为 null、error 记原因 */
interface DetectorScoreRow {
  url: string;
  before: number | null;
  after: number | null;
  error?: string;
}

/** v0.9.32：report totals 的求和（对全部条目求和，含失败篇目——失败也是花了时间的） */
function sum0(reps: FileReport[], g: (r: FileReport) => number): number {
  return reps.reduce((s, r) => s + g(r), 0);
}

/** v0.9.32：简单 worker 池（--api 并发；本地引擎单线程不走这里） */
async function runPool<T>(
  items: T[],
  jobs: number,
  fn: (item: T, i: number) => Promise<void>,
): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(jobs, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

/**
 * v0.9.38：stdin 管道模式主流程。
 *
 * 边界（诚实声明）：
 *  · v0.9.95 起支持 LLM 通道（`--api`）：直接复用 runHumanize 同一条链路（单轮/深度、保真门禁、
 *    失败自动回退本地），配置校验与文件批量路径同一口径；不给 Key / 给相对 baseUrl 会立即报错退出。
 *  · v0.9.98：`--apply-only` 与 `--pin` 在 stdin 通道生效（此前只在文件批量路径接线，
 *    管道里会被静默忽略）；语义与文件模式对齐：`--apply-only` 纯本地、忽略 `--api`、优先于 `--pin`。
 *  · 编码：stdin 是 Node 已解码的 UTF-8 流，不走 readInputText 的
 *    BOM/UTF-16/GBK 探测（那是文件路径场景的能力）。
 *  · 输出分工：**正文一律 stdout、诊断一律 stderr**，`> 重定向` 不会把进度行混进产物。
 *  · --report/--suffix/--out-format 在 stdin 模式无意义（单篇不落盘），忽略。
 */
/**
 * CLI 门禁：只比较本地 detectAI（趋势分），不冒充外部检测器。
 * 超过阈值只置退出码 1，不改写、不落盘、不中断已完成的批次。
 */
function applyGate(score: number, label: string, gate: number): boolean {
  if (score <= gate) return true;
  console.error(`✗ 门禁未过：${label} detectAI ${score} > --gate ${gate}`);
  process.exitCode = 1;
  return false;
}

/** --intensity auto：按当前这一篇的改前诊断选强度；显式数值原样返回。 */
function pickIntensity(args: Args, text: string): number {
  return args.autoIntensity ? routeIntensity(text).intensity : args.intensity;
}

/** --llm-auto：按当前这篇的诊断覆盖 LLM 预算；不自动开启 API，只在 cfg 存在时调用。 */
function withAutoLlmBudget(cfg: ApiConfig, args: Args, text: string): ApiConfig {
  if (!args.llmAuto) return cfg;
  const budget = planLlmBudget(routeIntensity(text).tier);
  return {
    ...cfg,
    autoLlmBudget: true,
    deepMode: budget.deepMode,
    strictFidelity: budget.strictFidelity,
    maxApiCalls: budget.maxApiCalls,
    maxWaitSeconds: budget.maxWaitSeconds,
    contestSamples: 1,
  };
}

async function runStdinMode(args: Args): Promise<void> {
  let raw: string;
  try {
    raw = fs.readFileSync(0, "utf8");
  } catch (e) {
    console.error(
      `✗ 读标准输入失败：${(e as Error).message}\n  用法示例：cat 稿.txt | ai-humanizer -`,
    );
    process.exit(1);
  }
  if (!raw.trim()) {
    console.error("✗ 标准输入为空（用法示例：cat 稿.txt | ai-humanizer -）");
    process.exit(1);
  }
  const runIntensity = pickIntensity(args, raw);
  if (args.autoIntensity) {
    const route = routeIntensity(raw);
    console.error(`   ⓘ 自动选档：${route.tierLabel}（${route.intensity}，${route.actionLabel}）`);
  }
  // v0.9.98：--pin 在 stdin 模式生效（BUG-04）。诊断走 stderr，正文 stdout 不被污染。
  // 读不到/格式错与文件模式同一口径：报错退出，绝不静默忽略（用户以为钉住了其实没有）。
  let pinLines: string[] = [];
  if (args.pinFile) {
    try {
      const parsed = parsePinFile(fs.readFileSync(args.pinFile, "utf-8"));
      pinLines = parsed.pins;
      if (parsed.skipped.length)
        console.error(
          `   ⓘ 事实钉住清单：跳过 ${parsed.skipped.length} 行（空行/注释/过短/超上限）`,
        );
      console.error(`   ⓘ 事实钉住：本稿尝试保留 ${pinLines.length} 段原文片段`);
    } catch (e) {
      console.error(`✗ 读事实钉住清单失败（--pin ${args.pinFile}）：${(e as Error).message}`);
      process.exit(1);
    }
  }
  // v0.9.98：--apply-only 在 stdin 模式生效（BUG-03）。此前 runStdinMode 不读 args.applyOnly，
  // `cat 稿 | ai-humanizer --apply-only 1,3` 静默变成整篇改写——用户以为只改点名句。
  // 与文件模式对齐：只动点名句、其余逐字不动；纯本地、忽略 --api；与 --pin 同用以本参数为准。
  if (args.applyOnly?.length && !args.detectOnly) {
    if (args.api) console.error("   ⓘ --apply-only 为纯本地逐句改写，已忽略 --api");
    if (args.pinFile)
      console.error(
        "   ⓘ --apply-only 与 --pin 同用：以 --apply-only 为准（逐句改写不经过钉住层）",
      );
    const t0 = Date.now();
    const before = detectAI(raw).probability;
    const lowYield = isLowYieldRisk(raw);
    const skip = lowYield && args.skipLowRisk;
    let out: string;
    if (skip) {
      out = raw;
    } else {
      const ar = applySelectedSentences(raw, args.applyOnly, {
        intensity: runIntensity,
        seed: args.seed,
        style: args.style,
        enhancementMode: args.enhancement,
      });
      if (ar.outOfRange.length && !ar.applied.length && !ar.skipped.length) {
        console.error(
          `✗ --apply-only 编号全部越界（${ar.outOfRange.join(",")}），本文共 ${ar.totalSentences} 句；未改动`,
        );
        process.exit(1);
      }
      out = ar.text;
      if (args.variant !== "none") {
        const regional = applyRegionalVariant(out, args.variant);
        out = regional.text;
        console.error(`ⓘ 地区校正（${args.variant}）：${formatRegionalSummary(regional)}`);
      }
      console.error(
        `   ⓘ 按编号改写：改动 ${ar.applied.length} 句` +
          (ar.skipped.length ? ` · 无变化 ${ar.skipped.length} 句` : "") +
          (ar.outOfRange.length
            ? ` · 编号越界 ${ar.outOfRange.join(",")}（共 ${ar.totalSentences} 句）`
            : ""),
      );
    }
    process.stdout.write(out.endsWith("\n") ? out : `${out}\n`);
    const after = detectAI(out).probability;
    console.error(
      `✅ stdin：${before}→${after}（${Date.now() - t0}ms，${raw.length}→${out.length} 字）`,
    );
    if (args.gate !== undefined) applyGate(after, "stdin", args.gate);
    if (skip) {
      console.error(`⏭ 低收益风险：原样输出，未改写（默认保护；--force-low-risk 可强制改写）`);
    } else if (lowYield) {
      console.error(
        `ⓘ 低收益风险：书面标记密度≤${LOW_YIELD_FORMAL_PER_1K}/千字，规则引擎主要只能动断句和用词，建议先与原文对比再决定要不要用`,
      );
    }
    if (args.explain) {
      const items = explainChanges(raw, out);
      console.error(
        formatExplain(items)
          .split("\n")
          .map((l) => `   ${l}`)
          .join("\n"),
      );
    }
    return;
  }
  if (args.api) {
    const cfg = buildApiConfig(args);
    if (/^\//.test(cfg.baseUrl)) {
      console.error(
        `✗ baseUrl "${cfg.baseUrl}" 是同源相对路径，CLI 无代理无法使用。\n` +
          `  请填完整地址，例如 --base-url https://token.sensenova.cn/v1`,
      );
      process.exit(1);
    }
    if (baseUrlHasProxyPrefix(cfg.baseUrl)) {
      console.error(
        `✗ baseUrl "${cfg.baseUrl}" 带着同源代理前缀 /sensenova——CLI 直连没有代理，` +
          `请去掉前缀，例如 --base-url https://token.sensenova.cn/v1`,
      );
      process.exit(1);
    }
    if (!cfg.apiKey.trim()) {
      console.error(
        "✗ 未拿到 API Key。可用方式：--api-key / 环境变量 QUAIWEI_API_KEY / OPENAI_API_KEY / " +
          "SENSENOVA_KEYS / scripts/.sensenova-keys",
      );
      process.exit(1);
    }
    const t0 = Date.now();
    const callCfg = withAutoLlmBudget(cfg, args, raw);
    if (args.llmAuto) {
      console.error(
        `   ⓘ LLM 自动预算：deep=${callCfg.deepMode ? "开" : "关"} · 调用 ≤${callCfg.maxApiCalls} 次 · 等待 ≤${callCfg.maxWaitSeconds}s`,
      );
    }
    const before = detectAI(raw).probability;
    // v0.9.98：--pin 与自动结构钉住走同一套占位符保真（与文件批量 --api 路径一致）
    const effectivePins = [...new Set([...pinLines, ...autoStructurePins(raw)])];
    const prep = effectivePins.length
      ? preparePins(raw, effectivePins, true)
      : { text: raw, pins: [] as string[], unmatched: [] as string[] };
    const r = await runHumanize(
      prep.text,
      runIntensity,
      callCfg,
      undefined,
      args.enhancement,
      args.genre,
    );
    let out = args.variant === "none" ? r.text : applyRegionalVariant(r.text, args.variant).text;
    if (prep.pins.length) {
      const rr = await restorePinsWithRetry(out, prep.pins, true, async () => {
        const r2 = await runHumanize(
          prep.text,
          Math.min(runIntensity, 0.4),
          callCfg,
          undefined,
          args.enhancement,
          args.genre,
        );
        return r2.text;
      });
      if (rr.retried) console.error(`   ↻ 钉住内容没保住，低强度重试一次`);
      if (rr.missing.length) {
        out = raw;
        console.error(`   ⚠ ${rr.missing.length} 段钉住内容没保住（含重试），整篇回退原文`);
      } else {
        out = rr.out;
      }
    }
    process.stdout.write(out.endsWith("\n") ? out : `${out}\n`);
    const after = detectAI(out).probability;
    console.error(
      `✅ stdin LLM 通道：engine=${r.engine} usedApi=${r.usedApi} ｜ 检测分（detectAI）${before}→${after}` +
        `（${Date.now() - t0}ms，${raw.length}→${out.length} 字）`,
    );
    if (args.gate !== undefined) applyGate(after, "stdin", args.gate);
    if (r.note) console.error(`ⓘ ${r.note}`);
    for (const d of r.degrade) console.error(`⚠ ${d}`);
    if (r.roundScores.length) console.error(`ⓘ 轮次分：${r.roundScores.join(" → ")}`);
    return;
  }
  // v0.9.52：审题模式优先。stdin 只要痕迹地图——不做改写、不消耗额度、不改一个字
  if (args.detectOnly) {
    const review = reviewText(raw);
    process.stdout.write(`${formatReview(review)}\n`);
    if (args.gate !== undefined) applyGate(review.probability, "stdin 审题", args.gate);
    return;
  }

  const t0 = Date.now();
  const before = detectAI(raw).probability;
  // v0.9.90：低收益风险默认原样输出（--force-low-risk 才强制改写）。判据与批量路径共用同一入口。
  const stdinAdvice = adviceFor(raw, aiScore(raw).score);
  const stdinLowYield = isLowYieldRisk(raw);
  const stdinSkip = stdinLowYield && args.skipLowRisk;
  // v0.9.98：--pin（本地路径）——命中片段先换成私用区占位符再送进改写层，产出后还原；
  // 任何一段没保住（本地不重试）→ 整篇回退原文，与文件批量口径一致。
  const prep =
    !stdinSkip && pinLines.length
      ? preparePins(raw, pinLines, false)
      : { text: raw, pins: [] as string[], unmatched: [] as string[] };
  let stdinGate: RewriteGateReport | undefined;
  const out0 = stdinSkip
    ? raw
    : humanize(prep.text, {
        intensity: runIntensity,
        seed: args.seed,
        enhancementMode: args.enhancement,
        style: args.style,
        genre: args.genre,
        structural: args.structural,
        sentenceBoundary: args.sentenceBoundary,
        editScope: args.editScope,
        force: args.forceRewrite,
        allowPunctuationOnly: !args.skipLowRisk,
        onRewriteGate: (g) => {
          stdinGate = g;
        },
      });
  // v0.9.81：地区校正只在这条分支显式给了 --variant 才跑，默认路径逐字不变
  // v0.9.84：跳过改写时连地区校正也不跑，保证 stdout 与输入逐字一致
  const regional =
    stdinSkip || args.variant === "none" ? undefined : applyRegionalVariant(out0, args.variant);
  let out = regional ? regional.text : out0;
  if (regional) console.error(`ⓘ 地区校正（${args.variant}）：${formatRegionalSummary(regional)}`);
  if (!stdinSkip && prep.pins.length) {
    const rr = await restorePinsWithRetry(out, prep.pins, false, null);
    if (rr.missing.length) {
      out = raw;
      console.error(`   ⚠ ${rr.missing.length} 段钉住内容没保住，整篇回退原文`);
    } else {
      out = rr.out;
    }
  }
  // 正文：stdout（保留引擎产出的换行结构，末尾补一个换方便终端查看）
  process.stdout.write(out.endsWith("\n") ? out : `${out}\n`);
  // 诊断：stderr
  const after = detectAI(out).probability;
  console.error(
    `✅ stdin：${before}→${after}（${Date.now() - t0}ms，${raw.length}→${out.length} 字）`,
  );
  if (args.gate !== undefined) applyGate(after, "stdin", args.gate);
  if (stdinGate && (stdinGate.action === "rollback" || stdinGate.action === "review")) {
    console.error(
      `质量门禁：${formatRewriteGate(stdinGate)} · ${stdinGate.reasons.join("；") || stdinGate.change.reason}`,
    );
  }
  if (stdinSkip) {
    console.error(`⏭ 低收益风险：原样输出，未改写（默认保护；--force-low-risk 可强制改写）`);
  } else {
    if (stdinAdvice.code !== "ok") console.error(`ⓘ ${stdinAdvice.message}`);
    if (stdinLowYield)
      console.error(
        `ⓘ 低收益风险：书面标记密度≤${LOW_YIELD_FORMAL_PER_1K}/千字，规则引擎主要只能动断句和用词，建议先与原文对比再决定要不要用`,
      );
  }
  if (args.explain) {
    const items = explainChanges(raw, out);
    console.error(
      formatExplain(items)
        .split("\n")
        .map((l) => `   ${l}`)
        .join("\n"),
    );
  }
}

/**
 * v0.9.81：学术自检。**不落盘**，只打一份带判定的报告。
 *
 * 退出码是给脚本用的：0 = READY，2 = NOT READY（有阻断项）。1 留给"根本没法跑"（输入缺失/为空）。
 * 判定逻辑全在 `src/engine/academic-check.ts`，这里只负责读输入、跑一遍去味、把报告打出去。
 */
async function runAcademicCheck(args: Args): Promise<void> {
  let raw: string;
  try {
    raw = args.stdin ? fs.readFileSync(0, "utf8") : await readInputText(args.input);
  } catch (e) {
    console.error(`✗ 读输入失败：${(e as Error).message}`);
    process.exitCode = 1;
    return;
  }
  if (!raw.trim()) {
    console.error("✗ 输入为空（学术自检需要一篇有内容的稿子）");
    process.exitCode = 1;
    return;
  }

  let candidate: string;
  let mode: string | undefined;

  if (args.against) {
    /**
     * v0.9.81：对比模式。审的是**别人改过的稿**（LLM 深度模式产出、外部改写、合作者改的版本），
     * 引擎不参与——这条路径才最容易真的丢数字、丢引用，也是 `academicAudit` 唯一能判出
     * NOT READY 的实战场（本地引擎自己的产出在 180 组探测里一次都没触发阻断项）。
     */
    try {
      candidate = await readInputText(args.against);
    } catch (e) {
      console.error(`✗ 读对比稿失败（--against）：${(e as Error).message}`);
      process.exitCode = 1;
      return;
    }
    if (!candidate.trim()) {
      console.error(`✗ 对比稿为空：${args.against}`);
      process.exitCode = 1;
      return;
    }
    mode = `外部改写稿 vs 原文（引擎未参与）：${path.basename(args.against)} 对标 ${args.stdin ? "stdin" : path.basename(args.input)}`;
  } else {
    // 学术稿默认按 academic 跑；用户显式给了 --style 就尊重他
    const style = args.styleExplicit ? args.style : "academic";
    candidate = humanize(raw, {
      intensity: args.intensity,
      seed: args.seed,
      enhancementMode: args.enhancement,
      style,
      genre: args.genre,
      structural: args.structural,
      force: args.forceRewrite,
    });
  }

  const audit = academicAudit(raw, candidate);
  process.stdout.write(
    `${formatAcademicReport(audit, { style: args.style, intensity: args.intensity, mode })}\n`,
  );
  console.error(
    audit.verdict === "blocked"
      ? `✗ NOT READY：${audit.blockers.length} 个阻断项（退出码 2）`
      : "✅ READY：机器没看见阻断项（退出码 0）",
  );
  process.exitCode = audit.verdict === "blocked" ? 2 : 0;
}

/**
 * v0.9.84：篇章结构审计。**不落盘、不改一个字**，只打「骨架像不像 AI」的清单。
 *
 * 与 `--detect-only` 的分工：后者看**词句**（哪句像 AI、命中哪条规则），
 * 这里看**篇章**（标题承诺兑没兑现、论点在第几段、首尾是否复述）。两者可以同跑，互不依赖。
 *
 * 退出码：0 = 没有 high 项，2 = 至少一处 high（可进 CI 当「别这么发」的闸），1 = 读不到输入。
 * 为什么不直接给个「结构分」：本仓 2026-11-06 的评测已经证明单席绝对分不可复现
 * （同一批文本、同模型同 prompt，隔一天能漂 12 分）。结构层同理——只报可数的命中，
 * 不造第二个没有真值的分数。
 */
async function runStructureAudit(args: Args): Promise<void> {
  const targets: { label: string; text: string }[] = [];

  const readOne = async (f: string): Promise<string> =>
    args.stdin ? fs.readFileSync(0, "utf8") : readInputText(f);

  try {
    if (args.stdin) {
      const raw = await readOne("-");
      if (!raw.trim()) {
        console.error("✗ 标准输入为空（用法示例：cat 稿.txt | ai-humanizer --audit-structure）");
        process.exitCode = 1;
        return;
      }
      targets.push({ label: "stdin", text: raw });
    } else {
      const collected = collectInputFiles(args.input, {
        recursive: args.recursive,
        skipSuffix: args.suffix,
      });
      if (!collected.files.length) {
        console.error(`未找到可审计的文件（支持 ${INPUT_EXTS_LABEL}）: ${args.input}`);
        process.exitCode = 1;
        return;
      }
      for (const f of collected.files) {
        targets.push({ label: path.basename(f), text: await readInputText(f) });
      }
    }
    if (args.against) {
      targets.push({
        label: `对比稿 ${path.basename(args.against)}`,
        text: await readInputText(args.against),
      });
    }
  } catch (e) {
    console.error(`✗ 读输入失败：${(e as Error).message}`);
    process.exitCode = 1;
    return;
  }

  let high = 0;
  let mid = 0;
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    const step = targets.length > 1 ? `[${i + 1}/${targets.length}] ` : "";
    const report = auditStructure(t.text, { style: args.style });
    high += report.issues.filter((x) => x.severity === "high").length;
    mid += report.issues.filter((x) => x.severity === "medium").length;
    console.log(`${step}── ${t.label} ──`);
    console.log(formatStructureReport(report));
    console.log("");
  }

  if (targets.length > 1) {
    console.log(`汇总：${targets.length} 份 · 硬伤 ${high} 处 · 待商榷 ${mid} 处`);
  }
  // 硬伤进退出码：CI 里「结构没收拾好就别发」比一句提示有用
  process.exitCode = high > 0 ? 2 : 0;
}

/**
 * 声明层审计（--audit-claims）：只报告，不改稿。与 --audit-structure 分工：
 * 结构看骨架，声明层看“话有没有依据、有没有拔高、有没有模型残留”。
 */
async function runClaimAudit(args: Args): Promise<void> {
  const targets: { label: string; text: string; against?: string }[] = [];
  try {
    if (args.stdin) {
      const raw = fs.readFileSync(0, "utf8");
      if (!raw.trim()) {
        console.error("✗ 标准输入为空（用法示例：cat 稿.txt | ai-humanizer --audit-claims）");
        process.exitCode = 1;
        return;
      }
      targets.push({ label: "stdin", text: raw });
    } else {
      const collected = collectInputFiles(args.input, {
        recursive: args.recursive,
        skipSuffix: args.suffix,
      });
      if (!collected.files.length) {
        console.error(`未找到可审计的文件（支持 ${INPUT_EXTS_LABEL}）: ${args.input}`);
        process.exitCode = 1;
        return;
      }
      for (const f of collected.files) {
        targets.push({ label: path.basename(f), text: await readInputText(f) });
      }
    }
    if (args.against) {
      if (targets.length !== 1) {
        console.error("✗ --audit-claims 的 --against 只支持单篇输入");
        process.exitCode = 1;
        return;
      }
      targets[0].against = await readInputText(args.against);
    }
  } catch (e) {
    console.error(`✗ 读输入失败：${(e as Error).message}`);
    process.exitCode = 1;
    return;
  }

  let high = 0;
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    const step = targets.length > 1 ? `[${i + 1}/${targets.length}] ` : "";
    const report = auditClaims(t.text, { against: t.against });
    high += report.issues.filter((x) => x.severity === "high").length;
    console.log(`${step}── ${t.label} ──`);
    console.log(formatClaimAudit(report));
    console.log("");
  }
  if (targets.length > 1) console.log(`汇总：${targets.length} 份 · high ${high} 处`);
  process.exitCode = high > 0 ? 2 : 0;
}

/**
 * v0.9.85：结构指标（`--metrics`）。**不落盘、不改一个字**，只输出句法统计。
 *
 * 用途：裁决「这次改动到底动了什么」。`aiScore` 与引擎共用词表（自证），
 * 配对盲测在「长文本 + 细微改动」上四次都测不出（0.478/0.457/0.433/0.517），
 * 这里给第三把纯句法尺子：同输入同输出、可 diff、可进证据链。
 *
 * 输出 JSON（`--against` 时附逐项 delta），便于脚本化与归档。
 */
async function runDiagnosis(args: Args): Promise<void> {
  const targets: { label: string; text: string }[] = [];
  try {
    if (args.stdin) {
      const raw = fs.readFileSync(0, "utf8");
      if (!raw.trim()) {
        console.error("✗ 标准输入为空（用法示例：cat 稿.txt | ai-humanizer --diagnose）");
        process.exitCode = 1;
        return;
      }
      targets.push({ label: "stdin", text: raw });
    } else {
      const collected = collectInputFiles(args.input, {
        recursive: args.recursive,
        skipSuffix: args.suffix,
      });
      if (!collected.files.length) {
        console.error(`未找到可诊断的文件（支持 ${INPUT_EXTS_LABEL}）: ${args.input}`);
        process.exitCode = 1;
        return;
      }
      for (const f of collected.files) {
        targets.push({ label: path.basename(f), text: await readInputText(f) });
      }
    }
  } catch (e) {
    console.error(`✗ 读输入失败：${(e as Error).message}`);
    process.exitCode = 1;
    return;
  }

  const rows = targets.map((t) => {
    const diagnosis = diagnoseBeforeRewrite(t.text);
    return { label: t.label, summary: formatDiagnosis(diagnosis, t.label), diagnosis };
  });
  if (args.diagnoseJson) {
    process.stdout.write(JSON.stringify({ targets: rows }, null, 2) + "\n");
    return;
  }
  process.stdout.write(
    rows
      .map((r) => r.summary)
      .join("\n\n")
      .trimEnd() + "\n",
  );
}

async function runMetrics(args: Args): Promise<void> {
  const targets: { label: string; text: string }[] = [];
  try {
    if (args.stdin) {
      const raw = fs.readFileSync(0, "utf8");
      if (!raw.trim()) {
        console.error("✗ 标准输入为空（用法示例：cat 稿.txt | ai-humanizer --metrics）");
        process.exitCode = 1;
        return;
      }
      targets.push({ label: "stdin", text: raw });
    } else {
      const collected = collectInputFiles(args.input, {
        recursive: args.recursive,
        skipSuffix: args.suffix,
      });
      if (!collected.files.length) {
        console.error(`未找到可统计的文件（支持 ${INPUT_EXTS_LABEL}）: ${args.input}`);
        process.exitCode = 1;
        return;
      }
      for (const f of collected.files) {
        targets.push({ label: path.basename(f), text: await readInputText(f) });
      }
    }
  } catch (e) {
    console.error(`✗ 读输入失败：${(e as Error).message}`);
    process.exitCode = 1;
    return;
  }

  const rows = targets.map((t) => {
    const m = structureMetrics(t.text);
    return { label: t.label, summary: formatMetrics(m), metrics: m };
  });

  let against:
    | { label: string; summary: string; metrics: StructureMetrics; deltaVsFirst: MetricDelta[] }
    | undefined;
  if (args.against) {
    try {
      const m = structureMetrics(await readInputText(args.against));
      against = {
        label: path.basename(args.against),
        summary: formatMetrics(m),
        metrics: m,
        deltaVsFirst: compareMetrics(rows[0].metrics, m),
      };
    } catch (e) {
      console.error(`✗ 读对比稿失败：${(e as Error).message}`);
      process.exitCode = 1;
      return;
    }
  }

  process.stdout.write(JSON.stringify({ targets: rows, against }, null, 2) + "\n");
}

/**
 * v0.9.95：长文体检（`--long-check`）。**不落盘、不改一个字**，只输出长文四项指标 + 目标段（JSON）。
 * 与 MCP `longform_check` 同一份计算（src/engine/longform-check.ts），`--against` 时附前后 delta。
 */
async function runLongCheck(args: Args): Promise<void> {
  const targets: { label: string; text: string }[] = [];
  try {
    if (args.stdin) {
      const raw = fs.readFileSync(0, "utf8");
      if (!raw.trim()) {
        console.error("✗ 标准输入为空（用法示例：cat 稿.txt | ai-humanizer --long-check）");
        process.exitCode = 1;
        return;
      }
      targets.push({ label: "stdin", text: raw });
    } else {
      const collected = collectInputFiles(args.input, {
        recursive: args.recursive,
        skipSuffix: args.suffix,
      });
      if (!collected.files.length) {
        console.error(`未找到可体检的文件（支持 ${INPUT_EXTS_LABEL}）: ${args.input}`);
        process.exitCode = 1;
        return;
      }
      for (const f of collected.files) {
        targets.push({ label: path.basename(f), text: await readInputText(f) });
      }
    }
  } catch (e) {
    console.error(`✗ 读输入失败：${(e as Error).message}`);
    process.exitCode = 1;
    return;
  }

  const rows = targets.map((t) => {
    const policy = shouldRewritePolicyTerms(args.style, t.text);
    const metrics = longformMetrics(t.text, { style: args.style, rewritePolicyTerms: policy });
    return { label: t.label, summary: formatLongformMetrics(metrics), metrics };
  });

  let against:
    | {
        label: string;
        summary: string;
        metrics: ReturnType<typeof longformMetrics>;
        deltaVsFirst: ReturnType<typeof compareLongform>;
      }
    | undefined;
  if (args.against) {
    try {
      const text = await readInputText(args.against);
      // 改写稿沿用原文的政策固定语判定：前后必须同一把尺子
      const policy = shouldRewritePolicyTerms(args.style, targets[0].text);
      const m = longformMetrics(text, { style: args.style, rewritePolicyTerms: policy });
      against = {
        label: path.basename(args.against),
        summary: formatLongformMetrics(m),
        metrics: m,
        deltaVsFirst: compareLongform(rows[0].metrics, m),
      };
    } catch (e) {
      console.error(`✗ 读改写稿失败（--against）：${(e as Error).message}`);
      process.exitCode = 1;
      return;
    }
  }

  process.stdout.write(JSON.stringify({ targets: rows, against }, null, 2) + "\n");
}

/**
 * v0.9.95：逐句审阅（`--sentence-review --against <改写稿>`）。只对齐、只提示风险，不改写。
 * 输出 JSON（与 MCP `review_sentences` 同一份结构）；`--restore 1,3` 指定保留原文的组。
 */
async function runSentenceReview(args: Args): Promise<void> {
  if (!args.against) {
    console.error(
      "✗ --sentence-review 必须配 --against <改写稿>：原稿走 stdin 或文件，改写稿走 --against",
    );
    process.exitCode = 1;
    return;
  }
  let original: string;
  try {
    if (args.stdin) {
      original = fs.readFileSync(0, "utf8");
      if (!original.trim()) {
        console.error(
          "✗ 标准输入为空（用法示例：cat 稿.txt | ai-humanizer --sentence-review --against 改后.txt）",
        );
        process.exitCode = 1;
        return;
      }
    } else {
      if (!isSupportedInput(args.input)) {
        console.error(
          `✗ --sentence-review 需要单个原稿文件（${INPUT_EXTS_LABEL}）或 stdin，收到：${args.input}`,
        );
        process.exitCode = 1;
        return;
      }
      original = await readInputText(args.input);
      if (!original.trim()) {
        console.error(`✗ 原稿为空：${args.input}`);
        process.exitCode = 1;
        return;
      }
    }
  } catch (e) {
    console.error(`✗ 读原稿失败：${(e as Error).message}`);
    process.exitCode = 1;
    return;
  }
  let draft: string;
  try {
    draft = await readInputText(args.against);
  } catch (e) {
    console.error(`✗ 读改写稿失败（--against）：${(e as Error).message}`);
    process.exitCode = 1;
    return;
  }
  if (!draft.trim()) {
    console.error(`✗ 改写稿为空：${args.against}`);
    process.exitCode = 1;
    return;
  }
  try {
    const r = sentenceReview(original, draft, args.restore ?? []);
    process.stdout.write(
      JSON.stringify(
        {
          label: args.stdin ? "stdin" : path.basename(args.input),
          draft: path.basename(args.against),
          ...r,
        },
        null,
        2,
      ) + "\n",
    );
  } catch (e) {
    console.error(`✗ ${(e as Error).message}`);
    process.exitCode = 1;
  }
}

/**
 * v0.9.95：精简书面表达（`--plain-writing`）。只跑 condensePlain 规则句式，不走整套去味流水线。
 * stdin 模式吐精简稿到 stdout；文件/目录模式按 --out / --suffix / --out-format 落盘。
 */
/**
 * v0.9.97 候选：访谈缺口探测（`--interview`）。只读、不落盘、不调模型。
 * 输出「该问作者什么」的清单；怎么重组是后续 compose_from_notes 的事，此处不碰。
 */
/**
 * v0.9.97 候选：材料层重组（`--notes <file> --api`）。作者笔记是主材料，位置参数/stdin
 * 的 AI 草稿只当要点清单。走模型通道，但不碰任何判据、不落盘、不改变默认改写路径。
 */
async function runComposeFromNotes(args: Args): Promise<void> {
  if (!args.api) {
    console.error("✗ --notes 需要配 --api：材料层重组走模型通道（作者材料必须是主材料）");
    process.exitCode = 1;
    return;
  }

  let notes: string;
  try {
    notes = await readInputText(args.notes);
  } catch (e) {
    console.error(`✗ 读作者材料失败：${(e as Error).message}`);
    process.exitCode = 1;
    return;
  }
  if (!notes.trim()) {
    console.error("✗ 作者材料为空：材料层重组必须以作者自己的笔记/口述为主材料");
    process.exitCode = 1;
    return;
  }

  // AI 草稿是可选的：stdin 优先，否则取位置参数的第一篇文件
  let draft = "";
  try {
    if (args.stdin) draft = fs.readFileSync(0, "utf8");
    else if (args.input && args.input !== "-") {
      const collected = collectInputFiles(args.input, {
        recursive: false,
        skipSuffix: args.suffix,
      });
      if (collected.files.length) draft = await readInputText(collected.files[0]);
    }
  } catch (e) {
    console.error(`✗ 读 AI 草稿失败：${(e as Error).message}`);
    process.exitCode = 1;
    return;
  }

  let answers: string[] = [];
  let skipped: string[] = [];
  if (args.answersFile) {
    try {
      const obj = JSON.parse(fs.readFileSync(path.resolve(args.answersFile), "utf8"));
      const strings = (x: unknown): string[] =>
        Array.isArray(x) ? x.filter((v): v is string => typeof v === "string") : [];
      answers = strings(obj.answers);
      skipped = strings(obj.skipped);
    } catch (e) {
      console.error(`✗ 读访谈回答失败：${(e as Error).message}`);
      process.exitCode = 1;
      return;
    }
  }

  try {
    const cfg = buildApiConfig(args);
    const r = await composeFromNotes({ notes, draft, answers, skippedQuestions: skipped }, cfg);
    process.stdout.write(r.text.endsWith("\n") ? r.text : `${r.text}\n`);
    console.error(
      `材料层重组：作者材料 ${notes.length} 字 · AI 草稿 ${draft.length} 字 · 【待补】${r.pending.length} 处（只读，未落盘）`,
    );
  } catch (e) {
    console.error(`✗ 材料层重组失败：${(e as Error).message}`);
    process.exitCode = 1;
  }
}

async function runInterview(args: Args): Promise<void> {
  const targets: { label: string; text: string }[] = [];
  try {
    if (args.stdin) {
      const raw = fs.readFileSync(0, "utf8");
      if (!raw.trim()) {
        console.error("✗ 标准输入为空（用法示例：cat 稿.txt | ai-humanizer --interview）");
        process.exitCode = 1;
        return;
      }
      targets.push({ label: "stdin", text: raw });
    } else {
      const collected = collectInputFiles(args.input, {
        recursive: args.recursive,
        skipSuffix: args.suffix,
      });
      if (!collected.files.length) {
        console.error(`未找到可探测的文件（支持 ${INPUT_EXTS_LABEL}）: ${args.input}`);
        process.exitCode = 1;
        return;
      }
      for (const f of collected.files) {
        targets.push({ label: path.basename(f), text: await readInputText(f) });
      }
    }
  } catch (e) {
    console.error(`✗ 读输入失败：${(e as Error).message}`);
    process.exitCode = 1;
    return;
  }

  const rows = targets.map((t) => ({ file: t.label, ...detectInterviewGaps(t.text) }));
  process.stdout.write(`${JSON.stringify(rows.length === 1 ? rows[0] : rows, null, 2)}\n`);
  console.error(
    `访谈缺口探测：${targets.length} 篇 · ${rows.reduce((s, r) => s + r.gaps.length, 0)} 个问题（只读，未落盘、未调模型）`,
  );
}

async function runPlainWriting(args: Args): Promise<void> {
  if (args.stdin) {
    let raw: string;
    try {
      raw = fs.readFileSync(0, "utf8");
    } catch (e) {
      console.error(`✗ 读标准输入失败：${(e as Error).message}`);
      process.exitCode = 1;
      return;
    }
    if (!raw.trim()) {
      console.error("✗ 标准输入为空（用法示例：cat 稿.txt | ai-humanizer --plain-writing）");
      process.exitCode = 1;
      return;
    }
    const out = condensePlain(raw, args.intensity);
    process.stdout.write(out.endsWith("\n") ? out : `${out}\n`);
    console.error(
      `✂ 精简书面表达：${raw.length} → ${out.length} 字（强度 ${args.intensity}；${
        out === raw ? "未命中可精简句式，原文未改" : "已改写"
      }）`,
    );
    return;
  }
  let collected: { files: string[]; skipped: number };
  try {
    collected = collectInputFiles(args.input, {
      recursive: args.recursive,
      skipSuffix: args.suffix,
    });
  } catch (e) {
    console.error(`✗ 读不到输入路径：${args.input}\n  ${(e as Error).message}`);
    process.exit(1);
  }
  if (!collected.files.length) {
    console.error(`未找到可精简的文件（支持 ${INPUT_EXTS_LABEL}）:`, args.input);
    process.exit(1);
  }
  fs.mkdirSync(args.out, { recursive: true });
  let changed = 0;
  for (const f of collected.files) {
    const raw = await readInputText(f);
    const out = condensePlain(raw, args.intensity);
    if (out !== raw) changed++;
    const ext = outExtOf(f, args.outFormat);
    const base = path.basename(f).replace(/\.[^.]+$/, "");
    const dest = path.join(args.out, `${base}${args.suffix}${ext}`);
    await writeOutput(dest, out, ext === ".docx");
    console.log(
      `  · ${path.basename(f)} → ${path.basename(dest)}（${raw.length} → ${out.length} 字${
        out === raw ? "，未改" : ""
      }）`,
    );
  }
  console.log(
    `精简书面表达完成：${collected.files.length} 个文件，命中 ${changed} 篇，输出目录 ${args.out}`,
  );
}

const BATCH_JSON_MAX_ITEMS = 100;
const BATCH_JSON_MAX_CHARS = 200_000;

interface BatchJsonItem {
  id: string | number | null;
  text: string;
}

/** 解析 `batch` 子命令的输入：字符串数组 / [{id?, text}] / {items:[...]} / {texts:[...]} */
function parseBatchJsonPayload(raw: string): BatchJsonItem[] {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    throw new Error(`不是合法 JSON：${(e as Error).message}`, { cause: e });
  }
  let list: unknown;
  if (Array.isArray(data)) list = data;
  else if (
    data &&
    typeof data === "object" &&
    Array.isArray((data as Record<string, unknown>).items)
  )
    list = (data as Record<string, unknown>).items;
  else if (
    data &&
    typeof data === "object" &&
    Array.isArray((data as Record<string, unknown>).texts)
  )
    list = (data as Record<string, unknown>).texts;
  else
    throw new Error(
      'JSON 结构必须是字符串数组、[{ "id"?, "text": "…" }] 数组，或 { "items": [...] } / { "texts": [...] }',
    );
  const arr = list as unknown[];
  if (!arr.length) throw new Error("items 为空（至少 1 篇）");
  if (arr.length > BATCH_JSON_MAX_ITEMS)
    throw new Error(`items 最多 ${BATCH_JSON_MAX_ITEMS} 篇，收到 ${arr.length} 篇；请拆批`);
  const items: BatchJsonItem[] = [];
  let total = 0;
  arr.forEach((it, i) => {
    let text: string;
    let id: string | number | null = null;
    if (typeof it === "string") {
      text = it;
    } else if (
      it &&
      typeof it === "object" &&
      typeof (it as Record<string, unknown>).text === "string"
    ) {
      text = (it as Record<string, unknown>).text as string;
      const rawId = (it as Record<string, unknown>).id;
      if (typeof rawId === "string" || typeof rawId === "number") id = rawId;
    } else {
      throw new Error(`items[${i}] 必须是字符串或 { id?, text } 对象`);
    }
    if (!text.trim()) throw new Error(`items[${i}] 的 text 为空`);
    total += text.length;
    items.push({ id, text });
  });
  if (total > BATCH_JSON_MAX_CHARS)
    throw new Error(`items 总字数 ${total} 超过 ${BATCH_JSON_MAX_CHARS}，请拆批`);
  return items;
}

/**
 * v0.9.95：`batch` 子命令 —— JSON 进、JSON 出，只走本地引擎，供 AI/脚本批量调用。
 * stdin 或 items.json 读入 → stdout 只输出一份 JSON（进度/错误一律 stderr）。
 */
async function runBatchJson(args: Args): Promise<void> {
  if (args.api) {
    console.error(
      "✗ batch 子命令只走本地引擎（--api 请用文件批量：ai-humanizer <目录> --out <目录> --api）",
    );
    process.exitCode = 1;
    return;
  }
  let raw: string;
  try {
    raw = args.stdin ? fs.readFileSync(0, "utf8") : fs.readFileSync(args.input, "utf8");
  } catch (e) {
    console.error(`✗ 读批量输入失败：${(e as Error).message}`);
    process.exitCode = 1;
    return;
  }
  let items: BatchJsonItem[];
  try {
    items = parseBatchJsonPayload(raw);
  } catch (e) {
    console.error(`✗ ${(e as Error).message}`);
    process.exitCode = 1;
    return;
  }
  const results = items.map((it, i) => {
    const before = aiScore(it.text).score;
    // v0.9.96：与文件/stdin 路径对齐——低收益风险稿默认原样退回（--force-low-risk 强制改写）
    const lowYield = isLowYieldRisk(it.text);
    const skip = lowYield && args.skipLowRisk;
    let batchScope: EditScopeReport | undefined;
    const base = skip
      ? it.text
      : humanize(it.text, {
          intensity: args.intensity,
          seed: args.seed,
          enhancementMode: args.enhancement,
          style: args.style,
          genre: args.genre,
          structural: args.structural,
          sentenceBoundary: args.sentenceBoundary,
          editScope: args.editScope,
          force: args.forceRewrite,
          allowPunctuationOnly: !args.skipLowRisk,
          onEditScope: (r) => {
            batchScope = r;
          },
        });
    const out =
      skip || args.variant === "none" ? base : applyRegionalVariant(base, args.variant).text;
    const after = aiScore(out).score;
    const fid = checkFidelityLocal(it.text, out);
    return {
      index: i + 1,
      id: it.id,
      text: out,
      scoreBefore: before,
      scoreAfter: after,
      charsBefore: it.text.length,
      charsAfter: out.length,
      changed: out !== it.text,
      fidelityPass: fid.pass,
      fidelityProblems: fid.problems,
      numberWarning: numericFidelityWarning(it.text, out),
      lowYieldRisk: lowYield,
      skippedLowRisk: skip,
      editScope: batchScope,
    };
  });
  process.stdout.write(
    JSON.stringify(
      {
        engine: "local",
        count: results.length,
        changed: results.filter((r) => r.changed).length,
        skippedLowRisk: results.filter((r) => r.skippedLowRisk).length,
        results,
      },
      null,
      2,
    ) + "\n",
  );
}

async function main() {
  const args = parseArgs(process.argv);
  // v0.9.40：--help / -h → 用法走 stdout + 退出 0（诊断才走 stderr，帮助不是错误）
  if (args.help) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  // v0.9.93：--version / -v → 只打版本号本身（不带包名前缀），方便 `V=$(ai-humanizer --version)` 直接用
  if (args.version) {
    process.stdout.write(`${readPackageVersion()}\n`);
    return;
  }
  applyProjectProfile(args);
  if (args.editScope !== "structural") {
    if (args.api) {
      console.error("ⓘ --edit-scope 只约束本地引擎；--api 深度模式不保证范围契约。");
    }
    if (args.applyOnly?.length) {
      console.error("ⓘ --apply-only 按原句替换，--edit-scope 不额外生效。");
    }
    if (args.structural) {
      console.error("ⓘ --edit-scope 为 bounded/in-place 时 --structural 不执行。");
    }
  }
  if (args.sentenceBoundary === "preserve") {
    if (args.api) {
      console.error("ⓘ --preserve-sentences 只约束本地引擎；--api 深度模式不保证句界不变。");
    }
    if (args.applyOnly?.length) {
      console.error("ⓘ --apply-only 本身逐句保留未选中的原文，--preserve-sentences 不额外生效。");
    }
    if (args.structural) {
      console.error("ⓘ --preserve-sentences 下 --structural 不执行。");
    }
    if (args.enhancement) {
      console.error("ⓘ --preserve-sentences 下 --enhancement 不执行。");
    }
  }

  /**
   * v0.9.66：外部检测器配置。给了 --detector-url 才启用；凭证优先取 flag，其次环境变量
   * （命令行会进 shell 历史，凭证更适合走 QUAIWEI_DETECTOR_KEY）。
   * v0.9.71：`--detector-url` 可重复 —— 每档独立 URL/点路径/刻度，逐档送检做横向对比。
   */
  const detectorCfgs: DetectorConfig[] = args.detectors
    .filter((d) => d.url.trim() !== "")
    .map((d) => ({
      enabled: true,
      url: d.url,
      apiKey: d.key || process.env.QUAIWEI_DETECTOR_KEY || "",
      scorePath: d.path,
      scale: d.scale,
    }));

  if (args.llmAuto && !args.api) {
    console.error("   ⓘ --llm-auto 只作用于 --api；当前是本地引擎，预算参数不生效");
  }

  // v0.9.81：学术自检优先于批量流程——它不落盘，只出判定
  if (args.academicCheck) {
    await runAcademicCheck(args);
    return;
  }

  // v0.9.84：结构审计同理——不落盘、不改字，读输入出报告（支持 stdin 与目录）
  if (args.auditStructure) {
    await runStructureAudit(args);
    return;
  }

  // 声明层审计：只报告，不改稿
  if (args.claimAudit) {
    await runClaimAudit(args);
    return;
  }

  // v0.9.103：改前诊断——先报告再决定改不改，不落盘、不走 API
  if (args.diagnose) {
    await runDiagnosis(args);
    return;
  }

  // v0.9.85：结构指标同理——不落盘、不改字，只出句法统计（支持 stdin / 文件 / 目录 / --against）
  if (args.metrics) {
    await runMetrics(args);
    return;
  }

  // v0.9.95：长文体检 / 逐句审阅 / 精简书面表达 / batch 子命令（均不落盘，除 --plain-writing 文件模式）
  if (args.longCheck) {
    await runLongCheck(args);
    return;
  }
  if (args.sentenceReview) {
    await runSentenceReview(args);
    return;
  }
  if (args.plainWriting) {
    await runPlainWriting(args);
    return;
  }
  if (args.interview) {
    await runInterview(args);
    return;
  }
  if (args.notes) {
    await runComposeFromNotes(args);
    return;
  }
  if (args.batchJson) {
    await runBatchJson(args);
    return;
  }

  // v0.9.38：stdin 管道模式（输入参数 - 或省略）。省略参数时在这里补判 TTY：
  // 交互终端下不给管道，维持原行为（用法 + 退出），别把用户晾在读取阻塞里。
  if (args.stdin) {
    if (args.input === "-" || !process.stdin.isTTY) {
      await runStdinMode(args);
      return;
    }
    console.error(USAGE);
    process.exit(1);
  }

  // v0.9.32：读不到输入路径时给一句话错误，而不是甩 ENOENT 堆栈
  let collected: { files: string[]; skipped: number };
  try {
    collected = collectInputFiles(args.input, {
      recursive: args.recursive,
      skipSuffix: args.suffix,
    });
  } catch (e) {
    console.error(`✗ 读不到输入路径：${args.input}\n  ${(e as Error).message}`);
    process.exit(1);
  }
  const files = collected.files;
  if (!files.length) {
    console.error(`未找到可处理的文件（支持 ${INPUT_EXTS_LABEL}）:`, args.input);
    process.exit(1);
  }

  // v0.9.89：docx 原地编辑与 --api/--pin/--variant 不兼容——后几者都作用在纯文本流水线上，
  // 混用会产出「保了格式但没做声口/钉住/地区校正」的稿子，用户以为生效其实没有。
  if (args.docxInplace && args.pptxInplace) {
    console.error("✗ --docx-inplace 与 --pptx-inplace 不能同时使用");
    process.exit(1);
  }
  if (
    (args.docxInplace || args.pptxInplace) &&
    (args.api || args.pinFile || args.variant !== "none")
  ) {
    console.error(
      "✗ --docx-inplace / --pptx-inplace 不能和 --api / --pin / --variant 同用（它们作用在纯文本流水线，与保格式档互斥）",
    );
    process.exit(1);
  }

  // v0.9.89：事实钉住清单。整批共用一份——每行一段「逐字保留」的原文片段。
  // 读不到就报错退出，绝不静默忽略（用户以为钉住了其实没有，比没这个功能更糟）。
  let pinLines: string[] = [];
  if (args.pinFile) {
    try {
      const parsed = parsePinFile(fs.readFileSync(args.pinFile, "utf-8"));
      pinLines = parsed.pins;
      if (parsed.skipped.length)
        console.log(`   ⓘ 事实钉住清单：跳过 ${parsed.skipped.length} 行（空行/注释/过短/超上限）`);
      console.log(`   ⓘ 事实钉住：本批每篇尝试保留 ${pinLines.length} 段原文片段`);
    } catch (e) {
      console.error(`✗ 读事实钉住清单失败（--pin ${args.pinFile}）：${(e as Error).message}`);
      process.exit(1);
    }
  }
  // v0.9.98：文档写明「--apply-only 与 --pin 同用以 --apply-only 为准（不经过钉住层）」，
  // 但此前文件模式仍执行了 pin 还原：apply-only 产出里没有占位符 → 被误判丢失 → 整篇回退原文。
  // 这里与 stdin 同一口径：同用时钉住层不参与，只跑逐句改写。
  if (args.applyOnly?.length && pinLines.length) {
    console.log("   ⓘ --apply-only 与 --pin 同用：以 --apply-only 为准（逐句改写不经过钉住层）");
  }

  // v0.9.32：--dry-run 在 Key 校验/建目录之前返回——预览不该被网关配置挡住，也不该留下空目录
  if (args.dryRun) {
    console.log(
      `试运行（--dry-run）：将处理 ${files.length} 个文件 | 强度 ${args.autoIntensity ? "自动（逐篇诊断）" : args.intensity} | ` +
        `${args.api ? "LLM 通道" : "本地引擎"}${args.recursive ? " | 递归" : ""}（不落盘）`,
    );
    for (const f of files) console.log(`  · ${f}`);
    if (collected.skipped)
      console.log(`（另跳过 ${collected.skipped} 个已带输出后缀「${args.suffix}」的既有产物）`);
    return;
  }
  // v0.9.52：审题模式。位置同 --dry-run——在 Key 校验与建目录之前返回：
  // 看自己的稿子有哪些 AI 味痕迹，不该被网关配置挡住，也不该留下空目录。
  if (args.detectOnly) {
    console.log(
      `审题模式（--detect-only）：${files.length} 个文件 · 只出痕迹地图，一个字都不改、不落盘`,
    );
    console.log("─".repeat(64));
    const reps: ReviewReport[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const name = path.basename(f);
      const step = files.length > 1 ? `[${i + 1}/${files.length}] ` : "";
      try {
        const raw = await readInputText(f);
        if (!raw.trim()) {
          console.log(`${step}⏭  ${name}：空文件，跳过`);
          continue;
        }
        const r = reviewText(raw);
        reps.push(r);
        console.log(`${step}── ${name} ──`);
        console.log(formatReview(r));
        if (args.gate !== undefined) applyGate(r.probability, name, args.gate);
        console.log("");
      } catch (e) {
        console.log(`${step}✗  ${name}：读失败（${(e as Error).message}）`);
      }
    }
    if (reps.length > 1) {
      const avg = Math.round(reps.reduce((s, r) => s + r.probability, 0) / reps.length);
      const total = reps.reduce((s, r) => s + r.marked, 0);
      console.log("─".repeat(64));
      console.log(`汇总：${reps.length} 篇 · 平均检测分（detectAI）${avg} · 痕迹句合计 ${total}`);
    }
    if (collected.skipped)
      console.log(`（另跳过 ${collected.skipped} 个带输出后缀「${args.suffix}」的产物）`);
    return;
  }

  fs.mkdirSync(args.out, { recursive: true });

  let cfg: ApiConfig | null = null;
  if (args.api) {
    cfg = buildApiConfig(args);
    // v0.9.89：pin 走 LLM 通道时用可读标记 + system prompt 硬指令（私用区会被 LLM 剥掉）
    if (pinLines.length) cfg.pinCount = pinLines.length;
    // CLI 没有 vite / Electron 的同源代理：形如 "/sensenova/v1" 的相对路径在 Node 里必挂，
    // 与其让它在第一次 fetch 时报个看不懂的错，不如现在说清楚。
    if (/^\//.test(cfg.baseUrl)) {
      console.error(
        `✗ baseUrl "${cfg.baseUrl}" 是同源相对路径，CLI 无代理无法使用。\n` +
          `  请填完整地址，例如 --base-url https://token.sensenova.cn/v1`,
      );
      process.exit(1);
    }
    if (baseUrlHasProxyPrefix(cfg.baseUrl)) {
      console.error(
        `✗ baseUrl "${cfg.baseUrl}" 带着同源代理前缀 /sensenova——那是 UI/桌面版给代理用的写法，` +
          `代理会剥掉这段前缀再转发；CLI 直连没有代理，原样发出去会撞网关 404。\n` +
          `  请去掉前缀，例如 --base-url https://token.sensenova.cn/v1`,
      );
      process.exit(1);
    }
    if (!cfg.apiKey.trim()) {
      console.error(
        "✗ 未拿到 API Key。可用方式：--api-key / 环境变量 QUAIWEI_API_KEY / OPENAI_API_KEY / " +
          "SENSENOVA_KEYS / scripts/.sensenova-keys",
      );
      process.exit(1);
    }
    console.log(
      `批量去味（LLM 通道）：${files.length} 个文件 | 强度 ${args.autoIntensity ? "自动（逐篇诊断）" : args.intensity} | ` +
        `${args.deep ? "深度闭环" : "单轮"} | 模型 ${cfg.model}` +
        `${cfg.judgeModel ? ` + 评判 ${cfg.judgeModel}` : ""} | 文风 ${args.style}` +
        `${args.jobs > 1 ? ` | 并发 ${args.jobs}` : ""}`,
    );
  } else {
    console.log(
      `批量去味：${files.length} 个文件 | 强度 ${args.autoIntensity ? "自动（逐篇诊断）" : args.intensity} | 表达增强 ${args.enhancement ? "开" : "关"} | 文风 ${args.style}`,
    );
    if (args.jobs > 1)
      console.log("   ⓘ 本地引擎是单线程 CPU 模式，--jobs 仅对 --api 生效，已忽略");
  }
  if (collected.skipped)
    console.log(
      `   ⓘ 已跳过 ${collected.skipped} 个带输出后缀「${args.suffix}」的既有产物（重跑幂等；单文件指名输入不受限）`,
    );
  console.log("─".repeat(64));

  const multi = files.length > 1;
  const reports: FileReport[] = new Array(files.length);
  let ok = 0,
    fail = 0;
  const processOne = async (f: string, idx: number) => {
    const name = path.basename(f);
    const step = multi ? `[${idx + 1}/${files.length}] ` : "";
    try {
      // v0.9.89：docx 原地编辑——独立路径，不进纯文本流水线（保 ZIP 其余条目）。
      if (args.docxInplace) {
        const t0 = Date.now();
        if (!f.toLowerCase().endsWith(".docx")) {
          throw new Error("--docx-inplace 只吃 .docx（收到 " + f + "）");
        }
        const bytes = new Uint8Array(fs.readFileSync(f));
        const rawText = await readInputText(f);
        const docxIntensity = pickIntensity(args, rawText);
        if (args.autoIntensity) {
          const route = routeIntensity(rawText);
          console.log(
            `${step}   ⓘ 自动选档：${route.tierLabel}（${route.intensity}，${route.actionLabel}）`,
          );
        }
        const rewritten = await rewriteDocxInplace(bytes, {
          rewrite: (para) =>
            humanize(para, {
              intensity: docxIntensity,
              seed: args.seed,
              enhancementMode: args.enhancement,
              style: args.style,
              genre: args.genre,
              force: args.forceRewrite,
            }),
        });
        const dest = path.join(args.out, name.replace(/\.docx$/i, "") + args.suffix + ".docx");
        const outBytes = new Uint8Array(await rewritten.blob.arrayBuffer());
        fs.writeFileSync(dest, Buffer.from(outBytes));
        const afterText = await readDocxText(toArrayBuffer(Buffer.from(outBytes)));
        const rep: FileReport = {
          file: name,
          ms: Date.now() - t0,
          charsIn: rawText.length,
          charsOut: afterText.length,
          detectBefore: detectAI(rawText).probability,
          detectAfter: detectAI(afterText.replace(/<[^>]+>/g, "")).probability,
          ok: true,
          outPath: dest,
          docxInplace: rewritten.result,
        };
        reports[idx] = rep;
        ok++;
        console.log(
          `${step}✅ ${name}：原地改写 ${rewritten.result.paragraphs} 段（跳过 ${rewritten.result.skipped}）→ ${path.basename(dest)}`,
        );
        return;
      }
      // v0.9.119：pptx 原地编辑——独立路径，只改 slide XML 的 <a:t>（保 ZIP 其余条目）。
      if (args.pptxInplace) {
        const t0 = Date.now();
        if (!f.toLowerCase().endsWith(".pptx")) {
          throw new Error("--pptx-inplace 只吃 .pptx（收到 " + f + "）");
        }
        const bytes = new Uint8Array(fs.readFileSync(f));
        const rawText = await readInputText(f);
        const pptxIntensity = pickIntensity(args, rawText);
        if (args.autoIntensity) {
          const route = routeIntensity(rawText);
          console.log(
            `${step}   ⓘ 自动选档：${route.tierLabel}（${route.intensity}，${route.actionLabel}）`,
          );
        }
        const rewritten = await rewritePptxInplace(bytes, {
          rewrite: (para) =>
            humanize(para, {
              intensity: pptxIntensity,
              seed: args.seed,
              enhancementMode: args.enhancement,
              style: args.style,
              genre: args.genre,
              force: args.forceRewrite,
            }),
        });
        const dest = path.join(args.out, name.replace(/\.pptx$/i, "") + args.suffix + ".pptx");
        const outBytes = new Uint8Array(await rewritten.blob.arrayBuffer());
        fs.writeFileSync(dest, Buffer.from(outBytes));
        const afterText = await readPptxText(toArrayBuffer(Buffer.from(outBytes)));
        const rep: FileReport = {
          file: name,
          ms: Date.now() - t0,
          charsIn: rawText.length,
          charsOut: afterText.length,
          detectBefore: detectAI(rawText).probability,
          detectAfter: detectAI(afterText.replace(/<[^>]+>/g, "")).probability,
          ok: true,
          outPath: dest,
          pptxInplace: rewritten.result,
        };
        reports[idx] = rep;
        ok++;
        console.log(
          `${step}✅ ${name}：原地改写 ${rewritten.result.paragraphs} 段（跳过 ${rewritten.result.skipped}，涉及 ${rewritten.result.slides} 张幻灯片）→ ${path.basename(dest)}`,
        );
        return;
      }
      const raw = await readInputText(f);
      if (!raw.trim()) {
        console.log(`${step}⏭  ${name}：空文件，跳过`);
        return;
      }
      const itemIntensity = pickIntensity(args, raw);
      if (args.autoIntensity) {
        const route = routeIntensity(raw);
        console.log(
          `${step}   ⓘ 自动选档：${route.tierLabel}（${route.intensity}，${route.actionLabel}）`,
        );
      }
      const itemCfg = cfg ? withAutoLlmBudget(cfg, args, raw) : null;
      if (itemCfg && args.llmAuto) {
        console.log(
          `${step}   ⓘ LLM 自动预算：deep=${itemCfg.deepMode ? "开" : "关"} · 调用 ≤${itemCfg.maxApiCalls} 次 · 等待 ≤${itemCfg.maxWaitSeconds}s`,
        );
      }
      const t0 = Date.now();
      const rewritePolicyTerms = shouldRewritePolicyTerms(args.style, raw);
      const rep: FileReport = {
        file: name,
        ms: 0,
        charsIn: raw.length,
        charsOut: 0,
        detectBefore: detectAI(raw).probability,
        detectAfter: 0,
        templateMarkersBefore: templateMarkerStats(raw, { rewritePolicyTerms }).total,
        templateColonBefore: templateMarkerStats(raw, { rewritePolicyTerms }).colonTopicClauses,
        registerBefore: briefRegister(registerIndex(raw)),
        ok: true,
      };
      // v0.9.85：--structural 时先记 false，由 onStructuralApplied 回调置 true。
      // 默认 false 也覆盖「守卫全过但没有可换对」与「--api 深度模式不接结构层」两种情形。
      if (args.structural) rep.structuralApplied = false;
      // 低收益风险原样出稿（v0.9.90 默认开，--force-low-risk 可强制改写）。
      // 判定只放 CLI 入口层——引擎层 adviceFor 仍「只提示不改行为」，
      // regression-12samples 的 H1/H2 基线、Web/MCP/API 消费者行为都不受影响。
      // 判据（src/engine/low-yield.ts）：书面标记密度 formalPer1k≤8/千字，长度归一、不看 aiScore。
      // 为什么换掉 v0.9.84 的 aiScore≤27 && formalHits≤2：
      //   formalHits 是原始次数，字数相关系数 0.958 ⇒ 长文构造性不可能 ≤2；
      //   P1-1 首跑在 21 篇真人长文上 0 命中，反在 23 篇该改短稿上命中 13 篇。
      // 44 篇基准台模拟：新判据命中 15/21、残余误伤率 57%→14%、该改达改率不变；
      // 仍误跳 10 篇该改稿（双网关配对显示改写多半更像人）⇒ 继续 opt-in。
      // ⚠️ 阈值属探索性：两面板长度区间完全不重叠，需补长 AI 稿 / 短真人稿做交叉验证。
      // 开启后仍落盘同名文件（内容=原文），不静默不产出，批量文件数与旧版一致。
      const advice = adviceFor(raw, aiScore(raw).score);
      const lowYieldRisk = isLowYieldRisk(raw);
      rep.lowYieldRisk = lowYieldRisk;
      const didSkip = lowYieldRisk && args.skipLowRisk;
      // v0.9.89：事实钉住——把命中片段换成私用区占位符再送进改写层（引擎/LLM 都看不见它们）。
      // v0.9.90：--api 路径自动钉住 frontmatter / 围栏代码块——本地引擎有 format-integrity
      // 逐字冻结这些结构块，LLM 路径却会把它们当正文重写（C23 实测吞掉 date: 2026-10-18）。
      // 只在 cfg 存在（真实 LLM 通道）时加；本地引擎不加，避免重复且保持默认行为逐字不变。
      const effectivePins = cfg ? [...new Set([...pinLines, ...autoStructurePins(raw)])] : pinLines;
      const prep = effectivePins.length
        ? preparePins(raw, effectivePins, !!cfg)
        : { text: raw, pins: [] as string[], unmatched: [] as string[] };
      const rewriteInput = prep.text;
      const boundaryLedger: BoundaryLedger | undefined = cfg ? undefined : createBoundaryLedger();
      let out: string;
      if (didSkip) {
        out = raw;
        rep.skippedLowRisk = true;
      } else if (args.applyOnly?.length) {
        // 逐句应用（--apply-only）：只动点名的句子，其余逐字不动。
        // 不走整篇 humanize —— 整篇会重排/切句，那就不是"只改这几句"了。
        if (cfg) console.log(`   ⓘ --apply-only 为纯本地逐句改写，已忽略 --api`);
        const ar = applySelectedSentences(raw, args.applyOnly, {
          intensity: itemIntensity,
          seed: args.seed,
          style: args.style,
          enhancementMode: args.enhancement,
        });
        out = ar.text;
        rep.appliedSentences = ar.applied;
        rep.skippedSentences = ar.skipped;
        console.log(
          `   ${step}${name} 按编号改写：改动 ${ar.applied.length} 句` +
            (ar.skipped.length ? ` · 无变化 ${ar.skipped.length} 句` : "") +
            (ar.outOfRange.length
              ? ` · 编号越界 ${ar.outOfRange.join(",")}（共 ${ar.totalSentences} 句）`
              : ""),
        );
        // v0.9.94：编号**全部**越界时不再静默成功。
        // 实测（2026-12-03）：`--apply-only 99` 在 7 句的稿子上「改动 0 句」照常 ✅、退出码 0，
        // 批处理脚本只能靠人眼读日志发现问题。此时产出与输入逐字相同，落盘只会造一个
        // 看起来像"已处理"的同内容文件，所以直接按失败处理（catch 里计 fail → 退出码 1）。
        if (ar.outOfRange.length && !ar.applied.length && !ar.skipped.length) {
          throw new Error(
            `--apply-only 编号全部越界（${ar.outOfRange.join(",")}），本文共 ${ar.totalSentences} 句；未改动、未落盘`,
          );
        }
      } else if (itemCfg) {
        const r = await runHumanize(
          rewriteInput,
          itemIntensity,
          itemCfg,
          (round, score, stage) => {
            console.log(
              `   ${step}${name} ${stage ?? ""}第 ${round} 轮${score === null ? "" : ` 评分 ${score}`}`,
            );
          },
          args.enhancement,
          args.genre,
          undefined, // local 参数：不覆盖，沿用默认
        );
        out = r.text;
        rep.engine = r.engine;
        rep.usedApi = r.usedApi;
        rep.roundScores = r.roundScores;
        rep.note = r.note;
        rep.degrade = r.degrade;
        if (r.longSelective) rep.longSelective = r.longSelective;
        if (r.contest) {
          rep.contest = {
            picked: {
              index: r.contest.picked.index,
              qcPass: r.contest.picked.qcPass,
              score: r.contest.picked.score,
            },
            candidates: r.contest.candidates.map((c) => ({
              index: c.index,
              qcPass: c.qcPass,
              score: c.score,
            })),
          };
        }
      } else {
        let localGate: RewriteGateReport | undefined;
        let localScope: EditScopeReport | undefined;
        out = humanize(rewriteInput, {
          intensity: itemIntensity,
          seed: args.seed,
          enhancementMode: args.enhancement,
          style: args.style,
          genre: args.genre,
          structural: args.structural,
          sentenceBoundary: args.sentenceBoundary,
          editScope: args.editScope,
          force: args.forceRewrite,
          allowPunctuationOnly: !args.skipLowRisk,
          boundaryLedger,
          onStructuralApplied: (applied) => {
            rep.structuralApplied = applied;
          },
          onRewriteGate: (g) => {
            localGate = g;
          },
          onEditScope: (r) => {
            localScope = r;
          },
        });
        if (localScope) rep.editScope = localScope;
        if (localGate) {
          rep.rewriteGate = localGate;
          if (localGate.action === "rollback" || localGate.action === "review")
            console.log(
              `${step}   ${formatRewriteGate(localGate)} · ${localGate.reasons.join("；") || localGate.change.reason}`,
            );
        }
      }
      rep.ms = Date.now() - t0;
      if (boundaryLedger && !didSkip && !args.applyOnly?.length) {
        rep.boundaryCuts = summarizeBoundaryCuts(boundaryLedger);
      }
      // v0.9.81：地区校正（--variant）。默认 none，不跑、不记账，产出与之前逐字相同
      // 注意：pin 占位符是私用区字符，地区词表/标点表都不碰它，所以先校正再还原，
      // 钉住的原文片段不会被 zh-TW 换词。
      if (args.variant !== "none" && !didSkip) {
        const regional = applyRegionalVariant(out, args.variant);
        out = regional.text;
        rep.regional = {
          variant: args.variant,
          terms: regional.terms,
          punctuation: regional.punctuation,
        };
        console.log(`${step}   ⓘ 地区校正：${formatRegionalSummary(regional)}`);
      }
      // 事实钉住还原：任何一段没保住 → v0.9.90 先低强度重试一次，仍失败才整篇回退原文。
      // （"宁可不改也不毁事实"的契约不变，只是多给一次机会——C21 围栏块原本一次失败就放弃。）
      // v0.9.98：--apply-only 不经过钉住层（USAGE 约定以 --apply-only 为准），不跑还原，避免误判丢失整篇回退。
      if (prep.pins.length && !args.applyOnly?.length) {
        // 重试通道只对 LLM 路径开放：用更低强度（0.4）重跑同一段，改写幅度小更容易保住哨兵。
        // 本地引擎不重试（它的 format-integrity 本就逐字保护，pin 失败是确定性错误，重试无用）。
        const retryRewrite = itemCfg
          ? async (): Promise<string> => {
              const r2 = await runHumanize(
                rewriteInput,
                Math.min(itemIntensity, 0.4),
                itemCfg,
                undefined,
                args.enhancement,
                args.genre,
              );
              // 用重试结果覆盖记账字段，保证报告与最终产出一致
              rep.engine = r2.engine;
              rep.usedApi = r2.usedApi;
              rep.roundScores = r2.roundScores;
              rep.note = r2.note;
              rep.degrade = r2.degrade;
              return r2.text;
            }
          : null;
        const rr = await restorePinsWithRetry(out, prep.pins, !!itemCfg, retryRewrite);
        if (rr.retried) {
          rep.pinRetried = true;
          console.log(`${step}   ↻ ${name}：钉住内容没保住，低强度重试一次`);
        }
        rep.pins = {
          requested: effectivePins.length,
          applied: prep.pins.length,
          unmatched: prep.unmatched.length,
          fallbackToOriginal: false,
          missingTokens: rr.missing,
        };
        if (rr.missing.length) {
          out = raw;
          rep.pins.fallbackToOriginal = true;
          console.log(
            `${step}   ⚠ ${name}：${rr.missing.length} 段钉住内容没保住（含重试），整篇回退原文`,
          );
        } else {
          out = rr.out;
        }
      }
      rep.charsOut = out.length;
      // v0.9.97：事实锁对照的是「原文 ↔ 最终交付稿」（pin 还原之后），不是中间态。
      // 只读报告：不回流 localHardGate / processCandidate，退出码与出稿逐字不变。
      // 只在显式 --report 时计算，无报告的默认路径连这点 CPU 也不花。
      if (args.report) rep.factLock = buildFactLock(raw, out);
      rep.detectAfter = detectAI(out).probability;
      rep.templateMarkersAfter = templateMarkerStats(out, { rewritePolicyTerms }).total;
      rep.templateColonAfter = templateMarkerStats(out, { rewritePolicyTerms }).colonTopicClauses;
      rep.registerAfter = briefRegister(registerIndex(out));
      const ext = outExtOf(f, args.outFormat);
      const dest = path.join(
        args.out,
        name.replace(/\.(txt|md|docx|pptx)$/i, "") + args.suffix + ext,
      );
      await writeOutput(dest, out, ext === ".docx");
      rep.outPath = dest;
      console.log(
        `${step}✅ ${name}：${rep.detectBefore}→${rep.detectAfter}（${rep.ms}ms，${raw.length}→${out.length} 字）→ ${path.basename(dest)}`,
      );
      if (didSkip) console.log(`   ⏭ 低收益风险：原样出稿，未改写（默认保护）`);
      // v0.9.66：外部检测器（任意厂商）——原文与产出各送一次，记前后分。
      // 失败只记原因、不中断：检测器额度/网络问题不该让整批去味白跑。
      // v0.9.71：多档时**逐档**送检，横向对比同一篇在不同检测器下的分数。
      if (detectorCfgs.length > 0) {
        const scores: DetectorScoreRow[] = [];
        for (const [idx, cfg] of detectorCfgs.entries()) {
          const label = detectorCfgs.length > 1 ? `#${idx + 1} ` : "";
          try {
            const before = await scoreViaDetector(raw, cfg);
            const after = await scoreViaDetector(out, cfg);
            scores.push({ url: cfg.url, before, after });
            const delta = after - before;
            console.log(
              `   🔎 外部检测器${label}${cfg.url}：${before} → ${after}（${delta > 0 ? "+" : ""}${delta}，负数=更像人写）`,
            );
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            scores.push({ url: cfg.url, before: null, after: null, error: msg });
            console.log(`   ⚠ 外部检测器${label}失败（不影响出稿）：${msg}`);
          }
        }
        rep.detectorScores = scores;
        // 兼容单档读数：顶层字段取**第一档**的结果（旧报告消费方不用改）
        const first = scores[0];
        if (first) {
          rep.detectorBefore = first.before;
          rep.detectorAfter = first.after;
          if (first.error) rep.detectorError = first.error;
        }
      }
      // 默认路径照常改写、但把「其实不用去味」的警告说出来（文案依据换成独立评委实测）；
      // 低收益风险另补一条机制说明（与 advice 解耦：新判据不看 aiScore）。
      if (!didSkip) {
        if (advice.code !== "ok") console.log(`   ⓘ ${advice.message}`);
        if (lowYieldRisk)
          console.log(
            `   ⓘ 低收益风险：书面标记密度≤${LOW_YIELD_FORMAL_PER_1K}/千字，规则引擎主要只能动断句和用词，建议先与原文对比再决定要不要用`,
          );
      }
      if (args.explain) {
        const items = explainChanges(raw, out);
        rep.explain = items;
        // 缩进两格对齐本篇其他行首的 `   `
        console.log(
          formatExplain(items)
            .split("\n")
            .map((l) => `   ${l}`)
            .join("\n"),
        );
      }
      if (cfg) {
        const tag = rep.engine === "llm" ? "LLM" : rep.engine === "mixed" ? "混拼" : "本地回退";
        const rounds = rep.roundScores?.length ? ` 轮次分 [${rep.roundScores.join(", ")}]` : "";
        console.log(`   ${tag}${rounds}${rep.note ? ` · ${rep.note}` : ""}`);
        for (const d of rep.degrade ?? []) console.log(`   ⚠ ${d}`);
      }
      reports[idx] = rep;
      ok++;
    } catch (e) {
      const msg = (e as Error).message;
      console.error(`${step}❌ ${name}：${msg}`);
      reports[idx] = {
        file: name,
        ms: 0,
        charsIn: 0,
        charsOut: 0,
        detectBefore: 0,
        detectAfter: 0,
        ok: false,
        error: msg,
      };
      fail++;
    }
  };
  // v0.9.32：--api（网络等待型）可并发提速；本地引擎是同步 CPU 活，串行即可
  if (cfg && args.jobs > 1) await runPool(files, args.jobs, processOne);
  else for (let i = 0; i < files.length; i++) await processOne(files[i], i);
  const reps = reports.filter((r): r is FileReport => !!r);

  console.log("─".repeat(64));
  const skippedLow = reps.filter((r) => r.skippedLowRisk).length;
  // 把「LLM 试过但最终没交付」单独计数。此前这类篇目只体现在每篇的 stderr 明细里，
  // 批量跑完人只看到「N 成功」，容易以为 LLM 生效了。2026-12-03 实测里 7 项只有 1 次真产出，
  // 全被这层汇总盖掉了。
  const fellBack = cfg
    ? reps.filter((r) => r.ok && r.engine !== "llm" && r.engine !== "mixed").length
    : 0;
  const extras: string[] = [];
  if (fellBack) extras.push(`${fellBack} 篇 LLM 未通过/失败已回退本地`);
  if (skippedLow) extras.push(`${skippedLow} 篇低收益风险原样出稿、未改写`);
  console.log(
    `完成：${ok} 成功 / ${fail} 失败 → ${args.out}${extras.length ? ` ｜ ${extras.join(" · ")}` : ""}`,
  );
  // v0.9.32：收尾汇总。detect 是**本地检测分（detectAI）**（与引擎同源词表），只作趋势参考——
  // 与 humanize_text/quality_report 的 scoreBefore/scoreAfter（去味自评分 aiScore）是两套口径。
  // SKILL.md 里"同源指标非外部真值"的边界同样适用于这行。
  const done = reps.filter((r) => r.ok);
  if (done.length) {
    const sum = (g: (r: FileReport) => number) => done.reduce((s, r) => s + g(r), 0);
    const avg = (g: (r: FileReport) => number) => Math.round(sum(g) / done.length);
    // 语体均值：只在两段都有读数时附加（老报告路径/失败篇不凑数）
    const regPairs = done.filter((r) => r.registerBefore && r.registerAfter);
    const regAvg = (g: (r: FileReport) => number) =>
      Math.round(regPairs.reduce((s, r) => s + g(r), 0) / regPairs.length);
    console.log(
      `汇总：${done.length} 篇 | 引擎耗时 ${sum((r) => r.ms)}ms | ` +
        `字数 ${sum((r) => r.charsIn)}→${sum((r) => r.charsOut)} | ` +
        `AI 味检测分（detectAI，均值）${avg((r) => r.detectBefore)}→${avg((r) => r.detectAfter)}` +
        (regPairs.length
          ? ` | 语体 ${regAvg((r) => r.registerBefore!.index)}→${regAvg((r) => r.registerAfter!.index)}（书面度，非 AI 味）`
          : ""),
    );
  }

  if (args.gate !== undefined) {
    const gate = args.gate;
    const failed = done.filter((r) => !applyGate(r.detectAfter, r.file, gate));
    if (failed.length) {
      console.error(`✗ 门禁：${failed.length}/${done.length} 篇 detectAI 仍高于 ${gate}`);
    } else {
      console.log(`✅ 门禁通过：${done.length} 篇 detectAI 均 ≤ ${gate}`);
    }
  }

  if (args.report) {
    const rp = path.resolve(args.report);
    fs.mkdirSync(path.dirname(rp), { recursive: true });
    // v0.9.92：报告里的凭证一律脱敏。--report 常被当成对外附件（发同事/客户/贴 issue），
    // 明文 key 写进去等于泄漏；这里只保留「有没有配过」。detector 档位的 key 同理。
    const reportArgs = {
      ...args,
      apiKey: args.apiKey ? "***" : "",
      detectorKey: args.detectorKey ? "***" : "",
      detectors: args.detectors.map((d) => ({ ...d, key: d.key ? "***" : "" })),
    };
    fs.writeFileSync(
      rp,
      JSON.stringify(
        {
          ts: new Date().toISOString(),
          args: reportArgs,
          totals: {
            files: reps.length,
            ok,
            fail,
            skippedSuffix: collected.skipped,
            lowYieldRisk: reps.filter((r) => r.lowYieldRisk).length,
            skippedLowRisk: reps.filter((r) => r.skippedLowRisk).length,
            rewriteGateRollback: reps.filter((r) => r.rewriteGate?.action === "rollback").length,
            rewriteGateReview: reps.filter((r) => r.rewriteGate?.action === "review").length,
            structuralApplied: reps.filter((r) => r.structuralApplied).length,
            boundaryCuts: reps.reduce(
              (acc, r) => {
                if (!r.boundaryCuts) return acc;
                acc.totalCuts += r.boundaryCuts.totalCuts;
                for (const [reason, count] of Object.entries(r.boundaryCuts.byReason)) {
                  acc.byReason[reason] = (acc.byReason[reason] ?? 0) + (count ?? 0);
                }
                return acc;
              },
              { totalCuts: 0, byReason: {} as Record<string, number> },
            ),
            pinApplied: reps.filter((r) => r.pins && !r.pins.fallbackToOriginal).length,
            pinFallback: reps.filter((r) => r.pins?.fallbackToOriginal).length,
            pinRetried: reps.filter((r) => r.pinRetried).length,
            charsIn: sum0(reps, (r) => r.charsIn),
            charsOut: sum0(reps, (r) => r.charsOut),
            msTotal: sum0(reps, (r) => r.ms),
          },
          reports: reps,
        },
        null,
        2,
      ),
      "utf-8",
    );
    console.log(`报告：${rp}`);
  }
  if (fail > 0) process.exit(1);
}

// 成功路径也必须显式退出，不能等事件循环自然排空：代理环境（http_proxy 等）下
// 检测器/LLM 的 fetch 被 AbortSignal.timeout 中止后，undici 残留的代理连接会
// 一直挂住事件循环——CLI 已打印「完成」却永不退出（2026-12-12 审计实测：
// fetch 30s 中止后进程 100s 仍存活；无代理时同请求 214ms 失败并正常退出）。
// 各模式靠 process.exitCode 表达结果，这里原样带出。
main().then(
  () => process.exit(process.exitCode ?? 0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
