import { createDraftReviewer } from "../../src/api/draft-review";
import fs from "node:fs";
const read = (name: string) =>
  JSON.parse(fs.readFileSync(new URL("../" + name + ".json", import.meta.url), "utf8"));
const samples = read("llm-comparison-2026-12-16/cases");
const initial = read("llm-comparison-2026-12-16/runs");
const out: { group: string; id: string; issues: string[]; defects: number; unchanged: boolean }[] =
  [];
function check(group: string, id: string, source: string, output: string) {
  const { issues, defects, unchanged } = createDraftReviewer(source)(output, null);
  out.push({ group, id, issues, defects, unchanged });
}
for (const row of initial)
  check(
    row.phase,
    row.name + "-" + row.id + (row.deep ? "-deep" : ""),
    samples.find((s: { id: string }) => s.id === row.id).input,
    row.output,
  );
const texts = read("effectiveness-2026-12-16/samples");
for (const file of ["outputs", "short-retest"]) {
  for (const row of read("effectiveness-2026-12-16/" + file))
    check(file, row.id, texts.find((s: { id: string }) => s.id === row.id).input, row.amd.output);
}
console.log(
  out.length,
  "blocked",
  out.filter((r) => r.issues.length),
  "echo",
  out.filter((r) => r.unchanged).length,
);
fs.writeFileSync(new URL("replay.json", import.meta.url), JSON.stringify(out, null, 2));
