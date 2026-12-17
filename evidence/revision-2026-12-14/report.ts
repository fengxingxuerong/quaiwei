import { readFileSync, writeFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { diffPassage } from "../../src/engine/diff";

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
interface Example {
  id: string;
  input: string;
  output: string;
  intensity: number;
  seed: number;
}
interface Run extends Example {
  priorIssue: boolean;
  issue: boolean;
  priorWarnings: string[];
  warnings: string[];
  unchanged: boolean;
}
interface Check {
  id: string;
  input: string;
  bad: string;
  accepted: boolean;
  previouslyAccepted: boolean;
  warnings: string[];
}
const baseline = JSON.parse(read("./baseline.json")).generatedRows as Example[];
const { rows, checks } = JSON.parse(read("./current.json")) as { rows: Run[]; checks: Check[] };
assert.equal(rows.length, 480);
assert.equal(checks.length, 12);
const runs = rows.map(({ output, ...row }, i) => {
  const old = baseline[i];
  for (const k of ["input", "seed", "intensity", "id"] as const) assert.equal(old[k], row[k]);
  return { ...row, ...diffPassage(old.output, output) };
});
const challenges = checks.map((c) => ({ ...c, ...diffPassage(c.input, c.bad) }));
const css = read("../local-ui-2026-12-14/compare.template.html")
  .split("<style>")[1]
  .split("</style>")[0];
const data = JSON.stringify({ runs, challenges }).replace(/</g, "\\u003c");
const dest = process.argv[2] ?? "QuAiWei-语义审阅复测.html";
assert(dest.endsWith(".html"));
writeFileSync(
  dest,
  read("report.template.html")
    .replace("__CSS__", () => css)
    .replace("__DATA__", () => data),
);
console.log(dest);
