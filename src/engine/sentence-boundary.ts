/**
 * 句子边界统一提交层（第一步：只收口切点与计量，不改变默认行为）。
 *
 * 背景：rhythm / clamp / burst-single / splitconn 等阶段各自执行
 * `slice(...) + "。"`，每个阶段只看自己的句长或 CV，没有整篇账本。
 * 本模块先把这些提交点收拢到同一处，并记录切点原因；`legacy` 语义下
 * 不设预算、不拒绝任何已经通过原守卫的切点，因此输出必须与重构前逐字一致。
 *
 * 注意：这里不重新实现 `findSplitPoint` / `findGuardedCutNear`。
 * 它们的搜索区间、候选顺序和守卫仍由各调用方负责，避免第一步就改变行为。
 */

import { splitSentenceSpans } from "./sentence-spans";

export type BoundaryCutReason =
  "connector" | "long-sentence" | "segment-rhythm" | "global-rhythm" | "avg-length" | "final-cv";

export interface BoundaryCutRecord {
  reason: BoundaryCutReason;
  /** 切点在当前句子中的字符下标；连接词等非标点切点也记录其位置。 */
  cutIndex: number;
  /** 当前句在段落句子数组中的下标；调用方未提供时为 -1。 */
  sentenceIndex: number;
}

export interface BoundaryLedger {
  /** 已实际提交的切句记录，只含位置与原因，不保存原文。 */
  cuts: BoundaryCutRecord[];
  /** preserve 下因增删句界而被事务性回滚的阶段，供诊断。 */
  rejectedStages?: string[];
}

export interface SentenceCutOptions {
  reason: BoundaryCutReason;
  ledger?: BoundaryLedger;
  sentenceIndex?: number;
  /**
   * 默认 trim 两侧，匹配大多数 `slice(...).trim()` 调用。
   * clamp 旧实现不 trim，必须显式传 false 才能逐字兼容。
   */
  trim?: boolean;
}

export function createBoundaryLedger(): BoundaryLedger {
  return { cuts: [] };
}

export function recordBoundaryCut(
  ledger: BoundaryLedger | undefined,
  record: BoundaryCutRecord,
): void {
  ledger?.cuts.push(record);
}

/**
 * 把一个已经通过守卫的标点切点提交为两个句子。
 * 会消费 cutIndex 处的原标点，并在前句末尾补「。」。
 */
export function cutSentenceAt(
  sentence: string,
  cutIndex: number,
  options: SentenceCutOptions,
): [front: string, back: string] {
  const shouldTrim = options.trim !== false;
  const front = sentence.slice(0, cutIndex);
  const back = sentence.slice(cutIndex + 1);
  recordBoundaryCut(options.ledger, {
    reason: options.reason,
    cutIndex,
    sentenceIndex: options.sentenceIndex ?? -1,
  });
  return [(shouldTrim ? front.trim() : front) + "。", shouldTrim ? back.trim() : back];
}

export interface SentenceBoundarySignature {
  /** 有效句末分隔符总数（含分号；与 --apply-only 的句子编号同口径）。 */
  terminators: number;
  /** 最后一个有效句段是否没有句末标点（原文末尾可能本来就没句号）。 */
  trailingUnterminated: boolean;
}

/**
 * 有效句界签名。不记录具体是「。」还是「？」——语气软化等原有行为允许
 * 替换句末标点字形，preserve 只承诺不新增/删除句界。
 *
 * 目前通过终止符数量与末尾状态判断；调用方在每个阶段前后比较，
 * 因此「本阶段并一句又拆一句、总数恰好不变」也会因文本事务被识别。
 */
export function sentenceBoundarySignature(text: string): SentenceBoundarySignature {
  const spans = splitSentenceSpans(text);
  return {
    terminators: spans.filter((s) => s.terminator).length,
    trailingUnterminated: spans.length > 0 && !spans[spans.length - 1].terminator,
  };
}

export function sameSentenceBoundaries(before: string, after: string): boolean {
  const a = sentenceBoundarySignature(before);
  const b = sentenceBoundarySignature(after);
  return a.terminators === b.terminators && a.trailingUnterminated === b.trailingUnterminated;
}

export interface BoundarySummary {
  totalCuts: number;
  byReason: Partial<Record<BoundaryCutReason, number>>;
  /** preserve 下被回滚的阶段；只在有记录时出现。 */
  rejectedStages?: string[];
}

export function summarizeBoundaryCuts(ledger: BoundaryLedger): BoundarySummary {
  const byReason: Partial<Record<BoundaryCutReason, number>> = {};
  for (const cut of ledger.cuts) {
    byReason[cut.reason] = (byReason[cut.reason] ?? 0) + 1;
  }
  return {
    totalCuts: ledger.cuts.length,
    byReason,
    ...(ledger.rejectedStages?.length
      ? { rejectedStages: [...new Set(ledger.rejectedStages)] }
      : {}),
  };
}
