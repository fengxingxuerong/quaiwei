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
  spanGuard,
} from "./text-shield";

export function humanizePreserve(text: string, opts: HumanizeOptions): string {
  const spans = splitSentenceSpans(text);
  if (!spans.length) return text;
  const guard = spanGuard(
    fencedCodeSpans(text).concat(frontmatterSpans(text)).concat(bareCodeSpans(text)),
  );

  let out = "";
  let cursor = 0;
  for (const sp of spans) {
    out += text.slice(cursor, sp.start);
    const protectedSentence =
      guard(sp.start) ||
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
