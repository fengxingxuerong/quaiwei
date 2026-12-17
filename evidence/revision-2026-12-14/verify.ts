import { readFileSync, writeFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { alignRevisions, composeRevision, revisionWarnings } from "../../src/engine/revision";
import { humanizeBestOf } from "../../src/engine/humanize-bestof";
import { candidateReview } from "../../src/engine/candidate-quality";
import { collapseIssues, checkFidelityLocal } from "../../src/engine/humanize";

interface Case {
  id: string;
  input: string;
  intensity: number;
  seed: number;
  output: string;
}
interface Challenge {
  id: string;
  input: string;
  bad: string;
  pass: boolean;
}
const { generatedRows, syntheticChecks } = JSON.parse(
  readFileSync(new URL("baseline.json", import.meta.url), "utf8"),
) as { generatedRows: Case[]; syntheticChecks: Challenge[] };
function warnings(input: string, output: string) {
  const groups = alignRevisions(input, output);
  assert.equal(composeRevision(groups, new Set()), output);
  assert.equal(composeRevision(groups, new Set(groups.map((_, i) => i))), input);
  return [...new Set(groups.flatMap(revisionWarnings))];
}
function issue(id: string, s: string) {
  switch (id) {
    case "时序":
      return s.match(/周[一二三四五]/g)?.join("") !== "周一周二周三周四周五";
    case "交叉指代":
      return !/王敏.*李明.*(?:前者.*后者|后者.*前者)/s.test(s);
    case "模态":
      return /(?:一直|连续)了两周/.test(s);
    case "技术指令":
      return !s.includes("对齐到网格");
    default:
      return false;
  }
}

assert.equal(generatedRows.length, 480);
assert.equal(syntheticChecks.length, 12);
const checks = syntheticChecks.map(({ id, input, bad, pass }) => {
  const ratio = bad.replace(/\s/g, "").length / input.replace(/\s/g, "").length;
  const accepted =
    candidateReview(input)(bad) !== "reject" &&
    checkFidelityLocal(input, bad).pass &&
    !collapseIssues(input, bad).length &&
    ratio >= 0.6 &&
    ratio <= 1.4;
  return { id, input, bad, previouslyAccepted: pass, accepted, warnings: warnings(input, bad) };
});
const rows = generatedRows.map(({ id, input, intensity, seed, output }) => {
  const r = humanizeBestOf(input, {
    seed,
    intensity,
    style: "plain",
    structural: false,
    candidates: 8,
    enhancementMode: false,
  });
  const text = r.text;
  assert(text.trim());
  const checks = checkFidelityLocal(input, text);
  return {
    id,
    intensity,
    seed,
    input,
    output: text,
    before: r.before.score,
    after: r.after.score,
    priorWarnings: warnings(input, output),
    warnings: warnings(input, text),
    priorIssue: issue(id, output),
    issue: issue(id, text),
    unchanged: text === input,
    fallback: r.keptOriginal ?? false,
    problems: checks.problems,
  };
});
console.table(
  [...new Set(rows.map((x) => x.id))].map((id) => {
    const list = rows.filter((x) => x.id === id);
    return {
      id,
      total: list.length,
      before: list.filter((x) => x.priorIssue).length,
      after: list.filter((x) => x.issue).length,
      unchanged: list.filter((x) => x.unchanged).length,
      fallback: list.filter((x) => x.fallback).length,
    };
  }),
);
console.log(
  "Incorrect candidates admitted",
  checks.filter((x) => x.previouslyAccepted).length,
  "→",
  checks.filter((x) => x.accepted).length,
);
writeFileSync(
  new URL("current.json", import.meta.url),
  JSON.stringify({ checks, rows }, null, 2) + "\n",
);
assert.deepEqual(
  checks.filter((x) => x.accepted || x.warnings.length === 0),
  [],
);
assert.deepEqual(
  rows.filter((x) => x.issue || x.problems.length || (x.priorIssue && !x.priorWarnings.length)),
  [],
);
