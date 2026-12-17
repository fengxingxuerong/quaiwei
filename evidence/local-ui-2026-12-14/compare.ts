/** 合并两轮独立留档，直接生成离线对照页。比较前核对原文、种子与强度。 */
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { diffInline, type DiffPart } from "../../src/engine/diff";

interface RecordRow {
  id: string;
  input: string;
  output: string;
  intensity: number;
  seed: number;
  before?: number;
  after?: number;
  engine?: string;
  rejected?: number;
  keptOriginal?: boolean;
  numbersMatch?: boolean;
  missing?: string[];
  match?: boolean;
  fallback?: boolean;
}

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
const rows = (name: string) => JSON.parse(read(name)) as RecordRow[];
const key = (r: RecordRow) => JSON.stringify([r.id, r.seed, r.intensity]);
const defects = (r: RecordRow) =>
  ["互利互利", "帮上进一步", "结果了"].filter((w) => r.output.includes(w) && !r.input.includes(w));

// 句间空白在 diff 分句时可能被去掉，显示时始终以实际产出为准。
function exactParts(parts: DiffPart[], output: string): DiffPart[] {
  return parts.map((p) => p.text).join("") === output ? parts : [{ type: "same", text: output }];
}
function pair(group: "main" | "target", beforeFile: string, afterFile: string, size: number) {
  const oldRows = rows(beforeFile),
    newRows = rows(afterFile);
  const prior = new Map(oldRows.map((r) => [key(r), r]));
  assert.equal(oldRows.length, size);
  assert.equal(newRows.length, size);
  assert.equal(prior.size, size);
  assert.equal(new Set(newRows.map(key)).size, size);
  return newRows.map((r) => {
    const prev = prior.get(key(r));
    assert(prev, key(r));
    assert.equal(prev.input, r.input);
    assert.equal(prev.before, r.before);
    assert.ok(r.output.trim());
    if (group === "main") {
      assert.equal(r.numbersMatch, true, key(r));
      assert.deepEqual(r.missing, [], key(r));
    } else {
      assert.equal(typeof r.match, "boolean");
      assert.equal(typeof prev.match, "boolean");
    }
    const diff = diffInline(prev.output, r.output);
    return {
      group,
      id: r.id,
      seed: r.seed,
      strength: Math.round(100 * r.intensity),
      input: r.input,
      prev: exactParts(diff.left, prev.output),
      current: exactParts(diff.right, r.output),
      prevFailed: group === "main" ? defects(prev).length > 0 : !prev.match,
      nowFailed: group === "main" ? defects(r).length > 0 : !r.match,
      prevScore: prev.after,
      score: r.after,
      originalScore: r.before,
      differs: prev.output !== r.output,
      unchanged: r.input === r.output,
      fallback: Boolean(r.keptOriginal || r.fallback),
      rejected: r.rejected,
      engine: r.engine,
    };
  });
}
const main = pair("main", "results.json", "results-after.json", 315);
const target = pair("target", "holdout-before.json", "holdout-after.json", 180);
for (const set of [main, target]) {
  console.log(set[0].group, {
    n: set.length,
    previousFailures: set.filter((r) => r.prevFailed).length,
    failures: set.filter((r) => r.nowFailed).length,
    changedSinceBaseline: set.filter((r) => r.differs).length,
    unchangedInput: set.filter((r) => r.unchanged).length,
    fallback: set.filter((r) => r.fallback).length,
  });
}
const data = JSON.stringify([...main, ...target]).replace(/</g, "\\u003c");
const html = read("compare.template.html").replace("__DATA__", () => data);
const filename = process.argv[2] || "QuAiWei-引擎复测.html";
assert.ok(filename.endsWith(".html"));
writeFileSync(filename, html, "utf8");
console.log(filename);
if ([...main, ...target].some((r) => r.nowFailed)) process.exitCode = 1;
