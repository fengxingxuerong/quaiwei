import { codeSpans, quotedSpans, spanGuard, structuredSpans } from "./text-shield";
import { reviewRelations } from "./meaning";
import { checkFidelityLocal } from "./humanize-metrics";
import { numericFidelityWarning } from "./number-fidelity";
import { candidateReview } from "./candidate-quality";

export interface Revision {
  original: string;
  proposed: string;
  first: number;
  last: number;
  crossed?: boolean;
}

// 直接分割原字符串，所有空格、换行、缩进均归入相应区间，拼回时不补标点。
function sentences(text: string): string[] {
  const protectedAt = spanGuard([...structuredSpans(text), ...codeSpans(text)]);
  const parts: string[] = [];
  let start = 0;
  for (const m of text.matchAll(/[。！？!?；;\r\n]+[”’」』）】]*\s*/g)) {
    if (protectedAt(m.index)) continue;
    const end = m.index + m[0].length;
    const slice = text.slice(start, end);
    if (!slice.trim()) continue;
    parts.push(slice);
    start = end;
  }
  if (start < text.length) parts.push(text.slice(start));
  return parts;
}

// 只用能唯一定位的原文片段对齐。相同句子重复出现时，不猜测属于第几次。
function anchors(texts: string[]): Map<string, number> {
  const keys = new Map<string, number>();
  texts.forEach((text, index) => {
    const body = text.replace(/[\s，。！？!?；;、,：:]+/g, "");
    const remember = (key: string) => {
      const prev = keys.get(key);
      keys.set(key, prev === undefined || prev === index ? index : -1);
    };
    if (body) remember("=" + body);
    for (let i = 0; i + 3 <= body.length; i++) remember("~" + body.slice(i, i + 3));
  });
  return keys;
}

/** 单调对齐，不建全文句数平方大小的矩阵。交叉、拆合的区间必须一起采纳或还原。 */
export function alignRevisions(input: string, draft: string): Revision[] {
  const a = sentences(input),
    b = sentences(draft);
  const src = anchors(a),
    dst = anchors(b);
  const low = a.map(() => b.length),
    high = a.map(() => -1);
  for (const [key, i] of src) {
    const j = dst.get(key);
    if (i < 0 || j === undefined || j < 0) continue;
    low[i] = Math.min(low[i], j);
    high[i] = Math.max(high[i], j);
  }
  const suffix = [...low, b.length];
  for (let i = a.length - 1; i >= 0; i--) suffix[i] = Math.min(low[i], suffix[i + 1]);
  const result: Revision[] = [];
  let ai = 0,
    bi = 0;
  let crossed = false;
  function emit(endA: number, endB: number) {
    if (ai === endA && bi === endB) return;
    result.push({
      original: a.slice(ai, endA).join(""),
      proposed: b.slice(bi, endB).join(""),
      first: ai + 1,
      last: endA,
      crossed,
    });
    crossed = false;
    ai = endA;
    bi = endB;
  }
  function gap(endA: number, endB: number) {
    // 连续改写且句数相同，按位置展示。长度不等又找不到锚点时，整组保留。
    if (endA - ai === endB - bi) {
      while (ai < endA) emit(ai + 1, bi + 1);
    } else emit(endA, endB);
  }
  let right = -1;
  for (let i = 0; i < a.length; i++) {
    if (high[i] < 0) continue;
    if (right < 0) gap(i, suffix[i]);
    if (low[i] < right) crossed = true;
    right = Math.max(right, high[i]);
    if (right < suffix[i + 1]) {
      emit(i + 1, right + 1);
      right = -1;
    }
  }
  gap(a.length, b.length);
  return result;
}

export function composeRevision(groups: Revision[], restored: ReadonlySet<number>): string {
  return groups.map((row, i) => (restored.has(i) ? row.original : row.proposed)).join("");
}

// 只把叙述者本人的用语用于核对，排除引语、代码和链接。
function authorSignals(text: string) {
  const protectedAt = spanGuard([
    ...quotedSpans(text),
    ...codeSpans(text),
    ...structuredSpans(text),
  ]);
  const found = new Set<string>();
  for (const m of text.matchAll(
    /我们|我方|我司|笔者|(?<![自忘无])我(?!国|省|市|校|院|县|区)|或许|也许|可能|未必|似乎|大概|看样子/g,
  )) {
    if (protectedAt(m.index)) continue;
    found.add(/^(?:或许|也许|可能|未必|似乎|大概|看样子)$/.test(m[0]) ? "推测" : m[0]);
  }
  return found;
}

export function revisionWarnings({ original, proposed, crossed }: Revision): string[] {
  if (original === proposed) return [];
  if (!original || !proposed) return [original ? "整句删去" : "新增内容"];
  if (original.trim() === proposed.trim()) return [];
  const notes: string[] = reviewRelations(original)(proposed);
  const left = authorSignals(original),
    right = authorSignals(proposed);
  if (left.delete("推测") !== right.delete("推测")) notes.push("推测语气");
  if (left.size !== right.size || [...left].some((k) => !right.has(k))) notes.push("作者视角");
  if (crossed && !notes.includes("时间顺序") && !notes.includes("指代顺序"))
    notes.push("句序与指代");
  if (
    (/对齐(?:到|至|方式|网格)/.test(original) && /统一(?:到|至|方式|网格)/.test(proposed)) ||
    (/持续了/.test(original) && /(?:一直|连续)了/.test(proposed))
  )
    notes.push("词语搭配");
  if (numericFidelityWarning(original, proposed)) notes.push("数值或单位");
  else if (!checkFidelityLocal(original, proposed).pass) notes.push("数字或英文术语");
  if (!notes.length && candidateReview(original)(proposed) === "reject") notes.push("条件或用词");
  return notes;
}
