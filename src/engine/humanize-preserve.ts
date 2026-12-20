/**
 * preserve 模式：以原文句子区间为单位做保守改写。
 *
 * 不把整篇交给会切句/并句的全局管线后再只数句号总数——那样「删掉一个边界、
 * 在别处新增一个」仍可能蒙混过关。这里每次只处理一个 `splitSentenceSpans`
 * 给出的原句，句间空白、换行和未纳入句子的标点全部从原文切片拼回；
 * 单句结果若增删句界，就回退这一句原文。
 */
import { humanizeSingle } from "./humanize-enhancement-apply";
import type { HumanizeOptions } from "./humanize-primitives";
import { sameSentenceBoundaries } from "./sentence-boundary";
import { splitSentenceSpans } from "./sentence-spans";
import {
  bareCodeSpans,
  fencedCodeSpans,
  frontmatterSpans,
  isSetextUnderline,
  structuredSpans,
} from "./text-shield";

export function humanizePreserve(text: string, opts: HumanizeOptions): string {
  const spans = splitSentenceSpans(text);
  if (!spans.length) return text;
  // 代码 / frontmatter / 裸代码 / URL / 邮箱与代码同属事实性内容，不能进逐句改写。
  // 用「句子区间与保护区间是否相交」判定，而不是只看句首：URL 常在句中出现
  // （如 `……正文【URL】https://…`），只看句首会漏掉。
  const protectedSpans = fencedCodeSpans(text)
    .concat(frontmatterSpans(text))
    .concat(bareCodeSpans(text))
    .concat(structuredSpans(text));
  const overlapsProtected = (start: number, end: number): boolean =>
    protectedSpans.some((s) => s.start < end && s.end > start);

  let out = "";
  let cursor = 0;
  for (const sp of spans) {
    out += text.slice(cursor, sp.start);
    const protectedSentence =
      // v0.9.97 第九轮：标题/列表/无句末标点的整段会被切成一个跨段落 span，内部含 \n；
      // humanizeSingle 会把内部空白压平，导致 preserve 悄悄并段（真实语料 64→53 段）。
      // 这类跨行片段原样保留，确保逐句模式也遵守「段落/换行原样」。
      /[\r\n]/.test(sp.text) ||
      overlapsProtected(sp.start, sp.end) ||
      /^(?: {4,}|\t)/.test(sp.text) ||
      /^\s*\|/.test(sp.text) ||
      isSetextUnderline(sp.text.trim());
    const seed = opts.seed === undefined ? undefined : (opts.seed + sp.index * 2654435761) >>> 0;
    const next = protectedSentence ? sp.text : humanizeSingle(sp.text, { ...opts, seed });
    if (next.trim() && sameSentenceBoundaries(sp.text, next)) {
      out += next;
    } else {
      out += sp.text;
      if (next !== sp.text && opts.boundaryLedger) {
        (opts.boundaryLedger.rejectedStages ??= []).push(`sentence-${sp.index}`);
      }
    }
    cursor = sp.end;
  }
  out += text.slice(cursor);
  return out;
}
