/**
 * preserve 模式：以原文句子区间为单位做保守改写。
 *
 * 不把整篇交给会切句/并句的全局管线后再只数句号总数——那样「删掉一个边界、
 * 在别处新增一个」仍可能蒙混过关。这里每次只处理一个 `splitSentenceSpans`
 * 给出的原句，句间空白、换行和未纳入句子的标点全部从原文切片拼回；
 * 单句结果若增删句界，就回退这一句原文。
 *
 * v0.9.97 第十轮：当原句 span 跨行（常见于 Markdown 标题 + 首段、无标点小标题、
 * 硬换行段落）时，按行拆分后只改写「独立成句」的安全行，换行符与空白逐字拼回；
 * 不再像第九轮那样整段跳过（会导致标题下的首句完全不改写），也不会像更早版本
 * 那样把内部换行压平（真实语料 64→53 段）。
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

interface LinePiece {
  /** 该行（不含换行符）在全文中的绝对区间 */
  start: number;
  end: number;
  text: string;
  /** 紧随其后的换行符（\r\n / \n / \r），文件末尾为空串 */
  sep: string;
}

function splitLinesWithOffsets(raw: string, base: number): LinePiece[] {
  const lines: LinePiece[] = [];
  let i = 0;
  while (i <= raw.length) {
    let j = i;
    while (j < raw.length && raw[j] !== "\n" && raw[j] !== "\r") j++;
    let sep = "";
    if (j < raw.length) {
      sep = raw[j] === "\r" && raw[j + 1] === "\n" ? "\r\n" : raw[j];
    }
    lines.push({ start: base + i, end: base + j, text: raw.slice(i, j), sep });
    if (j + sep.length >= raw.length) break;
    i = j + sep.length;
  }
  return lines;
}

const SENTENCE_END = /[。！？!?；;…]\s*$/;
const HEADING_LINE = /^\s{0,3}#{1,6}(?:\s|$)/;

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

  const isProtectedPiece = (piece: LinePiece): boolean =>
    /^(?: {4,}|\t)/.test(piece.text) ||
    /^\s*\|/.test(piece.text) ||
    isSetextUnderline(piece.text.trim()) ||
    overlapsProtected(piece.start, piece.end);

  const rewrite = (core: string, seed: number | undefined, stage: string): string => {
    const next = humanizeSingle(core, { ...opts, seed });
    if (next.trim() && sameSentenceBoundaries(core, next)) return next;
    if (next !== core && opts.boundaryLedger) {
      (opts.boundaryLedger.rejectedStages ??= []).push(stage);
    }
    return core;
  };

  let out = "";
  let cursor = 0;
  for (const sp of spans) {
    out += text.slice(cursor, sp.start);
    const seedBase =
      opts.seed === undefined ? undefined : (opts.seed + sp.index * 2654435761) >>> 0;
    if (!/[\r\n]/.test(sp.text)) {
      const protectedSentence =
        overlapsProtected(sp.start, sp.end) ||
        /^(?: {4,}|\t)/.test(sp.text) ||
        /^\s*\|/.test(sp.text) ||
        isSetextUnderline(sp.text.trim());
      if (protectedSentence) {
        out += sp.text;
      } else {
        out += rewrite(sp.text, seedBase, `sentence-${sp.index}`);
      }
      cursor = sp.end;
      continue;
    }

    // 跨行 span：按行处理，保留原始换行与首尾空白。
    const pieces = splitLinesWithOffsets(sp.text, sp.start);
    const skip = new Array<boolean>(pieces.length).fill(false);
    const isBlank = (s: string): boolean => s.trim() === "";
    for (let i = 0; i < pieces.length; i++) {
      const line = pieces[i];
      if (isBlank(line.text) || HEADING_LINE.test(line.text) || isProtectedPiece(line)) {
        skip[i] = true;
      }
    }
    // 连续非空行若没有空行分隔，且前一行没有句末标点，视为硬换行/跨行句片段：
    // 不拆开改半句，整组原样保留（换行与行内空白逐字不动）。
    let group: number[] = [];
    const flushGroup = (): void => {
      if (group.length > 1) {
        const hardWrapped = group
          .slice(0, -1)
          .some((idx) => !SENTENCE_END.test(pieces[idx].text.trim()));
        if (hardWrapped) for (const idx of group) skip[idx] = true;
      }
      group = [];
    };
    for (let i = 0; i < pieces.length; i++) {
      if (isBlank(pieces[i].text) || HEADING_LINE.test(pieces[i].text)) {
        flushGroup();
      } else {
        group.push(i);
      }
    }
    flushGroup();

    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i];
      if (skip[i] || !piece.text.trim()) {
        out += piece.text + piece.sep;
        continue;
      }
      const leading = /^\s*/.exec(piece.text)![0];
      const trailing = /\s*$/.exec(piece.text)![0];
      const core = piece.text.slice(leading.length, piece.text.length - trailing.length);
      const seed = seedBase === undefined ? undefined : (seedBase + i * 40503) >>> 0;
      const next = rewrite(core, seed, `sentence-${sp.index}`);
      out += leading + next + trailing + piece.sep;
    }
    cursor = sp.end;
  }
  out += text.slice(cursor);
  return out;
}
