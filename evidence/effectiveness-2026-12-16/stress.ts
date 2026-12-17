import fs from "node:fs";
import { createHash } from "node:crypto";
import { strict as assert } from "node:assert";
import { runHumanize, DEFAULT_API } from "../../src/api/llm";
import { DEFAULT_LOCAL } from "../../src/store";
import { hardFidelityIssues } from "../../scripts/open-source-humanizer-checks";
import { reviewRelations } from "../../src/engine/meaning";
import { numericFidelityWarning } from "../../src/engine/number-fidelity";
import { llmOutputIssues } from "../../src/api/llm-output-guard";
const sources = [
  ["plan", "ai-corpus-long/AI-LONG-gov-4800.txt"],
  ["projector", "ai-corpus-long/AI-LONG-mkt-4800.txt"],
  ["city", "ai-corpus-long/AI-LONG-wiki-4800.txt"],
  ["ocean", "ai-corpus-long/AI-LONG-wiki-4800-v2.txt"],
  ["physics", "human-corpus/科技-物理-量子力学.txt"],
  ["writer", "human-corpus/人物-现代作家-鲁迅.txt"],
];
const folder = process.argv[2];
assert(folder);
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const clock = Date.now;
async function main() {
  const data = [];
  const stream = [];
  try {
    for (const [id, file] of sources) {
      const input = fs
        .readFileSync("artifacts/" + file, "utf8")
        .split(/\r?\n\r?\n/)
        .slice(1)
        .join("\n\n")
        .trim();
      assert(input.length >= 4000);
      Date.now = () => 20261216;
      const t = performance.now();
      const r = await runHumanize(
        input,
        0.6,
        { ...DEFAULT_API, enabled: false, style: "plain" },
        undefined,
        false,
        undefined,
        DEFAULT_LOCAL,
      );
      Date.now = clock;
      assert.equal(r.engine, "local");
      const chars = (s: string) => s.replace(/\s/g, "").length;
      const record = {
        id,
        file,
        inputHash: digest(input),
        outputHash: digest(r.text),
        chars: chars(input),
        afterChars: chars(r.text),
        elapsed: Math.round(performance.now() - t),
        before: r.before.score,
        after: r.after.score,
        unchanged: r.text === input,
        hard: hardFidelityIssues(input, r.text).length,
        relations: reviewRelations(input)(r.text),
        numbers: !!numericFidelityWarning(input, r.text),
        structure: llmOutputIssues(input, r.text).map((s) => s.split(":")[0]),
      };
      console.log(
        id,
        record.chars,
        record.elapsed,
        record.before,
        record.after,
        record.hard,
        record.relations,
        record.numbers,
        record.structure,
      );
      data.push(record);
      stream.push({ id, original: input, local: r.text });
    }
  } finally {
    Date.now = clock;
  }
  fs.writeFileSync(
    folder + "/long-input.jsonl",
    stream.map((r) => JSON.stringify(r)).join("\n") + "\n",
  );
  fs.writeFileSync(folder + "/stress.json", JSON.stringify(data, null, 2) + "\n");
}
void main();
