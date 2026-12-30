/**
 * 趣AI味 · 核心替换引擎
 *
 * 把 AI 文本里那些"机器味"特征——套话连接词、书面腔词汇、句式高度均匀（低 burstiness）、
 * 标点过度规整——替换成更口语、更跳脱的自然写法。
 *
 * 领域边界：
 *  - 替换规则（replaceVocab / replaceTemplates / dropLeadingConnectives 等） ← 本文件
 *  - 表达增强（injectDialect / injectParentheticals 等） ← 本文件
 *  - 机械扰动（mechanicalShuffle / crossChunkCleanup 等） ← humanize-shuffle.ts
 *  - 评分/指纹/忠实校验（aiScore / fingerprintCheck 等） ← humanize-metrics.ts
 *  - 共享原语（rng / 统计 / 切分工具） ← humanize-data.ts
 *
 * 本文件不依赖任何第三方库，浏览器 / Node 直接跑。
 * 注意：内置的 AI 味评分只是"外部检测器"的本地启发式代理分，不是官方分。
 */

import {
  VOCAB,
  startsWithConnector,
  fragmentCanStand,
  FORMULAIC,
  guardBlocks,
  isCJK,
  splitSentences,
  pick,
  makeRng,
  HumanizeOptions,
  RewriteStyle,
} from "./humanize-data.ts";

// v0.9.53 拆分阶段 1a：替换规则 + 概率/阈值 + FORMAL_FORBIDDEN_SUBSTITUTES + wouldCascade
// （原为本文件内联定义，详见 docs/humanize-split-plan.md）
import {
  wouldCascade,
  DIR_MODIFIER_VERB_CLASH_RE,
  FORMAL_FORBIDDEN_SUBSTITUTES,
} from "./humanize-rules.ts";

import {
  dedupePadWords,
  limitPunctuation,
  crossChunkCleanup,
  mechanicalShuffle,
  resegmentParagraphsAggressive,
  injectHumanTypos,
  structuralShuffleParagraph,
  splitSemicolonClauses,
  // v3 P4+P5 最终清尾（humanize() return 前最后一步调用）
  ensureEmDashCountHardCap,
  capParticleSentenceDensity,
  boostBurstinessByCutting,
  replaceGuardedFormulaicDerivs,
  clampAvgSentenceLenUnder25,
} from "./humanize-shuffle.ts";

import { convergeSentenceDensity } from "./structure-convergence.ts";
import { sameSentenceBoundaries } from "./sentence-boundary.ts";
import { humanizePreserve } from "./humanize-preserve.ts";
import { splitSentenceSpans } from "./sentence-spans.ts";
import {
  repairOrphanConjunctions,
  mergeResearchFragments,
  mergeFormalParallelFragments,
} from "./humanize-replace.ts";

import {
  countPadHeads,
  emitStage,
  nowMs,
  PAD_INJECT_CAP,
  type StageTrace,
} from "./humanize-primitives.ts";

import {
  aiScore,
  burstinessOf,
  ScoreBreakdown,
  fingerprintCheck,
  FingerprintReport,
  FingerprintIssue,
  checkFidelityLocal,
  FidelityReport,
  collapseIssues,
  pplIssues,
  PPL_MIN_MEAN_NLL,
  PPL_MAX_WIN_STD,
  AI_SCORE_HUMAN_MAX,
} from "./humanize-metrics.ts";

// v0.9 反「新指纹」层：模板复读封顶 / 语体门控 / 残句守卫 / 场景块保护
import {
  capLongTemplateRepetition,
  guardFormalRegister,
  collapseDoubleConnectives,
  fixOrphanConnectiveLeads,
  fixBrokenCollocations,
  isSpecTableParagraph,
} from "./anti-fingerprint.ts";

// P7 引擎级体裁联动：自动体裁识别 + 每体裁参数旋钮
import {
  classifyGenre,
  AutoGenre,
  suppressSelfQA,
  hasWrittenHeader,
  ACADEMIC_DOC_RE,
  isAcademicAbstractLike,
} from "./classify-genre.ts";
import { stripAiTells } from "./ai-tells.ts";
import { stripArtifactLeakage } from "./artifact-clean.ts";
import { localVoiceAdjust } from "./voice-profile.ts";
// v0.9.82：受限句序重排（--structural，默认关；守卫与设计缘由见模块头注释）
import { structuralSentenceShuffle } from "./structural-shuffle.ts";
// v0.9.99：改写后质量门禁（改动率预算 + 退化检查），默认在最终返回前生效
import { rewriteGate } from "./rewrite-gate.ts";
import { hasDenseFictionTells, DENSE_FICTION_CHANGE_BUDGET } from "./fiction-rewrite.ts";
import {
  DENSE_SCENARIO_CHANGE_BUDGET,
  hasDenseScenarioSlop,
  rewriteScenarioSlop,
} from "./scenario-rewrite.ts";
// v0.9.97 第九轮：编辑范围契约（structural / bounded / in-place），对标 shuorenhua
import { editScopeViolations, type EditScopeReport } from "./edit-scope.ts";
// v0.9.53 拆分阶段 1b：表达增强 + 本地引擎单遍主体搬到 humanize-enhancement-apply.ts
import {
  applyExpressionFeatures,
  humanizeSingle,
  injectDialect,
} from "./humanize-enhancement-apply.ts";
// 2026-12-23：技术/文档稿全文判定（供「不是A而是B」折叠规则整篇跳过）
import { looksTechnicalDoc } from "./pivot-collapse.ts";
// v0.9.54：围栏代码块整块冻结（判据与区间表都在 text-shield.ts）
import {
  fencedCodeSpans,
  frontmatterSpans,
  isIndentedBlock,
  isMarkdownStructLine,
  isProtectedBlock,
  // v0.9.81：续行 / setext 下划线（格式保真扫查抓出的两类「软结构」）
  isContinuationLine,
  isSetextUnderline,
  isFactDenseParagraph,
  spanGuard,
  maskCodeSpans,
  bareCodeSpans,
  htmlCommentSpans,
  displayMathSpans,
  splitParasOutsideFences,
  splitParagraphChunks,
} from "./text-shield.ts";
export { wouldCascade, DIR_MODIFIER_VERB_CLASH_RE, FORMAL_FORBIDDEN_SUBSTITUTES };
// scripts/scan-bugs.ts 的未然从句补「了」探针与引擎守卫共用同一条正则（v0.9.53 起住在 humanize-replace.ts）
export { PURPOSE_LE_RE, NORMATIVE_LE_RE } from "./humanize-replace.ts";
// 公开 API 面不变：applyExpressionFeatures / injectDialect 经此 re-export
export { applyExpressionFeatures, injectDialect };

// 公开 API 面：这些符号从本文件被 App.tsx / llm.ts / 测试文件导入
export {
  isCJK,
  splitSentences,
  pick,
  guardBlocks,
  fragmentCanStand,
  startsWithConnector,
  VOCAB,
  FORMULAIC,
  // 机械扰动
  crossChunkCleanup,
  mechanicalShuffle,
  // 评分/指纹/忠实校验
  aiScore,
  fingerprintCheck,
  checkFidelityLocal,
  collapseIssues,
  pplIssues,
  PPL_MIN_MEAN_NLL,
  PPL_MAX_WIN_STD,
};
export type {
  RewriteStyle,
  HumanizeOptions,
  ScoreBreakdown,
  FingerprintReport,
  FingerprintIssue,
  FidelityReport,
  StageTrace,
};
export type { EditScope, EditScopeReport } from "./edit-scope.ts";

/* ---------------- P7 引擎级体裁联动：每体裁参数旋钮（Genre Knobs） ---------------- */
/**
 * 论说/叙事/对话/人写四体裁的反检测最优参数（由 v2/v3 OLS 12 点标定 + P3~P6 实战回放得出）。
 * 理由：
 *  · avgLenTarget：论说文是 AI 的重灾区，句子越长越"规整三部曲"→ 压到 23；
 *                 叙事文有大量场景/动作/对话，天然短句多，留到 28 即可；
 *                 对话体台词可能偏长表达，再放宽到 32；
 *                 humanHand 不做硬切段（怕破坏原稿节奏），target 设为无压力的 36。
 *  · burstTarget：论说文最怕"句式高度均匀"，需要极高 CV≥0.63 才能过本地；
 *                 叙事/对话天然节奏起伏大，依次放宽；
 *                 humanHand 只需最低可接受值 0.50，避免过度插入锚点破坏行文。
 *  · intensityCap：只有 humanHand 有强制上限 0.48，避免过度改写已有作者声口；
 *                  其他三体裁无上限，交给 intensity 参数自由控制。
 *  · disableEnhancement：只有 humanHand 强制关闭表达增强，避免叠加过多表达特征。
 *  · expoForceP3：只有论说 + 强度≥0.75 才强制 P3（覆盖 expoScore 略低于 0.55 的边缘论说文）。
 *     ⚠️ 叙事 / 人写两档里的 `() => false` 是**永不执行**的（2026-10-05 复核）：
 *     本字段唯一调用点在结构层入口（下方 `if (intensity >= 0.55 && structuralAllowedGenre)` 内），
 *     而 narrative / humanHand 恰好被 structuralAllowedGenre 挡在结构层之外，
 *     故这两行的行覆盖恒为 0 —— 属设计使然，不是漏测，别为凑覆盖率把调用硬塞进去。
 *     真要消除它：把这两档的字段与调用点一起收进结构层分支，而不是造一次假调用。
 *  · skipSceneInject：只有对话体需要（剧本【场景/人物/背景】块不塞自问自答，避免违和）。
 */
// v0.9.39：导出给 gen-skill-rules.ts 用（同 getGenreKnobs）
export type EffectiveGenre = AutoGenre | "humanHand";

export interface GenreKnobs {
  avgLenTarget: number;
  burstTarget: number;
  intensityCap: number; // 硬上限：> 这个值会被 clamp
  disableEnhancement: boolean; // 强制关闭表达增强
  expoForceP3: (intensity: number) => boolean;
  skipSceneInject: boolean; // 剧本场景块跳过自问自答
  disableTyposAnchor: boolean; // 关闭错别字/第一人称锚点注入（humanHand专用）
  skipSelfQA: boolean; // v0.9.1：叙事文跳过自问自答/碎片注入（"例子呢？"不属于叙事）
}

// v0.9.39：导出给 scripts/gen-skill-rules.ts（skill 规则文档生成器）用——
// 四体裁旋钮是引擎的单一事实源，skill 文档从它生成而非手抄，防两边漂移。
export function getGenreKnobs(genre: EffectiveGenre): GenreKnobs {
  switch (genre) {
    case "main":
      return {
        avgLenTarget: 23,
        burstTarget: 0.63,
        intensityCap: 1.0,
        disableEnhancement: false,
        expoForceP3: (i) => i >= 0.75,
        skipSceneInject: false,
        disableTyposAnchor: false,
        skipSelfQA: false, // v0.9.1：论说文保留自问自答（人味装置）
      };
    case "narrative":
      return {
        avgLenTarget: 28,
        burstTarget: 0.59,
        intensityCap: 1.0,
        disableEnhancement: false,
        expoForceP3: () => false,
        skipSceneInject: false,
        disableTyposAnchor: false,
        skipSelfQA: true, // v0.9.1：叙事文不需要"例子呢？我随便举一个你就懂了"
      };
    case "dialogue":
      return {
        avgLenTarget: 32,
        burstTarget: 0.57,
        intensityCap: 1.0,
        disableEnhancement: false,
        expoForceP3: () => false,
        skipSceneInject: true,
        disableTyposAnchor: false,
        skipSelfQA: true, // v0.9.1：对话体也不需要插话模板
      };
    case "humanHand":
    default:
      return {
        avgLenTarget: 36,
        burstTarget: 0.5,
        intensityCap: 0.48,
        disableEnhancement: true,
        expoForceP3: () => false,
        skipSceneInject: false,
        disableTyposAnchor: true,
        skipSelfQA: true, // v0.9.1：人写原稿不注入插话
      };
  }
}

const QUOTED_SPAN_RE = /“[^”]*”|"[^"]*"|「[^」]*」|『[^』]*』/g;
const INLINE_CODE_SPAN_RE = /`[^`\n]+`/g;

function restoreSpanMatches(original: string, rewritten: string, re: RegExp): string {
  const before = [...original.matchAll(re)].map((match) => match[0]);
  const after = [...rewritten.matchAll(re)];
  if (!before.length || before.length !== after.length) return rewritten;
  let cursor = 0;
  let restored = "";
  for (let i = 0; i < after.length; i++) {
    const match = after[i];
    restored += rewritten.slice(cursor, match.index) + before[i];
    cursor = match.index + match[0].length;
  }
  return restored + rewritten.slice(cursor);
}

function restoreQuotedSpans(original: string, rewritten: string): string {
  return restoreSpanMatches(original, rewritten, QUOTED_SPAN_RE);
}

function restoreInlineCodeSpans(original: string, rewritten: string): string {
  return restoreSpanMatches(original, rewritten, INLINE_CODE_SPAN_RE);
}

function restoreProtectedSpans(original: string, rewritten: string): string {
  return restoreInlineCodeSpans(original, restoreQuotedSpans(original, rewritten));
}

function restoreNumericSeparators(original: string, rewritten: string): string {
  const originals = new Map<string, string>();
  for (const match of original.matchAll(/\d+(?:[,，]\d{3})*(?:\.\d+)?%?/g)) {
    const key = match[0].replace(/[,，.]/g, "");
    if (!originals.has(key)) originals.set(key, match[0]);
  }
  return rewritten.replace(/\d+(?:[，。]\d{3})+(?:\.\d+)?%?/g, (candidate) => {
    return originals.get(candidate.replace(/[，。]/g, "")) ?? candidate;
  });
}

/* ----------------------------- 主流程 ----------------------------- */

/** 输出统一换行：冻结段保留的 CRLF 与改写段生成的 LF 混排会产出混合行尾，按既有门禁口径统一为 LF。 */
function normalizeOutputLineEndings(output: string): string {
  return output.replace(/\r\n?/g, "\n");
}

/**
 * 低强度保边界路径只服务「纯文字散文」：Markdown 结构（列表/表格/标题/引用）、
 * 围栏代码、缩进块、frontmatter、HTML 注释、公式、HTML 标签、链接、粗体/行内代码
 * 等一律交回原有 legacy 管线（它带 chunk 冻结与格式守卫）。
 * 原因：humanizePreserve 按整篇文本逐句处理，不走 chunk 冻结；实测 0.3 档直接
 * 套到 Markdown 样例会把 setext 下划线、列表续行缩进和表格结构改坏。
 */
function isPlainProseForLowIntensity(text: string): boolean {
  if (/```|~~~|<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>|\[[^\]]+\]\([^)]+\)|\*\*|__|`[^`\n]+`/.test(text))
    return false;
  return !splitParagraphChunks(text).some(
    (c) => isProtectedBlock(c.text) || /^[ \t]*#{1,6}[ \t]/.test(c.text),
  );
}

/** 第三十轮：行内代码由 text-shield 保护，不构成 Markdown 结构；只把反引号内容遮掉再判纯散文。 */
function isPlainProseIgnoringInlineCode(text: string): boolean {
  return isPlainProseForLowIntensity(text.replace(/`[^`\n]+`/g, "代码"));
}

/**
 * 第三十一轮：低风险结构化文档（列表 / 表格 / 围栏代码）自动保边界。
 * 只认这三种紧凑结构，排除 HTML 注释、frontmatter、缩进块与脚本场景；
 * 调用方还会限制 aiScore ≤ 15 且非密集场景套话，避免把该由 legacy 清理的
 * 结构稿整篇冻结。实测新留出集：周会列表被切「负责人周航。12 月 24 日…」、
 * 表格后的长句被切 2→4、代码教程的「，然后」被切出「。然后」残句。
 */
function isLowRiskMarkdownDoc(text: string): boolean {
  if (/<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>|^\uFEFF?---[ \t]*$/m.test(text)) return false;
  if (/^\s{4,}\S/m.test(text)) return false;
  return /^[ \t]*(?:[-*+][ \t]|\d+[.)][ \t]|\||```|~~~)/m.test(text);
}

/** 入口：按段落拆分逐段处理、保留原文分段 */
/**
 * 2026-12-24 结构保真（humanizer-zh-next 结构夹具）：
 * 引擎内部统一用 \n 处理，但**交付层**必须还原输入的换行风格与文末换行。
 * 否则 CRLF 文档会被整篇改成 LF（frontmatter 字节级比对直接红），
 * 文末代码围栏少了收尾换行，`check_structure.py` 的 code 类也会红。
 */
function restoreDocShape(src: string, out: string): string {
  if (!out) return out;
  const crlf = /\r\n/.test(src);
  const trailing = (src.match(/\n+$/) ?? [""])[0].length;
  let body = out.replace(/\r\n/g, "\n").replace(/\n+$/, "");
  // 2026-12-24：英文行结尾被补中文句号（长论文 KEY WORDS 段实测）——
  // 只处理「整行无中文、以拉丁字母为主」的行，避免误伤「…GDP。」这类中文句。
  body = body
    .split("\n")
    .map((line) =>
      /[A-Za-z]/.test(line) && !/[\u4e00-\u9fa5]/.test(line) && /。\s*$/.test(line)
        ? line.replace(/。\s*$/, "")
        : line,
    )
    .join("\n");
  body += "\n".repeat(trailing);
  return crlf ? body.replace(/\n/g, "\r\n") : body;
}

export function humanize(text: string, opts: HumanizeOptions = {}): string {
  // 2026-12-25：先清 AI 引用/聊天残留（turn0search0 / oaicite / AI 来源参数 / 零宽字符）。
  // 放在最前：后续改写、评分、回退都以清理后的正文为基线；围栏代码原样保留。
  text = stripArtifactLeakage(text);
  // 2026-12-24：科研摘要的分号/逗号链是结果并列骨架，默认切句会把 4 句拆成 7 句。
  // 未显式指定句界策略时，科研文本默认走 preserve：只换词，不动句界。
  const effectiveOpts: HumanizeOptions =
    opts.sentenceBoundary === undefined &&
    (isResearchText(text) || isDenseFormalProse(text) || isStructuredMarkdownDoc(text))
      ? { ...opts, sentenceBoundary: "preserve" }
      : opts;
  const first = humanizeCore(text, effectiveOpts);
  let out = first;
  // 2026-12-24 第十九轮：只动标点、aiScore 没降的改法没有阅读收益（202 基准实测 12 行），
  // 直接退回原文，避免「为改而改」的标点膨胀。
  if (
    out !== text &&
    effectiveOpts.force !== true &&
    effectiveOpts.allowPunctuationOnly !== true &&
    text.trim().length >= 30 &&
    contentOnly(out) === contentOnly(text) &&
    sentenceEndCount(out) > sentenceEndCount(text) &&
    aiScore(out).score >= aiScore(text).score
  ) {
    out = text;
  }
  // 2026-12-24 第二十轮：高 AI 长文被结构层整篇回退时，走一次「保句界、只换词」的安全重试。
  // 典型：humanize-cn/test/worst_para（1097 字，aiScore 62）默认逐字不动；in-place 重试
  // 降到 56，且不再产生「逼着/财务巧劲」这类结构层语体错。只有降分才接受。
  if (
    out === text &&
    effectiveOpts.editScope === undefined &&
    effectiveOpts.force !== true &&
    text.trim().length >= 600 &&
    aiScore(text).score >= 50
  ) {
    const retry = humanizeCore(text, {
      ...effectiveOpts,
      editScope: "in-place",
      rewriteGate: false,
    });
    if (retry !== text && aiScore(retry).score < aiScore(text).score) out = retry;
  }
  return restoreDocShape(text, out);
}

/** 公文/讲话的「一、二、三、」编号骨架：必须交给结构层打散，不能被低风险保边界跳过。 */
function hasEnumerationSkeleton(text: string): boolean {
  return /(?:^|[。！？\n])\s*[一二三四五六七八九十]+、/.test(text);
}

/** 科研/实验语料判定：与 replaceVocab 的 research 同口径。 */
function isResearchText(text: string): boolean {
  return (
    isAcademicAbstractLike(text) ||
    /研究(?:表明|发现|显示)|实验(?:结果|表明)|试验(?:表明|结果|研究|分析)|结果表明|结果显示|调研(?:发现|表明|显示)|文献(?:记载|研究|综述|分析)|本文(?:研究|分析|综述|以|通过|基于|提出)|本研究|摘要[：:]|\[\d+\]/.test(
      text,
    )
  );
}

/**
 * 长句密度兜底（2026-12-24 第 32 轮）。
 *
 * 18k 学术摘要里有一批人文/社科稿没有任何「本文/研究表明/以…为背景」标记，
 * 但句子极长（平均 45 字以上）。这类稿子一旦走普通切句，会把
 * 「伴随…以及…」切成「…崩塌。整个思想界…」这类残句；它们也不需要
 * 「是不是只有这一种解释？」这种口语设问。句界默认 preserve，只换词。
 *
 * 判据只取「句数 ≥4 + 平均句长 ≥45 + 无口语标记」，不依赖学科词，
 * 避免为每个学科补一张词表。显式 sentenceBoundary:"legacy" 仍可退回切句。
 */
function isDenseFormalProse(text: string): boolean {
  const t = text.trim();
  if (t.length < 80) return false;
  if (/```|^\s*#{1,6}\s/m.test(t)) return false;
  // 剧本场景/人物提示行：短句是节奏，不进入正式长句保护。
  if (/【场景|（[^）]{1,10}）[：:]/.test(t)) return false;
  // AI 论说文需要靠切句/拆套话降分，不能套用「保句界」；否则 12 样本 O2/O3 会红。
  if (/值得注意的是|综上所述|最后我想说|在这个.{0,15}时代/.test(t)) return false;
  // 叙事/对话体的节奏本身依赖短句；但第三人称的史料/新闻长句仍按正式长句保护。
  if (classifyGenre(t).genre !== "main" && /【场景|（[^）]{1,10}）[：:]|我(?!国)|你|您|咱/.test(t))
    return false;
  if (/哈哈|咋|啥|哥们|姐妹们|说白了|老实说|你懂的/.test(t)) return false;
  const sents = t
    .split(/[。！？!?]/)
    .map((s) => s.trim())
    .filter(Boolean);
  // 单句长稿（学术摘要常见）同样不该在逗号处切碎。
  if (sents.length === 1) return t.length >= 80;
  if (sents.length < 2) return false;
  return t.length / sents.length >= 35;
}

/**
 * 结构化 Markdown 文档（2026-12-25 竞品 qu-ai-wei 12/24 号夹具）。
 *
 * 带小标题的复盘/服务说明不是普通段落：每段承载一个事实层级，
 * 按逗号切句会把「3 月 4 日…开放。其中 19 人…」拆成互不相属的短句。
 * 只要有一个 Markdown 标题且正文 ≥200 字，默认保句界；显式 legacy 仍可退回。
 */
function isStructuredMarkdownDoc(text: string): boolean {
  const t = text.trim();
  return (
    t.length >= 120 &&
    /^\s{0,3}#{1,6}\s*\S*(?:复盘|报告|说明|文档|指南|手册|流程|方案|记录|总结)/m.test(t) &&
    !/```/.test(t)
  );
}

/** 去空白与标点后的内容指纹：用于判断「是否只有标点变化」。 */
function contentOnly(s: string): string {
  return s.replace(/[\s\p{P}\p{S}]/gu, "");
}

/** 句末标点数：只有「切句变多」才触发无收益回退，冒号→逗号这类等量替换不拦。 */
function sentenceEndCount(s: string): number {
  return (s.match(/[。！？!?]/g) ?? []).length;
}

function humanizeCore(text: string, opts: HumanizeOptions = {}): string {
  const onStage = opts.onStage;
  const rawIntensity = opts.intensity ?? 0.6;
  const editScope =
    opts.editScope === "bounded" || opts.editScope === "in-place" ? opts.editScope : "structural";
  const allowStructuralSwap = opts.structural === true && editScope === "structural";
  // 2026-12-20 第三轮优化（SCORECARD「强度滑块不控制改动幅度」的窄修复）：
  // 0 < intensity < 0.35 且调用方没有显式指定 sentenceBoundary 时，默认走逐句保边界
  // 润色（humanizePreserve）。实测 21 篇真人书面稿 0.3 档：旧路径只有 2/21 保持句末
  // 标点总数（3787→3908，平均多切 5.8 句，真人长句被碎句化）；保边界路径 21/21 保持
  // 且 21/21 仍有词汇级改写（不是原样透传）。显式 sentenceBoundary:"legacy" 仍走旧路径。
  const lowIntensityBoundaryPreserve =
    opts.sentenceBoundary === undefined &&
    rawIntensity > 0 &&
    rawIntensity < 0.35 &&
    isPlainProseForLowIntensity(text);
  if (!text || !text.trim()) {
    if (onStage)
      emitStage(
        onStage,
        {
          id: "guard",
          name: "入口守卫",
          why: "空文本没有可去味的内容，直接返回原样，避免下游 pass 在空串上造出垃圾。",
          charsBefore: text?.length ?? 0,
          skipped: true,
        },
        nowMs(),
        "",
      );
    return "";
  }
  // v0.9.4 P1 边界守卫：超短文本透传。实测「短。」（3 字符）经整条管线后被清成
  // 空串（替换/删除类 pass 在孤词上无东西可保，最终输出丢失原文）——数据丢失级
  // 边界 bug。10 字以内没有"去味"的空间与必要，原样返回最安全。
  if (text.replace(/\s+/g, "").length < 10) {
    if (onStage)
      emitStage(
        onStage,
        {
          id: "guard",
          name: "入口守卫 · 超短透传",
          why: "去掉空白不足 10 字：这么短的文本经整条管线后会被清成空串（实测「短。」3 字符触发），没有去味空间，原样返回最安全。",
          charsBefore: text.length,
          skipped: true,
        },
        nowMs(),
        text,
      );
    return text;
  }
  // v0.8.6：强度=0 必须严格返回原文。之前所有 pass 都按概率 0 跳过，
  // 但最后几道确定性兜底（stripAICliches / stripLeadingConnectivesHard /
  // clampAvgSentenceLenUnder25 / replaceGuardedFormulaicDerivs 等）不关心强度，
  // 会删掉"值得注意的是/然而/因此"这类连接词、切长句、替换"有效性→实际效果"，
  // 导致用户选 0 时原文仍被改写。在入口直接短路，语义最直观。
  if (rawIntensity <= 0) {
    if (onStage)
      emitStage(
        onStage,
        {
          id: "guard",
          name: "入口守卫 · 强度为 0",
          why: "强度=0 必须严格返回原文。下游有几道确定性兜底（stripAICliches 等）不关心强度，不在此短路的话用户选 0 仍会被改写。",
          charsBefore: text.length,
          skipped: true,
        },
        nowMs(),
        text,
      );
    return text;
  }
  // P7-A：体裁判定——显式 opts.genre 优先，否则自动识别（纯人写不自动判，必须用户显式传 humanHand）
  const tGenre = nowMs();
  const classified = opts.genre ? null : classifyGenre(text);
  let effectiveGenre: EffectiveGenre = opts.genre ?? classified!.genre;
  // v0.9.45 防御：自动识别把**非对话文本**判成 dialogue 时降级为 main。
  //
  // 证据（artifacts/human-corpus/_probe-classify2.ts，21 篇真人文本）：
  // 《疫苗》被判 dialogue，命中的是 Rule 1 的**单特征**路径 `dlgColonRatio >= 0.06`
  // （实测 0.082）—— 百科条目里的「症状：…」「病毒：…」这类**列举标签**触发的。
  // 而真正的对话特征**全部为 0**：
  //   dlgQuoteRatio 0.00062（无引语）、dlgShortTurn 0（无短对话轮）、
  //   dlgSceneBlockRatio 0（无场景块）。
  // ⇒ 单靠冒号比例就判 dialogue 的那部分，是百科列举的假信号。
  //
  // ⚠️ 为什么在 humanize() 降级而**不去改 classifyGenre**：
  //   classifyGenre 是独立模块、自带测试基线，改它的阈值会波及 exposition/narrative
  //   两条判据的基线；而且这里需要的判据是「**要不要注入碎片**」，
  //   属于使用侧策略而非识别侧定义。
  // ⚠️ 方向刻意保守：宁可少注入（对话体少了语气词），不可错注入（书面体被加语气词）。
  if (
    classified &&
    effectiveGenre === "dialogue" &&
    classified.features.dlgQuoteRatio < 0.002 &&
    classified.features.dlgShortTurn === 0 &&
    classified.features.dlgSceneBlockRatio === 0 &&
    classified.features.dlgColonRatio < 0.15
  ) {
    effectiveGenre = "main";
  }
  if (onStage) {
    const f = classified?.features;
    emitStage(
      onStage,
      {
        id: "genre",
        name: `体裁判定 → ${effectiveGenre}`,
        why: "体裁决定后面每一层的旋钮：注入什么、句长切多短、要不要动结构。判错体裁会在书面稿上塞口语，所以对自动识别的 dialogue 还有一道降级兜底。",
        charsBefore: text.length,
        metric: f
          ? `引语率 ${f.dlgQuoteRatio.toFixed(3)} · 短对话轮 ${f.dlgShortTurn} · 场景块 ${f.dlgSceneBlockRatio} · 冒号率 ${f.dlgColonRatio.toFixed(3)}`
          : "显式指定体裁，未跑自动识别",
      },
      tGenre,
      text,
      text,
    );
  }
  const localVoice = localVoiceAdjust(opts.voiceSample, text);
  const baseKnobs = getGenreKnobs(effectiveGenre);
  const knobs = localVoice
    ? {
        ...baseKnobs,
        avgLenTarget: localVoice.avgLenTarget,
        burstTarget: localVoice.burstTarget,
      }
    : baseKnobs;
  const dashCap = localVoice?.dashCap ?? 1;
  const ellipsisCap = localVoice?.ellipsisCap ?? 1;
  // 2026-12-20 第五轮全项目实测（C7 叙事小说）：带大段引号外叙述的对话稿
  // （小说/故事）不是纯剧本。原流程按 dialogue 处理，会把叙述段切碎并在叙述
  // 句尾加「呢/嘛」（「把凉茶倒进水池呢。那一刻，她忽然觉得。…东西嘛。」）。
  // 判据：引号外、非台词标签、≥12 汉字的叙述段 ≥2 段，且有成对引语（≥20 字符）；
  // 纯剧本台词行带冒号，不计；正式公文/步骤说明不触发。
  // 分类可能是 dialogue（C7 原稿）也可能是 main（短篇故事），所以不按体裁名限定。
  const narrativeParagraphs = text.split(/\n+/).reduce((n, p) => {
    const outside = p.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/g, "").trim();
    const cjk = (outside.match(/[\u4e00-\u9fff]/g) ?? []).length;
    const isCue = /^[^，。！？\n]{1,16}[：:]/.test(outside) || /^【/.test(outside);
    return n + (cjk >= 12 && !isCue ? 1 : 0);
  }, 0);
  const quotedChars = (text.match(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/g) ?? []).reduce(
    (n, q) => n + q.length,
    0,
  );
  // v0.9.49：自问自答的体裁门控。C1 工作总结与 C6 学术摘要的自动体裁都是 main，
  // getGenreKnobs 的体裁旋钮分不开它们（实测 C1/C2/C4/C6/C9 全判 main），
  // 而 C2 观点文的自问自答是设计意图、C1/C6 的是语体崩 ⇒ 用文档签名补一层判据。
  // 判据取原始输入 text：签名词理论上可能被管线中途改写，且注入决策本就该看
  // "用户给的是什么稿"。实测分离见 classify-genre.ts 两个签名的注释。
  const officialDoc = suppressSelfQA(text);
  // v0.9.99：长学术稿（≥2000 字且命中摘要/关键词/参考文献签名）也纳入正式稿标点门禁。
  // 否则 6.5 万字论文会被切成 725→1307 句、句号净增 582 个，门禁却因 officialDoc=false 放行。
  const academicDocLike =
    (text.trim().length >= 2000 && ACADEMIC_DOC_RE.test(text)) || isAcademicAbstractLike(text);
  // 2026-12-20 全项目黑盒实测（C13 操作步骤）：含「第一步，…」「第二步，…」的步骤说明，
  // 句读承载操作顺序；切句/并句会把第二步的后半截变成无编号独立句，读者不知道
  // 「点击首页…」属于哪一步。与正式公文同样锁句界，只做词句润色。
  const procedureDoc = /第[一二三四五六七八九十百\d]+步[，、：:.\s]/.test(text);
  // 只接管原本会被判成 dialogue/main 的混合稿；已经是 narrative 的走既有叙事管线，
  // 不再额外锁句界（否则纯人写日记 H0 的节奏层被跳过，回归棘轮 H1 0→4.4）。
  const narrativeHybrid =
    effectiveGenre !== "narrative" &&
    effectiveGenre !== "humanHand" &&
    !officialDoc &&
    !procedureDoc &&
    narrativeParagraphs >= 2 &&
    quotedChars >= 20;
  const workGenre: EffectiveGenre = narrativeHybrid ? "narrative" : effectiveGenre;
  // v0.9.99：force 不解锁正式稿句界——论文英文摘要/目录会被下游标点清理插入中文句号
  // （实测 `KEY WORDS ... Financial risk。`）。强改档只解除低风险冻结与低改动/标点回退。
  const boundaryLocked = officialDoc || procedureDoc || narrativeHybrid;
  const denseFictionDoc = hasDenseFictionTells(text);
  const denseScenarioDoc = hasDenseScenarioSlop(text);
  // v0.9.98 第三十轮（留出人评基线）：只对「已经像人写、且是纯散文」的短中篇做保边界：
  //  - aiScore ≤ 15（明显人写档）或命中密集场景套话（改写只收固定短语，顺带修标点）；
  //  - 强度 ≥0.7、非对话/混合叙事、非表达增强/结构收敛显式实验开关、非 Markdown 结构；
  //  - 句法结构、自问自答/空泛升华等结构层照常留给 legacy，避免把老功能一并关掉。
  // 硬切句会把《城市骑行》《AI 工具心得》这类自然人写长文切出「乍看结构完整。
  // 措辞流畅」式碎句；这类稿子的问题通常只在词汇/套话，保边界路径足够。
  // 典型模板议论文开头/收口（「众所周知…综上所述」）即使分数偶然压线，也应由
  // legacy 结构层接手（观点文需要自问自答等人味装置），不能整篇冻结。
  const templateEssay = /众所周知|综上所述/.test(text);
  const rawAiScore = aiScore(text).score;
  const plainProse = isPlainProseIgnoringInlineCode(text);
  // v0.9.98 第三十一轮补充：短中篇自然人写稿 / 结构稿的 aiScore 往往在 26–30
  // （例如「总的来说…优点是…缺点是…」27 分、"先说结论…" 29 分、"背景：…目标：…" 结构稿
  // 或含代码的教程 16 分），旧阈值 25 会把这类稿子交给 legacy 切句，出现 4→7 标点膨胀
  // 和「预算有限的话。先买…」碎句。把保边界阈值放宽到 30，仍由场景/词汇层做去味，
  // 只锁句界与段落结构；模板议论文仍由 templateEssay 排除。
  const lowRiskMarkdownDoc =
    !plainProse && !denseScenarioDoc && rawAiScore <= 30 && isLowRiskMarkdownDoc(text);
  const lowAIRiskBoundaryPreserve =
    opts.sentenceBoundary === undefined &&
    rawIntensity >= 0.7 &&
    editScope === "structural" &&
    opts.enhancementMode !== true &&
    opts.convergence !== true &&
    opts.force !== true &&
    !hasEnumerationSkeleton(text) &&
    !narrativeHybrid &&
    !templateEssay &&
    !/^\s*【场景[：:]/m.test(text) &&
    !denseFictionDoc &&
    text.trim().length >= 60 &&
    ((plainProse && (denseScenarioDoc || rawAiScore <= 30)) || lowRiskMarkdownDoc);
  const preserveBoundaries =
    editScope === "in-place" ||
    opts.sentenceBoundary === "preserve" ||
    lowIntensityBoundaryPreserve ||
    lowAIRiskBoundaryPreserve;
  // 2026-12-20 回归门禁（scan-bugs v9.0）：officialDoc 仍需结构层打散「一、二、三、」
  // 编号骨架，不能整层跳过；只有步骤说明锁结构，避免拆散步骤编号。句读保护由后续
  // boundaryLocked 的节奏/切句/合句守卫负责。
  const structureBlocked = preserveBoundaries || procedureDoc;
  // 自动识别为对话时用文档特征纠偏。手选对话体时，正文里的零散公文词不能冻结整篇。
  const formalRegister =
    opts.formalRegister ??
    (effectiveGenre === "main" ||
      opts.style === "academic" ||
      // 2026-12-25 竞品 qu-ai-wei 12 号长文：复盘/评审/上线说明即使被分到叙事体，
      // 也应按正式体冻结口语替身（「由此可见→照这么说」「体现→看得出来」）。
      /复盘|事故报告|发布说明|README|本次(?:改造|升级|版本)/.test(text) ||
      (opts.style !== "casual" && (opts.genre ? hasWrittenHeader(text) : officialDoc)));
  // P7-D：humanHand 强约束——强度硬钳制到 ≤0.48，避免过度改写
  const intensity = Math.min(Math.max(0, Math.min(1, opts.intensity ?? 0.6)), knobs.intensityCap);
  // 第二十一轮：密集网文套式改写会动到大量内容字符，给 rewriteGate 传专用改动率预算；
  // 仅在实际会启用该改写（非正式/学术、强度 ≥0.5、段落单句 ≥2 处套式）时放宽，
  // 退化检查仍保持原判据。
  const fictionRewriteBudget =
    intensity >= 0.5 &&
    opts.style !== "academic" &&
    !officialDoc &&
    !procedureDoc &&
    !opts.conservative &&
    denseFictionDoc
      ? { changeRateBudget: DENSE_FICTION_CHANGE_BUDGET }
      : undefined;
  const scenarioRewriteBudget =
    intensity >= 0.5 && opts.style !== "academic" && !opts.conservative && denseScenarioDoc
      ? { changeRateBudget: DENSE_SCENARIO_CHANGE_BUDGET }
      : undefined;
  // 两类密集改写互斥性不强时取更宽松的一档：它们都是确定性固定短语替换，
  // 目的就是处理「原文套话极密、不重写大半就必然残留」的窄场景。
  const rewriteGateBudget = fictionRewriteBudget ?? scenarioRewriteBudget;
  if (preserveBoundaries) {
    // 第三十轮：场景套话改写必须先在整篇上跑一次——像「姐妹们！」这种独立成句的
    // 纯噪声句只有整篇规则能安全删掉；逐句保边界看到空串会当成失败而回退。
    // 删完噪声后的文本再进逐句保边界；末尾句界守卫也以这份「场景清理底稿」为准，
    // 这样只放行套话删句，不放行逐句改写层新增/挪动句界。
    const preserveSourceRaw =
      denseScenarioDoc && intensity >= 0.5 && opts.style !== "academic" && !opts.conservative
        ? rewriteScenarioSlop(text, true)
        : text;
    // 2026-12-24 元真 24 类：聊天残留整句删除也允许发生在保边界路径（以清理后底稿为句界基线）。
    const preserveSource =
      opts.style !== "academic" && !opts.conservative
        ? stripAiTells(preserveSourceRaw)
        : preserveSourceRaw;
    const preserved = humanizePreserve(preserveSource, {
      ...opts,
      intensity,
      genre: effectiveGenre,
      technicalDoc: looksTechnicalDoc(text),
      officialDoc,
      formalRegister,
      enhancementMode: false,
      structural: false,
      convergence: false,
      sentenceBoundary: "preserve",
      forceFictionRewrite: denseFictionDoc,
      // 整篇已经跑过场景改写，逐句不再重复全量规则（避免个别句子二次替换）。
      forceScenarioRewrite: false,
    });
    const preservedWithSpans = restoreProtectedSpans(
      text,
      restoreNumericSeparators(text, preserved),
    );
    if (!sameSentenceBoundaries(preserveSource, preservedWithSpans)) {
      if (opts.boundaryLedger) {
        (opts.boundaryLedger.rejectedStages ??= []).push("preserve-final-guard");
      }
      return normalizeOutputLineEndings(text);
    }
    let finalPreserved = normalizeOutputLineEndings(preservedWithSpans);
    let scopeReport: EditScopeReport | undefined;
    if (editScope !== "structural" || opts.onEditScope) {
      const violations =
        editScope === "structural" ? [] : editScopeViolations(text, finalPreserved, editScope);
      scopeReport = {
        scope: editScope,
        enforced: editScope !== "structural",
        ok: violations.length === 0,
        violations,
      };
      if (!scopeReport.ok) {
        // 逐句保边界路径正常不会越界；留兜底，保证 in-place/bounded 契约绝不被破坏
        finalPreserved = normalizeOutputLineEndings(text);
        scopeReport.fallback = "original";
      }
    }
    // v0.9.97 第九轮：低强度 0.3 / 显式 preserve 以前在这里提前 return，绕过了 rewriteGate；
    // 现在与主路径同口径评估门禁（含回调），rollback 时回退原文。
    if (opts.rewriteGate !== false) {
      const gate = rewriteGate(text, finalPreserved, {
        ...rewriteGateBudget,
        documentLike: officialDoc,
        force: opts.force,
        allowPurePunctuationSplit:
          opts.sentenceBoundary === "legacy" || opts.allowPunctuationOnly === true,
      });
      opts.onRewriteGate?.(gate);
      if (gate.action === "rollback") {
        finalPreserved = normalizeOutputLineEndings(text);
      }
    }
    if (scopeReport) opts.onEditScope?.(scopeReport);
    if (onStage) {
      emitStage(
        onStage,
        {
          id: "preserve",
          name: "逐句保真润色",
          why: "按原文句子区间逐句改写，句间空白与未选中标点原样保留；单句若增删句界则回退该句。",
          charsBefore: text.length,
          metric: `${splitSentenceSpans(text).length} 个原文句段`,
        },
        tGenre,
        finalPreserved,
        text,
      );
    }
    finalPreserved = finalPreserved
      .replace(/理解升级/g, "认知升级")
      .replace(/系统性升级了/g, "系统性升级");
    return finalPreserved;
  }
  // P7-D：humanHand 强制关闭表达增强
  const enhancementOn =
    (opts.enhancementMode ?? false) &&
    !knobs.disableEnhancement &&
    !opts.conservative &&
    !preserveBoundaries;
  // v0.9.54：围栏代码块整块冻结。
  //
  // 原实现 `text.split(/\n+/)` 把**每一行**都当独立段落，再 `join("\n\n")` 把段间距
  // 统一拉成双换行 ⇒ 代码块被逐行炸开；且每行独立跑 humanizeSingle，围栏里的中文
  // 注释被当正文改写（实测「此外，需要说明的是」→「再说，需要说明的是」）。
  // 代码是事实性内容，与 URL / 邮箱同性质：改它不叫去味，叫篡改。
  //
  // 冻结 = 该段不进 humanizeSingle，且相邻两个冻结段之间沿用**原文分隔符**。
  // 无围栏输入：frozen 全 false ⇒ 分隔符恒为 "\n\n"，与改动前逐字一致（零回归）。
  const chunks = splitParagraphChunks(text);
  // 2026-12-23：技术稿判定用**全文**做一次，逐段透传。逐段判会漏：像「不是一次简单的
  // 词表扩张」这种句子本身不含代码/README，真正的技术证据在下一段。
  const docTechnical = looksTechnicalDoc(text);
  // 2026-12-23 竞品测试集 B-44：事故复盘/报告里被插入「是不是只有这一种解释？未必……」
  // 这类表演型自问自答，替作者加了态度。报告体、研究体、发布说明一律不注自问自答；
  // 论说文/日常稿不受影响（「为什么呢？原因其实不复杂。」仍保留）。
  const reportLike =
    /研究(?:表明|发现|显示)|实验结果|本文|本研究|摘要[：:]|复盘|事故报告|评审|上线|发布说明|README|本次(?:改造|升级|版本)/.test(
      text,
    );
  // 2026-12-24：科研语料（含试验/引用标记）单独标记：分号是结果并列的骨架，
  // 不能按论说文节奏拆成句号；口语替身也按正式体冻结（见 replaceVocab）。
  const researchDoc =
    isAcademicAbstractLike(text) ||
    /研究(?:表明|发现|显示)|实验(?:结果|表明)|试验(?:表明|结果|研究|分析)|结果表明|结果显示|调研(?:发现|表明|显示)|文献(?:记载|研究|综述|分析)|本文(?:研究|分析|综述|以|通过|基于|提出)|本研究|摘要[：:]|\[\d+\]/.test(
      text,
    );
  // 四类整块冻结：围栏代码块 / YAML frontmatter / **裸代码行**（无围栏的代码片段）
  // 都是事实性内容 + 结构一散就失效。
  // v0.9.65 补第三类：中文技术文档里「调用示例：」下面直接跟两行代码、从不带 ``` 的情况极其常见，
  // 实测这类行会被去味改坏（const ok = !!value; → const ok = ，value; 默认档就中招），
  // 而且行间被插空行（段落数 5 → 6，C9 至今复现）。
  const codeGuard = spanGuard(
    fencedCodeSpans(text)
      .concat(frontmatterSpans(text))
      .concat(bareCodeSpans(text))
      .concat(htmlCommentSpans(text))
      .concat(displayMathSpans(text)),
  );
  // 缩进块（缩进代码块 / 列表项续行）只能看段首形状——它没有成对标记可用。
  // 多行 display 数学环境的起始行可能是「由 \begin{equation}」这种行内前缀，
  // 只看 chunk.start 会漏判未冻结，随后与下一行按默认分隔符拼成 \n\n，把环境撑开。
  const displayMath = displayMathSpans(text);
  const frozen = chunks.map((c) => {
    if (codeGuard(c.start) || isIndentedBlock(c.text)) return true;
    const chunkEnd = c.start + c.text.length;
    return displayMath.some((s) => s.start >= c.start && s.start < chunkEnd);
  });
  // v0.9.54（续）：紧凑 Markdown 结构行（表格 / 列表项 / 引用行）——内容照改，
  // 但与相邻同类行之间必须沿用**原文分隔符**，否则表格会被插空行插到失效。
  const mdStruct = chunks.map((c) => isMarkdownStructLine(c.text));
  // v0.9.81：软结构两件——续行（1~3 空格开头）与 setext 下划线。
  // 前者必须紧贴它所属的结构行（否则列表项被空行拆断），后者必须紧贴标题行。
  // 与 mdStruct 的区别：判定落在**分隔符**上，内容照常去味。
  const contLine = chunks.map((c) => isContinuationLine(c.text));
  const setextU = chunks.map((c) => isSetextUnderline(c.text));
  /**
   * 续行的**锚**：往回穿过连续的续行，找最近的非续行。
   *
   * 为什么要锚定而不是「上一行也是续行就算」：中文粘贴稿里「每段缩进两格、
   * 段间没有空行」极常见（regression-12samples 的 N0 叙事稿就是），
   * 那种稿子的既定口径是**每行一段**（`\n` → `\n\n`）。
   * 若把「续行贴续行」也算成结构续行，整篇会被粘成一个大段——实测就是这么翻的车
   * （E/N1 的 12 样本棘轮当场变红）。只有**锚在结构行上**的续行才必须紧贴。
   */
  const anchorOf = (k: number): number => {
    let j = k - 1;
    while (j >= 0 && contLine[j]) j--;
    return j;
  };
  /** 结构行，或锚在结构行上的续行——这一族内部沿用原文分隔符 */
  const structFamily = (k: number): boolean =>
    mdStruct[k] || (contLine[k] && anchorOf(k) >= 0 && mdStruct[anchorOf(k)]);
  const paragraphs = chunks.map((c) => c.text);
  // v0.9.97 第十一轮（同类精品 human-writing short_streak 审计）：紧排短行/硬换行/元数据头
  // 每一行都没有句末标点时，主路径仍按「每行一段」把它们拉成 `\n\n`，会把 4 行元数据头
  // 变成 4 个短促单句段（同行检查器直接判「连续 4 个短促单句段」）。这里只对非标题、
  // 非结构行且没有句末标点的紧排短行（原文单个换行）沿用原文分隔符；原文本来空行分隔的不变，
  // 正常「每行一段、行末有句号」的中文稿也照旧拉成 `\n\n`。
  const WRAP_SENTENCE_END = /[。！？!?；;…][”’"'」』）)\]]?\s*$/;
  const WRAP_HEADING = /^\s{0,3}#{1,6}(?:\s|$)/;
  const WRAP_SCENE_LINE = /^\s*【/;
  const tightLine = chunks.map((c, k) => {
    if (frozen[k] || mdStruct[k] || contLine[k] || setextU[k]) return false;
    const t = c.text.trim();
    if (!t || WRAP_HEADING.test(t) || WRAP_SCENE_LINE.test(t)) return false;
    return !WRAP_SENTENCE_END.test(t);
  });
  const singleNewline = (sep: string): boolean => sep === "\n" || sep === "\r\n";
  const tPara = nowMs();
  let result: string;
  if (paragraphs.length <= 1) {
    // 单段（可能整个文本就是一个围栏块）：冻结则原样返回
    result = frozen[0]
      ? text
      : humanizeSingle(text, {
          ...opts,
          intensity,
          genre: workGenre,
          technicalDoc: docTechnical,
          officialDoc: officialDoc || procedureDoc,
          formalRegister,
          forceFictionRewrite: denseFictionDoc,
          forceScenarioRewrite: denseScenarioDoc,
        });
  } else {
    const baseSeed = opts.seed;
    const parts = paragraphs.map((p, i) => {
      if (frozen[i]) return p;
      const out = humanizeSingle(p, {
        ...opts,
        intensity,
        genre: workGenre,
        technicalDoc: docTechnical,
        para: i,
        officialDoc: officialDoc || procedureDoc,
        formalRegister,
        forceFictionRewrite: denseFictionDoc,
        forceScenarioRewrite: denseScenarioDoc,
        seed: baseSeed === undefined ? undefined : (baseSeed + i * 2654435761) >>> 0,
      });
      // v0.9.65：紧凑结构行（列表/表格/引用）的**行首缩进是语义**——嵌套层级就写在缩进里。
      // humanizeSingle 会 trim 掉它，实测 `  - Redis 7.2 集群` → `- Redis 7.2 集群`，
      // 二级列表被压平成一级。这里把原始缩进摘下来、处理完再原样贴回；
      // 非结构行（缩进为空）行为不变。产出为空时退回原文，避免留下一条光杆 `- `。
      //
      // v0.9.81：**结构行的续行**同理——`- 项⏎  续行` 里的两格缩进是语义（续行属于该列表项）。
      // 判据必须**锚定**：只有往回穿过连续续行后落在结构行上的续行才算（`structFamily`）；
      // 整篇「每段缩进两格」的粘贴稿仍然按「一行一段」处理（零回归）。
      const lead =
        mdStruct[i] || (contLine[i] && structFamily(i)) ? (/^[ \t]*/.exec(p)?.[0] ?? "") : "";
      if (!lead) return out;
      return out.trim() ? lead + out : p;
    });
    let joined = "";
    for (let i = 0; i < parts.length; i++) {
      if (i === 0) {
        joined = parts[i];
        continue;
      }
      // 沿用原文分隔符的五种情形：冻结/结构行相邻（原有）、结构行与它的续行相邻（v0.9.81，
      // 两个方向都要）、setext 下划线贴住标题、紧排硬换行/元数据头（v0.9.97 第十一轮）。
      // 原文若本来就是空行分隔，沿用原样也仍是空行。
      const tightish = (k: number): boolean => frozen[k] || mdStruct[k];
      const keepTightHardLine = tightLine[i - 1] && singleNewline(chunks[i - 1].sep);
      joined +=
        (tightish(i) && tightish(i - 1)) ||
        (structFamily(i) && structFamily(i - 1)) ||
        setextU[i] ||
        keepTightHardLine
          ? chunks[i - 1].sep
          : "\n\n";
      joined += parts[i];
    }
    result = joined;
  }
  if (onStage)
    emitStage(
      onStage,
      {
        id: "para",
        name: `段落级改写（${paragraphs.length} 段）`,
        why: "整篇按段落切开逐段跑：段与段之间不共享注入上下文，才不会把同一条垫词/自问自答模板连着塞两遍。多段时每段派生独立种子，保证结果可复现。",
        charsBefore: text.length,
        metric:
          paragraphs.length > 1
            ? `${paragraphs.length} 段各自派生种子（seed + i×2654435761）`
            : "单段文本，走直通分支",
      },
      tPara,
      result,
      text,
    );

  // 表达增强模式（全文本级）——P7-D humanHand 强制关闭；P7-E 对话体场景块跳过自问自答
  // v0.9.1：narrative/humanHand 跳过自问自答+碎片注入（"例子呢？"不属于叙事/人写原稿）
  // v0.9.4 P2：垫词饱和守卫——输入已被垫词塞满（多轮处理/高度口语）时不再注入
  const tZq = nowMs();
  const beforeEnhancement = result;
  let zqRan = false;
  if (enhancementOn && intensity >= 0.35 && countPadHeads(text) < PAD_INJECT_CAP) {
    // v0.9.8 P0 收敛（七）：兜底风格 casual → plain（与 DEFAULT_API.style 对齐）。
    result = applyExpressionFeatures(result, intensity, opts.seed, opts.style ?? "plain", {
      skipSceneInject: knobs.skipSceneInject,
      skipSelfQA:
        knobs.skipSelfQA ||
        officialDoc ||
        reportLike ||
        academicDocLike ||
        isDenseFormalProse(text),
      dashCap,
    });
    zqRan = true;
  }
  if (onStage) {
    let metric = "注入插话 / 观点短语 / 括号自语 / 自问自答等反检测特征";
    let skipped = false;
    if (!zqRan) {
      skipped = true;
      metric = !enhancementOn
        ? "未开启表达增强"
        : intensity < 0.35
          ? `强度 ${intensity.toFixed(2)} < 0.35，按设计不注入`
          : `原文垫词已饱和（≥ ${PAD_INJECT_CAP} 处），本轮不再注入`;
    }
    emitStage(
      onStage,
      {
        id: "enhancement",
        name: skipped ? "表达增强（跳过）" : "表达增强",
        why: "在改写稿上叠加检测器统计层面的反特征。它只加「人味特征」、不碰语义；跑不跑由开关、强度、垫词饱和三道门控共同决定。",
        charsBefore: text.length,
        metric,
        skipped,
      },
      tZq,
      result,
      beforeEnhancement,
    );
  }

  // v0.8 结构级：本地引擎跑完后做二次扫荡（强度 >= 0.55），对段落骨架再动刀
  //
  // v0.9.8 P0 收敛（六·续三）：**叙事/人写体裁跳过整个结构层**。
  //
  // 证据链（逐步收紧，每步都有独立脚本）：
  //   ① _narr_multi.ts（0.9 档 seed 7）：段落重排把三段原创叙事压成两段，
  //      并在段间塞桥接词「懂吧。」（桥接池全是聊天腔）→ 只关 resegment 不够。
  //   ② _narr_seg.ts（0.9 档 seed 1）：**段 1 与段 3 被整段焊成单句**
  //      （65 字 1 句 / 68 字 1 句，所有句号变逗号），源头在段内的
  //      structuralShuffleParagraph → deParallelizeStructure / breakEnumerationStructure。
  //   ③ 这些函数的设计目标是拆解**论说文的三段式结构**（"首先/其次/最后"、排比、
  //      总-分-总），对叙事文没有对应结构可拆，动刀只会破坏作者原本的断句与节奏。
  //   ④ 叙事/人写的定位是"保留作者本人的结构与语气"，结构重排与之直接冲突。
  //
  // 代价评估：跳过结构层会少一个"骨架打散"手段，但叙事/人写本来就不靠这个——
  //   实测叙事全档位 aiScore 已是 0~17（低于判定线 29），去掉后不产生新缺口。
  const structuralAllowedGenre =
    effectiveGenre !== "narrative" && effectiveGenre !== "humanHand" && !narrativeHybrid;
  const tStruct = nowMs();
  const beforeStructure = result;
  if (intensity >= 0.55 && structuralAllowedGenre && !structureBlocked) {
    const structRng = makeRng(opts.seed, 5555);
    // P7-B：论说文 + 强度≥0.75 → 强制开启 P3 结构增强（覆盖 expoScore 略低于 0.55 的边缘论说文）
    // P7-E：对话体 → 剧本【场景/人物/背景】块跳过自问自答注入
    const structOpts = {
      // 产品入口只允许下方 structuralSentenceShuffle 在用户开启时换序。
      preserveOrder: true,
      enhancementMode: enhancementOn,
      expoForceP3: knobs.expoForceP3(intensity),
      skipSceneInject: knobs.skipSceneInject,
      skipSelfQA:
        knobs.skipSelfQA ||
        officialDoc ||
        opts.conservative ||
        reportLike ||
        academicDocLike ||
        isDenseFormalProse(text), // v0.9.1：narrative/humanHand 跳过结构层自问自答；v0.9.49：公文/学术签名同样跳过；2026-12-23：报告体不注设问
      // v0.9 专家修复 P5：文风透传到结构层（academic 禁口语承接头/自问自答）
      // v0.9.8 P0 收敛（七）：兜底风格对齐 DEFAULT_API（casual → plain）
      style: opts.style ?? "plain",
    };
    result = splitParasOutsideFences(result)
      // v0.9.54：围栏块整段跳过——结构重排会把它内部的换行吃掉（splitSentences + join("")）
      // v0.9.62：切段本身改成围栏感知——否则围栏内空行会把一个代码块劈成两段，
      // 第二段（`b = 2` 开头）不满足 isProtectedBlock，照样被结构层吃掉换行。
      .map((p) =>
        isProtectedBlock(p) ||
        isFactDenseParagraph(p) ||
        // 正式函件里的分项要求不能只剩「一、」，丢掉后续编号。
        (officialDoc && /[；;]\s*(?:[一二三四五六七八九十]+、|\d+[.、](?!\d))/.test(p))
          ? p
          : structuralShuffleParagraph(p, structRng, intensity, structOpts),
      )
      .join("\n\n");
    // v0.9.8 P0 收敛（六·续）：段落重排只对论说/公文生效。
    //
    // 证据（scripts/_narr_multi.ts，NARR_MULTI + seed 7 + 0.9 档）：
    //   重排把用户的三段原创叙事压成两段，并在段间塞入桥接词「懂吧。」——
    //   「…停不了，懂吧。⏎ 我点点头…」。
    //   桥接池（humanize-shuffle.ts 489）为「是这个理。/嗯，对。/你别说。/哈哈。/懂吧。」，
    //   全部是聊天腔，落在叙事文上是语体错位；且原文分段是**作者的表达**，
    //   合并/拆分属于破坏性改写，不是"去 AI 味"。
    //   narrative 与 humanHand 的定位都是"保留作者本人的结构与语气"。
    //   —— 现已被外层 structuralAllowedGenre 统一拦截，此处不再重复判定
    //   （否则 TS 会报「两个类型无交集」的恒假比较）。
    // v0.9.55：给拆段规则带一份「原文每段句数」——拆段不因自家切句而触发（C9 段落 6→7 根因）。
    // 与上面 join 循环同一套段落归并判定：冻结段/结构行之间沿用原文分隔符（单换行）⇒ 会被并成同一 \n{2,} 段。
    const origSentCounts: number[] = [];
    for (let i = 0; i < paragraphs.length; i++) {
      const n = splitSentences(paragraphs[i]).length;
      const mergedWithPrev =
        i > 0 &&
        (frozen[i] || mdStruct[i]) &&
        (frozen[i - 1] || mdStruct[i - 1]) &&
        !/\n{2,}/.test(chunks[i - 1].sep);
      if (mergedWithPrev && origSentCounts.length > 0)
        origSentCounts[origSentCounts.length - 1] += n;
      else origSentCounts.push(n);
    }
    result = resegmentParagraphsAggressive(
      result,
      structRng,
      intensity,
      origSentCounts,
      // 只有 casual 且非正式文档才允许聊天桥接；默认 plain 也不插「懂吧/你别说」
      officialDoc || (opts.style ?? "plain") !== "casual",
    );
    // v0.9.82 受限句序重排（--structural / opts.structural，默认关）：
    // 结构层收尾追加"相邻句至多一次交换"。产出是原句排列（句多重集不变），
    // 补上"换词不换骨"里最后一块骨——句序——同时守住"不新增事实"。
    // 守卫（回指/序列因果/引语/数字/首句锚定）见 structural-shuffle.ts。
    if (allowStructuralSwap) {
      const beforeSwap = result;
      result = structuralSentenceShuffle(result, structRng, intensity);
      // v0.9.85：把「是否真的换了」回报给调用方（--report.structuralApplied）。
      // 只读回调，不参与改写；比较的是结构层这一阶段的前后文本，不受后续注入影响。
      opts.onStructuralApplied?.(result !== beforeSwap);
    }
    // 2026-12-21 第二十六轮：结构层打散「首先/其次/最后」后，原本三项分号并列可能被拆成
    // 二元分号句（如「配置变更…；灰度发布…」），而 punct 阶段当时因三项守卫跳过了它。
    // 这里在结构层末尾对非公文/非学术论说文补跑一次二元分号拆句，只把一个「；」改「。」。
    if (
      intensity >= 0.5 &&
      !officialDoc &&
      !researchDoc &&
      (opts.style ?? "plain") !== "academic" &&
      effectiveGenre !== "dialogue"
    ) {
      result = splitParasOutsideFences(result)
        .map((p) => (isProtectedBlock(p) || isSpecTableParagraph(p) ? p : splitSemicolonClauses(p)))
        .join("\n\n");
    }
    // P7-D：humanHand 跳过错别字注入
    if (!knobs.disableTyposAnchor) {
      result = injectHumanTypos(result, structRng, intensity);
    }
  }
  if (onStage)
    emitStage(
      onStage,
      {
        id: "structure",
        name: intensity >= 0.55 && structuralAllowedGenre ? "结构层扫荡" : "结构层扫荡（跳过）",
        why: "调整列举和段落节奏。只有开启句序重排后才尝试调换相邻句，叙事和人写体裁跳过这一步。",
        charsBefore: text.length,
        metric:
          intensity >= 0.55 && structuralAllowedGenre
            ? "列举与段落节奏" + (allowStructuralSwap ? " + 受限句序重排" : "")
            : intensity < 0.55
              ? `强度 ${intensity.toFixed(2)} < 0.55，不动结构`
              : `体裁 ${effectiveGenre} 按设计跳过结构层`,
        skipped: !(intensity >= 0.55 && structuralAllowedGenre && !structureBlocked),
      },
      tStruct,
      result,
      beforeStructure,
    );

  // 全文级垫词去重
  const tDedupe = nowMs();
  const beforeDedupe = result;
  result = dedupePadWords(result);
  if (onStage)
    emitStage(
      onStage,
      {
        id: "dedupe",
        name: "垫词去重",
        why: "多个注入器各撒各的，全文级再收一次口：垫词密集处去重，避免「说真的，…坦白讲，」连发。",
        charsBefore: text.length,
      },
      tDedupe,
      result,
      beforeDedupe,
    );

  // v0.9.51：参数表段落不参与节奏兜底切句。C18 招标参数表实测：条目句的参数
  // 并列（「配置不少于 2 颗 32 核处理器，内存容量不低于 512GB，硬盘容量不低于
  // 4TB NVMe SSD，支持 RAID 0/1/5/6」）被 boostBurstinessByCutting 在每个
  // 逗号处劈开，规格表述碎成散文——单点跑测（seed 20261015）与 12 seed 复扫
  // 均稳定复现。逐段判定（判据是段级形态：条目头 + 参数谓词），
  // 详见 anti-fingerprint.ts 的 isSpecTableParagraph 注释。
  const burstCut = (
    p: string,
    target: number,
    cuts: number,
    reason: "global-rhythm" | "final-cv" = "global-rhythm",
  ): string =>
    isSpecTableParagraph(p)
      ? p
      : boostBurstinessByCutting(p, target, cuts, opts.boundaryLedger, reason);

  // 全文级句长节奏兜底
  const tRhythm = nowMs();
  const beforeRhythm = result;
  if (intensity > 0.4 && !preserveBoundaries && !boundaryLocked) {
    // v0.9.8 P0 修复：废除 boostBurstiness 的「短碎片句」注入（boostBurstinessFragments）。
    //
    // 原因（第七阶段剥夺实验，scripts/_c_diag.ts）：
    //   人写样本 0 → 82、叙事 0 → 70，元凶是每段被塞「就这样。/你懂的。/说白了。」
    //   实测剥掉这些碎片句，人写 82 → 31、叙事 70 → 29（回收 41~51 分）。
    //   断崖证据：intensity 0.40 全净 / 0.41 全爆——与 boostBurstinessFragments 的
    //   `stats.cv >= MIN_BURSTINESS_CV` 触发条件精确对齐。
    //
    // 同 boostBurstinessIfLow 的根因：为已被标尺废除的 CV 指标服务。
    //   标尺 v0.9.6 删除了 burstiness 反向项（CV 判别力接近零），
    //   但短碎片句注入仍在为 MIN_BURSTINESS_CV=0.45 卖命，且注入的 7 条碎片
    //   （就这样/你懂的/说白了/差不多得了/嗯/哦对/行吧）**全部命中 3e 污染表**。
    //
    // 替代：统一走 boostBurstinessByCutting（纯切长句、零注入）。
    //   它靠长短句交错补方差，不引任何新痕迹；PAD_INJECT_CAP 分支本来就走这条，
    //   现在只是把「补方差」的两条路径合并成一条，语义更一致。
    //
    // P7-F 段落感知（必须）：boostBurstinessByCutting 内部 splitSentences 会剥掉
    //   段尾 \n\n，整篇直调会把多段焊成单段（humanize.test.ts「多段文本保留段落换行」
    //   实测 16 个用例回归）。必须逐段分发——这是原 PAD_INJECT_CAP 分支早已埋下的隐患，
    //   只因该分支罕有命中而未暴露，现在成为主路径必须修掉。
    result = result.includes("\n\n")
      ? splitParasOutsideFences(result)
          // v0.9.54：围栏块整段跳过。
          // ⚠️ 变异检验实测：与 boost2（下方）一并拆掉，本文件用例仍绿——
          // 结构层与上一处 burst 的保护先一步生效。保留作纵深防御：
          // 三处切句兜底的触发条件（强度阈值 / CV 红线）各不相同，不该只赌其中一处。
          .map((p) => (isProtectedBlock(p) ? p : burstCut(p, 0.55, 8)))
          .join("\n\n")
      : isProtectedBlock(result)
        ? result
        : burstCut(result, 0.55, 8);
  }
  if (onStage)
    emitStage(
      onStage,
      {
        id: "rhythm",
        name:
          intensity > 0.4 && !preserveBoundaries && !boundaryLocked
            ? "句长节奏兜底"
            : "句长节奏兜底（跳过）",
        why: "AI 文本最稳的 statistical 痕迹之一是句长过于均匀。这里只切长句、零注入——靠长短句交错补方差，不引任何新的人造痕迹。",
        charsBefore: text.length,
        metric: boundaryLocked
          ? procedureDoc
            ? "步骤说明：保留步骤句读，跳过节奏切句"
            : "正式文档：保留原句读，跳过节奏切句"
          : preserveBoundaries
            ? "preserve：不新增句子边界，跳过节奏切句"
            : intensity > 0.4
              ? `逐段切长句（目标 CV 0.55）· 原句数 ${splitSentences(result).length}`
              : `强度 ${intensity.toFixed(2)} ≤ 0.4，不动节奏`,
        skipped: !(intensity > 0.4 && !preserveBoundaries && !boundaryLocked),
      },
      tRhythm,
      result,
      beforeRhythm,
    );

  // v3 P4+P5 最终清尾（必须放在所有结构/自问自答生成之后）——
  // P4-C：VOCAB GUARD 保护的"针对→性/系统→性/有效→性"等合法套话衍生，保语义整体替换为口语
  const tDerivs = nowMs();
  const beforeDerivs = result;
  result = replaceGuardedFormulaicDerivs(result);
  if (onStage)
    emitStage(
      onStage,
      {
        id: "derivs",
        name: "套话衍生词替换",
        why: "「有效性/系统性/针对性」这类派生词被上游保护逻辑放过了（整词合法），但它们在书面稿里同样成套话。这里保语义整体替换成口语。",
        charsBefore: text.length,
      },
      tDerivs,
      result,
      beforeDerivs,
    );
  // v0.9 反「新指纹」层：引擎注入特征不得变成新指纹
  const tAntiFp = nowMs();
  const beforeAntiFp = result;
  //  A) 长模板跨段复读封顶（自问自答/插话模板全文每种限 1 次，仅在注入强度 ≥0.65 时启用）
  if (intensity >= 0.65) {
    result = capLongTemplateRepetition(result);
  }
  //  B) 语体门控：论说/学术（formal）下还原过度口语替换；双连接词叠放不限语体
  result = guardFormalRegister(result, formalRegister);
  //  B') v0.9.46：与体裁无关的坏替身修复（「借在…上」「拔高表现」）。
  //      必须放在 guardFormalRegister 之后：那张表会先把「拔高」整词还原成「提升」，
  //      顺序颠倒会让这里的搭配判定失去对象。
  result = fixBrokenCollocations(result);
  result = collapseDoubleConnectives(result);
  //  C) v0.9.5 P4 双语气词折叠：多个注入 pass 叠加时句尾出现"呀呀""嘛嗯""呢呵"
  //  式堆叠（Phase1 迭代实测），真人不会连发两个语气词。相邻重复折叠为一个，
  //  相邻异形双语气词保留第一个；"好吧/行吧/哦对"等合法组合不受影响
  //  （第二个字符非语气词时不匹配）。
  // 2026-12-20 docs Markdown 压测：双语气词折叠（诶诶→诶）会扫进代码块示例。
  const pm = maskCodeSpans(result);
  result = pm.restore(
    pm.text
      .replace(/([哦呵啧呣诶呀嘛呢吧啊嗯])\1+/g, "$1")
      .replace(/([哦呵啧呣诶呀嘛呢吧啊嗯])[哦呵啧呣诶呀嘛呢吧啊嗯]+(?=[。，！？；、\n]|$)/g, "$1"),
  );
  //  C) 残句开头守卫：句首独词连接词（并/而/且/但/亦/另）修复
  if (intensity >= 0.55 && !preserveBoundaries && !boundaryLocked) {
    result = fixOrphanConnectiveLeads(result);
  }
  if (onStage)
    emitStage(
      onStage,
      {
        id: "antifp",
        name: "反「新指纹」层",
        why: "引擎自己注入的特征不能变成新指纹。这一层做四件事：长模板跨段复读封顶、正式语体还原过度口语的替换、修复坏搭配（「借在…上」）、折叠叠放的连接词与语气词。",
        charsBefore: beforeAntiFp.length,
        metric: `语体门控 ${formalRegister ? "开（正式语体，还原口语替身）" : "关（非书面体裁）"} · 模板封顶 ${intensity >= 0.65 ? "启用" : `未启用（强度 ${intensity.toFixed(2)} < 0.65）`}`,
      },
      tAntiFp,
      result,
      beforeAntiFp,
    );
  // P7-C + P5-A：按体裁压 avgLen（论说23 / 叙事28 / 对话32 / 人写36 不触发硬切）
  // v0.9 专家修复 P2 连带：切点守卫收紧后长句切分机会变少，maxCuts 5→8 补偿——
  // 只放宽「尝试次数」，每刀仍逐点过守卫，不会切出残句
  // v0.9.51：参数表跳过钳制——C18 招标参数表实测条目句「配置不少于 2 颗 32 核
  // 处理器，内存容量不低于 512GB……」被「最长句中央逗号处切段」打散成五句，
  // 且这是**最后一道**切句路径（前面 rhythm/burst/结构层都跳过之后仍复现）。
  // avgLen 对参数表是错指标：条目句长是规格表述的天然长度，压它等于压内容。
  // 整篇级判定（不逐段）——宁可整体跳过钳制，不可把参数表段落和普通段落
  // 混在同一决策里（混合稿件极少，保守方向是少切）。
  const tClamp0 = nowMs();
  const beforeClamp = result;
  if (!isSpecTableParagraph(result) && !preserveBoundaries && !boundaryLocked) {
    result = clampAvgSentenceLenUnder25(result, knobs.avgLenTarget, 8, opts.boundaryLedger);
  }
  // P7-C + P4-B（P5 增强版）：按体裁拉 burstiness CV（论说0.63 / 叙事0.59 / 对话0.57 / 人写0.50）
  //       （原全局固定 0.61 → 现按体裁分档，论说最严、人写最松，避免负斜率体裁被过度注入锚点）
  // P4-A：最终保险整篇破折号/省略号硬上限（默认各 1 处；有声线样本时按画像上限，
  // 见 humanize-primitives 的 voiceSample 选项），解决指纹自检"破折号超标×2/×3"红项
  result = ensureEmDashCountHardCap(result, dashCap);
  // …… → 。会新增句末边界；preserve 下只保留不改变句界的破折号处理。
  if (!preserveBoundaries && !boundaryLocked)
    result = limitPunctuation(result, "……", ellipsisCap, "。");
  result = limitPunctuation(result, "——", dashCap, "，");
  if (onStage)
    emitStage(
      onStage,
      {
        id: "clamp",
        name: "句长钳制 + 标点硬上限",
        why: "按体裁目标压平均句长（论说 23 / 叙事 28 / 对话 32 / 人写 36），并给破折号、省略号设整篇硬上限——这两样一旦超标就是一眼可见的机器痕迹。",
        charsBefore: text.length,
        metric: `avgLen 目标 ${knobs.avgLenTarget} 字 · 破折号上限 ${dashCap} 处 · 省略号上限 ${ellipsisCap} 处${localVoice ? "（已按声线样本调整）" : ""}`,
      },
      tClamp0,
      result,
      beforeClamp,
    );
  // v0.8.8：独立极短语气句密度收口（每段 ≤1）——v0.9 专家修复 P3：门槛 0.75→0.5。
  // 实测 0.5/0.6 档输出同样出现段尾「嗯。啧。」成串（多注入器叠加不分档位），
  // 收口只删超额语气句、不动正常短句，低强度下也安全。
  if (intensity >= 0.5 && !preserveBoundaries && !boundaryLocked) {
    result = capParticleSentenceDensity(result);
  }
  // v0.9-CV：capParticle 丢弃超额极短语气句会拉低 CV（对话 0.9 实测指纹"句长节奏过平"），
  // boost 兜底必须放最后，删完极短句后再按体裁目标拉 CV
  const beforeBurst = result;
  if (intensity >= 0.4 && !preserveBoundaries && !boundaryLocked) {
    // v0.9.8 P0 修复：废除 boostBurstinessIfLow 的「极短语气锚」机制。
    //
    // 原因（第七阶段剥夺实验，scripts/_converge_probe.ts）：
    //   剥夺实验逐项抹除输出里的注入痕迹，测量 aiScore 回收量：
    //     − 句尾语气词 → 回收 33~84 分（均值 63）
    //     − 垫词       → 回收 0~10 分（均值 4）
    //   语气词是第一损伤源，单剥即可把叙事 plain 从 84 打到 0。
    //
    // 根因是「追错指标」而非「撒得太多」：
    //   标尺 v0.9.6 已删除 burstiness 反向项（实测 CV 判别力接近零且方向反：
    //   人写口语随笔 CV=0.27 为全场最低，AI 排比 CV=0.34），CV 只剩 ≤8 分弱信号；
    //   但 boostBurstinessIfLow 仍在为 MIN_BURSTINESS_CV=0.45 拼命撒语气词，
    //   而这个动作恰好被新标尺 3a（句尾语气词，12 分/处）与 3e（污染率）判为污染。
    //   —— 引擎在为一个已被废除的指标卖命，且代价是新标尺要抓的污染。
    //
    // 替代方案：CV 兜底全部交给 boostBurstinessByCutting（纯切长句、零注入）。
    //   它只切句不引新痕迹，且原代码在 cap2 之后本来就走这条路（下方 649 行），
    //   现在只是把「先灌锚再删锚」的冗余往来彻底去掉，两个目标不再互相拉锯。
    result = result.includes("\n\n")
      ? splitParasOutsideFences(result)
          // v0.9.54：围栏块整段跳过（同上）——这一处是 intensity 高档的最后一刀，
          // 漏掉它时代码块内部换行仍会被 boostBurstinessByCutting 吃掉（实测 8 → 4）
          // v0.9.54：围栏块整段跳过。
          // ⚠️ 变异检验实测：**单独**拆掉这一处的保护，本文件全部用例仍绿
          // （rhythm 与 boost2 两处的保护先一步生效，代码段 CV 已被拉高 ⇒ 这里直接 break）。
          // 保留作纵深防御——三处切句兜底走的是不同阈值与触发条件，不该只赌其中两处。
          .map((p) => (isProtectedBlock(p) ? p : burstCut(p, knobs.burstTarget, 8, "final-cv")))
          .join("\n\n")
      : isProtectedBlock(result)
        ? result
        : burstCut(result, knobs.burstTarget, 8, "final-cv");
  }
  // v0.9 专家修复 P3（补刀）：capParticle 必须在最终 boost 之后再次收口——
  // boost 的 P5-B 尾挂会回填新的极短语气句，先 cap 后 boost 会漏掉这批。
  // v0.9.2 修复：cap2 删除超额语气锚后 CV 会跌回原点（实测锚灌注 0.66 → 删锚 0.24），
  // 死结在于「boost 灌锚拉 CV ↔ cap 删锚防指纹」互相拉锯。解法：cap2 之后改用
  // 「纯切句」兜底（boostBurstinessByCutting：只切长句、零注入），锚该删删、
  // 方差由长短句交错补足，两个目标不再冲突。
  if (intensity >= 0.5 && !preserveBoundaries && !boundaryLocked) {
    result = capParticleSentenceDensity(result, 1, false);
    // v0.9.2：兜底触发线用「指纹红线 + 余量」而非体裁目标——cv 0.44~0.46 的
    // 边缘卡线（差 0.01）在探针阈值下仍红，但把切句目标拉到体裁目标会过度切分。
    // 触发条件 0.45+余量，切句目标 0.5：稳过红线、不追满体裁档。
    // P7-F 段落感知：必须按段分发——boostBurstinessByCutting 内部 splitSentences
    // 会剥掉段尾 \n\n，整篇直调会把多段焊成单段（v4.3 段落保留探针实测 37 次违规）。
    const FP_LINE = 0.48; // 指纹体检红线 0.45 + 余量
    // v0.9.21 性能：此处原为 `aiScore(result).burstiness`——只为读一个字段却跑完整个
    // aiScore（含 4 组词表全表扫描）。改用 burstinessOf（同口径、结果逐位相同，实测快约 10×）。
    if (burstinessOf(result) < FP_LINE) {
      result = result.includes("\n\n")
        ? splitParasOutsideFences(result)
            // v0.9.54：同上（CV 红线触发的最后一刀切句兜底），同属纵深防御
            .map((p) => (isProtectedBlock(p) ? p : burstCut(p, 0.55, 8, "final-cv")))
            .join("\n\n")
        : isProtectedBlock(result)
          ? result
          : burstCut(result, 0.55, 8, "final-cv");
    }
  }
  if (onStage)
    emitStage(
      onStage,
      {
        id: "burst",
        name: "节奏收口 + 语气句密度",
        why: "先删超额极短语气句（防止段尾「嗯。啧。」成串），再用纯切句把 CV 拉回指纹红线之上。删完再补、补完再删，两个目标靠「只切句、零注入」才不再互相拉锯。",
        charsBefore: text.length,
        metric: `当前 CV ${burstinessOf(result).toFixed(3)}（指纹红线 0.45）· 目标 ${knobs.burstTarget}`,
      },
      tClamp0,
      result,
      beforeBurst,
    );
  // 行首残留标点清理（结构重排/模板删除可留下「，一句话概括」式残逗号）
  const tFinal = nowMs();
  const beforeFinal = result;
  // v0.9.62：代码区间先挖走再清——清尾这几条是按行首/标点位置生效的，
  // 落到代码块里就是把代码改坏（同 capLongTemplateRepetition 那个吞 `??` 的缺陷一族）。
  const finalMask = maskCodeSpans(result);
  const finalText = finalMask.text
    .replace(/(^|\n)\s*[，、；：,;:]+/g, "$1")
    .replace(/([。！？])\s*([，、；：,;:]+)/g, "$1")
    // 2026-12-21：段尾分号不是正常段落收束（结构层可能在「；」后拆段），统一改句号。
    .replace(/([；;])([ \t]*\n{2,})/g, "。$2");

  // v0.9.22 裸骨架独句修复：提纲骨架词被替换后**独立成句**是机器痕迹。
  //
  // 实测（政务论说样本，0.4/0.6/0.9 三档全部命中）：
  //   「其次，在产业落地层面，…」 → 「再说。在产业…方面，…」
  //   「再次，从治理与合规的角度…」 → 「再次。从治理与合规看，…」
  // 骨架词（首先/其次/综上所述）的语义是**引导后文**，它后面必须跟着内容；
  // 独立成句等于把一个连接词当成一个完整句子，人不会这么写。
  // 溯源：OPENERS 把「其次」换成「再说」后，切句层按句号把它切出去了。
  //
  // 修法：这类独句把句号还原成逗号，让它回到"引导后文"的位置。
  // 只动句号/叹号/问号，不动已经是逗号的（那种本来就对）。
  result = finalMask.restore(
    finalText.replace(
      /(^|\n)(首先|其次|再次|再说|另外|此外|总的来看|总而言之|总的说来|最后|其一|其二)[。！？]/g,
      (_m: string, lead: string, word: string) => lead + word + "，",
    ),
  );
  // v0.9.85 结构目标收敛（**实验性，默认关**）：只把引擎自己造出来的句号还原成逗号。
  // 放在清尾之后、最终 trace 之前，保证 onStage 看到的是真正返回的文本。
  //
  // ⚠️ 不设成默认的理由（2026-11-08）：结构指标上 15 篇真人长文
  // 37.35 → 24.26 句号/千字确实达标，但双席异源配对裁决 30 票里收敛稿只赢 8 票
  // （0.267，双席一致 0.733）——评委明显更偏好碎句版。按「能力验收必须双席配对」
  // 的既有口径，不能把一个被判退化的行为推给所有用户。需要实验时显式传
  // opts.convergence: true，复现与数据见 evidence/structure-convergence-2026-11-08/。
  if (opts.convergence === true) {
    result = convergeSentenceDensity(text, result).text;
  }
  result = restoreProtectedSpans(text, result);
  result = restoreNumericSeparators(text, result);
  // 2026-12-24 竞品对照（元真 24 类）：整句聊天残留要拿到全文再删一次——
  // 逐句处理时删空单句会被「空结果回退」还原，整篇后置清理才吃得掉。
  if (opts.style !== "academic" && !officialDoc && !academicDocLike) result = stripAiTells(result);
  result = repairOrphanConjunctions(result);
  if (researchDoc) result = mergeResearchFragments(result);
  const policyHits = (
    text.match(/坚持|推进|建设|目标|举措|政策|落实|强化|夯实|着力|统筹|健全|完善|提升|加强/g) ?? []
  ).length;
  if (policyHits >= 4) result = mergeFormalParallelFragments(result);
  // 2026-12-24 论文复评：词表把「然而」降成「可是」会让学术语气口语化（判官 fidelity review）。
  // 学术/正式稿统一回「然而」，其他体裁保留口语转折。
  if (academicDocLike) result = result.replace(/可是(?=[，。；])/g, "然而");
  if (onStage)
    emitStage(
      onStage,
      {
        id: "final",
        name: "清尾",
        why: "清掉前面所有 pass 留下的行首残标点，并把「其次。」这类被切出去的骨架独句还原成逗号——骨架词的作用是引导后文，独立成句是机器痕迹。",
        charsBefore: text.length,
        metric: `输出 ${result.length} 字 · ${splitSentences(result).length} 句`,
      },
      tFinal,
      result,
      beforeFinal,
    );

  if (preserveBoundaries && !sameSentenceBoundaries(text, result)) {
    if (opts.boundaryLedger) {
      (opts.boundaryLedger.rejectedStages ??= []).push("final-boundary-guard");
    }
    return text;
  }
  let normalized = normalizeOutputLineEndings(result);
  let scopeReport: EditScopeReport | undefined;
  if (editScope !== "structural" || opts.onEditScope) {
    const violations =
      editScope === "structural" ? [] : editScopeViolations(text, normalized, editScope);
    scopeReport = {
      scope: editScope,
      enforced: editScope !== "structural",
      ok: violations.length === 0,
      violations,
    };
    if (!scopeReport.ok) {
      // v0.9.97 第九轮 范围契约兜底：主流水线（结构层/重分段/语气句收口）越界时，
      // 回退到逐句保边界稿；若仍不满足（极端格式）则回退原文，绝不交付越界稿。
      const fallbackRaw = humanizePreserve(text, {
        ...opts,
        intensity,
        genre: effectiveGenre,
        technicalDoc: docTechnical,
        officialDoc,
        formalRegister,
        enhancementMode: false,
        structural: false,
        convergence: false,
        editScope: "in-place",
        onEditScope: undefined,
      });
      const fallback = normalizeOutputLineEndings(
        restoreProtectedSpans(text, restoreNumericSeparators(text, fallbackRaw)),
      );
      if (editScopeViolations(text, fallback, editScope).length === 0) {
        normalized = fallback;
        scopeReport.fallback = "preserve";
      } else {
        normalized = normalizeOutputLineEndings(text);
        scopeReport.fallback = "original";
      }
    }
  }
  // 2026-12-25：末段兜底——「认知→理解」与「升级」拼成「理解升级」是不成立的
  // 名词化搭配（qu-ai-wei 12 号复盘夹具实测）。前面 fixBrokenCollocations 可能
  // 早于最后一次词汇替换，这里在门禁前再收一次。
  normalized = normalized.replace(/理解升级/g, "认知升级").replace(/系统性升级了/g, "系统性升级");
  // v0.9.99：改写后质量门禁。退化项（拒答/元话语、粗体残留、复读、截断、语言漂移）
  // 或改动率超过回退线时，整篇回退原文——宁可不改，也不交付比原文更差的稿。
  if (opts.rewriteGate !== false) {
    const gate = rewriteGate(text, normalized, {
      ...rewriteGateBudget,
      // 显式 legacy 是用户主动退回旧切句路径的逃生口，不再用正式稿标点门禁拦它
      documentLike:
        (officialDoc || reportLike || academicDocLike) && opts.sentenceBoundary !== "legacy",
      force: opts.force,
      allowPurePunctuationSplit:
        opts.sentenceBoundary === "legacy" || opts.allowPunctuationOnly === true,
    });
    opts.onRewriteGate?.(gate);
    if (gate.action === "rollback") {
      normalized = normalizeOutputLineEndings(text);
    }
  }
  if (scopeReport) opts.onEditScope?.(scopeReport);
  return normalized;
}

/* ----------------------------- 一键去味+评分 ----------------------------- */

/** 去味建议码（v0.9.22）：告诉调用方"这篇该不该送去味" */
export type AdviceCode = "ok" | "skip-low-risk";

export interface HumanizeAdvice {
  code: AdviceCode;
  /** 直接可展示给用户的一句话；code==="ok" 时为空串 */
  message: string;
}

/**
 * v0.9.22：低风险输入的"其实不用去味"提示。
 *
 * 实测（2026-10-04，5 段自写文本 × 3 档）：aiScore 8 的人写叙事、aiScore 0 的口语随笔
 * 照改不误，且**动了作者原本的断句**（「后来我才知道，那是…」→「后来我才知道。那是…」）。
 *
 * v0.9.84：原注释引用的「纯人写稿越去味官方本地代理分反而略升」标定结论，其标定子系统
 * 已在 v0.9.83 整体移除（换算无法自证，见 CHANGELOG v0.9.83 第一节），不再作为产品口径依据。
 * 新证据来自 2026-11-06 双网关 glm-5.3-flash 独立评委全量 23 篇实测：aiScore≤27 的 20 篇里
 * 7 篇改写后反而更像 AI（配对强制选择 40/46 判改写更像人，绝对分均值只降 7.4 分），见 SCORECARD 第 4 节。
 *
 * ⇒ 引擎层仍只**给提示，不改行为**。为什么不在这里跳过：
 *   regression-12samples 的 H1/H2 两条就是纯人写样本，基线要求去味后 aiScore 从 48 降到 0；
 *   真跳过处理会让 E 组基线瞬间爆红，那是要连同基线一起重钉（--rebaseline）的改动。
 *   v0.9.84 起由 CLI 入口层承担「默认原样出稿 + --force 覆盖」，库消费者（Web/MCP/API）行为不变。
 */
export function adviceFor(text: string, beforeScore?: number): HumanizeAdvice {
  const score = beforeScore ?? aiScore(text).score;
  if (score <= AI_SCORE_HUMAN_MAX) {
    return {
      code: "skip-low-risk",
      message:
        `原文 AI 味代理分 ${score}，已落在人写带（≤${AI_SCORE_HUMAN_MAX}）。` +
        `独立评委实测：这类稿改写后约三分之一反而更像 AI；本项目分数与官方分无标定关系，` +
        `只适合同篇前后对比。建议：直接用原文提交；确实要动，挑 0.4 以下的轻度档。`,
    };
  }
  return { code: "ok", message: "" };
}

/** 一键：去味 + 前后评分，方便 UI 直接调用 */
export function humanizeWithScore(
  text: string,
  opts: HumanizeOptions = {},
): { text: string; before: ScoreBreakdown; after: ScoreBreakdown; advice: HumanizeAdvice } {
  const before = aiScore(text);
  const result = humanize(text, opts);
  const after = aiScore(result);
  return { text: result, before, after, advice: adviceFor(text, before.score) };
}
