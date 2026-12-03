/**
 * 只改指定句子，其余逐字不动（`--apply-only 1,3,5` 的引擎侧）。
 *
 * 用途：痕迹地图（`--detect-only`）列出「第 N 句、命中什么、怎么改」，
 * 用户勾选其中几条再执行——这是同类项目里被验证过的交互（先报告、后改写、可逐条回退），
 * 也是本仓原先缺的一环：`--explain` 只能事后看，没法指定只改哪几句。
 *
 * 边界（写死，不靠调用方自觉）：
 *   - 未选中的句子、所有换行与缩进、编号列表、代码块：**逐字不动**；
 *   - 选中句子若改写后与原句相同，计入 `skipped`，不制造假变更；
 *   - 句子区间与 `reviewText().marks[].index` 同源（见 sentence-spans.ts），
 *     不会出现「地图上第 3 句，实际改了第 4 句」。
 */
import { humanize, type HumanizeOptions } from "./humanize";
import { splitSentenceSpans } from "./sentence-spans";

export interface ApplySelectedResult {
  text: string;
  /** 实际产生了变化的句子编号 */
  applied: number[];
  /** 选中的句子编号，但改写后与原句相同（或空句） */
  skipped: number[];
  /** 选中但越界的编号（大于总句数），供 CLI 提示 */
  outOfRange: number[];
  totalSentences: number;
}

/**
 * @param raw 原文
 * @param indexes 1 起的句子编号（与痕迹地图一致），可乱序、可含重复
 * @param opts 透传给 humanize 的选项；`seed`/`intensity`/`style` 影响结果
 */
export function applySelectedSentences(
  raw: string,
  indexes: number[],
  opts: HumanizeOptions = {},
): ApplySelectedResult {
  const spans = splitSentenceSpans(raw);
  const want = new Set(indexes.filter((n) => Number.isFinite(n)));
  const total = spans.length;
  const outOfRange = [...want].filter((n) => n < 1 || n > total).sort((a, b) => a - b);
  const applied: number[] = [];
  const skipped: number[] = [];

  if (!spans.length) {
    return { text: raw, applied, skipped, outOfRange, totalSentences: 0 };
  }

  let out = "";
  let cursor = 0;
  for (const sp of spans) {
    if (!want.has(sp.index)) continue;
    const next = humanize(sp.text, opts);
    // 拼回时只替换区间内部，区间之间的空白/换行/其它句子原样带过
    out += raw.slice(cursor, sp.start);
    if (next && next !== sp.text) {
      out += next;
      applied.push(sp.index);
    } else {
      out += sp.text;
      skipped.push(sp.index);
    }
    cursor = sp.end;
  }
  out += raw.slice(cursor);

  return { text: out, applied, skipped, outOfRange, totalSentences: total };
}

/** 解析 `1,3,5` / `1-3` / 混写 `1-3,7`；非法片段直接丢弃（CLI 会给出提示） */
export function parseIndexList(spec: string): { indexes: number[]; invalid: string[] } {
  const indexes = new Set<number>();
  const invalid: string[] = [];
  for (const rawPart of spec.split(/[,，\s]+/)) {
    const part = rawPart.trim();
    if (!part) continue;
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(part);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      if (a >= 1 && b >= a && b - a < 1000) {
        for (let i = a; i <= b; i++) indexes.add(i);
        continue;
      }
      invalid.push(part);
      continue;
    }
    const single = /^(\d+)$/.exec(part);
    if (single && Number(single[1]) >= 1) {
      indexes.add(Number(single[1]));
      continue;
    }
    invalid.push(part);
  }
  return { indexes: [...indexes].sort((x, y) => x - y), invalid };
}
