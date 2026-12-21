/**
 * 趣AI味 · LLM 去味流程：单轮改写 与 深度多轮闭环（质检+交叉评判+定向修订）
 */

import {
  ApiConfig,
  ApiBudget,
  API_BUDGET,
  ADAPTIVE_CONTEST_CHARS,
  DEEP_MAX_ROUNDS,
  DEEP_TARGET_SCORE,
  freshApiBudget,
  withApiBudget,
} from "./llm-config";
import {
  SYSTEM_PROMPT,
  WRITTEN_SYSTEM_PROMPT,
  LONG_FORM_EDIT,
  DETEMPLATE_RULE,
  LONG_FORM_DETEMPLATE_RULE,
  POLICY_TERM_REWRITE_RULE,
  LONG_AGGRESSIVE_REWRITE_RULE,
  PARAGRAPH_DETEMPLATE_FOCUS,
  PRIORITY_PREAMBLE,
  shouldDetemplate,
  paragraphGuidance,
  pickExemplarBlock,
  buildRevisionPrompt,
  intensityDirective,
  personaDirective,
  styleDirective,
  TRANSLATE_TO_EN_PROMPT,
  BACK_TRANSLATE_HINT,
} from "./llm-prompts";
import {
  chat,
  resetApiCallCount,
  getApiCallCount,
  isApiBudgetExhausted,
  OutputTruncatedError,
  ApiNotFoundError,
} from "./llm-chat";
import {
  processCandidate,
  fabricationReview,
  addedContentSignals,
  type CandidateRepairGuard,
} from "./llm-quality";
import { restoreMixedSpacing } from "../engine/humanize-shuffle.ts";
import {
  quotedSpans,
  fencedCodeSpans,
  frontmatterSpans,
  indentedCodeSpans,
  htmlCommentSpans,
  displayMathSpans,
  markdownTableSpans,
  type TextSpan,
} from "../engine/text-shield.ts";
import { fingerprintCheck } from "../engine/humanize.ts";
import { checkFidelityLocal } from "../engine/humanize-metrics";
import { voiceDirectiveBlock } from "../engine/voice-profile";
import { numericFidelityWarning } from "../engine/number-fidelity";
import { approachName, contestInstruction, createDraftReviewer } from "./draft-review";
import { errMsg } from "./llm-judge";
import {
  buildLongEditPlan,
  formatLongPlanBlock,
  residualTemplateMarkers,
  RESIDUAL_REWRITE_HINTS,
  selectLongParagraphTargets,
  shouldRewritePolicyTerms,
  isAggressiveLongEligible,
  LONG_SECOND_WAVE_MAX,
  LONG_SECOND_WAVE_THRESHOLD,
  type LongParagraphTarget,
} from "../engine/long-targets.ts";
import { llmOutputIssues, DETEMPLATE_SHRINK_FLOOR } from "./llm-output-guard";

const deepBudgets = new WeakMap<ApiConfig, ApiBudget>();
/** 单个段落残留返修的最大尝试次数（首次未减少残留时再给一次更强约束） */
const LONG_RESIDUAL_RETRY_MAX = 2;

/** v0.9.89：事实钉住标记指令。原文里的 ⟦逐字保留N⟧ 是硬占位符，必须原样带回。 */
export function pinDirectiveBlock(count?: number): string {
  if (!count || count <= 0) return "";
  return (
    `\n\n【最高优先级 · 逐字保留标记】原文里有 ${count} 个形如 ⟦逐字保留0⟧ 的标记。` +
    `改写时每个标记都必须**原样、逐字**出现在你的输出里（包括方括号与数字），` +
    `不得翻译、不得改写、不得删除、不得替换成别的内容。它们代表用户要求保真的事实片段，之后会被还原。`
  );
}

const AUTO_PIN_OPEN = "⟦逐字保留Q";
const AUTO_PIN_CLOSE = "⟧";
const CHINESE_FACT_RE =
  /(?:第)?[零〇一二两三四五六七八九十百千万亿半几]+(?:[百千万亿]+[零〇一二两三四五六七八九十]?)?(?:个|名|条|场|次|份|人|余|年|季度|天|小时|分钟|秒钟?|岁|元|万元|亿元|倍|成|点)/g;

/** 纯量词/虚指自动标记误钉：把「一个方法」「一场马拉松」「最关键的一点」里的
 *  数量词钉成硬占位符，会阻止合法的量词改写/去模板化，模型删掉标记又只能回退本地。
 *  仍保留具体数量（三个/十二场/第三季度）、时间（下午一点/一点钟）以及「一个月」这类
 *  带时间单位的搭配；引语照旧全钉。 */
function isTrivialQuantifierPin(text: string, start: number, end: number): boolean {
  const token = text.slice(start, end);
  if (token === "一场") return true;
  if (token === "一个") {
    const next = text.slice(end, end + 2);
    return !/^(?:月|季度|小时|星期|礼拜)/.test(next);
  }
  if (token === "一点") {
    const next = text.slice(end, end + 1);
    const prev = text.slice(Math.max(0, start - 2), start);
    const timeLike = /^[钟整半]/.test(next) || /(?:上午|下午|凌晨|中午|晚上|早上|夜里)$/.test(prev);
    return !timeLike;
  }
  return false;
}

interface AutoPin {
  marker: string;
  original: string;
  /** 整块结构内容（围栏代码/表格/frontmatter/公式等）：还原后必须逐字保留 */
  protectedBlock?: boolean;
}

/**
 * v0.9.97 第十七轮：LLM 只改散文，结构块整块钉住。
 *
 * 同类口径（Humanizer-zh、lieflat-less-ai-tone）：代码块、行内代码、YAML front matter
 * 与数据表格保持原样，只编辑散文正文。此前 LLM 看到原文后直接重写全文，C21 改了
 * 围栏块、C22 改了表格行，被 fenced-code-changed / table-rows-changed 守卫整篇否决，
 * 只能原样退回（23 篇 realcase 里 2 篇永远走不到 LLM）。把结构块换成标记交给模型，
 * 返回后按原字节还原；丢失/重复标记由既有重试与回退兜底。
 */
function protectedMarkdownSpans(text: string): TextSpan[] {
  return [
    ...fencedCodeSpans(text),
    ...frontmatterSpans(text),
    ...markdownTableSpans(text),
    ...indentedCodeSpans(text),
    ...htmlCommentSpans(text),
    ...displayMathSpans(text),
  ].filter((s) => s.end > s.start);
}

export interface AutoPinPrepared {
  text: string;
  pins: AutoPin[];
}

// 书面调研稿中的「我们」未必指前文的机构，尤其在拆分长文之后。
const AUTHOR_LABEL = /我们|我方|我司|笔者|本团队|本单位|本机构/;

export function prepareAutoPins(
  text: string,
  preserveAuthor = false,
  /** 深度模式闭环用：只钉围栏代码块/表格/frontmatter 等结构块，散文引语与中文数字
   *  不额外加标记（深度闭环原本就靠候选质检与严格保真核查它们，不改变既有语义）。 */
  blocksOnly = false,
): AutoPinPrepared {
  // 只拒绝已含内部 Q 标记的文本（避免内部标记重号）；CLI 的外部 ⟦逐字保留0⟧ 占位符
  // 允许共存：内部仍可继续钉住散文引语/数字，外部标记由 CLI 还原，互不冲突。
  if (!text || text.includes(AUTO_PIN_OPEN)) {
    return { text, pins: [] };
  }
  const protectedSpans = protectedMarkdownSpans(text);
  const blockKeys = new Set(protectedSpans.map((s) => `${s.start}:${s.end}`));
  const spans = blocksOnly ? [...protectedSpans] : [...protectedSpans, ...quotedSpans(text)];
  const patterns = blocksOnly
    ? []
    : preserveAuthor
      ? [CHINESE_FACT_RE, new RegExp(AUTHOR_LABEL.source, "g")]
      : [CHINESE_FACT_RE];
  if (blocksOnly && spans.length === 0) return { text, pins: [] };
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      if (pattern === CHINESE_FACT_RE && isTrivialQuantifierPin(text, start, end)) continue;
      spans.push({ start, end });
    }
  }
  const candidates = spans.sort((a, b) => b.end - b.start - (a.end - a.start));
  const selected: TextSpan[] = [];
  for (const span of candidates) {
    if (selected.some((s) => span.start < s.end && span.end > s.start)) continue;
    selected.push(span);
  }
  selected.sort((a, b) => b.start - a.start);
  let out = text;
  const pins: AutoPin[] = [];
  for (const span of selected) {
    const original = text.slice(span.start, span.end);
    const marker = `${AUTO_PIN_OPEN}${pins.length}${AUTO_PIN_CLOSE}`;
    out = out.slice(0, span.start) + marker + out.slice(span.end);
    pins.push({
      marker,
      original,
      ...(blockKeys.has(`${span.start}:${span.end}`) ? { protectedBlock: true } : {}),
    });
  }
  return { text: out, pins };
}

export function restoreAutoPins(
  out: string,
  pins: AutoPin[],
): { text: string; missing: number[]; duplicate: number[] } {
  let text = out;
  const missing: number[] = [];
  const duplicate: number[] = [];
  for (let i = 0; i < pins.length; i++) {
    const count = text.split(pins[i].marker).length - 1;
    if (count === 0) {
      missing.push(i);
      continue;
    }
    if (count > 1) {
      duplicate.push(i);
      continue;
    }
    text = text.replace(pins[i].marker, pins[i].original);
  }
  return { text, missing, duplicate };
}

/** CLI `--pin` / 自动结构钉住会先把代码块/表格/frontmatter 换成 `⟦逐字保留0⟧` 这类
 *  外部占位标记，再交给引擎。引擎不能把它们当普通正文：实测 C21 在 CLI 路径两轮都丢了
 *  两个占位符，整篇回退原文。这里在系统提示词里明确要求原样保留这些外部标记。 */
function externalPinDirective(text: string): string {
  const tokens = [...new Set(text.match(/⟦逐字保留\d+⟧/g) ?? [])];
  if (!tokens.length) return "";
  const shown = tokens.slice(0, 64).join("、");
  return (
    `\n\n【最高优先级 · 已有逐字保留标记】原文里已有 ${tokens.length} 个形如 ⟦逐字保留0⟧ 的标记（${shown}）。` +
    `这些标记代表代码块、表格、frontmatter 等必须逐字保留的结构块：每个标记都必须原样留在原来的行/位置，` +
    `不得删除、改写、翻译、拆开，也不得与正文合并；只改写标记之外的散文。`
  );
}

function autoPinDirective(pins: AutoPin[]): string {
  const count = pins.length;
  if (!count) return "";
  const authors = pins.filter((p) => p.original.match(AUTHOR_LABEL)?.[0] === p.original);
  const blocks = pins.filter((p) => p.protectedBlock).length;
  const attribution = authors.length
    ? "其中作者称谓对应的标记是" +
      authors.map((p) => p.marker).join("、") +
      "。让它们与原有动作保持对应，不要另加主语。"
    : "";
  const blockNote = blocks
    ? `其中 ${blocks} 个标记对应代码块、表格、YAML frontmatter 或公式等结构块（可能跨多行）：标记本身必须原样留在原来的行/位置，单独占一行也可以，不得展开、改写、翻译、删减或与正文合并；只改写标记之外的散文文字。`
    : "";
  return (
    `\n\n【最高优先级 · 自动逐字保留】原文里有 ${count} 个形如 ⟦逐字保留Q0⟧ 的标记，` +
    `代表必须逐字保留的${authors.length ? "作者称谓、" : ""}引语、中文数字量纲${blocks ? "或代码块/表格等结构块" : ""}。每个标记都必须原样出现在输出里（包括 Q 与数字），` +
    `不得删除、改写、翻译或替换；它们会在之后还原。` +
    blockNote +
    attribution
  );
}

/* ----------------------------- 去味 ----------------------------- */

/** v0.8.8 评判员宽严自适应：动态达标线 = max(绝对目标, 首轮分 × 此比例)。
 *  依据：2026-09-07 真实实测，glm-5.2 交叉评判对双模型竞争胜出稿仍打 86/91——
 *  绝对目标 10（按宽评评判员标定）在严评下永不达标，只能靠预算白烧收场。
 *  以首轮正分为宽严锚点后：严评（首轮 86）→ 目标 ≤31；宽评（首轮 45）→ ≤16；
 *  首轮已很低（≤28）→ 维持绝对目标不变。0.35 对两种宽严都落在
 *  "改写稿显著优于底稿"的语义带内，且不需要按模型硬编码宽严表。 */
const RELATIVE_TARGET_RATIO = 0.35;

/**
 * v0.9.13 首轮好区：评委分已落到这个值以内，就**不再进修订轮**。
 *
 * 依据（2026-09-19 四篇真送网关实测）：修订轮**没有一次拿到更优分**（0/2 收益）——
 *   s4 财报 首轮最优 15 → 修订稿 49   s1 议论文 首轮 89 → 修订稿 92
 * 两次修订都被"未优于当前最优"守卫拦住、没有接管交付（46 是 s4 竞争段第二候选，不是修订），
 * 所以这里的实测代价是
 * **白烧一整轮调用**，不是"把交付稿改坏"（措辞要准：唯一一次修订稿真被交出去的是 s2，
 * 那是另一码事——见 FabricationVetoError）。
 * 而 s4 的 15 分按旧公式算 `max(绝对目标 10, 15×0.35=5)` = 目标 10，一个已经好的稿子
 * 因此还要再走一轮注定不划算的修订。v0.8.8 的注释写着"首轮已很低（≤28）→ 维持绝对
 * 目标不变"，但这句话从未落到公式上，而且"维持绝对目标"本身就是继续往下追。
 *
 * 28 是**评委尺度**上的保守收手点，与 aiScore 那把尺子的边界
 * （AI_SCORE_HUMAN_MAX 27 / AI_SCORE_CUTOFF 29 / AI_SCORE_MACHINE_MIN 30，见
 * humanize-metrics.ts）**不是同一个量纲**，只是数值靠近、容易误读为同源。
 * 依据是本次四篇真跑的观测：落到 15 的稿子人眼与终审都算干净，而 45+ 的稿子改一轮
 * 也没更优；再考虑到评委分跨日不可比（同模型同稿历史上判过 16/24/38、本日判 46），
 * 28 只当作"到这里就别再折腾"的收手判据，不放宽任何绝对目标。
 */
const JUDGE_GOOD_BAND = 28;

/**
 * v0.9.14 编造否决：严格保真开启时，收稿终审发现"原文没有的事实性新增"即拒绝交付。
 *
 * 触发实测（2026-09-19 s2 种草文）：原文"重量仅为450克"被写成"**裸机**450克"、
 * "完全满足日常需求"被写成"**出门一天**够用"、原文无第一人称却出现"**我觉得**算省心"。
 * 当时复核抓到了，却只往 note 里写一句"请人工核对"，稿子照样交付——营销文里凭空多出的
 * 技术参数与时长断言是要发出去错的。
 *
 * 抛出后由上层（runHumanize）回退本地引擎并标 degrade：本地引擎只做换词/删套话，
 * 结构上不具备新增事实断言的能力，是这里唯一干净的兜底。
 * 注意：默认 strictFidelity=false，本否决只影响显式开启"严格保真"的用户。
 */
export class FabricationVetoError extends Error {
  readonly fabrications: string[];
  constructor(fabs: string[], message?: string) {
    super(
      message ??
        `编造复核否决：交付稿有 ${fabs.length} 处原文没有的事实性新增（如「${(fabs[0] ?? "").slice(0, 28)}」），已拒绝交付`,
    );
    this.name = "FabricationVetoError";
    this.fabrications = fabs;
  }
}

/** 多候选并发的上限：与 Key 池容量（3）对齐。再高不增吞吐，只会加剧 429 反而更慢。 */
const CONTEST_MAX_PARALLEL = 3;

/**
 * 有界并发遍历：同时最多 limit 个任务在跑，任务自己负责把结果写到自己的下标位。
 * 刻意不返回"按完成顺序"的数组——聚合必须按输入下标，否则并发完成顺序会改变
 * qcPassed/roundScores 序列，同一输入两次跑出不同结果，可复现性就没了。
 */
async function mapLimited<T>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const width = Math.max(1, Math.min(limit, items.length));
  await Promise.all(
    Array.from({ length: width }, async () => {
      for (;;) {
        const i = cursor++;
        if (i >= items.length) return;
        await fn(items[i], i);
      }
    }),
  );
}

/** 组装改写用的 system 提示词（基础战术 + 按体裁选范例 + 文风预设 + 人味人格 + 强度档位 + 声线样本）。
 *  声线块放最后：样本优先级最高，冲突时以用户本人的写作习惯为准（竞品吸收（一））。 */
export function buildSystemPrompt(
  cfg: ApiConfig,
  intensity: number,
  sourceText?: string,
  longForm = false,
  opts?: { rewritePolicyTerms?: boolean; aggressiveRule?: boolean },
): string {
  const written = cfg.style !== "casual";
  const base = written
    ? WRITTEN_SYSTEM_PROMPT
    : SYSTEM_PROMPT + pickExemplarBlock(sourceText ?? "", cfg.style);
  const strength =
    written && intensity >= 0.75
      ? "\n\n重度模式下可重组句式、精简重复表达，仍须保留论证顺序和分条结构。"
      : intensityDirective(intensity);
  const detemplate = shouldDetemplate(cfg.style, intensity, sourceText, longForm);
  const rewritePolicy = opts?.rewritePolicyTerms ?? shouldRewritePolicyTerms(cfg.style, sourceText);
  const aggressiveLong =
    opts?.aggressiveRule ??
    (detemplate &&
      longForm &&
      cfg.aggressiveLongRewrite === true &&
      intensity >= 0.75 &&
      isAggressiveLongEligible(sourceText ?? ""));
  return (
    base +
    (cfg.priorityPreamble ? `\n\n${PRIORITY_PREAMBLE}` : "") +
    styleDirective(cfg.style) +
    (written && sourceText && AUTHOR_LABEL.test(sourceText)
      ? "\n保留原有第一人称及行动主体。不能猜测作者的机构身份，也不能把作者的活动或判断归到文中其他人或机构名下。"
      : "") +
    personaDirective(cfg.persona) +
    strength +
    (written && longForm && intensity >= 0.35 ? LONG_FORM_EDIT : "") +
    (written && !longForm && intensity >= 0.35 && (sourceText?.trim().length ?? 0) >= 100
      ? "\n短稿请做实质编辑。找出最值得改的两处，优先解决重复说明、动词空泛或长定语造成的阅读负担，用清楚的主谓结构重新组织句子。保留作者自称与观察角度，例如原稿写“我”时不要换成客观断言。保留文体、每项限制和全部例外，不要仅调整标点或替换近义词。原句已简洁自然或不能安全改写时保留。直接交付全文。"
      : "") +
    paragraphGuidance(sourceText ?? "", cfg.style, intensity) +
    (detemplate ? `\n\n${longForm ? LONG_FORM_DETEMPLATE_RULE : DETEMPLATE_RULE}` : "") +
    (detemplate && rewritePolicy ? `\n\n${POLICY_TERM_REWRITE_RULE}` : "") +
    (aggressiveLong ? `\n\n${LONG_AGGRESSIVE_REWRITE_RULE}` : "") +
    voiceDirectiveBlock(cfg.voiceSample) +
    pinDirectiveBlock(cfg.pinCount)
  );
}

/* ----------------------------- 回译洗稿（竞品吸收（四）） ----------------------------- */

/** 回译轮结果：adopted 才接管交付稿；skip/reject 一律保留原稿并把原因写进 note */
export type BackTranslationOutcome =
  | { kind: "skip"; reason: string }
  | { kind: "reject"; reason: string }
  | { kind: "adopted"; text: string };

/**
 * 回译洗稿：中→英→中往返一轮（lynote-ai 的回译思路）。
 *
 * 防线（先便宜后昂贵）：
 * 1. 原文须以中文为主——英文稿走"中→英→中"会改变语言本身，直接跳过；
 * 2. 本地保真复核（checkFidelityLocal），数字/英文术语与**原文**比对，不过即弃用；
 * 3. 严格保真开启时补做 LLM 编造复核，有编造即弃用；通道异常也弃用
 *    （新候选没有"宁可放行"的余地：不放行只是少个选择，放行可能带病交付）。
 * 弃用一律保留原稿 + note 说明，绝不抛错打断整次交付。
 */
async function backTranslationRound(
  original: string,
  current: string,
  cfg: ApiConfig,
  intensity: number,
  altModel: string,
  isOverBudget: () => boolean,
): Promise<BackTranslationOutcome> {
  const vis = original.replace(/\s/g, "").length;
  const cn = (original.match(/[\u4e00-\u9fff]/g) ?? []).length;
  if (vis === 0 || cn * 2 < vis) return { kind: "skip", reason: "原文非中文为主，回译不适用" };
  if (isOverBudget()) return { kind: "skip", reason: "预算已尽" };

  // 第一跳：中→英（低温只翻译，不创作）
  const en = await chatNonEmpty(
    cfg,
    [
      { role: "system", content: TRANSLATE_TO_EN_PROMPT },
      { role: "user", content: current },
    ],
    { temperature: 0.2, maxTokens: 8000 },
    altModel,
    isOverBudget,
  );
  if (!en.content) return { kind: "skip", reason: "翻译通道无产出" };

  // 第二跳：英→中（回译 + 人味打磨，走与主改写同一套 system 提示词）
  const zh = await chatNonEmpty(
    cfg,
    [
      {
        role: "system",
        content: buildSystemPrompt(cfg, intensity, original) + BACK_TRANSLATE_HINT,
      },
      { role: "user", content: en.content },
    ],
    { temperature: cfg.temperature, maxTokens: 8000 },
    altModel,
    isOverBudget,
  );
  if (!zh.content) return { kind: "skip", reason: "回译通道无产出" };

  const fid = checkFidelityLocal(original, zh.content);
  if (!fid.pass) return { kind: "reject", reason: `本地保真复核不过（${fid.problems[0]}）` };

  if (cfg.strictFidelity) {
    try {
      const fabs = await fabricationReview(original, zh.content, cfg);
      if (fabs.length) return { kind: "reject", reason: `事实复核发现 ${fabs.length} 处新增断言` };
    } catch (e) {
      return { kind: "reject", reason: `事实复核未能完成（${errMsg(e)}），疑点未排除即弃用` };
    }
  }
  return { kind: "adopted", text: zh.content };
}

/** 单轮 LLM 去味 */
export async function humanizeViaApi(
  text: string,
  cfgInput: ApiConfig,
  intensity = 0.6,
  longForm = false,
): Promise<string> {
  const cfg = withApiBudget(cfgInput);
  // v0.9.90：单轮此前裸调一次 chat()，思考型模型偶发 content 空（reasoning 吃光
  // 16000 token）就直接回退本地引擎——实测本地 GLM 23 篇里 C4 耗 274s 仍回退。
  // 改为与深度路径同款的降级重试（默认 → token 翻倍 → 换 altModel），提高单轮可用性。
  // 单轮使用配置的硬预算，不附加深度模式的额外停止条件。
  const auto = prepareAutoPins(text, cfg.style !== "casual");
  const messages: { role: "system" | "user"; content: string }[] = [
    {
      role: "system",
      content:
        buildSystemPrompt(cfg, intensity, text, longForm) +
        autoPinDirective(auto.pins) +
        externalPinDirective(text),
    },
    { role: "user", content: auto.text },
  ];
  const r = await chatNonEmpty(
    cfg,
    messages,
    { temperature: cfg.temperature, maxTokens: 16000 },
    cfg.altModel,
    () => false,
  );
  // 空输出视为失败：让上层回退本地引擎，而不是把空串当去味结果
  if (!r.content) {
    throw emptyContentError(r.failure);
  }
  const restored = restoreAutoPins(r.content, auto.pins);
  if (!restored.missing.length && !restored.duplicate.length) {
    return restoreMixedSpacing(text, restored.text);
  }
  if (!auto.pins.length) {
    throw new Error(
      `自动保真标记未通过：缺失 ${restored.missing.length}，重复 ${restored.duplicate.length}`,
    );
  }

  const retry = await chatNonEmpty(
    cfg,
    [
      {
        role: "system",
        content:
          messages[0].content +
          "\n\n【自动保重重试】上一轮丢失了逐字保留标记。本轮只改写标记外的文字，所有 ⟦逐字保留Q数字⟧ 与 ⟦逐字保留数字⟧ 标记（包括代表代码块/表格/结构块的标记）必须原样、完整、恰好出现一次。",
      },
      messages[1],
    ],
    { temperature: Math.min(cfg.temperature, 0.4), maxTokens: 16000 },
    cfg.altModel,
    () => false,
  );
  if (!retry.content) throw emptyContentError(retry.failure);
  const retried = restoreAutoPins(retry.content, auto.pins);
  if (retried.missing.length || retried.duplicate.length) {
    throw new Error(
      `自动保真标记未通过：缺失 ${retried.missing.length}，重复 ${retried.duplicate.length}`,
    );
  }
  // v0.8.9：回填被 LLM 压掉的中英/中数空格（提示词管不住，改确定性后处理）
  return restoreMixedSpacing(text, retried.text);
}

/**
 * --api 单轮主路的多候选采样择优（2026-12-19，复用 contestSamples / --contest）。
 *
 * 为什么单开函数、不改 humanizeViaApi：默认 N=1 必须逐字走原路径（历史多次"默认行为
 * 悄悄变了"的教训）；只有显式 contestSamples≥2 才进这里。依据与深度模式竞争段同源——
 * 同一 temperature=0.9 改写质量在 20~88 横跳、评判尺子极稳，瓶颈是采样运气。
 *
 * 与深度竞争段的差别：这里不做多轮修订，只各采一稿、质检评分后取最优；全数不合格
 * 则抛错让上层回退本地引擎（与单轮失败同口径），绝不把没过质检的稿交出去。
 *
 * 复用：contestInstruction 做候选侧重差异、processCandidate 做质检+编造复核+评分、
 * mapLimited 限并发（≤3，与 Key 池对齐）。择优纯函数 pickBestContest 单独可测。
 */
export interface ContestCandidate {
  index: number;
  text: string;
  qcPass: boolean;
  score: number | null;
}
export interface ContestOutcome {
  picked: ContestCandidate;
  candidates: ContestCandidate[];
}
/** 择优：只认 qc.pass 的稿；分数低者胜（judge 分越低越像人）；同分取靠前候选（可复现）。 */
export function pickBestContest(cands: ContestCandidate[]): ContestCandidate | null {
  const qualified = cands.filter((c) => c.qcPass && c.score !== null);
  if (!qualified.length) return null;
  return qualified.reduce((best, c) => (c.score! < best.score! ? c : best), qualified[0]);
}
export async function humanizeViaApiWithContest(
  text: string,
  cfgInput: ApiConfig,
  intensity = 0.6,
): Promise<{ text: string; outcome: ContestOutcome }> {
  const cfg = withApiBudget(cfgInput);
  const n = Math.max(2, Math.min(5, Math.floor(cfg.contestSamples ?? 1)));
  const auto = prepareAutoPins(text, cfg.style !== "casual");
  const baseSystem =
    buildSystemPrompt(cfg, intensity, text, false) +
    autoPinDirective(auto.pins) +
    externalPinDirective(text);
  // 第十九轮：多候选进入 processCandidate 后若质检打回，修复模型也必须只看结构标记，
  // 否则会像 C22 复跑那样把表格改行，最后被外层门禁整篇打回原文。
  const blockOrig = prepareAutoPins(text, false, true);
  const contestRepairGuard: CandidateRepairGuard | undefined = blockOrig.pins.length
    ? {
        original: blockOrig.text,
        pinNote: autoPinDirective(blockOrig.pins) + externalPinDirective(text),
        maskDraft: (draft: string) => {
          const draftBlocks = prepareAutoPins(draft, false, true);
          if (!draftBlocks.pins.length) return null;
          return {
            text: draftBlocks.text,
            restore: (content: string) => {
              const rr = restoreAutoPins(content, draftBlocks.pins);
              return rr.missing.length || rr.duplicate.length ? null : rr.text;
            },
          };
        },
      }
    : undefined;
  const results: ContestCandidate[] = new Array(n).fill(null);

  await mapLimited(
    Array.from({ length: n }, (_, i) => i),
    CONTEST_MAX_PARALLEL,
    async (i) => {
      const r = await chatNonEmpty(
        cfg,
        [
          { role: "system", content: baseSystem + contestInstruction(i, intensity) },
          { role: "user", content: auto.text },
        ],
        { temperature: cfg.temperature, maxTokens: 16000 },
        "", // 本段已是多候选竞争，不再嵌套"换模型"档，避免调用数不可控
        () => false,
      );
      if (!r.content) {
        results[i] = { index: i, text: "", qcPass: false, score: null };
        return;
      }
      const restored = restoreAutoPins(r.content, auto.pins);
      if (restored.missing.length || restored.duplicate.length) {
        results[i] = { index: i, text: "", qcPass: false, score: null };
        return;
      }
      const draft = restoreMixedSpacing(text, restored.text);
      const cand = await processCandidate(text, draft, cfg, intensity, contestRepairGuard);
      results[i] = {
        index: i,
        text: cand.shuffled,
        qcPass: cand.qc.pass,
        score: cand.score,
      };
    },
  );

  const best = pickBestContest(results);
  if (!best) {
    throw new Error(`多候选全部未通过质检（${n} 稿），单轮改写出不来`);
  }
  return { text: best.text, outcome: { picked: best, candidates: results } };
}

export interface LongSelectiveOutcome {
  text: string;
  totalCandidates: number;
  hits: number;
  changed: number;
  skipped: string[];
  /** 残留模板表达触发定向返修并成功替换的段数 */
  retried: number;
  /** 第二波补改：首波未覆盖、次高模板段落的命中/改写段数 */
  secondWaveHits: number;
  secondWaveChanged: number;
  /** 本轮是否实际启用了 aggressive 句式重组（强度≥0.75、开关开且整篇可见字>1600） */
  aggressiveApplied: boolean;
}

async function rewriteLongTargetParagraph(
  target: { text: string; heading: string; before: string; after: string },
  cfg: ApiConfig,
  intensity: number,
  planBlock: string,
  retryResiduals: string[] = [],
  rewritePolicyTerms = true,
  aggressiveLong = false,
  retryAttempt = 1,
): Promise<string> {
  const auto = prepareAutoPins(target.text, cfg.style !== "casual");
  const system =
    buildSystemPrompt(cfg, intensity, target.text, true, {
      rewritePolicyTerms,
      aggressiveRule: false,
    }) +
    `\n\n${PARAGRAPH_DETEMPLATE_FOCUS}` +
    (aggressiveLong ? `\n\n${LONG_AGGRESSIVE_REWRITE_RULE}` : "") +
    autoPinDirective(auto.pins) +
    externalPinDirective(target.text);
  const hints = retryResiduals
    .map((label) => RESIDUAL_REWRITE_HINTS[label])
    .filter((h): h is string => Boolean(h));
  const retryNote = retryResiduals.length
    ? `\n【返修要求】上一版仍保留以下模板表达：${retryResiduals.join("、")}。请在这一版彻底改掉它们（该合并的合并、该具体化的具体化），同时保留全部事实、数字、专名与原文信息，不要压缩到原文的70%以下，也不要扩写无关内容。` +
      (hints.length ? `\n参考改法：${hints.join("；")}。` : "") +
      (retryAttempt > 1
        ? `\n这是第 ${retryAttempt} 次返修，上一版仍未通过；本次输出不得再出现上述任何表达。`
        : "") +
      "\n"
    : "";
  const user =
    `${planBlock}\n${retryNote}\n` +
    `【所属小节】${target.heading || "（无）"}\n` +
    (target.before ? `【前一段 · 仅供理解，不要改写】\n${target.before}\n` : "") +
    `【待改写段落】\n${auto.text}\n` +
    (target.after ? `【后一段 · 仅供理解，不要改写】\n${target.after}` : "");
  const r = await chatNonEmpty(
    cfg,
    [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    { temperature: cfg.temperature, maxTokens: 8000 },
    cfg.altModel,
    () => false,
  );
  if (!r.content) throw new Error("定向段落改写返回空内容");
  const restored = restoreAutoPins(r.content, auto.pins);
  if (restored.missing.length || restored.duplicate.length) {
    throw new Error("定向段落改写丢失逐字保留标记");
  }
  return restoreMixedSpacing(target.text, restored.text).trim();
}

/** 长文段落级定向去模板（v0.9.94）：只改写高模板段落，其余段逐字保留。 */
export async function humanizeLongSelective(
  text: string,
  cfgInput: ApiConfig,
  intensity = 0.6,
): Promise<LongSelectiveOutcome> {
  const cfg = withApiBudget(cfgInput);
  const plan = buildLongEditPlan(text);
  const { blocks, targets, totalCandidates } = plan;
  const aggressiveLong =
    cfg.style !== "casual" &&
    intensity >= 0.75 &&
    cfg.aggressiveLongRewrite === true &&
    isAggressiveLongEligible(text);
  if (!targets.length) {
    return {
      text,
      totalCandidates,
      hits: 0,
      changed: 0,
      skipped: [],
      retried: 0,
      secondWaveHits: 0,
      secondWaveChanged: 0,
      aggressiveApplied: aggressiveLong,
    };
  }
  const rewrittenBlocks = blocks.map((b) => b.raw);
  const skipped: string[] = [];
  let changed = 0;
  let retried = 0;
  const rewritePolicyTerms = shouldRewritePolicyTerms(cfg.style, text);

  const processTarget = async (target: LongParagraphTarget): Promise<"changed" | "skipped"> => {
    try {
      const planBlock = formatLongPlanBlock(plan, target);
      let candidate = await rewriteLongTargetParagraph(
        target,
        cfg,
        intensity,
        planBlock,
        [],
        rewritePolicyTerms,
        aggressiveLong,
      );
      if (!candidate.trim()) throw new Error("空段落");
      const issues = llmOutputIssues(target.text, candidate, {
        minLengthRatio: DETEMPLATE_SHRINK_FLOOR,
      });
      if (issues.length) {
        skipped.push(`段${target.blockIndex + 1}:${issues[0]}`);
        return "skipped";
      }
      // v0.9.95：改写后仍有模板残留时，带残留清单定向返修；返修稿通过保真校验
      // 且残留数量严格减少才替换。最多尝试 LONG_RESIDUAL_RETRY_MAX 次：首次返修
      // 未减少残留（模型原样保留「不断完善」等）时，再给一次更强的约束提示。
      let residual = residualTemplateMarkers(target.text, candidate, { rewritePolicyTerms });
      let didRetry = false;
      for (let attempt = 0; attempt < LONG_RESIDUAL_RETRY_MAX && residual.length > 0; attempt++) {
        try {
          const retry = await rewriteLongTargetParagraph(
            target,
            cfg,
            intensity,
            planBlock,
            residual,
            rewritePolicyTerms,
            aggressiveLong,
            attempt + 1,
          );
          if (!retry.trim()) continue;
          const retryIssues = llmOutputIssues(target.text, retry, {
            minLengthRatio: DETEMPLATE_SHRINK_FLOOR,
          });
          if (retryIssues.length) continue;
          const retryResidual = residualTemplateMarkers(target.text, retry, {
            rewritePolicyTerms,
          });
          if (retryResidual.length < residual.length) {
            candidate = retry;
            residual = retryResidual;
            didRetry = true;
          }
        } catch {
          /* 本次返修失败则继续下一次尝试，最终保留当前最优稿 */
        }
      }
      if (didRetry) retried++;
      rewrittenBlocks[target.blockIndex] = candidate;
      changed++;
      return "changed";
    } catch (e: unknown) {
      skipped.push(`段${target.blockIndex + 1}:${errMsg(e).slice(0, 40)}`);
      return "skipped";
    }
  };

  for (const target of targets) await processTarget(target);
  const firstWaveChanged = changed;

  // v0.9.96：第二波补改——首波按分数/上限处理完后，对首波未覆盖的次高模板段落
  // （score>=2，最多 2 段）再补改一轮，清理长度较长时落在上限之外的段落。
  const processed = new Set(targets.map((t) => t.blockIndex));
  const secondWave = selectLongParagraphTargets(text, {
    threshold: LONG_SECOND_WAVE_THRESHOLD,
    maxTargets: Math.max(16, targets.length + LONG_SECOND_WAVE_MAX + 4),
  })
    .targets.filter((t) => !processed.has(t.blockIndex))
    .sort((a, b) => b.score - a.score || a.blockIndex - b.blockIndex)
    .slice(0, LONG_SECOND_WAVE_MAX)
    .sort((a, b) => a.blockIndex - b.blockIndex);
  let secondWaveChanged = 0;
  for (const target of secondWave) {
    if ((await processTarget(target)) === "changed") secondWaveChanged++;
  }

  const outText =
    firstWaveChanged + secondWaveChanged > 0
      ? blocks.map((b, i) => rewrittenBlocks[i] + b.sep).join("")
      : text;
  return {
    text: outText,
    totalCandidates,
    hits: targets.length,
    changed: firstWaveChanged,
    skipped,
    retried,
    secondWaveHits: secondWave.length,
    secondWaveChanged,
    aggressiveApplied: aggressiveLong,
  };
}

/**
 * v0.8.9 P0：空响应降级重试。
 *
 * 背景：深度闭环实测在第 2 轮拿到空 content 就直接 break——首轮明明改写成功，说明模型可用，
 * 空响应多为偶发（思考型模型 reasoning 吃光 max_tokens / 网关抖动 / 修订指令过长）。
 * 原实现不重试、不换模型，242s 后把「首轮 60 分、目标 21」的未达标稿静默交付。
 *
 * 降级链：默认参数 → token 预算翻倍 → 换备选模型，任一环节拿到非空内容即返回。
 * 已超调用预算时不再重试，避免把时间/额度烧在重试上。
 */
async function chatNonEmpty(
  cfg: ApiConfig,
  messages: { role: "system" | "user"; content: string }[],
  opts: { temperature: number; maxTokens: number; model?: string },
  altModel: string,
  isOverBudget: () => boolean,
): Promise<{
  content: string;
  via: string;
  failure?: string | OutputTruncatedError | ApiNotFoundError;
}> {
  // 保留最后一次真实失败原因（429 限流 / 请求超时 / 401 鉴权…）。
  // 2026-11-05 实测：全档失败只回空串，上层一律报「思考预算耗尽」，
  // 把网关故障伪装成模型问题，用户无从判断该换网关还是调 max_tokens。
  let lastFailure: string | OutputTruncatedError | ApiNotFoundError = "";
  /** v0.9.92：是否已确认"思考吃满预算"（正文空、reasoning 非空）。确认后跳过翻倍档。 */
  let thinkingExhausted = false;
  const attempts: { model?: string; maxTokens: number; label: string }[] = [
    { model: opts.model, maxTokens: opts.maxTokens, label: "" },
    { model: opts.model, maxTokens: Math.min(32000, opts.maxTokens * 2), label: "token 预算翻倍" },
  ];
  if (altModel && altModel !== (opts.model ?? cfg.model)) {
    attempts.push({ model: altModel, maxTokens: opts.maxTokens, label: `换模型 ${altModel}` });
  }
  for (let i = 0; i < attempts.length; i++) {
    if (i > 0 && (isOverBudget() || isApiBudgetExhausted(cfg))) break;
    // v0.9.92：上一档明确"思考吃满"（正文空、reasoning 有内容）时跳过翻倍档。
    // 依据（2026-11-26 实测 discovery deepseek-v4.1-flash-1017）：512 tokens → 4.1s
    // reasoning 786 字、4096 tokens → 29.9s reasoning 4096 tokens，正文两次都是 0 字节。
    // 翻倍预算只会让思考更长，白等一轮；换模型（altModel）才有意义，所以只跳过翻倍。
    if ((thinkingExhausted || lastFailure instanceof ApiNotFoundError) && i === 1) continue;
    try {
      const r = await chat(
        cfg,
        messages,
        {
          temperature: opts.temperature,
          maxTokens: attempts[i].maxTokens,
          model: attempts[i].model,
        },
        // 到点只掐掉"下一次尝试"（429 换 Key / 退避 2+5+12s 的重试链）。
        // 首个请求与收稿终审都不受此影响：前者是"这一稿该不该发"由上面 i>0 判定，
        // 后者压根不传 predicate——安全核查不能被时限静默取消。
        isOverBudget,
      );
      if (r.content) return { content: r.content, via: attempts[i].label };
      const reasoningChars = r.reasoning.trim().length;
      if (reasoningChars > 0) {
        thinkingExhausted = true;
        lastFailure =
          `思考占满 token 预算（reasoning ${reasoningChars} 字、正文 0），` +
          `该模型是思考型，加预算无效——请换非思考模型或关闭思考`;
      }
    } catch (e) {
      if (e instanceof OutputTruncatedError) {
        thinkingExhausted = e.reasoningOnly;
        lastFailure = e;
      } else if (e instanceof ApiNotFoundError) lastFailure = e;
      else lastFailure = errMsg(e).slice(0, 200);
      // 单档失败交给下一档降级；全部失败由调用方按空内容处理。
      // 预算到点(BudgetStopped)也走这里：其结果是"本轮拿不到内容"，与既有
      // "超预算带已有最优结果收场"是同一条路径，不改变交付语义。
    }
  }
  return { content: "", via: "", failure: lastFailure || undefined };
}

/**
 * 「空内容」错误的唯一构造点。有网关失败原因就带上（429 限流 / 请求超时 / 401 鉴权），
 * 否则沿用原来的「思考预算耗尽」提示。保留「模型返回空内容」前缀，既有降级契约不变。
 */
export function emptyContentError(
  failure?: string | OutputTruncatedError | ApiNotFoundError,
): Error {
  if (failure instanceof ApiNotFoundError)
    return new Error(failure.message + "，请检查 Base URL 和模型名称，或更换可用模型");
  if (failure instanceof Error) return failure;
  const why = failure ? `网关失败：${failure.slice(0, 200)}；` : "";
  return new Error(
    `模型返回空内容（${why}也可能是思考型模型 token 预算耗尽，可重试或换非思考型模型）`,
  );
}

/** v0.9.4 P2：去空白字符数之比（产出/原文），作为压缩率口径 */
function shrinkRatioOf(original: string, output: string): number {
  const chars = (s: string) => s.replace(/\s+/g, "").length;
  const o = chars(original);
  if (o <= 0) return 1;
  return +(chars(output) / o).toFixed(2);
}

export interface DeepResult {
  text: string;
  /** 首轮竞争时选中的底稿，仅供展示。 */
  firstChoice?: string;
  /** 每轮改写后的 LLM 评分（中位数），如 [45, 18, 7] */
  roundScores: number[];
  /** v0.8.8：本次闭环实际使用的达标分（评判锚点放宽后可能高于绝对目标） */
  targetUsed: number;
  /** 达标（≤target）提前收手时为 true */
  hitTarget: boolean;
  /** 中途收场原因（如第 N 轮限流），无则空串 */
  note: string;
  /** 各轮质检（通顺+忠实）结果 */
  qcPassed: boolean[];
  /** 最后一轮未修复的质检问题（展示用） */
  qcIssues: string[];
  /** v0.9.4 P2 压缩率：去空白后 产出字数 / 原文字数。LLM 改写系统性压缩 25~44%，
   *  UI/note 需要让用户知情（本地引擎是注水 +8~22%，两者方向相反）。 */
  shrinkRatio?: number;
}

/** 深度去味闭环：改写 →（机械扰动）→ 质检 → 交叉评判 → 未达标按痕迹定向修订，
 *  全程保留"质检通过且评分最低"版本。v0.5.1：配置 altModel 时首轮双模型竞争择优。 */
export async function humanizeViaApiDeep(
  text: string,
  cfgInput: ApiConfig,
  onProgress?: (round: number, score: number | null, stage?: string) => void,
  target = DEEP_TARGET_SCORE,
  maxRounds = DEEP_MAX_ROUNDS,
  intensity = 0.6,
  /** v0.8.6 分块场景：调用预算跨块共享。true 时不清零计数器，
   *  由调用方（llm.ts 分块循环）在整篇开始前 reset 一次，maxApiCalls 对整篇生效
   *  而非按块重置。单篇独立调用保持默认 false，行为不变。 */
  budgetShared = false,
): Promise<DeepResult> {
  let budget = cfgInput[API_BUDGET] ?? (budgetShared ? deepBudgets.get(cfgInput) : undefined);
  if (!budget) {
    budget = freshApiBudget(cfgInput);
    deepBudgets.set(cfgInput, budget);
  }
  const cfg = cfgInput[API_BUDGET] ? cfgInput : { ...cfgInput, [API_BUDGET]: budget };
  // v0.9.97 第十八轮：深度闭环此前直接用原文调模型，代码块/表格会被改写，最后只能被
  // fenced-code-changed / table-rows-changed 打回原文（真 LLM 复测 C21/C22 均 passthrough）。
  // 现在与单轮路径同口径：结构块与引语/中文数字先钉成硬标记走完整个闭环，交付前还原；
  // 标记丢失/重复时抛出错误，由上层 runHumanize 走既有本地回退，绝不交付残缺稿。
  // 只钉结构块：深度闭环原本就对散文引语/数字做质检与严格保真核验，避免改变既有行为；
  // 代码块/表格/frontmatter 是此前漏掉的整块结构，必须钉住。
  const auto = prepareAutoPins(text, false, true);
  const workText = auto.text;
  const pinNote = autoPinDirective(auto.pins) + externalPinDirective(text);
  // 质检打回后的修复轮沿用同一套结构标记：修复输出缺标记直接判废，不让坏结构混进修订。
  const deepRepairGuard: CandidateRepairGuard | undefined = auto.pins.length
    ? {
        original: workText,
        pinNote,
        maskDraft: (draft: string) => {
          const check = restoreAutoPins(draft, auto.pins);
          if (check.missing.length || check.duplicate.length) return null;
          return {
            text: draft,
            restore: (content: string) => {
              const rr = restoreAutoPins(content, auto.pins);
              return rr.missing.length || rr.duplicate.length ? null : content;
            },
          };
        },
      }
    : undefined;
  // 用户设的最长等待时间（秒）：0 = 不限制
  const maxWaitSec = cfg.maxWaitSeconds || 0;
  // v0.8.5 调用预算（次）：0 = 不限制。达到上限后 chat 会直接拒绝新调用。
  const maxCalls = cfg.maxApiCalls || 0;
  if (!budgetShared) resetApiCallCount(cfg); // 闭环从零计数；分块共享预算时由外层统一 reset
  const isOverBudget = () => isApiBudgetExhausted(cfg);
  const budgetReason = () =>
    maxCalls > 0 && getApiCallCount(cfg) >= maxCalls
      ? `已达调用上限 ${maxCalls} 次（实际 ${getApiCallCount(cfg)} 次）`
      : `已达最长等待 ${maxWaitSec}s`;
  const roundScores: number[] = [];
  const qcPassed: boolean[] = [];
  let bestText = "";
  let bestScore = Infinity;
  let firstChoice = "";
  let hitTarget = false;
  let lastCritique: string[] = [];
  /**
   * v0.9.13 质检状态按稿归属：原先是一个"随轮次滚动"的 qcIssues 变量，谁最后失败就
   * 显示谁的问题——实测 s3 交付的是过检稿，日志却报着被淘汰候选的两条"谓语丢失"，
   * 让人去核对一个交付稿里根本不存在的缺陷。改成 稿文本 → 该稿自己的质检清单，
   * 返回时只报真正交付那一稿的状态（过检稿也照记它的 issues，如"质检通道异常放行"）。
   */
  const qcIssuesByDraft = new Map<string, string[]>();
  let note = "";
  let writerModel: string | undefined; // 竞争胜者覆盖后续修订轮的改写模型
  // v0.8.8 评判锚点：以首个有效正分为宽严锚点（全程只锚一次，后续轮不再抬锚，
  // 避免"越改越宽"），有效目标 = max(绝对目标, 首轮分 × RELATIVE_TARGET_RATIO)
  let anchorScore: number | null = null;
  /** 首轮分是否已落在好区（决定还要不要开修订轮，见 JUDGE_GOOD_BAND） */
  const inGoodBand = () => anchorScore !== null && anchorScore <= JUDGE_GOOD_BAND;
  const effTarget = () =>
    anchorScore === null
      ? target
      : // 好区内：目标就是它自身（绝不低于绝对目标，也绝不继续往下追）
        inGoodBand()
        ? Math.max(target, anchorScore)
        : Math.max(target, Math.round(anchorScore * RELATIVE_TARGET_RATIO));
  /** 往 note 上追加一句（note 为空时不能带前导分号） */
  const appendNote = (n: string, extra: string) => (extra ? (n ? `${n}；${extra}` : extra) : n);
  /**
   * 达标线为什么不是绝对目标——两种情形都要让用户看见：首轮已进好区就地收手，
   * 或严评下按锚点放宽。两条返回路径（竞争段提前收手 / 主循环收场）共用同一套说法。
   */
  const targetHint = () => {
    if (anchorScore === null) return "";
    if (inGoodBand())
      return `首轮 ${anchorScore} 分已落在人写带（≤${JUDGE_GOOD_BAND}），未进修订轮——实测两轮修订都没拿到更优分（15→49、89→92），继续只是白烧调用`;
    const t = effTarget();
    return t > target ? `评判锚点：首轮 ${anchorScore} 分 → 达标线放宽至 ≤${t}` : "";
  };
  // v0.9.6 未改进即停·L1（痕迹收敛守卫）：上一轮交叉定罪痕迹集合。
  // 修订轮定罪清单中若与上轮重合度 ≥2 项，说明定向修订没有消除目标痕迹——
  // 实测（panel-revision 实验）：合议庭痕迹可精确执行消除（虚构事例 ✅），
  // 但总分受"地板噪声"（句长/收尾类风格偏好）托底不降，继续轮次只会白烧预算。
  let prevCrimes: Set<string> | null = null;
  // v0.9.6 未改进即停·L2（风格回退守卫）：修订前最优稿的本地指纹硬伤集合。
  // 修订候选若新增硬指纹（句长节奏过平等——LLM 碎句化改写的典型副产物），
  // 视为回退：拒收本轮、回滚上一轮底稿并停止（风格回退无法靠下一轮修复，
  // 实测第 2 轮"碎句化"修订把 cv 拉回 AI 特征带）。
  let prevFingerprintIssues: Set<string> = new Set();

  /**
   * 交付收口：两条返回路径（竞争段提前收手 / 主循环收场）**都必须**走这里。
   *
   * v0.9.14 补的洞：此前只有后者做收稿终审，即"首轮就达标"的稿子反而不过终审——
   * 把好区收手接上提前 return 之后，这个不对称会被放大，所以统一到一个出口。
   * 顺序：回译洗稿（可选，v0.9.55 竞品吸收（四）；不过复核即弃用）→
   * 严格保真终审（发现编造即否决，抛 FabricationVetoError）→ 达标线说明 → 未达标提示。
   *
   * 为什么还要一次终审：每候选的编造复核有漏判率（实测 s1 竞争稿的"见效最快/比拍脑袋准"
   * 漏网，修订轮同内容才被抓到），前移复核不能完全替代收稿检查。v0.9.13 之前这里只警告不
   * 拦截，结果是 s2 带着三处新增断言照发——本版把"显式警告"升级为"拒绝交付"。
   */
  const deliver = async (hit: boolean): Promise<DeepResult> => {
    let finalNote = note;
    // v0.9.55 竞品吸收（四）：回译洗稿收尾轮。放在两条收口路径的统一下游——
    // "竞争段首轮达标提前收手"与"主循环收场"的稿子享受同一收尾。
    if (cfg.backTranslation) {
      const bt = await backTranslationRound(workText, bestText, cfg, intensity, alt, isOverBudget);
      if (bt.kind === "adopted") {
        bestText = bt.text;
        finalNote = appendNote(
          finalNote,
          "回译洗稿已采用：中→英→中往返一轮并打磨（本地保真复核通过；多花 2 次调用，回译轮不计分）",
        );
      } else {
        finalNote = appendNote(finalNote, `回译洗稿未采用（${bt.reason}），保留原最优稿`);
      }
    }
    // 先把结构块/引语/数字标记还原成真实原文，再做严格保真、数字保真与新增内容核验；
    // 标记缺失或重复说明模型改坏了受保护内容（或引语/量纲），拒绝交付并让上层回退。
    let finalText = bestText;
    if (auto.pins.length) {
      const restored = restoreAutoPins(bestText, auto.pins);
      if (restored.missing.length || restored.duplicate.length) {
        throw new Error(
          `自动保真标记未通过：缺失 ${restored.missing.length}，重复 ${restored.duplicate.length}`,
        );
      }
      finalText = restoreMixedSpacing(text, restored.text);
    }
    if (cfg.strictFidelity) {
      try {
        const fabs = await fabricationReview(text, finalText, cfg);
        if (fabs.length) throw new FabricationVetoError(fabs);
      } catch (e) {
        if (e instanceof FabricationVetoError) throw e; // 否决不能被"通道异常"吞掉
        throw new FabricationVetoError(
          [],
          `编造复核未能完成，严格模式拒绝交付：${(e as Error).message.slice(0, 160)}`,
        );
      }
    }
    /**
     * v0.9.77：数字保真**深度模式也接上**。
     *
     * 单轮路径在 v0.9.76 已有此检查；深度模式此前只有编造复核——那是"多出原文没有的断言"，
     * 与"把原文的数字连同句子删掉"是相反方向的两件事，编造复核抓不到后者。
     * 实测（2026-10-25 矩阵）就有一次整句连 126.75 亿元 / 6.3% 一起消失。
     * 口径与单轮一致：默认只提示；严格保真时按编造同级处理（否决并回退）。
     */
    const numWarn = numericFidelityWarning(text, finalText);
    if (numWarn) {
      if (cfg.strictFidelity) throw new FabricationVetoError([numWarn]);
      finalNote = appendNote(finalNote, `⚠️ ${numWarn}`);
    }
    // 本地"新增内容"披露：**放在 strictFidelity 之外**，因为它是纯本地计数、零成本，
    // 而不开严格保真的用户同样该知道"交付稿凭空多出十几处『我』"。
    // 只披露不否决（阈值在 n=9 上分不开合法与编造，硬拦就是误杀）。
    for (const sig of addedContentSignals(text, finalText)) {
      finalNote = appendNote(finalNote, `ℹ️ ${sig}`);
    }
    finalNote = appendNote(finalNote, targetHint());
    if (!hit && roundScores.length > 0) {
      finalNote = appendNote(
        finalNote,
        `仅完成 ${roundScores.length} 轮，未达目标 ≤${effTarget()} 分，结果可能仍偏 AI（可重试或换改写模型）`,
      );
    }
    return {
      text: finalText,
      ...(firstChoice ? { firstChoice } : {}),
      roundScores,
      hitTarget: hit,
      note: finalNote,
      qcPassed,
      qcIssues: qcIssuesByDraft.get(bestText) ?? [],
      targetUsed: effTarget(),
      shrinkRatio: shrinkRatioOf(text, finalText),
    };
  };

  // v0.5.1 双改写器竞争：主模型与备选模型各写一版第一稿，交叉评分择优当底稿。
  // 依据 A/B 实测：glm-5.2 改写被 deepseek 判 35，deepseek 改写被 glm 判 75（两样本一致）——
  // 不同模型的改写强项差异巨大，让它们赛一场比押注单模型稳。
  // v0.8.9 扩展：未配 altModel 时，可用同一模型多采样竞争（cfg.contestSamples ≥ 2）。
  // 依据：实测同一 temperature=0.9 的改写稿质量在 20~88 分之间横跳（极差 89），
  // 而评判尺子极稳（同文本重复评判极差 2）——瓶颈是改写采样的运气，多采几稿取最优最直接。
  const alt = cfg.altModel.trim();
  const contestants: string[] = [];
  // v0.9.5 竞争段自适应：长文赛马实测必超时（1200 字 420s 零产出），自动降级
  // 为仅主力模型首稿；短文保持赛马（pro 在小说等体裁有真收益，s6: 14 vs 39）
  const longText = text.replace(/\s+/g, "").length > ADAPTIVE_CONTEST_CHARS;
  if (alt && alt !== cfg.model && !longText) {
    contestants.push(cfg.model, alt);
  } else if (!longText) {
    const n = Math.max(1, Math.min(5, Math.floor(cfg.contestSamples ?? 1)));
    for (let i = 0; i < n; i++) contestants.push(cfg.model);
  } else {
    contestants.push(cfg.model);
  }
  const multiContest = contestants.length > 1;
  // 后续修订和竞争全部失败后的重写也必须经过同一条保真检查。
  const reviewDraft =
    multiContest || cfg.voiceSample?.trim()
      ? createDraftReviewer(workText, cfg.voiceSample)
      : undefined;
  // v0.9.5：长文单候选路径的可见化说明（竞争段块内不会执行，在此预置 note，
  // 后续主循环的锚点/预算 note 均为追加式，不会被覆盖丢失）
  if (!multiContest && longText) {
    note = `长文自适应（>${ADAPTIVE_CONTEST_CHARS} 字）：跳过多模型赛马，仅主力模型改写`;
  }
  if (multiContest && reviewDraft) {
    const contestInfo: string[] = [];

    let bestRank = Infinity;

    // v0.9.13 候选并发。此前逐个 await：本网关实测单次调用 30~40s、每候选约 5~7 次调用，
    // 3 候选串行 ≈9 分钟，直接撞满 maxWaitSeconds——s4 实测 16 次调用 / 521 秒 / 只跑完
    // 1 轮（目标 ≤15 分，拿到 42 分收场），"多轮迭代"在真实延迟下结构性不可能发生。
    // 并发不减一次调用，只把墙钟从 Σ 降到 ceil(N/上限)，同一预算才换得来真正的多轮。
    // 上限 3 与 Key 池容量对齐：再高会加剧 429，反而更慢。
    type ContestResult =
      | { kind: "none" }
      | { kind: "info"; why: string }
      | {
          kind: "cand";
          qcPass: boolean;
          score: number | null;
          text: string;
          critique: string[];
          model: string;
          issues: string[];
        };
    const results: ContestResult[] = new Array(contestants.length).fill({ kind: "none" });
    await mapLimited(contestants, CONTEST_MAX_PARALLEL, async (m, ci) => {
      const tag = `${m}#${ci + 1}`;
      // v0.8.6 竞争段接入调用预算：每个竞争者开跑前检查（与主循环"轮间检查"同语义），
      // 超预算不再发起竞争调用——此前竞争段计入计数却不受约束，极小预算配置下
      // 会先烧穿 maxApiCalls 才轮到主循环首次检查
      if (isOverBudget()) {
        results[ci] = { kind: "info", why: `${tag}:预算已耗尽跳过` };
        return;
      }
      try {
        // v0.8.9：竞争段同样走空响应降级重试；altModel 传空——本段已是多候选竞争，
        // 不再嵌套"换模型"档，避免调用数不可控
        const r = await chatNonEmpty(
          cfg,
          [
            {
              role: "system",
              content:
                buildSystemPrompt(cfg, intensity, text, budgetShared) +
                contestInstruction(ci, intensity) +
                pinNote,
            },
            { role: "user", content: workText },
          ],
          { temperature: cfg.temperature, maxTokens: 8000, model: m },
          "",
          isOverBudget,
        );
        if (!r.content) {
          results[ci] = { kind: "info", why: `${tag}:空输出` };
          return;
        }
        const cand = await processCandidate(workText, r.content, cfg, intensity, deepRepairGuard);
        results[ci] = {
          kind: "cand",
          qcPass: cand.qc.pass,
          score: cand.score,
          text: cand.shuffled,
          critique: cand.critique,
          model: m,
          issues: cand.qc.issues,
        };
      } catch {
        results[ci] = { kind: "info", why: `${tag}:调用失败` };
      }
    });
    // 聚合严格按候选序号：并发的完成顺序不得改变 qcPassed/roundScores 的序列，
    // 否则同一份输入两次跑结果不同，可复现性就没了
    for (let ci = 0; ci < contestants.length; ci++) {
      const tag = `${contestants[ci]}#${ci + 1}`;
      const res = results[ci];
      if (res.kind === "info") {
        contestInfo.push(res.why);
        continue;
      }
      if (res.kind !== "cand") continue;
      const assessment = reviewDraft(res.text, res.score);
      if (res.qcPass && assessment.issues.length) {
        qcPassed.push(false);
        contestInfo.push(tag + ":保真未过");
        continue;
      }
      qcPassed.push(res.qcPass);
      qcIssuesByDraft.set(res.text, res.issues);
      if (!res.qcPass) {
        contestInfo.push(`${tag}:质检未过`);
        continue;
      }
      roundScores.push(res.score ?? -1);
      // 用入选稿的原始评判分定锚，选稿偏好不改变 UI 分数和达标线。
      contestInfo.push(`${tag}:${res.score ?? "?"}`);
      const sc = res.score ?? 999;
      if (assessment.rank < bestRank) {
        bestRank = assessment.rank;
        firstChoice =
          tag + " · " + approachName(ci) + (assessment.distance === null ? "" : "（参考声线样本）");
        bestScore = sc;
        bestText = res.text;
        lastCritique = res.critique;
        writerModel = res.model;
      }
      onProgress?.(1, res.score, `竞争 ${tag} `);
    }
    note = (alt && alt !== cfg.model ? "双模型竞争" : "多稿竞争") + `（${contestInfo.join("，")}）`;
    // 评判锚点跟随入选的稿件，不能简单地使用第一份分数。首个分只是
    // "第一次采样的运气"，用它标定宽严会把达标线抬松。实测三候选 85/70/70，
    // 用首个分定锚 → 达标线 ≤30；用最优分 70 定锚 → ≤24，才反映真实可达水平。
    if (anchorScore === null && bestScore < 999) anchorScore = bestScore;
    if (bestText && bestScore <= effTarget()) {
      return await deliver(true);
    }
  }

  const startRound = bestText ? 2 : 1;
  for (let round = startRound; round <= maxRounds; round++) {
    // 预算控制：超时或超调用次数，带当前最优结果收场
    if (isOverBudget()) {
      if (bestText) {
        note = `${budgetReason()}，返回第 ${round - 1} 轮最优结果`;
      } else {
        note = `${budgetReason()}，无可用结果`;
      }
      break;
    }
    // 单轮失败（限流耗尽/网络）不丢掉已完成成果：有 bestText 就带结果收场
    let content: string;
    let retryVia: string | undefined; // v0.8.9：记录本轮靠哪档降级重试拿到的内容（undefined=未重试）
    let lastFailure: string | OutputTruncatedError | ApiNotFoundError | undefined; // 本轮网关真实失败原因，用于把「空内容」错误说清楚
    try {
      const userMsg = bestText
        ? buildRevisionPrompt(
            bestText,
            bestScore > 100 ? 50 : bestScore, // 无分底稿（999）按 50 计；失败标记/-1 不进提示词
            effTarget(),
            lastCritique,
            cfg.style === "casual" ? undefined : workText,
          )
        : workText; // 没有可用底稿（如前轮质检全挂）就重新改写原文
      // v0.8.9 P0：空响应不再直接放弃，走降级重试（token 预算翻倍 / 换备选模型）
      const r = await chatNonEmpty(
        cfg,
        [
          {
            role: "system",
            content:
              buildSystemPrompt(cfg, intensity, text, budgetShared) +
              (!bestText && cfg.style !== "casual" && intensity >= 0.35
                ? contestInstruction(1, intensity)
                : "") +
              pinNote,
          },
          { role: "user", content: userMsg },
        ],
        // v0.9.5 能力优化：修订温度递减。旧实现逐轮升温（+0.05）——设计意图是
        // "打不开局面时加大随机性逃逸"，但实测修订是执行痕迹清单的精准任务，
        // 升温加剧横跳（90→90、76→88 的部分根因）。改递减：首轮保持采样多样性，
        // 越往后越收敛，配合"局部修改铁律"把修订稳定在清单执行上。
        {
          temperature: Math.max(0.5, cfg.temperature - (round - 1) * 0.15),
          maxTokens: 8000,
          model: writerModel,
        },
        alt,
        isOverBudget,
      );
      content = r.content;
      retryVia = r.via;
      lastFailure = r.failure;
    } catch (e: unknown) {
      // ⚠️ 结构性死分支（2026-10-05 核实）：本 catch 在**任何网关失败下都不可达**。
      // chatNonEmpty（行 163-186）逐档 try/catch，异常一律吞掉，全失败时
      // 返回 {content:""}——连 llm-chat 抛的 BudgetStoppedError 也在 180 被吞。
      // 所以这里等不到异常，失败会走到行 523 的 `!content` 分支或行 544 的
      // 「模型返回空内容」。实测：改写请求全 401 时，note 记的是"空响应"口径，
      // 而不是本分支的"第 N 轮调用失败"。
      // 保留它做防御：若将来 chatNonEmpty 改成向上抛（让上层决定降级），
      // 这里正好是"有最优稿就带它收场、否则把错误抛给用户"的正确落点。
      if (bestText) {
        note = `第 ${round} 轮调用失败（${errMsg(e)}），返回已有最优结果`;
        break;
      }
      throw e;
    }
    if (!content && bestText) {
      // v0.8.9：带痕迹清单的修订 prompt 长度与指令复杂度都远高于首轮，是空响应高发区。
      // 降级重试仍为空时，退回"纯原文重改写"（不带 critique）再给一次机会——
      // 拿到内容就继续闭环，拿不到才带已有最优结果收场。
      const fb = await chatNonEmpty(
        cfg,
        [
          {
            role: "system",
            content: buildSystemPrompt(cfg, intensity, text, budgetShared) + pinNote,
          },
          { role: "user", content: workText },
        ],
        { temperature: cfg.temperature, maxTokens: 8000, model: writerModel },
        alt,
        isOverBudget,
      );
      if (fb.content) {
        content = fb.content;
        retryVia = retryVia ? `${retryVia}+纯原文重改写` : "纯原文重改写";
      }
      lastFailure = fb.failure || lastFailure;
    }
    if (!content) {
      if (!bestText) {
        throw emptyContentError(lastFailure);
      }
      // v0.8.9：已走完降级重试仍为空才放弃，并把重试情况写进 note 让 UI 可见
      note = `第 ${round} 轮模型返回空内容${retryVia ? `（已重试：${retryVia}）` : "（降级重试亦为空）"}，返回已有最优结果`;
      if (lastFailure)
        note += `｜网关原因：${lastFailure instanceof Error ? lastFailure.message : lastFailure}`;
      break;
    }

    const cand = await processCandidate(workText, content, cfg, intensity, deepRepairGuard);
    if (cand.qc.pass && reviewDraft) {
      const risks = reviewDraft(cand.shuffled, cand.score).issues;
      if (risks.length) {
        qcPassed.push(false);
        if (bestText) {
          note = appendNote(note, "修订稿未通过保真检查，保留已有底稿（" + risks[0] + "）");
          break;
        }
        lastCritique = risks;
        if (round === maxRounds) throw new Error("保真检查未通过：" + risks[0]);
        continue;
      }
    }
    qcPassed.push(cand.qc.pass);
    // 按稿归属：这一稿自己的质检结论，只有它真被交付时才对外报
    qcIssuesByDraft.set(cand.shuffled, cand.qc.issues);

    if (!cand.qc.pass) {
      // 弃用本轮，并把质检问题喂给下一轮修订（优先保义再降 AI 味）
      lastCritique = cand.qc.issues;
      if (!bestText && round === maxRounds) {
        throw new Error(`各轮质检均未通过（${cand.qc.issues[0] ?? "原因未知"}），已回退本地引擎`);
      }
      continue;
    }

    // v0.9.6 未改进即停·L2（风格回退守卫）：修订候选若引入上一轮最优稿没有的
    // 本地硬指纹（句长节奏过平等——LLM 碎句化修订的典型副产物），判为风格回退：
    // 拒收本轮、保留上一轮底稿并停止（风格回退不是下一轮能修好的，实测第 2 轮
    // "碎句化"修订把节奏拉回 AI 特征带）。仅修订轮生效（round ≥ 2），竞争段豁免。
    if (round >= 2 && bestText) {
      const fpNow = new Set(
        fingerprintCheck(cand.shuffled)
          .issues.filter((i) => i.name !== "AI 套话残留" && i.name !== "段首过渡词残留")
          .map((i) => i.name),
      );
      const newIssues = [...fpNow].filter((n) => !prevFingerprintIssues.has(n));
      if (newIssues.length > 0) {
        note =
          (note ? `${note}；` : "") +
          `第 ${round} 轮风格回退：修订引入新指纹「${newIssues[0]}」，保留上一轮最优稿，停止后续轮次`;
        break;
      }
    }

    const score = cand.score;
    if (score !== null && score >= 0) {
      if (anchorScore === null) anchorScore = score;
      roundScores.push(score);
      lastCritique = cand.critique;

      // v0.9.6 未改进即停·L1（痕迹收敛守卫）：合议庭模式下，本轮交叉定罪与
      // 上一轮的重合度 ≥2 项 → 定向修订没有消除目标痕迹，继续轮次只是白烧。
      // 依据（panel-revision 实验）：痕迹可精确消除（虚构事例 ✅），但总分被
      // "地板噪声"（句长/收尾类风格偏好）托底，75→75 不动。分数单指标看不出来，
      // 必须比对痕迹集合。仅修订轮生效（round ≥ 2），竞争段豁免。
      const fpForL1 = fingerprintCheck(cand.shuffled);
      const prev = prevCrimes;
      if (round >= 2 && prev !== null && prev.size > 0) {
        const overlap = cand.critique.filter((c) => prev.has(c)).length;
        if (overlap >= 2) {
          const stuck = cand.critique.filter((c) => prev.has(c)).slice(0, 2);
          note =
            (note ? `${note}；` : "") +
            `第 ${round} 轮痕迹收敛守卫：${overlap} 项上轮定罪痕迹未消除（${stuck.join("、")}），定向修订无效，停止后续轮次`;
          break;
        }
      }
      // 更新基准（在守卫判定之后、bestText 更新之前——本轮定罪清单是下一轮的靶子）
      if (cand.critique.length) {
        prevCrimes = new Set(cand.critique);
      }
      if (fpForL1.issues.length) {
        // 非统计软项才进回退基准（节奏类是趋势信号，会随切句波动）
        prevFingerprintIssues = new Set(
          fpForL1.issues
            .filter((i) => i.name !== "AI 套话残留" && i.name !== "段首过渡词残留")
            .map((i) => i.name),
        );
      }
    } else {
      roundScores.push(-1); // 评分失败不阻断流程，标记 -1
    }
    onProgress?.(round, score);

    if (score !== null && score >= 0) {
      // 达标优先：本轮达标即收，若同时是最低分则更新底稿
      if (score <= effTarget()) {
        hitTarget = true;
        // 达标即最优（后续不再更新），直接落底稿后退出
        if (score < bestScore) {
          bestText = cand.shuffled;
        }
        break;
      }
      // v0.8.9 未改进即停：本轮分数不优于当前最优 = 修订没带来收益，立即收手。
      // 实测修订轮频繁反向优化（76→88；三候选底稿 70、修订后 89），继续只会白烧预算。
      // 早前版本按"高于上一轮"判定，但上一轮基线不含竞争段最优分，
      // 于是出现"竞争稿 70、修订稿 89"仍继续跑下一轮的情况。改用 bestScore 作基线：
      // 初值 999（哨兵）保证首轮必然优于它，不会误停。
      if (score >= bestScore) {
        // v0.9.5：追加式而非覆盖——保留竞争段的"长文自适应"等前置说明
        note =
          (note ? `${note}；` : "") +
          `第 ${round} 轮未优于当前最优（${bestScore} → ${score}），修订无收益，停止后续轮次`;
        break;
      }
      bestScore = score;
      bestText = cand.shuffled;
    } else if (!bestText) {
      // 评分失败但质检已过，兜底保留；分数记 999（劣于一切真实分），
      // 不能用 -1 —— 那会让后续真实分数永远赢不了它（best-of 被哨兵污染）
      bestText = cand.shuffled;
      bestScore = 999;
    }
  }

  // 零轮完成（预算耗尽/轮数为 0 且无任何产出）不能把空串当结果：
  // 抛错让上层 runHumanize 回退本地引擎，与单轮空输出守卫对齐
  if (!bestText) {
    throw new Error((note || "深度去味未获得任何可用结果") + "，已回退本地引擎");
  }

  // v0.9.5 能力优化：终审与所有说明统一在 deliver() 里收口（含 v0.9.14 的编造否决）。
  return await deliver(hitTarget);
}
