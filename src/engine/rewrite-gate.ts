/**
 * 趣AI味 · 改写后质量门禁（v0.9.99，P1）
 *
 * 对标同类项目的两条后置保险（源码口径见
 * evidence/peer-implementation-addendum-2026-12-21/REPORT.md）：
 *   1) 改动率预算（参考 im-not-ai verify_change_rate.py）：
 *      - <5% 视为几乎没改（只提示，不回退）；
 *      - 30%~50% 预警；≥50% 整篇回退原文；
 *      - ≤150 字放宽到 55%/75%；150~400 字线性回落到 30%/50%。
 *   2) 退化检查（参考 oh-story check-degeneration.js 等）：
 *      - 空输出、AI 拒绝/元话语、新增 Markdown 粗体、复读循环、结尾截断、语言漂移。
 *
 * 设计原则：
 *   - 所有退化判据只否决「输出相对原文新增」的问题；原文自带的风格不判罪。
 *   - 改动率用「去空白+去标点后的字符 bigram 多重集」计算，零依赖、线性复杂度：
 *     句末逗号改句号、切句/并句不会把改动率虚高；改词、删句、整段润色仍如实反映。
 *     （现有 diffStats 是句级 LCS + 1500 字上限，切句后会把 98% 未变的内容误报成
 *     98% 改动，且全文每句都微调时容易退回粗糙的 trimCommon，不适合做回退门禁。）
 */

export type ChangeRateStatus = "ok" | "low" | "warn" | "rollback";

export interface ChangeRateGate {
  /** 改动百分比：max(removed, added) / 原文 bigram 总数 × 100 */
  rate: number;
  /** 原文中被替换/删除的字符 bigram 数（近似） */
  removed: number;
  /** 改写稿新增的字符 bigram 数（近似） */
  added: number;
  /** 原文参与比对的字符 bigram 总数（内容过短时回退为单字计数） */
  total: number;
  /** 预警阈值（百分比） */
  warningAt: number;
  /** 回退阈值（百分比） */
  rollbackAt: number;
  status: ChangeRateStatus;
  reason: string;
}

export type DegenerationSeverity = "blocking" | "warning";

export type DegenerationCode =
  | "empty-output"
  | "ai-meta-or-refusal"
  | "markdown-bold-residue"
  | "repetition"
  | "truncation"
  | "language-drift"
  | "punctuation-inflation";

export interface DegenerationIssue {
  code: DegenerationCode;
  severity: DegenerationSeverity;
  message: string;
  /** 触发判据的短片段（截断到 40 字），供报告定位 */
  evidence?: string;
}

export type RewriteGateAction = "pass" | "review" | "rollback";

export interface RewriteGateReport {
  action: RewriteGateAction;
  change: ChangeRateGate;
  degeneration: DegenerationIssue[];
  /** 触发 review / rollback 的原因汇总 */
  reasons: string[];
}

/* ----------------------------- 改动率预算 ----------------------------- */

function visibleLength(text: string): number {
  return text.replace(/\s/g, "").length;
}

/**
 * 按原文长度取阈值：短稿改一点占比就很大，沿用 im-not-ai 的放宽曲线。
 * ≤150 字：55 / 75；150~400 字：线性回落到 30 / 50；>400 字：30 / 50。
 */
export function changeRateThresholds(sourceChars: number): {
  warningAt: number;
  rollbackAt: number;
} {
  if (sourceChars <= 150) return { warningAt: 55, rollbackAt: 75 };
  if (sourceChars < 400) {
    const t = (sourceChars - 150) / 250;
    return {
      warningAt: Math.round(55 - t * 25),
      rollbackAt: Math.round(75 - t * 25),
    };
  }
  return { warningAt: 30, rollbackAt: 50 };
}

/** 去掉空白、标点与符号，只留下承载内容的字符（句读切分变化不进入改动率） */
function contentChars(text: string): string {
  return text.replace(/[\s\p{P}\p{S}]/gu, "");
}

function ngramCounts(chars: string, n: number): Map<string, number> {
  const map = new Map<string, number>();
  if (chars.length < n) return map;
  for (let i = 0; i <= chars.length - n; i++) {
    const g = chars.slice(i, i + n);
    map.set(g, (map.get(g) ?? 0) + 1);
  }
  return map;
}

function bigramDelta(
  source: string,
  rewritten: string,
): { removed: number; added: number; total: number } {
  const a = contentChars(source);
  const b = contentChars(rewritten);
  if (!a.length) return { removed: 0, added: 0, total: 0 };
  // 原文只剩 1 个内容字符时 bigram 为空，回退到 unigram，避免任何微调都被判 0% 或 100%
  const n = a.length >= 2 && b.length >= 2 ? 2 : 1;
  const ca = ngramCounts(a, n);
  const cb = ngramCounts(b, n);
  let total = 0;
  let common = 0;
  for (const [g, count] of ca) {
    total += count;
    common += Math.min(count, cb.get(g) ?? 0);
  }
  if (total === 0) return { removed: 0, added: 0, total: 0 };
  const outTotal = [...cb.values()].reduce((s, x) => s + x, 0);
  return { removed: total - common, added: outTotal - common, total };
}

/** 只算改动率与预算档位，不触碰退化检查 */
export function changeRateGate(
  source: string,
  rewritten: string,
  budget?: { warningAt: number; rollbackAt: number },
): ChangeRateGate {
  const stats = bigramDelta(source, rewritten);
  const chars = visibleLength(source);
  const defaults = changeRateThresholds(chars);
  const warningAt = budget?.warningAt ?? defaults.warningAt;
  const rollbackAt = Math.max(warningAt + 1, budget?.rollbackAt ?? defaults.rollbackAt);
  const total = stats.total;
  const rate = total ? Math.round((Math.max(stats.removed, stats.added) / total) * 100) : 0;

  let status: ChangeRateStatus;
  let reason: string;
  if (!source.trim() && !rewritten.trim()) {
    status = "ok";
    reason = "空文本：无需评估改动率";
  } else if (rate >= rollbackAt) {
    status = "rollback";
    reason = `改动率 ${rate}% ≥ 回退线 ${rollbackAt}%：相对原文改动过大，回退原文`;
  } else if (rate >= warningAt) {
    status = "warn";
    reason = `改动率 ${rate}% ≥ 预警线 ${warningAt}%：改动偏大，建议人工对照原文`;
  } else if (rate < 5) {
    status = "low";
    reason = `改动率 ${rate}% < 5%：几乎未改动（或仅微调）`;
  } else {
    status = "ok";
    reason = `改动率 ${rate}% 在预算内（预警 ${warningAt}% / 回退 ${rollbackAt}%）`;
  }
  return {
    rate,
    removed: stats.removed,
    added: stats.added,
    total,
    warningAt,
    rollbackAt,
    status,
    reason,
  };
}

/* ----------------------------- 退化检查 ----------------------------- */

function countAll(text: string, re: RegExp): number {
  const flags = re.flags.includes("g") ? re.flags : `${re.flags}g`;
  const r = new RegExp(re.source, flags);
  let n = 0;
  let m: RegExpExecArray | null;
  while ((m = r.exec(text)) !== null) {
    n++;
    if (m[0].length === 0) r.lastIndex++;
  }
  return n;
}

function firstMatch(text: string, re: RegExp): string | undefined {
  const flags = re.flags.includes("g") ? re.flags : `${re.flags}g`;
  const m = new RegExp(re.source, flags).exec(text);
  return m ? m[0].slice(0, 40) : undefined;
}

const META_PATTERNS: Array<{ label: string; re: RegExp }> = [
  {
    label: "AI 拒绝/元话语",
    re: /作为(?:一个)?(?:AI|人工智能|语言模型|大模型)|我(?:无法|不能|没法)(?:完成|提供|改写|处理|满足|协助)|抱歉[，,]?\s*(?:我|作为)|希望(?:这|以上)(?:对|能帮到)你|如果您需要[^。\n]{0,16}(?:随时|告诉|联系)|以下是(?:改写|优化|修改|润色)(?:后|过)?的(?:文本|内容|版本)?|(?:改写|修改|润色)(?:后的|过的)?(?:文本|内容|版本)(?:如下|[:：])|我(?:已经|已)(?:为你|帮您|帮你)?(?:改写|优化|修改|润色)(?:如下|完成)?|如需(?:进一步|更多)(?:帮助|修改|调整)|请问还需要/,
  },
  {
    label: "输出脚手架",
    re: /(?:^|\n)\s*(?:改写|修改|润色|输出|最终)(?:说明|备注|结果|后的文本)[:：]/,
  },
  {
    // 对标 oh-story 的英文 AI 腔清单：中文稿里新增英文模型开场/拒答，不能只算语言漂移预警。
    label: "英文模型元话语",
    re: /(?:^|\n)\s*(?:Sure|Certainly|Of course)\s*[!！,.，:：]|(?:^|\n)\s*Here(?:'s| is)\s+(?:the|your|a)\s+(?:revised|rewritten|humanized|edited|final)\s+(?:text|version|content|draft)?|(?:^|\n)\s*As an AI\b|\bI\s+(?:cannot|can't|am unable to)\s+(?:complete|rewrite|humanize|continue|assist)\b/i,
  },
  {
    // 对标 oh-story check-degeneration.js 的占位符清单：只拦输出相对原文新增的占位/省略标记。
    label: "占位符/省略标记",
    re: /(?:未完待续|TODO|FIXME|占位符|placeholder|待补充|此处待填|此处待补)|[（(](?:(?:此处|以下|这里|下文|后续)\s*(?:省略|略去?|略过?)|(?:省略|略去?|略过?|下略)|略(?=[）)]|[\s。，,、]))[^）)]{0,12}[）)]/,
  },
  {
    // 网文/长文里常见输出开头夹带作者头注；原文自带的保留不判罪，因此用计数差。
    label: "作者元声明头注",
    re: /(?:作者有话说|本书又名|脑子寄存处|大脑寄存处|求(?:五星|好评|催更|推荐票|月票|打赏|收藏|追读))/,
  },
];

function contentBigramSet(text: string): Set<string> {
  const chars = contentChars(text);
  const set = new Set<string>();
  if (chars.length < 2) {
    if (chars) set.add(chars);
    return set;
  }
  for (let i = 0; i <= chars.length - 2; i++) {
    set.add(chars.slice(i, i + 2));
  }
  return set;
}

function duplicateSentences(source: string, rewritten: string): string[] {
  const split = (text: string) =>
    text
      .split(/[。！？!?；;\n]+/)
      .map((s) => s.replace(/\s+/g, "").trim())
      .filter((s) => s.length >= 8);
  const out = new Map<string, number>();
  for (const s of split(rewritten)) out.set(s, (out.get(s) ?? 0) + 1);

  const srcSentences = split(source).map((s) => ({ s, grams: contentBigramSet(s) }));
  const dup: string[] = [];
  for (const [s, n] of out) {
    if (n < 2) continue;
    // 输出句的 bigram 有多少被某句原文覆盖（containment）。源文里本来就有 n 句
    // 与它高度相似（重复的原文句、或「甲，乙。」被切成的子句），说明重复来自原文，
    // 不算新增复读；只有输出重复次数超过相似源句数才判退化。
    const grams = contentBigramSet(s);
    let similarSource = 0;
    for (const src of srcSentences) {
      if (src.grams.size === 0 || grams.size === 0) continue;
      let common = 0;
      for (const g of grams) if (src.grams.has(g)) common++;
      if (common / grams.size >= 0.55) similarSource++;
    }
    if (n > similarSource) dup.push(s);
  }
  return dup;
}

function loopPhrases(source: string, rewritten: string): string[] {
  const re = /([\u4e00-\u9fff]{2,10})\1{2,}/g;
  const seen = new Set<string>();
  const hits: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(rewritten)) !== null) {
    const full = m[0];
    const unit = m[1];
    // 单字重叠（哈哈哈哈哈）不是退化复读；至少两种字才计入
    if (new Set(unit).size < 2) continue;
    if (seen.has(full)) continue;
    seen.add(full);
    if (source.includes(full)) continue;
    hits.push(full);
  }
  return hits;
}

const TERMINAL_RE = /[。！？!?…]["'”’」』）)\]]*$/;
const DANGLING_PUNCT_RE = /[，、；：,;:—-]+$/;

function countCjk(text: string): number {
  return (text.match(/[\u3400-\u9fff]/g) ?? []).length;
}

function countLatinLetters(text: string): number {
  return (text.match(/[A-Za-z]/g) ?? []).length;
}

function latinWords(text: string): string[] {
  return (text.match(/[A-Za-z]{2,}/g) ?? []).map((w) => w.toLowerCase());
}

function thirdPartyEnglishWords(source: string, rewritten: string): string[] {
  const src = new Set(latinWords(source));
  const found = new Set<string>();
  for (const raw of rewritten.match(/[A-Za-z]{3,}/g) ?? []) {
    // 全大写短词多为机构/术语缩写（GDP、API），不算语言漂移
    if (/^[A-Z][A-Z0-9-]{1,5}$/.test(raw)) continue;
    const w = raw.toLowerCase();
    if (!src.has(w)) found.add(w);
  }
  return [...found];
}

/** 列出改写稿相对原文新增的退化问题；空数组 = 未发现退化 */
export function degenerationIssues(source: string, rewritten: string): DegenerationIssue[] {
  const issues: DegenerationIssue[] = [];
  if (source.trim() && !rewritten.trim()) {
    issues.push({
      code: "empty-output",
      severity: "blocking",
      message: "输出为空：原文非空但改写稿为空",
    });
    return issues;
  }

  for (const p of META_PATTERNS) {
    if (countAll(rewritten, p.re) > countAll(source, p.re)) {
      issues.push({
        code: "ai-meta-or-refusal",
        severity: "blocking",
        message: `改写稿新增${p.label}（疑似模型拒答、元话语或说明尾巴残留）`,
        evidence: firstMatch(rewritten, p.re),
      });
    }
  }

  if (countAll(rewritten, /\*\*/g) > countAll(source, /\*\*/g)) {
    issues.push({
      code: "markdown-bold-residue",
      severity: "blocking",
      message: "改写稿新增 Markdown 粗体标记 **（引擎不应产生格式残留）",
    });
  }

  const dup = duplicateSentences(source, rewritten);
  if (dup.length) {
    issues.push({
      code: "repetition",
      severity: "blocking",
      message: `改写稿出现复读：有 ${dup.length} 句相对原文新增了重复`,
      evidence: dup[0].slice(0, 40),
    });
  }
  const loops = loopPhrases(source, rewritten);
  if (loops.length) {
    issues.push({
      code: "repetition",
      severity: "blocking",
      message: `改写稿出现短语循环复读：${loops.length} 处`,
      evidence: loops[0].slice(0, 40),
    });
  }

  const srcTrim = source.trim();
  const outTrim = rewritten.trim();
  if (srcTrim && outTrim && TERMINAL_RE.test(srcTrim)) {
    const srcLen = visibleLength(srcTrim);
    const outLen = visibleLength(outTrim);
    const dangling = DANGLING_PUNCT_RE.test(outTrim);
    const lostTerminalShortened = !TERMINAL_RE.test(outTrim) && outLen < srcLen * 0.9;
    if (dangling || lostTerminalShortened) {
      issues.push({
        code: "truncation",
        severity: "blocking",
        message: dangling
          ? "改写稿以逗号/分号/破折号等悬空标点结尾（疑似截断）"
          : "改写稿丢失句末标点且长度缩短（疑似截断）",
        evidence: outTrim.slice(-40),
      });
    }
  }

  const srcCjk = countCjk(source);
  const outCjk = countCjk(rewritten);
  const srcLatin = countLatinLetters(source);
  const outLatin = countLatinLetters(rewritten);
  const srcRatio = srcCjk / Math.max(1, srcCjk + srcLatin);
  const outRatio = outCjk / Math.max(1, outCjk + outLatin);
  if (srcCjk >= 20 && srcRatio >= 0.7) {
    if (outCjk === 0 || outRatio < 0.5) {
      issues.push({
        code: "language-drift",
        severity: "blocking",
        message: `中文占比骤降（${Math.round(srcRatio * 100)}% → ${Math.round(outRatio * 100)}%，疑似语言漂移）`,
      });
    } else {
      const added = thirdPartyEnglishWords(source, rewritten);
      if (added.length >= 3) {
        issues.push({
          code: "language-drift",
          severity: "warning",
          message: `中文稿新增 ${added.length} 个原文没有的英文词（疑似语言漂移）`,
          evidence: added.slice(0, 5).join(", "),
        });
      }
    }
  }

  return issues;
}

/* ----------------------------- 综合门禁 ----------------------------- */

export interface RewriteGateOptions {
  /**
   * 覆盖改动率阈值。仅用于“原文本身套式极密、安全重写必然改动大半”的窄场景
   * （例如本地引擎确认命中密集网文套式后的确定性改写）；默认仍按原文长度取阈值，
   * 退化检查（空输出/截断/复读/拒答/语言漂移）不受影响。
   */
  changeRateBudget?: { warningAt: number; rollbackAt: number };
  /**
   * 2026-12-24：正式说明/报告体（officialDoc 或 reportLike）。
   *
   * 只在这类文本上拦「内容几乎没改、句末标点净增」——短报告被逗号批量改句号
   * 是纯切碎；对话稿、真人随笔、MCP 低风险样本不传这个开关，避免上次全局
   * 回退误伤（对话多段 8→3、H1/H2 被回退、forceLowRisk changed=false）。
   */
  documentLike?: boolean;
  /** v0.9.99：长文强改档。跳过低改动/标点膨胀回退，硬退化（截断/复读/语言漂移）仍拦。 */
  force?: boolean;
  /** v0.9.115：显式 sentenceBoundary="legacy" 逃生口允许纯标点切句，不按纯切碎回退。 */
  allowPurePunctuationSplit?: boolean;
}

export function rewriteGate(
  source: string,
  rewritten: string,
  opts: RewriteGateOptions = {},
): RewriteGateReport {
  const change = changeRateGate(source, rewritten, opts.changeRateBudget);
  const degeneration = degenerationIssues(source, rewritten);
  // v0.9.115：内容字符完全没变、只是把逗号/分号/破折号切成句号——自评分可能因
  // 句长变化“变好”，但用户看到的文字一个字没改，反而把句子切碎。
  // 2026-12-27 竞品语料复跑：18 条句末标点膨胀中有 11 条属于此类纯标点改动。
  // 对话/随笔例外仍由 opts.documentLike 控制；这里只拦截“内容完全等价”的纯切碎。
  if (opts.force !== true) {
    const ends = (t: string) => (t.match(/[。！？!?]/g) ?? []).length;
    const srcEnds = ends(source);
    const outEnds = ends(rewritten);
    const inflation = outEnds - srcEnds;
    // 保留空白/换行差异：段落重排或行结构修复不是“纯标点切碎”，不能一票回退。
    const punctuationFree = (t: string) => t.replace(/[\p{P}\p{S}]/gu, "");
    const sameContent =
      punctuationFree(source).trim().length > 0 &&
      punctuationFree(source) === punctuationFree(rewritten);
    const pureSplit = !opts.allowPurePunctuationSplit && sameContent && inflation > 0;
    const documentSplit =
      opts.documentLike && change.rate < 5 && inflation >= Math.max(3, Math.ceil(srcEnds * 0.02));
    if (pureSplit || documentSplit) {
      degeneration.unshift({
        code: "punctuation-inflation",
        severity: "blocking",
        message: pureSplit
          ? `实质内容未改（仅标点变化），句末标点却从 ${srcEnds} 增到 ${outEnds}：只切碎句子、没有编辑收益，回退原文`
          : `正式稿内容几乎未改（改动率 ${change.rate}%），句末标点却从 ${srcEnds} 增到 ${outEnds}：只切碎句子、没有编辑收益，回退原文`,
      });
    }
  }
  const blocking = degeneration.filter((i) => i.severity === "blocking");
  const warnings = degeneration.filter((i) => i.severity === "warning");

  let action: RewriteGateAction = "pass";
  if (blocking.length || change.status === "rollback") action = "rollback";
  else if (change.status === "warn" || warnings.length) action = "review";

  const reasons: string[] = [];
  if (change.status === "warn" || change.status === "rollback") reasons.push(change.reason);
  for (const i of [...blocking, ...warnings]) reasons.push(i.message);

  return { action, change, degeneration, reasons };
}

/** 报告用的一行摘要 */
export function formatRewriteGate(r: RewriteGateReport): string {
  const head = r.action === "rollback" ? "⛔ 回退" : r.action === "review" ? "⚠ 需复核" : "✅ 通过";
  const extra = r.degeneration.length ? ` · 退化项 ${r.degeneration.length}` : "";
  return `${head} · 改动率 ${r.change.rate}%（预算 ${r.change.warningAt}/${r.change.rollbackAt}%）${extra}`;
}
