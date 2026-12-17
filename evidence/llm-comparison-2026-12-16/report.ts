// 只读取已归档的实测数据。不会发出推理请求或读取用户配置。
import { strict as assert } from "node:assert";
import { clean, compare } from "./diff";
import { readFileSync, writeFileSync } from "node:fs";
import { llmOutputIssues } from "../../src/api/llm-output-guard";
import { splitIntoChunks, CHUNK_THRESHOLD } from "../../src/api/llm-chunk";

interface Sample {
  id: string;
  title: string;
  input: string;
  checks: string[];
  style: string;
}
interface Run {
  id: string;
  phase: "initial" | "interim" | "current";
  name: "amd" | "bailu";
  model: string;
  style: string;
  deep: boolean;
  strict: boolean;
  output: string;
  engine: string;
  usedApi: boolean;
  before: number;
  after: number;
  elapsedMs: number;
  chunks: number;
  roundScores: number[];
  hard: string[];
  relations: string[];
  numbers: string | null;
  attempts: {
    stage: string;
    ms: number;
    status: number;
    total_tokens?: number;
    stop: string;
    reason: string;
  }[];
}

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const samples = JSON.parse(read("cases.json")) as Sample[];
const runs = JSON.parse(read("runs.json")) as Run[];
assert.equal(compare("甲乙", "甲丙", true).edits, 1);
assert.equal(compare("a乙", "乙丙", true).edits, 2);
assert.equal(compare("亲😊", "亲😊好", true).edits, 1);
assert.equal(samples.length, 4);
assert.equal(runs.length, 22);
const seen = new Set<string>();
const analyzed = runs.map((r) => {
  const s = samples.find((s) => s.id === r.id);
  assert(s && s.style === r.style);
  const key = [r.phase, r.id, r.deep, r.name].join("-");
  assert(!seen.has(key));
  seen.add(key);
  assert(!r.strict && (!r.deep || r.id === "report") && (r.phase !== "interim" || r.id === "long"));
  assert.equal(
    r.chunks,
    s.input.replace(/\s/g, "").length > CHUNK_THRESHOLD ? splitIntoChunks(s.input).length : 1,
  );
  assert.equal(r.engine, "llm");
  assert(r.usedApi && r.output.length > 0);
  const good = r.attempts.filter((a) => a.status === 200);
  assert(good.every((a) => a.stop === "stop" && a.reason === "content"));
  assert.equal(good.filter((a) => a.stage === "rewrite").length, r.chunks);
  if (r.deep) {
    assert.equal(good.filter((a) => a.stage === "check").length, 1);
    assert.equal(good.filter((a) => a.stage === "score").length, 3);
  }
  const issues = llmOutputIssues(s.input, r.output);
  const authors = (r.output.match(/我们/g) ?? []).length;
  if (r.phase === "current") {
    assert.deepEqual(issues, []);
    assert.deepEqual(r.hard, []);
    assert.deepEqual(r.relations, []);
    assert.equal(r.numbers, null);
    if (r.id === "long") assert.equal(authors, 4);
    if (r.id === "report") assert(r.output.includes("计划"));
    if (r.id === "notice")
      assert(["一、", "二、", "三、", "无须", "不得"].every((t) => r.output.includes(t)));
    if (r.id === "paper")
      assert(["96", "88", "142", "157", "P = 0.18", "等同"].every((t) => r.output.includes(t)));
  }
  const { parts } = compare(s.input, r.output, true);
  const { edits, pct } = compare(clean(s.input), clean(r.output), false);
  const tokens = good.reduce((n, a) => n + (a.total_tokens ?? 0), 0);
  return { ...r, authors, issues, tokens, edits, pct, parts };
});
for (const phase of ["initial", "interim", "current"]) {
  for (const name of ["amd", "bailu"]) {
    const subset = analyzed.filter((r) => r.phase === phase && r.name === name);
    assert.equal(subset.length, phase === "interim" ? 1 : 5);
    const requests = subset.flatMap((r) => r.attempts);
    console.log(
      phase,
      name,
      requests.length,
      requests.filter((a) => a.status === 503).length,
      subset.reduce((n, r) => n + r.tokens, 0),
      "tokens",
    );
    for (const r of subset)
      console.log(
        r.id,
        r.deep ? "deep" : "single",
        r.edits,
        r.pct.toFixed(1) + "%",
        r.authors,
        r.issues.join("/"),
      );
  }
}
const file = process.argv[2] ?? "QuAiWei-LLM双模型对照.html";
assert(file.endsWith(".html"));
const payload = JSON.stringify({ samples, runs: analyzed }).replace(/</g, "\\u003c");
const template = read("report.template.html");
assert.equal(template.split("__DATA__").length, 2);
writeFileSync(
  file,
  template.replace("__DATA__", () => payload),
);
