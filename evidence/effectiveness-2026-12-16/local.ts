import { createHash } from "node:crypto";
import fs from "node:fs";
import { strict as assert } from "node:assert";
import { runHumanize, DEFAULT_API } from "../../src/api/llm";
import { DEFAULT_LOCAL } from "../../src/store";
import { hardFidelityIssues } from "../../scripts/open-source-humanizer-checks";
import { numericFidelityWarning } from "../../src/engine/number-fidelity";
import { reviewRelations } from "../../src/engine/meaning";
import { clean, compare } from "../llm-comparison-2026-12-16/diff";

const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const file = "artifacts/open-datasets/detectrl-zh-dev.json";
const data = fs.readFileSync(file, "utf8");
const raw = JSON.parse(data) as { label: number; text: string }[];
assert.equal(raw.length, 2800);
const pool = raw
  .map(({ label, text }, i) => ({
    label,
    input: text,
    id: "dev-" + i,
    order: digest("quaiwei-20261216:" + text),
    len: text.replace(/\s/g, "").length,
  }))
  .sort((a, b) => a.order.localeCompare(b.order));
const chosen: Array<(typeof pool)[number] & { band: number }> = [];
const seen = new Set<string>();
for (const [lo, hi] of [
  [200, 400],
  [400, 600],
  [600, 800],
  [800, 1200],
]) {
  for (const label of [0, 1]) {
    let n = 0;
    for (const entry of pool) {
      if (entry.label !== label || entry.len < lo || entry.len >= hi || seen.has(entry.order))
        continue;
      chosen.push({ ...entry, band: lo });
      seen.add(entry.order);
      if (++n === 25) break;
    }
    assert.equal(n, 25);
  }
}
const folder = process.argv[2];
assert(folder);
async function main() {
  const output = [];
  const clock = Date.now;
  try {
    for (const x of chosen) {
      Date.now = () => 20261216;
      const r = await runHumanize(
        x.input,
        0.6,
        { ...DEFAULT_API, enabled: false, style: "plain" },
        undefined,
        false,
        undefined,
        DEFAULT_LOCAL,
      );
      const { pct } = compare(clean(x.input), clean(r.text), false);
      const row = {
        id: x.id,
        label: x.label,
        band: x.band,
        len: x.len,
        inputHash: digest(x.input),
        outputHash: digest(r.text),
        localBefore: r.before.score,
        localAfter: r.after.score,
        pct: +pct.toFixed(3),
        changed: x.input !== r.text,
        numberWarning: !!numericFidelityWarning(x.input, r.text),
        relationWarning: reviewRelations(x.input)(r.text).length > 0,
        hardWarning: hardFidelityIssues(x.input, r.text).length > 0,
        engine: r.engine,
      };
      assert.equal(row.engine, "local");
      output.push(row);
      fs.appendFileSync(
        folder + "/dev-input.jsonl",
        JSON.stringify({ id: x.id, original: x.input, local: r.text }) + "\n",
      );
    }
  } finally {
    Date.now = clock;
  }
  fs.writeFileSync(
    folder + "/dev-metadata.json",
    JSON.stringify({ sourceHash: digest(data), rows: output }, null, 2) + "\n",
  );
  console.log("dev", output.length, "changed", output.filter((x) => x.changed).length);
}
fs.writeFileSync(folder + "/dev-input.jsonl", "");
void main();
