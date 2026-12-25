import { explicitConflicts } from "../engine/meaning";
import { addedNumericFacts, changedUnits, missingNumericFacts } from "../engine/number-fidelity.ts";
import { rewriteGate } from "../engine/rewrite-gate";
import {
  fencedCodeSpans,
  frontmatterSpans,
  inlineCodeSpans,
  quotedSpans,
  type TextSpan,
} from "../engine/text-shield.ts";

const URL_RE = /https?:\/\/[^\s)）】，。；、"']+/g;
const MAIL_RE = /[\w.+-]+@[\w-]+\.[\w.]+/g;
const HEADING_RE = /^#{1,6}\s+.+$/gm;
// 仅识别独立成行的公文标题，避免把「我接到了通知」这样的句子当作标题。
// 2026-12-17：补简报/报告/方案/总结/通报/请示等文种——实测去模板化提示词下
// 白鹿单轮把「关于……的简报」整行删掉，旧后缀表不含「简报」漏拦。
const NOTICE_TITLE =
  /^(?:关于|[^，。！？\n]{1,32}关于)[^，。！？\n]{1,80}(?:通知|通告|公告|决定|意见|函|简报|报告|方案|总结|通报|请示|批复|纪要|办法|细则|规划|计划|清单|须知|声明|启事)$/;
// 通用独立首行标题：不要求「关于」，但须带常见文种后缀，避免把「先说结论」这类
// 口语引导行误当标题；且必须后接空行（单换行的「我接到了通知\n今天要开会」不算）。
const STANDALONE_TITLE_HINT =
  /(?:通知|通告|公告|决定|意见|函|简报|报告|方案|总结|通报|请示|批复|纪要|办法|细则|规划|计划|清单|须知|声明|启事|介绍|说明|汇报|制度|规定|指南|手册|论文|摘要|目录|前言|序言|附录|大纲|要点)$/;
const TITLE_BODY_PUNCT = /[。！？!?；;，,、：:]/;
const TITLE_LIST_PREFIX = /^(?:[-*+>]\s|\d+[.、)）]|[（(]?[一二三四五六七八九十]+[)）、.])/;
const firstLine = (s: string) => s.trimStart().split(/\r?\n/, 1)[0].trim();

function firstLineTitle(original: string): string | null {
  const m = original.match(/^([^\r\n]+)(\r?\n)([\s\S]*)$/);
  if (!m) return null;
  const head = m[1].trim();
  const rest = m[3];
  if (!head || !rest.trim()) return null;
  if (NOTICE_TITLE.test(head)) return head;
  if (
    /^[ \t]*\r?\n/.test(rest) &&
    head.length >= 2 &&
    head.length <= 50 &&
    !/^#{1,6}\s/.test(head) &&
    !TITLE_BODY_PUNCT.test(head) &&
    !TITLE_LIST_PREFIX.test(head) &&
    STANDALONE_TITLE_HINT.test(head)
  ) {
    return head;
  }
  return null;
}

/** 原文完全没有「汉字↔字母/数字」空格排版时，改写稿不得擅自新增（与 restoreMixedSpacing 反向补齐同口径）。 */
const CJK_EDGE_SPACE_RE = /[\u4e00-\u9fa5][ \t]+[A-Za-z0-9]|[A-Za-z0-9][ \t]+[\u4e00-\u9fa5]/g;
const countCjkEdgeSpaces = (text: string) => (text.match(CJK_EDGE_SPACE_RE) ?? []).length;
const chineseSteps = (s: string) =>
  Array.from(
    s.matchAll(
      /^[ \t\u3000]*([一二三四五六七八九十百零]{1,5}、|（[一二三四五六七八九十百零]{1,5}）)/gm,
    ),
    (m) => m[1],
  );
// 仅检查明确以「计划/拟」修饰动作的情形，避免把名词「工作计划」一律当成未来意向。
const PLANNED_ACTION =
  /(?:计划|(?<![模草起虚])拟)(?:于|在|从|自|本[周月季年]|下[周月季年]|明[天年]|继续|增加|调整|增设|开放|开展|启动|实施|试行|推出|取消|新增|扩建|延长|提交|完成)/;
const PLAN_CUE =
  /计划|(?<![模草起虚])拟|打算|准备|有意|预计|预定|暂定|考虑|筹划|初步安排|意向|有望/;
const LINK_TARGET_RE = /\]\(([^\n)]+)\)/g;
const TABLE_ROW_RE = /^\|.*\|$/gm;
const STEP_MARKER_RE = /^\d+[.)]\s/gm;
const EXPLICIT_ID_RE = /<[^>]+\bid="[^"]+"[^>]*>/g;
const ACRONYM_RE = /\b[A-Z][A-Z0-9_]{1,}\b/g;
const IDENTIFIER_RE = /\b[A-Za-z][A-Za-z0-9_]*(?:_[A-Za-z0-9_]+|[.][A-Za-z][A-Za-z0-9_]*)\b/g;
const HYPHEN_TECH_RE = /\b(?=[A-Za-z0-9-]*[A-Z0-9])[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)+\b/g;
const REPEATED_LATIN_RE = /\b[a-z][a-z-]{5,}\b/g;
const CJK_RE = /[\u3400-\u9fff]/g;
const LATIN_RE = /[A-Za-z]/g;

// 2026-12-19 三轮：LLM 输出完整性守卫（竞品横比残片实测后补）。
// 只拦改写稿**新增**的异常：原文本来就有的控制标记/符号/重复不判退化（可能是有意引用）。
// 1) 聊天模板控制标记泄露（如 </think>、<|im_end|>、[INST]）
const CONTROL_TOKEN_RE =
  /<\/?(?:think|thinking|reasoning|answer|tool_call|tool_response|tool_result|analysis|final|im_start|im_end|im_sep|endoftext|begin_of_text|end_of_text|start_header_id|end_header_id|start_of_turn|end_of_turn|system|user|assistant|reflection|output|s|pad|unk|eos|bos|mask)\b[^>\n]*>|<\|[^|\n]{1,40}\|>|\[(?:INST|\/INST|SYSTEM|\/SYSTEM|ASSISTANT|\/ASSISTANT)\]|<<SYS>>|<\/SYS>>|<｜[^｜\n]{1,30}｜>/gi;
// 2) 乱码/不可见字符：控制字符、零宽/双向控制、私用区、替换符 U+FFFD、杂项数学符号 A/B（实测残片 ⟧=U+27E7）
const ABNORMAL_CHAR_RE =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\uE000-\uF8FF\uFFFD\u27C0-\u27EF\u2980-\u29FF]/g;
// 3) 重复残片：6 字以上、非重叠且起点相距 ≤18 字的重复片段（实测 C17 末句重复 10 字、C19 重复 6 字）。
// 与 repeated-sentence（相邻完全同句 ≥8 字）互补，专抓“同一段话被复制到相邻位置、后半句换了尾巴”。
const REPEATED_FRAGMENT_LEN = 6;
const REPEATED_FRAGMENT_MAX_GAP = 18;
const compactForRepeat = (text: string) => text.replace(/\s+/g, "");
const cjkCount = (text: string) => (text.match(CJK_RE) ?? []).length;
function newControlTokens(original: string, rewritten: string): string[] {
  const before = new Set(
    (original.match(CONTROL_TOKEN_RE) ?? []).map((token) => token.toLowerCase()),
  );
  const found = new Set<string>();
  for (const token of rewritten.match(CONTROL_TOKEN_RE) ?? []) {
    if (!before.has(token.toLowerCase())) found.add(token);
  }
  return [...found].sort();
}
function newAbnormalSymbols(original: string, rewritten: string): string[] {
  const allowed = new Set([...original]);
  const labels = new Set<string>();
  for (const ch of rewritten.match(ABNORMAL_CHAR_RE) ?? []) {
    if (allowed.has(ch)) continue;
    labels.add("U+" + (ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0"));
  }
  return [...labels].sort();
}
function newRepeatedFragments(original: string, rewritten: string): string[] {
  const before = compactForRepeat(original);
  const after = compactForRepeat(rewritten);
  if (after.length < REPEATED_FRAGMENT_LEN * 2) return [];
  const originalRepeated = new Set<string>();
  const seenInOriginal = new Map<string, number>();
  for (let i = 0; i + REPEATED_FRAGMENT_LEN <= before.length; i++) {
    const gram = before.slice(i, i + REPEATED_FRAGMENT_LEN);
    if (seenInOriginal.has(gram)) originalRepeated.add(gram);
    else seenInOriginal.set(gram, i);
  }
  const lastAt = new Map<string, number>();
  for (let i = 0; i + REPEATED_FRAGMENT_LEN <= after.length; i++) {
    const gram = after.slice(i, i + REPEATED_FRAGMENT_LEN);
    const prev = lastAt.get(gram);
    lastAt.set(gram, i);
    if (prev === undefined) continue;
    const gap = i - prev;
    if (
      gap >= REPEATED_FRAGMENT_LEN &&
      gap <= REPEATED_FRAGMENT_LEN + REPEATED_FRAGMENT_MAX_GAP &&
      cjkCount(gram) >= 4 &&
      !originalRepeated.has(gram)
    ) {
      // 向右尽量延伸，报告更完整的重复残片（如“劳动合同的，应当向劳动者每月支付”），方便模型定位。
      let len = REPEATED_FRAGMENT_LEN;
      while (prev + len < i && i + len < after.length && after[prev + len] === after[i + len]) {
        len++;
      }
      return [after.slice(i, i + len)];
    }
  }
  return [];
}

const uniqueSorted = (values: string[]) => [...new Set(values)].sort();
const grab = (text: string, re: RegExp) =>
  (text.match(re) ?? [])
    .map((value) => (re === URL_RE ? value.replace(/[.,;:!?]+$/g, "") : value))
    .sort();
const repeatedLatinTerms = (text: string) => {
  const counts = new Map<string, number>();
  for (const term of text.match(REPEATED_LATIN_RE) ?? []) {
    counts.set(term, (counts.get(term) ?? 0) + 1);
  }
  return [...counts].filter(([, n]) => n >= 2).map(([term]) => term);
};
const quotedContents = (text: string) =>
  spanTexts(text, quotedSpans(text)).map((value) => value.slice(1, -1));
const normalizeQuoteTypography = (quote: string) =>
  /[\u3400-\u9fff]/.test(quote)
    ? quote
        .replace(/,/g, "，")
        .replace(/;/g, "；")
        .replace(/:/g, "：")
        .replace(/!/g, "！")
        .replace(/\?/g, "？")
    : quote;
const spanTexts = (text: string, spans: TextSpan[]) =>
  spans.map((span) => text.slice(span.start, span.end));
const sameList = (before: string[], after: string[]) =>
  JSON.stringify([...before].sort()) === JSON.stringify([...after].sort());
const missingItems = (before: string[], after: string[]) => {
  const remaining = new Map<string, number>();
  for (const item of after) remaining.set(item, (remaining.get(item) ?? 0) + 1);
  const missing = new Set<string>();
  for (const item of before) {
    const count = remaining.get(item) ?? 0;
    if (count === 0) missing.add(item);
    else remaining.set(item, count - 1);
  }
  return [...missing];
};
const visibleLength = (text: string) => text.replace(/\s/g, "").length;

function languageDrift(original: string, rewritten: string): boolean {
  const originalCjk = original.match(CJK_RE)?.length ?? 0;
  const originalLatin = original.match(LATIN_RE)?.length ?? 0;
  const rewrittenCjk = rewritten.match(CJK_RE)?.length ?? 0;
  const rewrittenVisible = Math.max(1, visibleLength(rewritten));
  if (originalLatin > originalCjk * 2 && rewrittenCjk / rewrittenVisible > 0.1) return true;
  return originalCjk > originalLatin * 2 && rewrittenCjk / rewrittenVisible < 0.15;
}

export interface LlmOutputGuardOptions {
  /**
   * 可选的压缩率下限（0~1）。默认只拦 `<40%` 的 severe-shrink；
   * 去模板化单轮路径传 DETEMPLATE_SHRINK_FLOOR，拦住比正常压缩带更狠的删减。
   */
  minLengthRatio?: number;
}

/**
 * 去模板化单轮路径的附加压缩率下限。
 * 初版按 0.75 试点（2026-12-17 真调 AMD DeepSeek 实测）：去模板化好稿压到 52%
 * 就被 excessive-shrink 打回，定向补回又把「首先/其次/最后」模板句写回来，
 * 再修一次仍不达标直接回退原文——与本规则目的相反；项目既有口径「正常 LLM
 * 改写压缩带 25~44%（产出 56~75%）」也说明 0.75 高于正常带。现取 0.5：
 * 只拦产出 40%~50% 的过度删减（低于 40% 仍由 severe-shrink 拦），不误伤
 * 正常去模板化压缩。深度模式与长文分块不传，沿用原有口径。
 */
export const DETEMPLATE_SHRINK_FLOOR = 0.5;

export function llmOutputIssues(
  original: string,
  rewritten: string,
  opts?: LlmOutputGuardOptions,
): string[] {
  const issues: string[] = [];
  if (!rewritten.trim()) return ["empty-output"];

  // 输出完整性：先于语义/数字检查记录，便于报告直接看出“这稿混了模型残片”。
  const controlTokens = newControlTokens(original, rewritten);
  if (controlTokens.length) issues.push(`control-token:${controlTokens.join(",")}`);
  const abnormalSymbols = newAbnormalSymbols(original, rewritten);
  if (abnormalSymbols.length) issues.push(`garbled-symbol:${abnormalSymbols.join(",")}`);
  for (const fragment of newRepeatedFragments(original, rewritten)) {
    issues.push(`repeated-fragment:${fragment.slice(0, 24)}`);
  }

  for (const risk of explicitConflicts(original, rewritten)) issues.push("fact-conflict:" + risk);
  const missing = missingNumericFacts(original, rewritten);
  if (missing.length) issues.push(`missing-numbers:${missing.join(",")}`);
  const added = addedNumericFacts(original, rewritten);
  if (added.length) issues.push(`added-numbers:${added.join(",")}`);
  const units = changedUnits(original, rewritten);
  if (units.length) issues.push(`changed-units:${units.join(",")}`);

  if (languageDrift(original, rewritten)) issues.push("language-drift");
  if (countCjkEdgeSpaces(original) === 0 && countCjkEdgeSpaces(rewritten) > 0) {
    issues.push("spacing-added");
  }

  const originalUrls = grab(original, URL_RE);
  const lostUrls = missingItems(originalUrls, grab(rewritten, URL_RE));
  if (lostUrls.length) issues.push(`lost-url:${lostUrls.join(",")}`);
  const originalMails = grab(original, MAIL_RE);
  const lostMails = missingItems(originalMails, grab(rewritten, MAIL_RE));
  if (lostMails.length) issues.push(`lost-email:${lostMails.join(",")}`);

  const techTerms = (text: string) =>
    uniqueSorted([
      ...grab(text, ACRONYM_RE),
      ...grab(text, IDENTIFIER_RE),
      ...grab(text, HYPHEN_TECH_RE),
      ...repeatedLatinTerms(text),
    ]);
  const originalTechTerms = techTerms(original);
  const rewrittenTechTerms = new Set(techTerms(rewritten));
  const lostTechTerms = originalTechTerms.filter((term) => !rewrittenTechTerms.has(term));
  if (lostTechTerms.length) issues.push(`lost-tech-term:${lostTechTerms.join(",")}`);

  const originalQuotes = quotedContents(original).map(normalizeQuoteTypography);
  const rewrittenQuotes = quotedContents(rewritten).map(normalizeQuoteTypography);
  if (!sameList(originalQuotes, rewrittenQuotes)) issues.push("quote-changed");
  if (
    !sameList(
      spanTexts(original, fencedCodeSpans(original)),
      spanTexts(rewritten, fencedCodeSpans(rewritten)),
    )
  ) {
    issues.push("fenced-code-changed");
  }
  if (
    !sameList(
      spanTexts(original, frontmatterSpans(original)),
      spanTexts(rewritten, frontmatterSpans(rewritten)),
    )
  ) {
    issues.push("frontmatter-changed");
  }
  const originalInlineCode = spanTexts(original, inlineCodeSpans(original));
  const rewrittenInlineCode = spanTexts(rewritten, inlineCodeSpans(rewritten));
  if (missingItems(originalInlineCode, rewrittenInlineCode).length) issues.push("inline-code-lost");

  const heading = firstLineTitle(original);
  if (
    (heading !== null && firstLine(rewritten) !== heading) ||
    !sameList(grab(original, HEADING_RE), grab(rewritten, HEADING_RE))
  )
    issues.push("headings-changed");

  // v0.9.97 第十三轮真 LLM 实测：删序数骨架时只删个别词，留下「最重要的是一点……」残句。
  // 只拦改写稿新增的现成残句形态，不碰正常的「最重要的是……」或「最重要的一点是……」。
  const danglingConnective = /最(?:重要|关键|核心)的[，,]?(?:是|就是)一点/;
  if (danglingConnective.test(rewritten) && !danglingConnective.test(original)) {
    issues.push("dangling-connective:最...的是一点");
  }
  // 2026-12-26 真 LLM 实测：白鹿严格学术稿把「在……的同时，筑牢……」删成
  // 「在……的筑牢……」，缺名词框架后直接接动词，factLock/语义门都抓不到。
  // 只认「在…的 + 高频动词」且动词后不是「下/中/上/时/前/后/内/外」等方位框架，
  // 避免误伤「在市场的推动下」「在制度的保障下」这类合法结构。
  const danglingDeVerb =
    /在[^。！？；\n]{2,60}的(?=(?:筑牢|守住|实现|推动|提升|加强|确保|维护|促进|保障|完成|解决|改善|构建|形成|落实|推进|打造|建立|完善|优化|提高|增强|扩大|降低|控制|防范|化解|支撑|引领|带动)(?![下中上时前后内外]))/;
  if (danglingDeVerb.test(rewritten) && !danglingDeVerb.test(original)) {
    issues.push("dangling-de-verb:在…的+动词");
  }
  if (!sameList(grab(original, LINK_TARGET_RE), grab(rewritten, LINK_TARGET_RE)))
    issues.push("link-targets-changed");
  if (!sameList(grab(original, TABLE_ROW_RE), grab(rewritten, TABLE_ROW_RE)))
    issues.push("table-rows-changed");
  const steps = chineseSteps(original);
  if (
    !sameList(grab(original, STEP_MARKER_RE), grab(rewritten, STEP_MARKER_RE)) ||
    (steps.length >= 2 && steps.join("|") !== chineseSteps(rewritten).join("|"))
  )
    issues.push("step-markers-changed");
  if (PLANNED_ACTION.test(original) && !PLAN_CUE.test(rewritten))
    issues.push("planned-action-lost");
  if (!sameList(grab(original, EXPLICIT_ID_RE), grab(rewritten, EXPLICIT_ID_RE)))
    issues.push("explicit-ids-changed");

  const originalLength = visibleLength(original);
  const rewrittenLength = visibleLength(rewritten);
  if (originalLength >= 60 && rewrittenLength < originalLength * 0.4) {
    issues.push("severe-shrink");
  } else {
    const floor = opts?.minLengthRatio;
    if (
      originalLength >= 60 &&
      typeof floor === "number" &&
      floor > 0.4 &&
      rewrittenLength < originalLength * floor
    ) {
      issues.push("excessive-shrink");
    }
  }
  if (
    originalLength >= 60 &&
    rewrittenLength > originalLength * 1.5 &&
    rewrittenLength - originalLength > 60
  ) {
    issues.push("inflation");
  }
  // lynote 负例分类（2026-12-19）：重复/复读。只拦**改写稿新增**的相邻完全重复句（≥8 字）；
  // 原文本来就有的重复（如长文里反复出现的同一段落款/说明）必须保留，属于保真，不能判退化。
  // 排比、引用、主题词复现等"相似但不同"也不碰；欠改不拦（skip-low-risk 默认跳过自洽）。
  const repeatedPairs = (text: string) => {
    const sents = text
      .split(/[。！？!?\n；;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 8);
    const out = new Set<string>();
    for (let i = 1; i < sents.length; i++) {
      if (sents[i] === sents[i - 1]) out.add(sents[i]);
    }
    return out;
  };
  const originalRepeats = repeatedPairs(original);
  for (const s of repeatedPairs(rewritten)) {
    if (!originalRepeats.has(s)) {
      issues.push(`repeated-sentence:${s.slice(0, 20)}`);
      break; // 同类只报一条，避免刷屏
    }
  }

  // v0.9.99：把第七轮改写后质量门禁接入 LLM 通道（此前只覆盖本地引擎/bestOf）。
  // 只把 blocking 退化与超过回退线的改动率列为 issue，交给现有定向修复流程；
  // warning / 改动率预警不拦（LLM 短稿正常改写就可能越过 55% 预警线，见 17 字样例 73%）。
  // 映射到独立 issue 码，避免与上面已有同码（如 language-drift / repeated-sentence）重复。
  const gate = rewriteGate(original, rewritten);
  for (const d of gate.degeneration) {
    if (d.severity !== "blocking" || d.code === "empty-output") continue;
    if (d.code === "ai-meta-or-refusal") {
      issues.push(`ai-meta-refusal:${(d.evidence ?? "detected").slice(0, 24)}`);
    } else if (d.code === "markdown-bold-residue") {
      issues.push("markdown-bold-residue");
    } else if (d.code === "repetition") {
      issues.push(`repetition:${(d.evidence ?? "detected").slice(0, 24)}`);
    } else if (d.code === "truncation") {
      issues.push("truncated-ending");
    } else if (d.code === "language-drift" && !issues.includes("language-drift")) {
      issues.push("language-drift");
    }
  }
  // LLM 整段改写 prompt 常把一两句话的短稿整体重写，短稿上 75% 回退线只是百分比噪声
  // （既有 17~120 字正常交付用例实测 73%~95%）。因此改动率回退只对 ≥200 可见字的长稿启用；
  // 短稿仍由上面的缩水/语义/重复等守卫兜底。本地引擎短稿的点状改写另由 engine/rewrite-gate 管。
  if (original.replace(/\s/g, "").length >= 200 && gate.change.status === "rollback") {
    issues.push(`over-edited:${gate.change.rate}%>=${gate.change.rollbackAt}%`);
  }
  return issues;
}
