/**
 * 趣AI味 · 编辑范围契约（v0.9.97 第九轮，对标 shuorenhua 的 structural / bounded / in-place）
 *
 * 竞品 shuorenhua 在 SKILL.md 里把「改多少」与「能改到哪」拆成两件事：
 *   - structural：可删、并、重排，保留有效信息与意图；
 *   - bounded：不删整句、不并句、不重排；
 *   - in-place：只在句内改，不删句、不并句、不重排、不拆句。
 * 调用方用 `HumanizeOptions.editScope` 显式声明范围；默认 structural 保持旧行为。
 *
 * 本模块只做**确定性事后核验**（零依赖、线性复杂度）：
 *   1) 段落数必须一致（不拆段、不并段、不重排整段）；
 *   2) in-place 还要求有效句界数量与末尾状态不变（等价于不拆句/不并句/不删句）；
 *   3) 对原文内容量足够的句子做字符 bigram 锚点映射：
 *      - 找不到对应输出句 → sentence-deleted；
 *      - 连续两句映射到同一输出句 → sentence-merged（bounded 不允许并句）；
 *      - 映射位置倒序 → sentence-reordered；
 *      - 一句拆成多句 → 锚点仍严格递增，不算违约（bounded 允许拆长句）。
 *
 * 判据刻意保守：
 *   - 极短句（content bigram <5，约 6 字以内）不作锚点，避免「好的。」语气句误伤；
 *   - 原句之间本身高度重复（复沓/排比，bigram containment ≥0.5）时跳过并句/重排判定；
 *   - 只判「结构性越界」，改写质量与事实保真仍由 rewriteGate / llm-output-guard 负责。
 */
import { splitParasOutsideFences } from "./text-shield";
import { splitSentenceSpans } from "./sentence-spans";
import { sameSentenceBoundaries } from "./sentence-boundary";

export type EditScope = "structural" | "bounded" | "in-place";

export type ScopeViolationCode =
  | "paragraph-count-changed"
  | "paragraph-reordered"
  | "sentence-boundary-changed"
  | "sentence-deleted"
  | "sentence-merged"
  | "sentence-reordered";

export interface ScopeViolation {
  code: ScopeViolationCode;
  message: string;
  evidence?: string;
}

export interface EditScopeReport {
  scope: EditScope;
  /** structural 不核验；bounded / in-place 为 true */
  enforced: boolean;
  /** 候选稿是否满足范围契约；false 表示触发过兜底（最终交付稿仍满足） */
  ok: boolean;
  violations: ScopeViolation[];
  /** 触发兜底时实际采用的安全稿：preserve 逐句保边界稿 / original 原文 */
  fallback?: "preserve" | "original";
}

const MATCH_COVERAGE = 0.35;
const MISS_COVERAGE = 0.25;
const MIN_ANCHOR_GRAMS = 5;
const DUPLICATE_SOURCE_OVERLAP = 0.5;
/** 段落级重排锚点：段落短于 6 字时句子锚点会跳过，但仍需抓住整段互换 */
const PARA_MIN_ANCHOR_GRAMS = 3;
const PARA_MATCH_COVERAGE = 0.5;

function contentBigrams(text: string): Set<string> {
  const chars = text.replace(/[\s\p{P}\p{S}]/gu, "");
  const out = new Set<string>();
  if (chars.length < 2) {
    if (chars) out.add(chars);
    return out;
  }
  for (let i = 0; i < chars.length - 1; i++) out.add(chars.slice(i, i + 2));
  return out;
}

interface SentenceRef {
  text: string;
  grams: Set<string>;
}

function sentenceRefs(text: string): SentenceRef[] {
  return splitSentenceSpans(text)
    .map((sp) => ({ text: sp.text.trim(), grams: contentBigrams(sp.text) }))
    .filter((s) => s.grams.size > 0);
}

function paragraphRefs(text: string): SentenceRef[] {
  return splitParasOutsideFences(text)
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
    .map((p) => ({ text: p, grams: contentBigrams(p) }));
}

/**
 * 段落级顺序核验（只比内容顺序，不检查改写质量）：
 * 段落数相同时，用内容 bigram 把原段落按顺序锚到输出段落；若高置信匹配只能落到
 * 已匹配过的更早段落之前，判 paragraph-reordered。专抓「整段互换/整块前移」，
 * 与句子锚点互补（极短段落没有足够句子锚点时也能抓住）。
 */
function paragraphReorderViolation(
  srcParas: SentenceRef[],
  outParas: SentenceRef[],
): ScopeViolation | null {
  if (srcParas.length !== outParas.length || outParas.length < 2) return null;
  let prev = -1;
  let prevRef: SentenceRef | null = null;
  for (const p of srcParas) {
    if (p.grams.size < PARA_MIN_ANCHOR_GRAMS) continue;
    let bestAfter = -1;
    let bestAfterCov = 0;
    let best = -1;
    let bestCov = 0;
    for (let j = 0; j < outParas.length; j++) {
      const cov = coverage(p.grams, outParas[j].grams);
      if (cov > bestCov) {
        bestCov = cov;
        best = j;
      }
      if (j > prev && cov > bestAfterCov) {
        bestAfterCov = cov;
        bestAfter = j;
      }
    }
    const idx =
      bestAfterCov >= PARA_MATCH_COVERAGE ? bestAfter : bestCov >= PARA_MATCH_COVERAGE ? best : -1;
    if (idx < 0) continue;
    if (idx < prev) {
      const duplicateSource = prevRef
        ? coverage(p.grams, prevRef.grams) >= DUPLICATE_SOURCE_OVERLAP
        : false;
      if (!duplicateSource) {
        return {
          code: "paragraph-reordered",
          message: "段落顺序变化：原段落高置信匹配落到了更早位置，疑似整段重排",
          evidence: clip(p.text),
        };
      }
    }
    prev = idx;
    prevRef = p;
  }
  return null;
}

function coverage(needle: Set<string>, hay: Set<string>): number {
  if (!needle.size) return 0;
  let common = 0;
  for (const g of needle) if (hay.has(g)) common++;
  return common / needle.size;
}

function clip(text: string, max = 32): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

/** 列出候选稿相对原文违反编辑范围契约的条目；空数组 = 满足范围 */
export function editScopeViolations(
  source: string,
  output: string,
  scope: EditScope,
): ScopeViolation[] {
  if (scope === "structural") return [];
  if (!source.trim() || source === output) return [];

  const violations: ScopeViolation[] = [];
  const srcParas = splitParasOutsideFences(source).filter((p) => p.trim());
  const outParas = splitParasOutsideFences(output).filter((p) => p.trim());
  if (srcParas.length !== outParas.length) {
    violations.push({
      code: "paragraph-count-changed",
      message: `段落数变化：${srcParas.length} → ${outParas.length}`,
      evidence: clip(outParas[0] ?? ""),
    });
  } else {
    const paraRefs = paragraphRefs(source);
    const outParaRefs = paragraphRefs(output);
    const reordered = paragraphReorderViolation(paraRefs, outParaRefs);
    if (reordered) violations.push(reordered);
  }

  if (scope === "in-place" && !sameSentenceBoundaries(source, output)) {
    violations.push({
      code: "sentence-boundary-changed",
      message: "in-place 要求有效句界数量与末尾未结句状态保持不变（不拆句、不并句、不删句）",
    });
  }

  const src = sentenceRefs(source);
  const out = sentenceRefs(output);
  let prevOutIdx = -1;
  let prevSrcText = "";
  let prevGrams: Set<string> | null = null;
  const seen = new Set<string>();
  const push = (v: ScopeViolation): void => {
    const key = `${v.code}|${v.evidence ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    violations.push(v);
  };

  for (const s of src) {
    if (s.grams.size < MIN_ANCHOR_GRAMS) continue; // 短句/语气句不作锚点
    let firstGood = -1;
    let bestIdx = -1;
    let bestCov = 0;
    // 优先在上一句映射位置之后找对齐，避免「同文重复句」贪心命中开头副本而被误判重排；
    // 只有后方完全找不到对应句时才回看全局最佳，真正的前移重排仍会被抓到。
    let firstGoodAfter = -1;
    let bestAfterIdx = -1;
    let bestAfterCov = 0;
    for (let j = 0; j < out.length; j++) {
      const cov = coverage(s.grams, out[j].grams);
      if (cov > bestCov) {
        bestCov = cov;
        bestIdx = j;
      }
      if (firstGood < 0 && cov >= MATCH_COVERAGE) firstGood = j;
      if (j > prevOutIdx) {
        if (cov > bestAfterCov) {
          bestAfterCov = cov;
          bestAfterIdx = j;
        }
        if (firstGoodAfter < 0 && cov >= MATCH_COVERAGE) firstGoodAfter = j;
      }
    }
    let idx: number;
    if (firstGoodAfter >= 0) idx = firstGoodAfter;
    else if (bestAfterCov >= MISS_COVERAGE) idx = bestAfterIdx;
    else if (firstGood >= 0) idx = firstGood;
    else if (bestCov >= MISS_COVERAGE) idx = bestIdx;
    else idx = -1;
    if (idx < 0) {
      push({
        code: "sentence-deleted",
        message: "输出中找不到与原句对应的句子：整句疑似被删除",
        evidence: clip(s.text),
      });
      continue;
    }
    if (prevOutIdx >= 0) {
      // 原文本身复沓/排比时，两个高度相似的句子映射到同一处不应当判并句/重排
      const similarSource = prevGrams
        ? coverage(s.grams, prevGrams) >= DUPLICATE_SOURCE_OVERLAP
        : false;
      if (!similarSource) {
        if (idx === prevOutIdx) {
          push({
            code: "sentence-merged",
            message: "相邻原句映射到同一输出句：疑似并句",
            evidence: `${clip(prevSrcText, 20)} + ${clip(s.text, 20)}`,
          });
        } else if (idx < prevOutIdx) {
          push({
            code: "sentence-reordered",
            message: "原句对应位置倒序：疑似句序重排",
            evidence: clip(s.text),
          });
        }
      }
    }
    prevOutIdx = idx;
    prevSrcText = s.text;
    prevGrams = s.grams;
  }
  return violations;
}

export function formatEditScopeReport(report: EditScopeReport): string {
  if (report.scope === "structural") return "scope=structural（不限制结构）";
  if (report.ok) return `scope=${report.scope} ✓`;
  const codes = [...new Set(report.violations.map((v) => v.code))].join(",");
  return `scope=${report.scope} 触发兜底(${report.fallback ?? "?"})：${codes}`;
}
