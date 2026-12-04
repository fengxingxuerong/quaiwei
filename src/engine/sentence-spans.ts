/**
 * 句子「原文区间」切分：与 `detector.splitSentences` 同一份切点判据，但**不压平原文**，
 * 且给出每句在原文里的 `[start, end)`，供「只改某几句、其余逐字不动」使用。
 *
 * 为什么需要单独一份：
 *   - `splitSentences` 先把 `\s+` 压成单个空格再切，返回的是**压平后的句子文本**，
 *     拿它回原文里替换会丢换行、也对不上位置；
 *   - `reviewText` 的 marks 用的也是压平版，所以「第 N 句」这个编号本身是稳定的，
 *     只要能按同样规则在原文上切一遍，编号就能一一对应。
 *
 * 对齐保证（有单测盯着）：对同一段文本，`splitSentenceSpans(x).length` 必须等于
 * `splitSentences(x).length`，且逐句文本在去掉空白后一致。
 */
import { guardFor } from "./text-shield";

export interface SentenceSpan {
  /** 与 reviewText().marks[].index 同口径，从 1 起 */
  index: number;
  /** 原文中的起始偏移（指向句子第一个非空白字符） */
  start: number;
  /** 原文中的结束偏移（不含），指向句子最后一个非空白字符之后 */
  end: number;
  /** 原文切片（保留内部换行/缩进，不含首尾空白） */
  text: string;
  /** 该句实际命中的句末分隔符；末尾无标点时为 undefined。 */
  terminator?: "。" | "！" | "？" | "!" | "?" | "；" | ";";
}

/** 与 detector 相同的切点字符集 */
const CUTS = "。！？!?；;";

/**
 * 把原文折叠成「单空格」形式，同时记录每个折叠后字符对应的原文索引。
 * 等价于 `raw.replace(/\s+/g, " ")`，但多一张回指表。
 */
function flattenWithMap(raw: string): { flat: string; map: number[] } {
  const chars: string[] = [];
  const map: number[] = [];
  let i = 0;
  while (i < raw.length) {
    if (/\s/.test(raw[i])) {
      const start = i;
      while (i < raw.length && /\s/.test(raw[i])) i++;
      chars.push(" ");
      map.push(start);
    } else {
      chars.push(raw[i]);
      map.push(i);
      i++;
    }
  }
  return { flat: chars.join(""), map };
}

/** 与 `splitSentences` 的过滤口径一致：去掉标点/空白后为空的不算句子 */
const isEmptyish = (s: string) => s.replace(/[。！？!?；;，,、\s]/g, "").length === 0;

export function splitSentenceSpans(raw: string): SentenceSpan[] {
  if (!raw.trim()) return [];
  const { flat, map } = flattenWithMap(raw);
  const guard = guardFor(flat);
  const out: SentenceSpan[] = [];

  const push = (from: number, to: number, terminator?: SentenceSpan["terminator"]): void => {
    // 首尾空白归区间外，保证「没选中的句子」在拼接时逐字不变
    let a = from;
    let b = to;
    while (a < b && /\s/.test(flat[a])) a++;
    while (b > a && /\s/.test(flat[b - 1])) b--;
    if (b <= a) return;
    const seg = flat.slice(a, b);
    if (isEmptyish(seg)) return;
    const start = map[a];
    const end = map[b - 1] + 1;
    out.push({ index: out.length + 1, start, end, text: raw.slice(start, end), terminator });
  };

  let start = 0;
  for (let i = 0; i < flat.length; i++) {
    if (!guard(i) && CUTS.includes(flat[i])) {
      push(start, i + 1, flat[i] as SentenceSpan["terminator"]);
      start = i + 1;
    }
  }
  push(start, flat.length);
  return out;
}
