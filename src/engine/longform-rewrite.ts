/**
 * 2026-12-25 第 41 轮：长文定向重写（确定性，零模型调用）。
 *
 * 不是整篇重写，而是两步：
 *  1) 用 buildLongEditPlan 挑出模板密度最高的段落，逐段 humanize；只有
 *     compareFidelity 无 block 才接受，否则保留原段；
 *  2) 把 >420 字、≥6 句的「墙段」在句末切成两段（仅排版，不改字）。
 *
 * 这样结构改动有边界：标题、数字、引用、代码不动；每次改动都能被 compare 复核。
 */
import { humanize, type HumanizeOptions } from "./humanize";
import { compareFidelity, type FidelityReport } from "./fidelity-compare";
import {
  buildLongEditPlan,
  isHeadingLine,
  joinParagraphBlocks,
  splitParagraphBlocks,
} from "./long-targets";

export const LONGFORM_REWRITE_MIN_VISIBLE = 1200;
export const WALL_PARAGRAPH_MIN_CHARS = 420;
export const WALL_PARAGRAPH_MIN_SENTENCES = 6;

export interface LongformRewriteOptions extends HumanizeOptions {
  /** 最多改几个模板段；默认沿用 buildLongEditPlan 的 4/5/6/7/8 档 */
  maxTargets?: number;
  /** 是否做墙段切分，默认 true */
  splitWalls?: boolean;
}

export interface LongformRewriteReport {
  visibleChars: number;
  eligible: boolean;
  targetCount: number;
  changedTargets: number;
  splitWalls: number;
  rejectedTargets: number;
  fidelityBlocks: number;
  fidelityReviews: number;
  targetDetails: Array<{
    blockIndex: number;
    accepted: boolean;
    blocks: number;
    reviews: number;
    before: string;
    after: string;
  }>;
}

export interface LongformRewriteResult {
  text: string;
  report: LongformRewriteReport;
}

const sentenceEnds = (s: string): number => (s.match(/[。！？!?]/g) ?? []).length;

/** 在句末把墙段切成两段；切点取最接近中点、且两侧各 ≥2 句的位置。 */
function splitWallParagraph(raw: string): string[] | null {
  if (raw.length < WALL_PARAGRAPH_MIN_CHARS) return null;
  if (sentenceEnds(raw) < WALL_PARAGRAPH_MIN_SENTENCES) return null;
  const sentences = raw.match(/[^。！？!?]*[。！？!?]+|[^。！？!?]+$/g) ?? [];
  if (sentences.length < WALL_PARAGRAPH_MIN_SENTENCES) return null;
  let best = -1;
  let bestDist = Infinity;
  for (let i = 2; i <= sentences.length - 2; i++) {
    const left = sentences.slice(0, i).join("").trim();
    const dist = Math.abs(left.length - raw.length / 2);
    if (dist < bestDist) {
      best = i;
      bestDist = dist;
    }
  }
  if (best < 0) return null;
  const first = sentences.slice(0, best).join("").trim();
  const second = sentences.slice(best).join("").trim();
  if (!first || !second) return null;
  return [first, second];
}

export function rewriteLongform(
  text: string,
  opts: LongformRewriteOptions = {},
): LongformRewriteResult {
  const visibleChars = text.replace(/\s+/g, "").length;
  const baseReport: LongformRewriteReport = {
    visibleChars,
    eligible: visibleChars > LONGFORM_REWRITE_MIN_VISIBLE,
    targetCount: 0,
    changedTargets: 0,
    splitWalls: 0,
    rejectedTargets: 0,
    fidelityBlocks: 0,
    fidelityReviews: 0,
    targetDetails: [],
  };
  if (!baseReport.eligible) return { text, report: baseReport };

  const plan = buildLongEditPlan(text, { maxTargets: opts.maxTargets });
  const blocks = splitParagraphBlocks(text);
  baseReport.targetCount = plan.targets.length;

  // 1) 模板段：逐段改，compare 有 block 就整段回退。
  for (const target of plan.targets) {
    const block = blocks[target.blockIndex];
    if (!block || isHeadingLine(block.raw)) continue;
    const before = block.raw;
    const after = humanize(before, {
      ...opts,
      // 目标段脱离全文后没有「复盘/报告」上下文；默认 academic 语体，
      // 确保「不仅」不被降成「不光」、正式名词不被口语化。
      style: opts.style ?? "academic",
      formalRegister: opts.formalRegister ?? true,
      sentenceBoundary: "preserve",
      enhancementMode: false,
      structural: false,
      convergence: false,
    });
    if (after === before) {
      baseReport.rejectedTargets++;
      continue;
    }
    const cmp: FidelityReport = compareFidelity(before, after);
    // block 是硬事实（数字/引用/URL/代码），review 是语义信号（否定/因果/让步/hedge）。
    // 长文自动改写不允许“带 review 也放行”：宁可不改，也不让语义在无人复核时漂移。
    const accepted = cmp.blocks === 0 && cmp.reviews === 0;
    baseReport.targetDetails.push({
      blockIndex: target.blockIndex,
      accepted,
      blocks: cmp.blocks,
      reviews: cmp.reviews,
      before,
      after,
    });
    baseReport.fidelityBlocks += cmp.blocks;
    baseReport.fidelityReviews += cmp.reviews;
    if (accepted) {
      block.raw = after;
      baseReport.changedTargets++;
    } else {
      baseReport.rejectedTargets++;
    }
  }

  // 2) 墙段切分：只加空行，不改字。
  if (opts.splitWalls !== false) {
    for (const block of blocks) {
      if (isHeadingLine(block.raw)) continue;
      if (/^\s*(?:```|\||>|[-*+]\s|\d+[.)]\s| {4}|\t)/m.test(block.raw)) continue;
      const parts = splitWallParagraph(block.raw.trim());
      if (!parts) continue;
      // 保留原文件换行风格：块内本身通常不含换行，行尾在 sep 或全文里判断。
      const nl = block.sep.includes("\r\n") || text.includes("\r\n") ? "\r\n" : "\n";
      block.raw = parts.join(nl + nl);
      baseReport.splitWalls++;
    }
  }

  return { text: joinParagraphBlocks(blocks), report: baseReport };
}
