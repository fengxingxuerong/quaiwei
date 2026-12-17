// 离线复核，读取两轮的归档输出，不调用外部模型。
import { strict as assert } from "node:assert";
import { readFileSync, writeFileSync } from "node:fs";
import { clean, compare } from "../llm-comparison-2026-12-16/diff";
import { llmOutputIssues } from "../../src/api/llm-output-guard";
import { numericFidelityWarning } from "../../src/engine/number-fidelity";
import { reviewRelations } from "../../src/engine/meaning";

interface Sample {
  id: string;
  input: string;
  title: string;
}
interface Run {
  id: string;
  name: string;
  model: string;
  phase?: string;
  output: string;
  engine: string;
  elapsedMs: number;
  usedApi: boolean;
  deep: boolean;
  chunks: number;
  hard: string[];
  relations: string[];
  before: number;
  after: number;
  roundScores: number[];
  attempts: {
    stage: string;
    ms: number;
    offset?: number;
    status?: number;
    total_tokens?: number;
    stop?: string;
  }[];
}
interface Client {
  mode: string;
  input: string;
  output: string;
  status: number;
  stop: string;
  note: string;
  elapsed: number;
}
const read = (s: string) => readFileSync(new URL(s, import.meta.url), "utf8");
const old = "../llm-comparison-2026-12-16/";
const prev = JSON.parse(read(old + "runs.json")) as Run[];
const samples = JSON.parse(read(old + "cases.json")) as Sample[];
samples.push(JSON.parse(read("holdout.json")));
const { records: r, client } = JSON.parse(read("runs.json")) as {
  records: Record<string, Run>;
  client: Client[];
};
for (const c of client) {
  assert.equal(c.status, 200);
  assert.equal(c.stop, "stop");
  assert(c.note.includes("已使用 API"));
  assert(c.output.includes("周五") && c.output.includes("尚未删除"));
  assert.deepEqual(llmOutputIssues(c.input, c.output), []);
}
assert.deepEqual(
  client.map((c) => c.mode),
  ["web", "phone", "desktop"],
);
const baseline = (id: string, deep = false) =>
  prev.find((x) => x.phase === "current" && x.name === "amd" && x.deep === deep && x.id === id)!;
for (const failed of [r.bailu28long, r.bailu28deep, r.bailu27long]) {
  assert.equal(failed.engine, "local");
  assert(!failed.usedApi);
}
const entries: [string, string, Run, Run][] = [
  ["long", "社区调研", baseline("long"), r.longNew],
  ["fresh", "展馆复盘", r.freshOld, r.freshNew],
  ["report", "深度简报", baseline("report", true), r.deep],
];
const calc = (s: Sample, x: Run) => {
  assert(x.id === s.id && x.engine === "llm" && x.usedApi);
  assert.deepEqual(llmOutputIssues(s.input, x.output), []);
  assert.deepEqual(x.hard, []);
  assert(!numericFidelityWarning(s.input, x.output));
  const relations = reviewRelations(s.input)(x.output);
  assert.deepEqual(relations, x.relations);
  assert.equal((s.input.match(/我们/g) ?? []).length, (x.output.match(/我们/g) ?? []).length);
  assert.equal(
    x.attempts.filter((a) => a.stage === "rewrite" && a.status === 200 && a.stop === "stop").length,
    x.chunks,
  );
  const { edits, pct } = compare(clean(s.input), clean(x.output), false);
  const parts = compare(s.input, x.output, true).parts;
  const paragraphs = s.input.split("\n\n");
  const results = x.output.split("\n\n");
  assert.equal(paragraphs.length, results.length);
  const byParagraph = paragraphs.map((p, i) => compare(p, results[i], true).parts);
  const tokens = x.attempts.reduce((n, a) => n + (a.total_tokens ?? 0), 0);
  console.log(
    s.id,
    x.model,
    edits,
    pct.toFixed(2),
    x.before,
    x.after,
    x.elapsedMs,
    tokens,
    relations.join(","),
  );
  return {
    output: x.output,
    edits,
    pct,
    parts,
    byParagraph,
    tokens,
    ms: x.elapsedMs,
    before: x.before,
    after: x.after,
    attempts: x.attempts.length,
  };
};
const data = entries.map(([id, title, prior, next]) => {
  const s = samples.find((s) => s.id === id)!;
  return {
    id,
    title,
    input: s.input,
    chars: s.input.replace(/\s/g, "").length,
    prior: calc(s, prior),
    next: calc(s, next),
  };
});
calc(
  samples.find((s) => s.id === "long")!,
  r.longTrial,
);
calc(
  samples.find((s) => s.id === "report")!,
  r.bailu27deep,
);
const steps = r.deep.attempts.filter((a) => a.stage === "score");
assert.equal(steps.length, 3);
assert(steps[1].offset! < steps[0].offset! + steps[0].ms);
const serial = steps.reduce((n, a) => n + a.ms, 0);
const paired = Math.max(steps[0].ms, steps[1].ms) + steps[2].ms;
console.log({ serial, paired });
const dest = process.argv[2] ?? "QuAiWei-长文与三端复测.html";
assert(dest.endsWith(".html"));
const css = read(old + "report.template.html")
  .split("<style>")[1]
  .split("</style>")[0];
const raw = JSON.stringify({ data, client, serial, paired }).replace(/</g, "\\u003c");
const page = read("report.template.html")
  .replace("__CSS__", () => css)
  .replace("__DATA__", () => raw);
writeFileSync(dest, page);
