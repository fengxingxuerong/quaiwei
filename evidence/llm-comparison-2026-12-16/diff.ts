import { strict as assert } from "node:assert";

export const clean = (s: string) => s.replace(/[\s\p{P}]/gu, "");

// 单位成本的字符级 Levenshtein 距离。保留回溯路径，供读者查看逐字变动。
// 此报告只处理短于 2000 字的归档稿，不进入应用的编辑器热路径。
export function compare(a: string, b: string, trace: boolean) {
  const x = Array.from(a),
    y = Array.from(b);
  const m = x.length,
    n = y.length,
    w = n + 1;
  assert(Math.max(m, n) < 2000);
  const table = new Uint16Array((m + 1) * w);
  for (let i = 0; i <= m; i++) table[i * w] = i;
  for (let j = 0; j <= n; j++) table[j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const k = i * w + j;
      table[k] =
        x[i - 1] === y[j - 1]
          ? table[k - w - 1]
          : 1 + Math.min(table[k - w - 1], table[k - w], table[k - 1]);
    }
  }
  const edits = table[m * w + n];
  const parts: [string, number][] = [];
  if (trace) {
    let i = m,
      j = n;
    const rev: [string, number][] = [];
    while (i || j) {
      const k = i * w + j;
      if (i && j && x[i - 1] === y[j - 1]) {
        rev.push([x[--i], 0]);
        j--;
      } else if (i && j && table[k] === table[k - w - 1] + 1) {
        rev.push([y[--j], 1], [x[--i], -1]);
      } else if (j && table[k] === table[k - 1] + 1) {
        rev.push([y[--j], 1]);
      } else {
        rev.push([x[--i], -1]);
      }
    }
    // 整段替换先显示删去的片段，再显示新片段，避免逐字红绿交错。
    // 局部连续的小改动之间若只有一两个汉字，一并展示上下文。
    const groups: [string, number][] = [];
    for (const [c, t] of rev.reverse()) {
      const last = groups.at(-1);
      if (last && last[1] === t) last[0] += c;
      else groups.push([c, t]);
    }
    let deleted = "",
      added = "";
    const flush = () => {
      if (deleted) parts.push([deleted, -1]);
      if (added) parts.push([added, 1]);
      deleted = added = "";
    };
    for (const [k, [chunk, t]] of groups.entries()) {
      const join =
        t === 0 && k > 0 && k < groups.length - 1 && /^[\u4e00-\u9fff]{1,2}$/.test(chunk);
      if (t === 0 && !join) {
        flush();
        parts.push([chunk, 0]);
      } else {
        if (t <= 0) deleted += chunk;
        if (t >= 0) added += chunk;
      }
    }
    flush();
    for (const [original, omit] of [
      [a, 1],
      [b, -1],
    ] as const)
      assert.equal(
        parts
          .filter((p) => p[1] !== omit)
          .map((p) => p[0])
          .join(""),
        original,
      );
  }
  return { parts, edits, pct: (100 * edits) / Math.max(1, m, n) };
}
