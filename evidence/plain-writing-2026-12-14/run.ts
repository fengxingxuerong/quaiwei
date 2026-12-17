import { readFileSync, writeFileSync } from "node:fs";
import { humanizeBestOf } from "../../src/engine/humanize-bestof";
import { checkFidelityLocal } from "../../src/engine/humanize";
import { numericFidelityWarning } from "../../src/engine/number-fidelity";
import { reviewRelations } from "../../src/engine/meaning";
import { diffStats } from "../../src/engine/diff";
const cases = JSON.parse(readFileSync(new URL("cases.json", import.meta.url), "utf8")) as {
  id: string;
  input: string;
  pattern?: string;
  anchors?: string[];
}[];
const rows = [];
for (const { id, input, pattern, anchors = [] } of cases) {
  for (const intensity of [0.3, 0.6, 0.9]) {
    for (const seed of [2, 17, 31, 71, 109]) {
      const r = humanizeBestOf(input, {
        style: "plain",
        intensity,
        seed,
        candidates: 8,
        enhancementMode: false,
        structural: false,
      });
      const output = r.text;
      const markers = anchors.filter((a) => !output.includes(a));
      const issues = [
        ...checkFidelityLocal(input, output).problems,
        ...reviewRelations(input)(output),
      ];
      const units = numericFidelityWarning(input, output);
      if (units) issues.push(units);
      const residue = pattern ? new RegExp(pattern).test(output) : false;
      const chars = (s: string) => s.replace(/[\p{P}\s]/gu, "");
      const { removed, added } = diffStats(chars(input), chars(output));
      rows.push({
        id,
        input,
        intensity,
        seed,
        output,
        residue,
        markers,
        issues,
        before: r.before.score,
        after: r.after.score,
        unchanged: input === output,
        textChanged: chars(input) !== chars(output),
        keptOriginal: r.keptOriginal ?? false,
        editChars: removed + added,
        group: !pattern ? "control" : new RegExp(pattern).test(input) ? "concise" : "register",
      });
    }
  }
}
const baseline = process.argv.includes("--baseline");
writeFileSync(
  new URL(baseline ? "before.json" : "after.json", import.meta.url),
  JSON.stringify(rows, null, 2) + "\n",
  { flag: baseline ? "wx" : "w" },
);
for (const group of ["concise", "register", "control"]) {
  for (const intensity of [0.3, 0.6, 0.9]) {
    const a = rows.filter((r) => r.group === group && r.intensity === intensity);
    console.log(
      group,
      intensity,
      a.length,
      "residue",
      a.filter((r) => r.residue).length,
      "anchor",
      a.filter((r) => r.markers.length).length,
      "flag",
      a.filter((r) => r.issues.length).length,
      "textChanged",
      a.filter((r) => r.textChanged).length,
      "unchanged",
      a.filter((r) => r.unchanged).length,
      "fallback",
      a.filter((r) => r.keptOriginal).length,
      "changed chars",
      a.reduce((n, r) => n + r.editChars, 0),
    );
  }
}
if (!baseline) {
  const failures = rows.filter(
    (x) =>
      x.issues.length ||
      x.markers.length ||
      (x.group === "control" && !x.unchanged) ||
      (x.group === "register" && x.residue),
  );
  const standard = rows.filter((x) => x.intensity === 0.6 && x.group === "concise");
  if (
    failures.length ||
    standard.filter((x) => x.textChanged).length < 75 ||
    standard.filter((x) => x.residue).length > 10
  ) {
    console.error(
      "书面表达专项回归未通过",
      failures.map(({ id, seed, intensity }) => [id, seed, intensity]),
    );
    process.exitCode = 1;
  }
}
if (process.argv.includes("--print")) {
  for (const x of rows.filter((r) => r.seed === 2 && r.intensity === 0.6))
    console.log(x.id, x.output, x.markers.join(","));
}
