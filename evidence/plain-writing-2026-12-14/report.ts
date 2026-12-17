import { strict as assert } from "node:assert";
import { readFileSync, writeFileSync } from "node:fs";
import { diffPassage } from "../../src/engine/diff";

interface Run {
  id: string;
  group: "concise" | "register" | "control";
  intensity: number;
  seed: number;
  input: string;
  output: string;
  textChanged: boolean;
  residue: boolean;
  unchanged: boolean;
}

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const oldRuns = JSON.parse(read("before.json")) as Run[];
const newRuns = JSON.parse(read("after.json")) as Run[];
assert.equal(newRuns.length, 480);
assert.equal(oldRuns.length, newRuns.length);
const ids = new Set<string>();
const data = newRuns.map((row, i) => {
  const old = oldRuns[i];
  for (const k of ["id", "group", "intensity", "seed", "input"] as const)
    assert.equal(row[k], old[k]);
  const key = JSON.stringify([row.id, row.intensity, row.seed]);
  assert(!ids.has(key));
  ids.add(key);
  const { left, right } = diffPassage(old.output, row.output);
  const pack = (r: Run, parts: typeof left) => {
    assert.equal(parts.map((p) => p.text).join(""), r.output);
    return {
      parts: parts.map((p) => [p.text, p.type !== "same"]),
      changed: r.textChanged,
      residue: r.residue,
      identical: r.unchanged,
    };
  };
  const { id, group, intensity, seed, input } = row;
  return {
    id,
    group,
    intensity,
    seed,
    input,
    different: old.output !== row.output,
    old: pack(old, left),
    current: pack(row, right),
  };
});
const css = read("../local-ui-2026-12-14/compare.template.html")
  .split("<style>")[1]
  .split("</style>")[0];
const dest = process.argv[2] ?? "QuAiWei-自然度对照.html";
assert(dest.endsWith(".html"));
writeFileSync(
  dest,
  read("report.template.html")
    .replace("__CSS__", () => css)
    .replace("__DATA__", () => JSON.stringify(data).replace(/</g, "\\u003c")),
);
console.log(dest, data.length);
